import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DiscoveredRepository } from "./discovery.js";
import {
  readAutoMerge,
  selectGitHubRemote,
  type GitHubClient,
} from "./github-automerge.js";

function repo(rel: string, abs = `/tmp/${rel === "." ? "root" : rel}`): DiscoveredRepository {
  return { path: rel, contour: "Nested repository", kind: "worktree", absPath: abs };
}

describe("github auto-merge", () => {
  test("origin github.com is selected", () => {
    const selected = selectGitHubRemote([
      { name: "origin", url: "git@github.com:acme/api.git" },
      { name: "other", url: "https://gitlab.com/acme/api.git" },
    ]);
    assert.notEqual(selected, "none");
    assert.notEqual(selected, "unread");
    if (selected === "none" || selected === "unread") return;
    assert.equal(selected.name, "origin");
  });

  test("single other github.com remote is selected", () => {
    const selected = selectGitHubRemote([
      { name: "origin", url: "https://gitlab.com/acme/api.git" },
      { name: "gh", url: "https://github.com/acme/api.git" },
    ]);
    assert.notEqual(selected, "none");
    assert.notEqual(selected, "unread");
    if (selected === "none" || selected === "unread") return;
    assert.equal(selected.name, "gh");
  });

  test("several github.com remotes are unread", () => {
    const selected = selectGitHubRemote([
      { name: "origin", url: "https://gitlab.com/acme/api.git" },
      { name: "gh1", url: "https://github.com/acme/api.git" },
      { name: "gh2", url: "git@github.com:acme/api.git" },
    ]);
    assert.equal(selected, "unread");
  });

  test("culprit uses folder-relative path and dot for the root", async () => {
    const client: GitHubClient = {
      async getRepo(owner, name) {
        if (name === "root") return { allow_auto_merge: true };
        if (name === "api") return { allow_auto_merge: true };
        return { allow_auto_merge: false };
      },
      async listOpenPulls() {
        return [];
      },
    };
    const report = await readAutoMerge(
      [repo("."), repo("packages/api")],
      {
        client,
        remotesOf: (abs) => [
          {
            name: "origin",
            url: abs.endsWith("root")
              ? "https://github.com/acme/root.git"
              : "https://github.com/acme/api.git",
          },
        ],
      },
    );
    const texts = report.warnings.map((item) => item.text);
    assert.ok(texts.includes("GitHub auto-merge is on in .. Rivet will not change that setting."));
    assert.ok(
      texts.includes(
        "GitHub auto-merge is on in packages/api. Rivet will not change that setting.",
      ),
    );
  });

  test("unread repository does not hide a readable culprit", async () => {
    const client: GitHubClient = {
      async getRepo(_owner, name) {
        if (name === "secret") return "unread";
        return { allow_auto_merge: true };
      },
      async listOpenPulls(_owner, name) {
        if (name === "secret") return "unread";
        return [];
      },
    };
    const report = await readAutoMerge([repo("."), repo("packages/api")], {
      client,
      remotesOf: (abs) => [
        {
          name: "origin",
          url: abs.endsWith("root")
            ? "https://github.com/acme/secret.git"
            : "https://github.com/acme/api.git",
        },
      ],
    });
    assert.equal(report.warnings.length, 1);
    assert.equal(report.warnings[0].path, "packages/api");
  });

  test("no github.com remote is not unread GitHub", async () => {
    let called = false;
    const client: GitHubClient = {
      async getRepo() {
        called = true;
        return { allow_auto_merge: true };
      },
      async listOpenPulls() {
        called = true;
        return [];
      },
    };
    const report = await readAutoMerge([repo(".")], {
      client,
      remotesOf: () => [{ name: "origin", url: "https://gitlab.com/acme/root.git" }],
    });
    assert.equal(called, false);
    assert.equal(report.warnings.length, 0);
  });

  test("open pull request auto-merge is a culprit", async () => {
    const client: GitHubClient = {
      async getRepo() {
        return { allow_auto_merge: false };
      },
      async listOpenPulls() {
        return [{ auto_merge: { enabled_by: "dev" } }];
      },
    };
    const report = await readAutoMerge([repo(".")], {
      client,
      remotesOf: () => [{ name: "origin", url: "https://github.com/acme/root.git" }],
    });
    assert.equal(report.warnings[0]?.path, ".");
  });
});
