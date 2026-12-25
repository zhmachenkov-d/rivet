import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, test } from "node:test";
import {
  CreateSession,
  createProject,
  inspectPick,
} from "./create-project.js";
import { listProviders } from "./providers.js";
import { ProjectStore, storePath } from "./store.js";
import {
  chmod,
  gitCommit,
  gitInit,
  gitInitBare,
  stubBin,
  tmpDir,
  writeFile,
} from "./test-helpers.js";
import type { GitHubClient } from "./github-automerge.js";

const trash: string[] = [];
function dir(prefix = "rivet-create-"): string {
  const created = tmpDir(prefix);
  trash.push(created);
  return created;
}

after(() => {
  for (const item of trash) {
    try {
      chmod(item, 0o755);
      for (const nested of walkDirs(item)) chmod(nested, 0o755);
    } catch {
      /* ignore */
    }
    fs.rmSync(item, { recursive: true, force: true });
  }
});

function walkDirs(root: string): string[] {
  const out: string[] = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop()!;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const child = path.join(current, entry.name);
      out.push(child);
      stack.push(child);
    }
  }
  return out;
}

function bins(options: { claude?: boolean; agent?: boolean; cursorAgent?: boolean; grok?: boolean } = { claude: true }) {
  const bin = dir("rivet-bin-");
  if (options.claude !== false) stubBin(bin, "claude");
  if (options.agent) stubBin(bin, "agent");
  if (options.cursorAgent) stubBin(bin, "cursor-agent");
  if (options.grok) stubBin(bin, "grok");
  return bin;
}

function store(): ProjectStore {
  const root = dir("rivet-store-");
  return new ProjectStore(storePath(root));
}

const unreadGitHub: GitHubClient = {
  async getRepo() {
    return "unread";
  },
  async listOpenPulls() {
    return "unread";
  },
};

function deps(projectStore: ProjectStore, pathEnv: string, client: GitHubClient = unreadGitHub) {
  return {
    store: projectStore,
    providerProbe: { pathEnv },
    autoMerge: { client, remotesOf: () => [] },
  };
}

