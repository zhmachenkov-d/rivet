import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function repoRootFrom(moduleUrl: string): string {
  let dir = path.dirname(fileURLToPath(moduleUrl));
  for (let i = 0; i < 8; i += 1) {
    if (
      fs.existsSync(path.join(dir, "plugins", "claude-code")) &&
      fs.existsSync(path.join(dir, "plugins", "cursor"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(path.dirname(fileURLToPath(moduleUrl)), "../../..");
}

export function relativePosix(fromReal: string, targetReal: string): string {
  const rel = path.relative(fromReal, targetReal);
  if (!rel || rel === "") return ".";
  return rel.split(path.sep).join("/");
}

export function isInside(parentReal: string, childReal: string): boolean {
  const rel = path.relative(parentReal, childReal);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function lastSegment(realPath: string): string {
  const parts = realPath.split(path.sep).filter(Boolean);
  return parts[parts.length - 1] ?? realPath;
}

export type PathKind =
  | { kind: "ok"; realpath: string }
  | { kind: "missing" }
  | { kind: "unreadable" }
  | { kind: "permission" }
  | { kind: "not-directory" };

export function classifyPick(inputPath: string): PathKind {
  const resolved = path.resolve(inputPath);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(resolved);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "ENOENT") return { kind: "missing" };
    if (err.code === "EACCES" || err.code === "EPERM") return { kind: "permission" };
    return { kind: "unreadable" };
  }

  let realpath: string;
  try {
    realpath = fs.realpathSync(resolved);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EACCES" || err.code === "EPERM") return { kind: "permission" };
    if (err.code === "ENOENT") return { kind: "missing" };
    return { kind: "unreadable" };
  }

  try {
    stat = fs.statSync(realpath);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EACCES" || err.code === "EPERM") return { kind: "permission" };
    return { kind: "unreadable" };
  }

  if (!stat.isDirectory()) return { kind: "not-directory" };

  try {
    fs.readdirSync(realpath);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EACCES" || err.code === "EPERM") return { kind: "permission" };
    return { kind: "unreadable" };
  }

  return { kind: "ok", realpath };
}

export function canReadDir(dir: string): "ok" | "permission" | "unreadable" {
  try {
    fs.readdirSync(dir);
    return "ok";
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EACCES" || err.code === "EPERM") return "permission";
    return "unreadable";
  }
}

export function pathExists(target: string): boolean {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}
