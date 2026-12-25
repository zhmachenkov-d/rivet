import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function tmpDir(prefix = "rivet-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function gitInit(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  run("git", ["init"], dir);
  run("git", ["config", "user.email", "dev@example.test"], dir);
  run("git", ["config", "user.name", "Dev"], dir);
}

export function gitInitBare(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  run("git", ["init", "--bare"], dir);
}

export function gitCommit(dir: string, file = "README.md"): void {
  fs.writeFileSync(path.join(dir, file), "ok\n");
  run("git", ["add", "."], dir);
  run("git", ["commit", "-m", "init"], dir);
}

export function addRemote(dir: string, name: string, url: string): void {
  run("git", ["remote", "add", name, url], dir);
}

export function writeFile(file: string, contents: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

export function chmod(target: string, mode: number): void {
  fs.chmodSync(target, mode);
}

function run(cmd: string, args: string[], cwd: string): void {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed: ${result.stderr}`);
  }
}

export function stubBin(dir: string, name: string): void {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, "#!/bin/sh\nexit 0\n");
  fs.chmodSync(file, 0o755);
}
