import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));

function electronBinary() {
  try {
    return require("electron");
  } catch {
    return null;
  }
}

const electronPath = electronBinary();
if (!electronPath || !existsSync(electronPath)) {
  console.log("Electron is not installed yet; skip better-sqlite3 rebuild.");
  process.exit(0);
}

const sqliteDir = path.join(root, "node_modules", "better-sqlite3");
if (!existsSync(sqliteDir)) {
  console.log("better-sqlite3 is not installed yet; skip rebuild.");
  process.exit(0);
}

const result = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["--no-install", "electron-rebuild", "-f", "-w", "better-sqlite3"],
  {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  },
);

if (result.status !== 0) {
  console.error(
    "Failed to rebuild better-sqlite3 against Electron Node 24.24.0.",
  );
  process.exit(result.status ?? 1);
}
