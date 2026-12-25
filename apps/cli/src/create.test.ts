import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { attachAddress, type RpcRequest, type RpcResponse } from "@rivet/core";
import { parseCreateArgs, runCli } from "./index.js";

const trash: string[] = [];

after(() => {
  for (const item of trash) fs.rmSync(item, { recursive: true, force: true });
});

function tmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rivet-cli-"));
  trash.push(dir);
  return dir;
}

describe("cli create", () => {
  test("no grant flag refuses create", async () => {
    const lines: string[] = [];
    const code = await runCli(
      ["project", "create", "/tmp/repo"],
      { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      {
        userData: tmp(),
        startElectron: async () => undefined,
        request: async (payload) => {
          if (payload.method === "inspect") {
            return {
              id: payload.id,
              ok: true,
              result: {
                ok: true,
                stayOnStep1: false,
                error: null,
                continueReason: null,
                discovery: {
                  pickRealpath: "/tmp/repo",
                  repositories: [{ path: ".", contour: "Root git repository", kind: "worktree", absPath: "/tmp/repo" }],
                  holes: [],
                },
                warnings: [],
                providers: [],
              },
            };
          }
          return { id: payload.id, ok: false, error: "should not create" };
        },
      },
    );
    assert.equal(code, 1);
    assert.ok(lines.includes("Error: No provider is granted."));
    assert.ok(lines.some((line) => line.startsWith("Discovered ")));
  });

  test("unknown provider id is refused before attach work", async () => {
    const parsed = parseCreateArgs(["/tmp/repo", "--grant", "unknown-id"]);
    assert.equal(parsed.error, "Error: unknown provider unknown-id.");
    const lines: string[] = [];
    const code = await runCli(
      ["project", "create", "/tmp/repo", "--grant", "unknown-id"],
      { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      {
        userData: tmp(),
        startElectron: async () => {
          throw new Error("should not start");
        },
        request: async () => {
          throw new Error("should not request");
        },
      },
    );
    assert.equal(code, 1);
    assert.deepEqual(lines, ["Error: unknown provider unknown-id."]);
  });

  test("repeated grant id is sent as two flags and accepted by parse", () => {
    const parsed = parseCreateArgs([
      "/tmp/repo",
      "--grant",
      "claude-code",
      "--grant",
      "claude-code",
    ]);
    assert.equal(parsed.error, null);
    assert.deepEqual(parsed.grants, ["claude-code", "claude-code"]);
  });

  test("missing CLI refusal is printed from the living process", async () => {
    const lines: string[] = [];
    const code = await runCli(
      ["project", "create", "/tmp/repo", "--grant", "cursor"],
      { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      {
        userData: tmp(),
        startElectron: async () => undefined,
        request: async (payload) => {
          if (payload.method === "inspect") {
            return {
              id: payload.id,
              ok: true,
              result: {
                ok: true,
                stayOnStep1: false,
                error: null,
                continueReason: null,
                discovery: {
                  pickRealpath: "/tmp/repo",
                  repositories: [{ path: ".", contour: "Root git repository", kind: "worktree", absPath: "/tmp/repo" }],
                  holes: [],
                },
                warnings: [],
                providers: [],
              },
            };
          }
          return {
            id: payload.id,
            ok: false,
            error: "Cursor CLI is not installed.",
            result: {
              ok: false,
              error: "Cursor CLI is not installed.",
              stayOnStep1: false,
              discovery: null,
              warnings: [],
            },
          };
        },
      },
    );
    assert.equal(code, 1);
    assert.ok(lines.includes("Error: Cursor CLI is not installed."));
  });

  test("mixed grants with one missing CLI refuse the whole create", async () => {
    const lines: string[] = [];
    const code = await runCli(
      ["project", "create", "/tmp/repo", "--grant", "claude-code", "--grant", "cursor"],
      { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      {
        userData: tmp(),
        startElectron: async () => undefined,
        request: async (payload) => {
          if (payload.method === "inspect") {
            return {
              id: payload.id,
              ok: true,
              result: {
                ok: true,
                stayOnStep1: false,
                error: null,
                continueReason: null,
                discovery: {
                  pickRealpath: "/tmp/repo",
                  repositories: [{ path: ".", contour: "Root git repository", kind: "worktree", absPath: "/tmp/repo" }],
                  holes: [],
                },
                warnings: [],
                providers: [],
              },
            };
          }
          return {
            id: payload.id,
            ok: false,
            result: {
              ok: false,
              error: "Cursor CLI is not installed.",
              stayOnStep1: false,
              discovery: null,
              warnings: [],
            },
          };
        },
      },
    );
    assert.equal(code, 1);
    assert.ok(lines.includes("Error: Cursor CLI is not installed."));
  });

  test("auto-merge warning prints after discovery and before the created line", async () => {
    const lines: string[] = [];
    const code = await runCli(
      ["project", "create", "/tmp/repo", "--grant", "claude-code"],
      { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      {
        userData: tmp(),
        startElectron: async () => undefined,
        request: async (payload) => {
          if (payload.method === "inspect") {
            return {
              id: payload.id,
              ok: true,
              result: {
                ok: true,
                stayOnStep1: false,
                error: null,
                continueReason: null,
                discovery: {
                  pickRealpath: "/tmp/repo",
                  repositories: [{ path: ".", contour: "Root git repository", kind: "worktree", absPath: "/tmp/repo" }],
                  holes: [],
                },
                warnings: [
                  "GitHub auto-merge is on in packages/api. Rivet will not change that setting.",
                ],
                providers: [],
              },
            };
          }
          return {
            id: payload.id,
            ok: true,
            result: {
              ok: true,
              project: { displayName: "repo" },
              discovery: { repositories: [], holes: [] },
              warnings: [],
              grants: ["claude-code"],
              capsSummary: "No caps set",
              guardrailsSummary: "No guardrails set",
            },
          };
        },
      },
    );
    assert.equal(code, 0);
    const discoverAt = lines.findIndex((line) => line.startsWith("Discovered "));
    const warnAt = lines.findIndex((line) => line.startsWith("Warning: "));
    const createdAt = lines.findIndex((line) => line.includes("created"));
    assert.ok(discoverAt >= 0 && warnAt > discoverAt && createdAt > warnAt);
    assert.equal(
      lines[warnAt],
      "Warning: GitHub auto-merge is on in packages/api. Rivet will not change that setting.",
    );
  });

  test("relative create path is resolved before inspect", async () => {
    let seen = "";
    const code = await runCli(
      ["project", "create", ".", "--grant", "claude-code"],
      { stdout: () => undefined, stderr: () => undefined },
      {
        userData: tmp(),
        startElectron: async () => undefined,
        request: async (payload) => {
          if (payload.method === "inspect") {
            seen = payload.params.path;
            return {
              id: payload.id,
              ok: true,
              result: {
                ok: false,
                stayOnStep1: true,
                error: "This folder has no git repository.",
                continueReason: "This folder has no git repository.",
                discovery: null,
                warnings: [],
                providers: [],
              },
            };
          }
          throw new Error("should not create");
        },
      },
    );
    assert.equal(code, 1);
    assert.equal(seen, path.resolve("."));
  });

  test("create starts Electron before inspect", async () => {
    let started = 0;
    const lines: string[] = [];
    const code = await runCli(
      ["project", "create", "/tmp/repo", "--grant", "claude-code"],
      { stdout: (line) => lines.push(line), stderr: (line) => lines.push(line) },
      {
        userData: tmp(),
        startElectron: async () => {
          started += 1;
        },
        request: async (payload) => {
          if (payload.method === "inspect") {
            return {
              id: payload.id,
              ok: true,
              result: {
                ok: true,
                stayOnStep1: false,
                error: null,
                continueReason: null,
                discovery: {
                  pickRealpath: "/tmp/repo",
                  repositories: [{ path: ".", contour: "Root git repository", kind: "worktree", absPath: "/tmp/repo" }],
                  holes: [],
                },
                warnings: [],
                providers: [],
              },
            };
          }
          return {
            id: payload.id,
            ok: true,
            result: {
              ok: true,
              project: { displayName: "repo", grants: ["claude-code"] },
              discovery: { repositories: [], holes: [] },
              warnings: [],
              grants: ["claude-code"],
              capsSummary: "No caps set",
              guardrailsSummary: "No guardrails set",
            },
          };
        },
      },
    );
    assert.equal(started, 1);
    assert.equal(code, 0);
    assert.ok(lines.some((line) => line.includes("created")));
  });

  test("local socket attach talks to a living process", async () => {
    const userData = tmp();
    const address = attachAddress(userData);
    const server = net.createServer((socket) => {
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => {
        const request = JSON.parse(String(chunk).trim()) as RpcRequest;
        const response: RpcResponse = {
          id: request.id,
          ok: true,
          result: { pong: true },
        };
        socket.write(`${JSON.stringify(response)}\n`);
      });
    });
    await new Promise<void>((resolve) => server.listen(address, resolve));
    const { connectAndRequest } = await import("./index.js");
    const response = await connectAndRequest(userData, {
      id: "ping",
      method: "ping",
      params: {},
    });
    server.close();
    try {
      fs.unlinkSync(address);
    } catch {
      /* ignore */
    }
    assert.equal(response.ok, true);
  });
});
