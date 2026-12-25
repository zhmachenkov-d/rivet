import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  KNOWN_PROVIDERS,
  missingCli,
  type ProviderId,
} from "./messages.js";
import { repoRootFrom } from "./paths.js";

export type DeclaredUnit = "dollars" | "tokens";

export type ProviderCard = {
  id: ProviderId;
  name: string;
  pluginInstalled: true;
  cliPresent: boolean;
  usable: boolean;
  unit: DeclaredUnit;
  unitLabel: string;
  missingCliText: string | null;
};

export type ProviderProbe = {
  pathEnv?: string;
  pluginRoot?: string;
  pythonBin?: string;
};

const PROVIDER_META: Record<
  ProviderId,
  { name: string; pluginDir: string }
> = {
  "claude-code": { name: "Claude Code", pluginDir: "claude-code" },
  cursor: { name: "Cursor", pluginDir: "cursor" },
};

export function commandOnPath(command: string, pathEnv = process.env.PATH ?? ""): boolean {
  const parts = pathEnv.split(path.delimiter).filter(Boolean);
  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";")
      : [""];
  for (const dir of parts) {
    for (const ext of extensions) {
      const candidate = path.join(dir, command + ext);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return true;
      } catch {
        try {
          fs.accessSync(candidate, fs.constants.F_OK);
          if (process.platform !== "win32") continue;
          return true;
        } catch {
          continue;
        }
      }
    }
  }
  return false;
}

export function cursorCliPresent(pathEnv = process.env.PATH ?? ""): boolean {
  return commandOnPath("agent", pathEnv) || commandOnPath("cursor-agent", pathEnv);
}

export function claudeCliPresent(pathEnv = process.env.PATH ?? ""): boolean {
  return commandOnPath("claude", pathEnv);
}

export function listProviders(probe: ProviderProbe = {}): ProviderCard[] {
  const pathEnv = probe.pathEnv ?? process.env.PATH ?? "";
  const pluginRoot =
    probe.pluginRoot ?? path.join(repoRootFrom(import.meta.url), "plugins");
  return KNOWN_PROVIDERS.map((id) => {
    const meta = PROVIDER_META[id];
    const unit = readDeclaredUnit(pluginRoot, meta.pluginDir, probe.pythonBin);
    const cliPresent =
      id === "cursor" ? cursorCliPresent(pathEnv) : claudeCliPresent(pathEnv);
    return {
      id,
      name: meta.name,
      pluginInstalled: true,
      cliPresent,
      usable: cliPresent,
      unit,
      unitLabel: unit === "dollars" ? "USD (est.)" : "Tokens",
      missingCliText: cliPresent ? null : missingCli(meta.name),
    };
  });
}

export function providerById(
  id: string,
  probe: ProviderProbe = {},
): ProviderCard | null {
  return listProviders(probe).find((card) => card.id === id) ?? null;
}

export function readDeclaredUnit(
  pluginRoot: string,
  pluginDir: string,
  pythonBin?: string,
): DeclaredUnit {
  const fromPython = readUnitFromPython(pluginRoot, pluginDir, pythonBin);
  if (fromPython) return fromPython;
  const jsonPath = path.join(pluginRoot, pluginDir, "plugin.json");
  const raw = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as { unit: string };
  if (raw.unit === "dollars" || raw.unit === "tokens") return raw.unit;
  throw new Error(`Plugin ${pluginDir} did not declare dollars or tokens.`);
}

function readUnitFromPython(
  pluginRoot: string,
  pluginDir: string,
  pythonBin?: string,
): DeclaredUnit | null {
  const bin = pythonBin ?? findPluginPython();
  if (!bin) return null;
  const pluginPath = path.join(pluginRoot, pluginDir, "src");
  const sdkPath = path.join(
    repoRootFrom(import.meta.url),
    "packages",
    "plugin-sdk",
    "src",
  );
  const moduleName = pluginDir === "claude-code" ? "claude_code" : "cursor_provider";
  const code = `import sys; sys.path[:0] = [${JSON.stringify(sdkPath)}, ${JSON.stringify(pluginPath)}]; from ${moduleName}.plugin import declared_unit; print(declared_unit())`;
  const result = spawnSync(bin, ["-c", code], { encoding: "utf8" });
  if (result.status !== 0) return null;
  const unit = (result.stdout ?? "").trim();
  if (unit === "dollars" || unit === "tokens") return unit;
  return null;
}

export function findPluginPython(): string | null {
  const candidates = [
    process.env.RIVET_PLUGIN_PYTHON,
    "python3.14",
    "/home/ubuntu/.local/share/uv/python/cpython-3.14.11-linux-x86_64-gnu/bin/python3.14",
  ].filter((value): value is string => Boolean(value));
  for (const bin of candidates) {
    const result = spawnSync(bin, ["-c", "import sys; print(sys.version)"], {
      encoding: "utf8",
    });
    if (result.status === 0) return bin;
  }
  return null;
}