describe("create project decisions", () => {
  test("creates from a git repository", async () => {
    const root = dir();
    gitInit(root);
    gitCommit(root);
    const projectStore = store();
    const result = await createProject(
      { path: root, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(projectStore.listProjects().length, 1);
    assert.equal(projectStore.currentProject()?.id, result.project.id);
    assert.equal(result.capsSummary, "No caps set");
    assert.equal(result.guardrailsSummary, "No guardrails set");
  });

  test("creates from a bare repository", async () => {
    const parent = dir();
    const bare = path.join(parent, "legacy-ledger.git");
    gitInitBare(bare);
    const projectStore = store();
    const result = await createProject(
      { path: bare, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.project.displayName, "legacy-ledger.git");
  });

  test("creates from a polyrepo folder", async () => {
    const root = dir();
    gitInit(path.join(root, "api"));
    gitInit(path.join(root, "web"));
    const result = await createProject(
      { path: root, grants: ["claude-code"] },
      deps(store(), bins()),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.discovery.repositories.length, 2);
  });

  test("nested graph is one Project", async () => {
    const root = dir();
    gitInit(root);
    gitInit(path.join(root, "packages", "api"));
    const result = await createProject(
      { path: root, grants: ["claude-code"] },
      deps(store(), bins()),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.ok(result.discovery.repositories.some((repo) => repo.path === "packages/api"));
  });

  test("no repository refuses create", async () => {
    const root = dir();
    const projectStore = store();
    const inspect = await inspectPick(root, deps(projectStore, bins()));
    assert.equal(inspect.error, "This folder has no git repository.");
    assert.equal(inspect.stayOnStep1, true);
    const result = await createProject(
      { path: root, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(result.ok, false);
    assert.equal(projectStore.listProjects().length, 0);
  });

  test("named hole blocks create", async () => {
    const root = dir();
    gitInit(root);
    writeFile(
      path.join(root, ".gitmodules"),
      '[submodule "vendor/lib"]\n\tpath = vendor/lib\n\turl = https://example.test/lib.git\n',
    );
    const projectStore = store();
    const inspect = await inspectPick(root, deps(projectStore, bins()));
    assert.equal(inspect.error, "Graph hole: vendor/lib is missing.");
    const result = await createProject(
      { path: root, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(result.ok, false);
    assert.equal(projectStore.listProjects().length, 0);
  });

  test("duplicate realpath including symlink is refused", async () => {
    const root = dir();
    gitInit(root);
    const projectStore = store();
    const first = await createProject(
      { path: root, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(first.ok, true);
    const link = path.join(dir(), "alias");
    fs.symlinkSync(root, link);
    const second = await createProject(
      { path: link, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(second.ok, false);
    if (second.ok) return;
    assert.equal(second.error, "This folder is already a Project.");
    assert.equal(projectStore.listProjects().length, 1);
  });

  test("folder overlap is refused", async () => {
    const parent = dir();
    const child = path.join(parent, "child");
    gitInit(parent);
    gitInit(child);
    const projectStore = store();
    const first = await createProject(
      { path: parent, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(first.ok, true);
    const second = await createProject(
      { path: child, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(second.ok, false);
    if (second.ok) return;
    assert.equal(second.error, "This folder overlaps an existing Project.");
  });

  test("bare overlap warns and create stays available", async () => {
    const parent = dir();
    gitInit(parent);
    const bare = path.join(parent, "mirrors", "legacy-ledger.git");
    gitInitBare(bare);
    const projectStore = store();
    const first = await createProject(
      { path: parent, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(first.ok, true);
    const inspect = await inspectPick(bare, deps(projectStore, bins()));
    assert.equal(inspect.ok, true);
    assert.ok(inspect.warnings.includes("This bare repository is already inside another Project."));
    const second = await createProject(
      { path: bare, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(second.ok, true);
  });

  test("parent after nested bare Project warns", async () => {
    const parent = dir();
    gitInit(parent);
    const bare = path.join(parent, "mirrors", "legacy-ledger.git");
    gitInitBare(bare);
    const projectStore = store();
    const first = await createProject(
      { path: bare, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(first.ok, true);
    const inspect = await inspectPick(parent, deps(projectStore, bins()));
    assert.equal(inspect.ok, true);
    assert.ok(
      inspect.warnings.includes("A bare repository in this folder is already a Project."),
    );
    const second = await createProject(
      { path: parent, grants: ["claude-code"] },
      deps(projectStore, bins()),
    );
    assert.equal(second.ok, true);
  });

  test("missing CLI cannot grant", async () => {
    const cards = listProviders({ pathEnv: bins({ claude: true }) });
    const cursor = cards.find((card) => card.id === "cursor");
    assert.equal(cursor?.usable, false);
    assert.equal(cursor?.missingCliText, "Cursor CLI is not installed.");
  });

  test("usable providers declare their units", () => {
    const cards = listProviders({ pathEnv: bins({ claude: true, agent: true }) });
    const claude = cards.find((card) => card.id === "claude-code");
    const cursor = cards.find((card) => card.id === "cursor");
    assert.equal(claude?.usable, true);
    assert.equal(claude?.unit, "dollars");
    assert.equal(cursor?.usable, true);
    assert.equal(cursor?.unit, "tokens");
  });

  test("cursor agent and cursor-agent count; grok alone does not", () => {
    assert.equal(
      listProviders({ pathEnv: bins({ claude: false, agent: true }) }).find((c) => c.id === "cursor")
        ?.cliPresent,
      true,
    );
    assert.equal(
      listProviders({ pathEnv: bins({ claude: false, cursorAgent: true }) }).find(
        (c) => c.id === "cursor",
      )?.cliPresent,
      true,
    );
    const grokOnly = listProviders({ pathEnv: bins({ claude: false, grok: true }) }).find(
      (c) => c.id === "cursor",
    );
    assert.equal(grokOnly?.cliPresent, false);
    assert.equal(grokOnly?.missingCliText, "Cursor CLI is not installed.");
    assert.equal(
      listProviders({ pathEnv: bins({ claude: true }) }).find((c) => c.id === "claude-code")
        ?.cliPresent,
      true,
    );
  });

  test("session select grants and second select removes the grant", () => {
    const session = new CreateSession();
    const cards = listProviders({ pathEnv: bins({ claude: true }) });
    assert.equal(session.grants.size, 0);
    session.toggleGrant("claude-code", cards);
    assert.deepEqual([...session.grants], ["claude-code"]);
    session.toggleGrant("claude-code", cards);
    assert.equal(session.grants.size, 0);
  });

  test("no grant refuses create", async () => {
    const root = dir();
    gitInit(root);
    const result = await createProject({ path: root, grants: [] }, deps(store(), bins()));
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error, "No provider is granted.");
  });

  test("create-time CLI re-check refuses a grant whose CLI disappeared", async () => {
    const root = dir();
    gitInit(root);
    const result = await createProject(
      { path: root, grants: ["cursor"] },
      deps(store(), bins({ claude: true })),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error, "Cursor CLI is not installed.");
  });

  test("unknown grant id is refused", async () => {
    const root = dir();
    gitInit(root);
    const result = await createProject(
      { path: root, grants: ["unknown-id"] },
      deps(store(), bins()),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error, "Error: unknown provider unknown-id.");
  });

  test("repeated grant id is one grant", async () => {
    const root = dir();
    gitInit(root);
    const result = await createProject(
      { path: root, grants: ["claude-code", "claude-code"] },
      deps(store(), bins()),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.project.grants.length, 1);
  });

  test("non-numeric cap names the field", async () => {
    const root = dir();
    gitInit(root);
    const result = await createProject(
      {
        path: root,
        grants: ["claude-code"],
        caps: [{ providerId: "claude-code", runCap: "abc", dailyCap: "" }],
      },
      deps(store(), bins()),
    );
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error, "Run cap (USD est.) must be a number.");
  });

  test("set caps store the declared unit", async () => {
    const root = dir();
    gitInit(root);
    const result = await createProject(
      {
        path: root,
        grants: ["claude-code"],
        caps: [{ providerId: "claude-code", runCap: "5", dailyCap: "10" }],
      },
      deps(store(), bins()),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.project.caps[0]?.runCap, 5);
    assert.equal(result.project.caps[0]?.unit, "dollars");
  });

  test("guardrail record is stored", async () => {
    const root = dir();
    gitInit(root);
    const result = await createProject(
      {
        path: root,
        grants: ["claude-code"],
        guardrail: { note: "keep human merge" },
      },
      deps(store(), bins()),
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.project.guardrail, { note: "keep human merge" });
  });

  test("unread GitHub does not warn and create proceeds", async () => {
    const root = dir();
    gitInit(root);
    const inspect = await inspectPick(root, {
      store: store(),
      providerProbe: { pathEnv: bins() },
      autoMerge: {
        client: unreadGitHub,
        remotesOf: () => [{ name: "origin", url: "https://github.com/acme/root.git" }],
      },
    });
    assert.equal(inspect.ok, true);
    assert.equal(inspect.warnings.length, 0);
  });

  test("empty path stays on step 1 and does not discover", async () => {
    const inspect = await inspectPick("   ", deps(store(), bins()));
    assert.equal(inspect.stayOnStep1, true);
    assert.equal(inspect.discovery, null);
    assert.equal(inspect.error, null);
  });

  test("unreadable path stays on step 1", async () => {
    const inspect = await inspectPick(path.join(dir(), "missing"), deps(store(), bins()));
    assert.equal(inspect.stayOnStep1, true);
    assert.equal(inspect.error, "This path cannot be read.");
  });

  test("permission denied pick stays on step 1", async () => {
    const root = dir();
    chmod(root, 0o000);
    const inspect = await inspectPick(root, deps(store(), bins()));
    chmod(root, 0o755);
    assert.equal(inspect.stayOnStep1, true);
    assert.equal(inspect.error, "Rivet cannot read this folder.");
  });

  test("hole-only graph names the hole instead of no repository", async () => {
    const root = dir();
    const nested = path.join(root, "vendor", "lib");
    gitInit(nested);
    chmod(nested, 0o000);
    const inspect = await inspectPick(root, deps(store(), bins()));
    chmod(nested, 0o755);
    assert.equal(inspect.stayOnStep1, false);
    assert.equal(inspect.error, "Graph hole: vendor/lib cannot be read.");
    const empty = dir();
    fs.mkdirSync(path.join(empty, "vendor", "lib"), { recursive: true });
    writeFile(path.join(empty, "vendor", "lib", ".gitrepo"), "remote = example\n");
    const checkout = await inspectPick(path.join(empty, "vendor", "lib"), deps(store(), bins()));
    assert.equal(checkout.stayOnStep1, false);
    assert.equal(checkout.error, "Graph hole: . checkout is empty.");
  });

  test("nested hole stays on the graph step", async () => {
    const root = dir();
    gitInit(root);
    writeFile(
      path.join(root, ".gitmodules"),
      '[submodule "vendor/lib"]\n\tpath = vendor/lib\n\turl = https://example.test/lib.git\n',
    );
    const inspect = await inspectPick(root, deps(store(), bins()));
    assert.equal(inspect.stayOnStep1, false);
    assert.equal(inspect.continueReason, "Graph hole: vendor/lib is missing.");
    assert.equal(inspect.discovery?.holes[0]?.text, "Graph hole: vendor/lib is missing.");
  });

  test("auto-merge warning stays on inspect until create", async () => {
    const root = dir();
    gitInit(root);
    const inspect = await inspectPick(root, {
      store: store(),
      providerProbe: { pathEnv: bins() },
      autoMerge: {
        remotesOf: () => [{ name: "origin", url: "https://github.com/acme/root.git" }],
        client: {
          async getRepo() {
            return { allow_auto_merge: true };
          },
          async listOpenPulls() {
            return [];
          },
        },
      },
    });
    assert.equal(inspect.ok, true);
    assert.ok(
      inspect.warnings.includes(
        "GitHub auto-merge is on in .. Rivet will not change that setting.",
      ),
    );
    const created = await createProject(
      { path: root, grants: ["claude-code"] },
      {
        store: store(),
        providerProbe: { pathEnv: bins() },
        autoMerge: {
          remotesOf: () => [{ name: "origin", url: "https://github.com/acme/root.git" }],
          client: {
            async getRepo() {
              return { allow_auto_merge: true };
            },
            async listOpenPulls() {
              return [];
            },
          },
        },
      },
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.ok(
      created.warnings.includes(
        "GitHub auto-merge is on in .. Rivet will not change that setting.",
      ),
    );
  });

  test("GitHub client is read-only", async () => {
    const { defaultGitHubClient } = await import("./github-automerge.js");
    const client = defaultGitHubClient();
    assert.equal(typeof client.getRepo, "function");
    assert.equal(typeof client.listOpenPulls, "function");
    assert.equal("updateRepo" in client, false);
  });

  test("non-directory pick is refused", async () => {
    const root = dir();
    const file = path.join(root, "file.txt");
    fs.writeFileSync(file, "x");
    const inspect = await inspectPick(file, deps(store(), bins()));
    assert.equal(inspect.error, "This path is not a folder.");
    assert.equal(inspect.stayOnStep1, true);
  });

  test("stale discovery discard keeps the newer generation", async () => {
    const first = dir();
    gitInit(first);
    const second = dir();
    gitInit(second);
    const generation = { current: 2, token: 1 };
    const stale = await inspectPick(first, deps(store(), bins()), generation);
    assert.equal(stale.discovery, null);
    generation.token = 2;
    const fresh = await inspectPick(second, deps(store(), bins()), generation);
    assert.equal(fresh.ok, true);
  });

  test("failed create rolls back", async () => {
    const root = dir();
    gitInit(root);
    const projectStore = store();
    const result = await createProject({ path: root, grants: [] }, deps(projectStore, bins()));
    assert.equal(result.ok, false);
    assert.equal(projectStore.listProjects().length, 0);
    assert.equal(projectStore.currentProject(), null);
  });
});
