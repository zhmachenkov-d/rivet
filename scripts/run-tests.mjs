import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));

function collectTests(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTests(full, acc);
    else if (entry.name.endsWith(".test.js")) acc.push(full);
  }
  return acc;
}

const build = spawnSync("npm", ["run", "build"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (build.status !== 0) process.exit(build.status ?? 1);

const tests = [
  ...collectTests(path.join(root, "packages", "core", "dist")),
  ...collectTests(path.join(root, "apps", "cli", "dist")),
];
if (tests.length === 0) {
  console.error("No compiled tests found.");
  process.exit(1);
}

let electronPath;
try {
  electronPath = require("electron");
} catch {
  console.error("Electron is required so store tests load better-sqlite3 rebuilt against Electron Node 24.24.0.");
  process.exit(1);
}

const env = {
  ...process.env,
  ELECTRON_RUN_AS_NODE: "1",
  RIVET_TEST: "1",
};

const result = spawnSync(electronPath, ["--test", ...tests], {
  cwd: root,
  stdio: "inherit",
  env,
});
process.exit(result.status ?? 1);
