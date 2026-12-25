import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, describe, test } from "node:test";
import { discoverGraph } from "./discovery.js";
import {
  chmod,
  gitCommit,
  gitInit,
  gitInitBare,
  tmpDir,
  writeFile,
} from "./test-helpers.js";

const trash: string[] = [];
function dir(): string {
  const created = tmpDir("rivet-disc-");
  trash.push(created);
  return created;
}

after(() => {
  for (const item of trash) {
    try {
      chmod(item, 0o755);
    } catch {
      /* ignore */
    }
    fs.rmSync(item, { recursive: true, force: true });
  }
});

describe("discovery", () => {
  test("nested repositories stay one graph", () => {
    const root = dir();
    gitInit(root);
    gitCommit(root);
    const nested = path.join(root, "packages", "api");
    gitInit(nested);
    gitCommit(nested);
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    const paths = outcome.result.repositories.map((repo) => repo.path);
    assert.ok(paths.includes("."));
    assert.ok(paths.includes("packages/api"));
    assert.equal(outcome.result.holes.length, 0);
  });

  test("polyrepo folder with no root git is one graph", () => {
    const root = dir();
    gitInit(path.join(root, "api"));
    gitInit(path.join(root, "web"));
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    const paths = outcome.result.repositories.map((repo) => repo.path).sort();
    assert.deepEqual(paths, ["api", "web"]);
  });

  test("direct bare pick is one repository", () => {
    const root = dir();
    const bare = path.join(root, "legacy-ledger.git");
    gitInitBare(bare);
    const outcome = discoverGraph(bare);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.result.repositories.length, 1);
    assert.equal(outcome.result.repositories[0].path, ".");
    assert.equal(outcome.result.repositories[0].kind, "bare");
  });

  test("nested bare is a contour", () => {
    const root = dir();
    gitInit(root);
    const bare = path.join(root, "mirrors", "legacy-ledger.git");
    gitInitBare(bare);
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    const nested = outcome.result.repositories.find(
      (repo) => repo.path === "mirrors/legacy-ledger.git",
    );
    assert.ok(nested);
    assert.equal(nested?.kind, "bare");
  });

  test("subrepo checkout is a repository", () => {
    const root = dir();
    gitInit(root);
    const sub = path.join(root, "vendor", "lib");
    gitInit(sub);
    writeFile(path.join(sub, ".gitrepo"), "remote = example\n");
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.ok(outcome.result.repositories.some((repo) => repo.path === "vendor/lib"));
  });

  test("missing declared nested path is a hole", () => {
    const root = dir();
    gitInit(root);
    writeFile(
      path.join(root, ".gitmodules"),
      '[submodule "vendor/lib"]\n\tpath = vendor/lib\n\turl = https://example.test/lib.git\n',
    );
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.result.holes[0]?.text, "Graph hole: vendor/lib is missing.");
  });

  test("unreadable nested repository is a hole", () => {
    const root = dir();
    gitInit(root);
    const nested = path.join(root, "vendor", "lib");
    gitInit(nested);
    chmod(nested, 0o000);
    const outcome = discoverGraph(root);
    chmod(nested, 0o755);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(
      outcome.result.holes.some((hole) => hole.text === "Graph hole: vendor/lib cannot be read."),
      true,
    );
  });

  test("nested EACCES is a hole", () => {
    const root = dir();
    gitInit(root);
    const nested = path.join(root, "secret");
    gitInit(nested);
    chmod(nested, 0o000);
    const outcome = discoverGraph(root);
    chmod(nested, 0o755);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(
      outcome.result.holes.some((hole) => hole.text === "Graph hole: secret cannot be read."),
      true,
    );
  });

  test("empty gitrepo checkout is a hole", () => {
    const root = dir();
    gitInit(root);
    const sub = path.join(root, "vendor", "lib");
    fs.mkdirSync(sub, { recursive: true });
    writeFile(path.join(sub, ".gitrepo"), "remote = example\n");
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(
      outcome.result.holes.some(
        (hole) => hole.text === "Graph hole: vendor/lib checkout is empty.",
      ),
      true,
    );
  });

  test("nested bare that discovery did not open is a hole", () => {
    const root = dir();
    gitInit(root);
    const bare = path.join(root, "mirrors", "broken.git");
    fs.mkdirSync(path.join(bare, "objects"), { recursive: true });
    writeFile(path.join(bare, "HEAD"), "ref: refs/heads/main\n");
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(
      outcome.result.holes.some(
        (hole) => hole.text === "Graph hole: mirrors/broken.git was not opened.",
      ),
      true,
    );
  });

  test("folder with no repository still returns an empty graph", () => {
    const root = dir();
    fs.writeFileSync(path.join(root, "notes.txt"), "x");
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.result.repositories.length, 0);
  });

  test("unreadable pick is a path failure", () => {
    const outcome = discoverGraph(path.join(dir(), "missing-folder"));
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.error, "This path cannot be read.");
  });

  test("permission denied pick names the permission failure", () => {
    const root = dir();
    chmod(root, 0o000);
    const outcome = discoverGraph(root);
    chmod(root, 0o755);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.error, "Rivet cannot read this folder.");
  });

  test("symlink cycle does not hang discovery", () => {
    const root = dir();
    gitInit(root);
    const loop = path.join(root, "loop");
    fs.symlinkSync(root, loop);
    const outcome = discoverGraph(root);
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.ok(outcome.result.repositories.some((repo) => repo.path === "."));
  });

  test("non-directory pick stays a path failure", () => {
    const root = dir();
    const file = path.join(root, "file.txt");
    fs.writeFileSync(file, "x");
    const outcome = discoverGraph(file);
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.error, "This path is not a folder.");
  });
});
