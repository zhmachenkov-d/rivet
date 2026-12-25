#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  attachAddress,
  cliError,
  cliWarning,
  discoveredLine,
  NO_PROVIDER,
  projectCreated,
  unknownProvider,
  type CreateOutcome,
  type InspectResult,
  type RpcRequest,
  type RpcResponse,
  type StoredProject,
} from "@rivet/core";

const KNOWN = new Set(["claude-code", "cursor"]);

export type CliIo = {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
};

export type CliRuntime = {
  userData: string;
  startElectron: () => Promise<void>;
  request: (payload: RpcRequest) => Promise<RpcResponse>;
};

export function defaultUserData(): string {
  if (process.env.RIVET_USER_DATA) return process.env.RIVET_USER_DATA;
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "Rivet");
  }
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA ?? os.homedir(), "Rivet");
  }
  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "Rivet");
}

export function parseCreateArgs(argv: string[]): {
  path: string | null;
  grants: string[];
  error: string | null;
} {
  const grants: string[] = [];
  let picked: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--grant") {
      const id = argv[i + 1];
      if (!id) return { path: picked, grants, error: "Error: unknown provider ." };
      grants.push(id);
      i += 1;
      continue;
    }
    if (arg.startsWith("--grant=")) {
      grants.push(arg.slice("--grant=".length));
      continue;
    }
    if (!arg.startsWith("-") && !picked) {
      picked = arg;
    }
  }
  for (const id of grants) {
    if (!KNOWN.has(id)) return { path: picked, grants, error: unknownProvider(id) };
  }
  return { path: picked, grants, error: null };
}

export async function runCli(
  argv: string[],
  io: CliIo,
  runtime: CliRuntime,
): Promise<number> {
  if (argv[0] !== "project" || argv[1] !== "create") {
    io.stderr("Error: unknown command.");
    return 1;
  }
  const parsed = parseCreateArgs(argv.slice(2));
  if (parsed.error) {
    io.stderr(parsed.error);
    return 1;
  }
  if (!parsed.path) {
    io.stderr("Error: This path cannot be read.");
    return 1;
  }
  const pickedPath = path.resolve(parsed.path);
  await runtime.startElectron();
  const inspect = await runtime.request({
    id: "inspect",
    method: "inspect",
    params: { path: pickedPath },
  });
  const inspectResult = inspect.result as InspectResult | undefined;
  if (!inspect.ok || !inspectResult) {
    io.stderr(cliError(inspect.error ?? "This path cannot be read."));
    return 1;
  }
  if (!inspectResult.ok) {
    if (inspectResult.discovery && inspectResult.discovery.repositories.length > 0) {
      io.stdout(discoveredLine(inspectResult.discovery));
    }
    io.stderr(cliError(inspectResult.error ?? "This path cannot be read."));
    if (inspectResult.discovery?.holes.length) io.stdout("Project not created");
    return 1;
  }
  if (inspectResult.discovery) io.stdout(discoveredLine(inspectResult.discovery));
  for (const warning of inspectResult.warnings) {
    io.stdout(cliWarning(warning));
  }
  if (parsed.grants.length === 0) {
    io.stderr(cliError(NO_PROVIDER));
    return 1;
  }

  const created = await runtime.request({
    id: "create",
    method: "create",
    params: { path: pickedPath, grants: parsed.grants },
  });
  const outcome = created.result as CreateOutcome | undefined;
  if (!created.ok || !outcome || !outcome.ok) {
    const error = outcome && !outcome.ok ? outcome.error : created.error ?? NO_PROVIDER;
    io.stderr(cliError(error));
    io.stdout("Project not created");
    return 1;
  }
  for (const grant of outcome.grants) {
    io.stdout(`Granted ${grant === "claude-code" ? "Claude Code" : "Cursor"}`);
  }
  io.stdout(outcome.capsSummary);
  io.stdout(outcome.guardrailsSummary);
  io.stdout(projectCreated(outcome.project.displayName));
  return 0;
}

export async function connectAndRequest(
  userData: string,
  payload: RpcRequest,
): Promise<RpcResponse> {
  const address = attachAddress(userData);
  return await new Promise((resolve, reject) => {
    const socket = net.connect(address);
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      socket.write(`${JSON.stringify(payload)}\n`);
    });
    socket.on("data", (chunk) => {
      buffer += chunk;
      const line = buffer.split("\n").find((item) => item.trim());
      if (!line) return;
      socket.end();
      resolve(JSON.parse(line) as RpcResponse);
    });
    socket.on("error", reject);
  });
}

export async function waitForSocket(userData: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await connectAndRequest(userData, { id: "ping", method: "ping", params: {} });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  throw new Error("Rivet did not open the local socket.");
}

export async function startElectronProcess(userData: string): Promise<void> {
  try {
    await connectAndRequest(userData, { id: "ping", method: "ping", params: {} });
    return;
  } catch {
    /* start */
  }
  const desktopRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../desktop",
  );
  const electronPkg = path.resolve(desktopRoot, "../../node_modules/electron/cli.js");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.RIVET_USER_DATA = userData;
  env.RIVET_HEADLESS = process.env.RIVET_HEADLESS ?? "1";
  const child = spawn(process.env.npm_node_execpath || "node", [electronPkg, desktopRoot], {
    detached: true,
    stdio: "ignore",
    env,
  });
  child.unref();
  await waitForSocket(userData);
}

async function main(): Promise<void> {
  const userData = defaultUserData();
  fs.mkdirSync(userData, { recursive: true });
  const code = await runCli(process.argv.slice(2), {
    stdout: (line) => console.log(line),
    stderr: (line) => console.error(line),
  }, {
    userData,
    startElectron: () => startElectronProcess(userData),
    request: (payload) => connectAndRequest(userData, payload),
  });
  process.exit(code);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
const self = fileURLToPath(import.meta.url);
if (entry === self) {
  void main();
}

export type { StoredProject };
