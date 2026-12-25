import fs from "node:fs";
import path from "node:path";
import {
  gitDirOf,
  isBareGitDir,
  isWorkTree,
  listGitlinks,
  parseGitmodules,
} from "./git.js";
import {
  holeCannotRead,
  holeCheckoutEmpty,
  holeMissing,
  holeNotOpened,
} from "./messages.js";
import { canReadDir, classifyPick, relativePosix } from "./paths.js";

export type RepositoryKind = "worktree" | "bare" | "subrepo";

export type DiscoveredRepository = {
  path: string;
  contour: string;
  kind: RepositoryKind;
  absPath: string;
};

export type DiscoveryHole = {
  path: string;
  text: string;
};

export type DiscoveryResult = {
  pickRealpath: string;
  repositories: DiscoveredRepository[];
  holes: DiscoveryHole[];
};

export type DiscoveryFailure = {
  ok: false;
  error: string;
  stayOnStep1: true;
};

export type DiscoverySuccess = {
  ok: true;
  result: DiscoveryResult;
};

export type DiscoveryOutcome = DiscoveryFailure | DiscoverySuccess;

const SKIP_DIR_NAMES = new Set([".git", "node_modules"]);

export function discoverGraph(pickedPath: string): DiscoveryOutcome {
  const pick = classifyPick(pickedPath);
  if (pick.kind === "missing" || pick.kind === "unreadable") {
    return { ok: false, error: "This path cannot be read.", stayOnStep1: true };
  }
  if (pick.kind === "permission") {
    return {
      ok: false,
      error: "Rivet cannot read this folder.",
      stayOnStep1: true,
    };
  }
  if (pick.kind === "not-directory") {
    return {
      ok: false,
      error: "This path is not a folder.",
      stayOnStep1: true,
    };
  }

  const pickRealpath = pick.realpath;
  const repositories = new Map<string, DiscoveredRepository>();
  const holes = new Map<string, DiscoveryHole>();
  const openedBares = new Set<string>();

  const visited = new Set<string>();
  if (isBareGitDir(pickRealpath)) {
    const opened = tryOpenBare(pickRealpath);
    if (!opened.ok) {
      addHole(holes, ".", opened.reason === "unread" ? holeCannotRead(".") : holeNotOpened("."));
    } else {
      openedBares.add(pickRealpath);
      addRepo(repositories, {
        path: ".",
        contour: "Bare-repo contour",
        kind: "bare",
        absPath: pickRealpath,
      });
    }
  } else {
    walk(pickRealpath, pickRealpath, repositories, holes, openedBares, visited);
    inspectDeclaredTree(pickRealpath, pickRealpath, repositories, holes);
  }

  inspectUnopenedBares(pickRealpath, pickRealpath, openedBares, holes, new Set());

  return {
    ok: true,
    result: {
      pickRealpath,
      repositories: [...repositories.values()].sort((a, b) =>
        a.path.localeCompare(b.path),
      ),
      holes: [...holes.values()].sort((a, b) => a.path.localeCompare(b.path)),
    },
  };
}

function walk(
  pickRealpath: string,
  dir: string,
  repositories: Map<string, DiscoveredRepository>,
  holes: Map<string, DiscoveryHole>,
  openedBares: Set<string>,
  visited: Set<string>,
): void {
  if (visited.has(dir)) return;
  visited.add(dir);
  const readable = canReadDir(dir);
  if (readable !== "ok") {
    if (dir !== pickRealpath) {
      const rel = relativePosix(pickRealpath, dir);
      addHole(holes, rel, holeCannotRead(rel));
    }
    return;
  }

  const rel = relativePosix(pickRealpath, dir);

  if (dir !== pickRealpath && isBareGitDir(dir)) {
    const opened = tryOpenBare(dir);
    if (!opened.ok) {
      addHole(
        holes,
        rel,
        opened.reason === "unread" ? holeCannotRead(rel) : holeNotOpened(rel),
      );
    } else {
      openedBares.add(dir);
      addRepo(repositories, {
        path: rel,
        contour: "Bare-repo contour",
        kind: "bare",
        absPath: dir,
      });
    }
    return;
  }

  const gitrepo = path.join(dir, ".gitrepo");
  if (fs.existsSync(gitrepo)) {
    if (isEmptyCheckout(dir)) {
      addHole(holes, rel, holeCheckoutEmpty(rel));
    } else if (isWorkTree(dir) || hasGitMarker(dir)) {
      addRepo(repositories, {
        path: rel,
        contour: rel === "." ? "Root git repository" : "Subrepo",
        kind: "subrepo",
        absPath: dir,
      });
    } else {
      addHole(holes, rel, holeCheckoutEmpty(rel));
    }
  } else if (isWorkTree(dir)) {
    addRepo(repositories, {
      path: rel,
      contour: rel === "." ? "Root git repository" : "Nested repository",
      kind: "worktree",
      absPath: dir,
    });
    inspectDeclared(pickRealpath, dir, repositories, holes);
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    if (dir !== pickRealpath) {
      addHole(holes, rel, holeCannotRead(rel));
    }
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (SKIP_DIR_NAMES.has(entry.name)) continue;
    const child = path.join(dir, entry.name);
    let childReal = child;
    try {
      const st = fs.lstatSync(child);
      if (st.isSymbolicLink()) {
        try {
          childReal = fs.realpathSync(child);
        } catch {
          continue;
        }
        if (!fs.statSync(childReal).isDirectory()) continue;
      }
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "EACCES" || err.code === "EPERM") {
        const childRel = relativePosix(pickRealpath, child);
        addHole(holes, childRel, holeCannotRead(childRel));
      }
      continue;
    }
    if (nestedAccessDenied(childReal)) {
      const childRel = relativePosix(pickRealpath, childReal);
      addHole(holes, childRel, holeCannotRead(childRel));
      continue;
    }
    walk(pickRealpath, childReal, repositories, holes, openedBares, visited);
  }
}

function nestedAccessDenied(dir: string): boolean {
  try {
    fs.readdirSync(dir);
    return false;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    return err.code === "EACCES" || err.code === "EPERM" || err.code === "EIO";
  }
}

function inspectDeclaredTree(
  pickRealpath: string,
  dir: string,
  repositories: Map<string, DiscoveredRepository>,
  holes: Map<string, DiscoveryHole>,
): void {
  if (canReadDir(dir) !== "ok") return;
  if (isWorkTree(dir)) inspectDeclared(pickRealpath, dir, repositories, holes);
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (SKIP_DIR_NAMES.has(entry.name)) continue;
    inspectDeclaredTree(
      pickRealpath,
      path.join(dir, entry.name),
      repositories,
      holes,
    );
  }
}

function inspectDeclared(
  pickRealpath: string,
  workTree: string,
  repositories: Map<string, DiscoveredRepository>,
  holes: Map<string, DiscoveryHole>,
): void {
  const declared = new Set([
    ...parseGitmodules(workTree),
    ...listGitlinks(workTree),
    ...listSubrepoRecords(workTree),
  ]);
  for (const declaredPath of declared) {
    const abs = path.resolve(workTree, declaredPath);
    const rel = relativePosix(pickRealpath, abs);
    let exists = false;
    try {
      fs.lstatSync(abs);
      exists = true;
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "EACCES" || err.code === "EPERM") {
        addHole(holes, rel, holeCannotRead(rel));
        continue;
      }
      addHole(holes, rel, holeMissing(rel));
      continue;
    }
    if (!exists) {
      addHole(holes, rel, holeMissing(rel));
      continue;
    }
    const readable = canReadDir(abs);
    if (readable !== "ok") {
      addHole(holes, rel, holeCannotRead(rel));
      continue;
    }
    if (fs.existsSync(path.join(abs, ".gitrepo")) && isEmptyCheckout(abs)) {
      addHole(holes, rel, holeCheckoutEmpty(rel));
      continue;
    }
    if (!looksLikeRepository(abs) && !isBareGitDir(abs)) {
      addHole(holes, rel, holeMissing(rel));
    }
    void repositories;
  }
}

function inspectUnopenedBares(
  pickRealpath: string,
  dir: string,
  openedBares: Set<string>,
  holes: Map<string, DiscoveryHole>,
  visited: Set<string>,
): void {
  if (visited.has(dir)) return;
  visited.add(dir);
  const readable = canReadDir(dir);
  if (readable !== "ok") return;
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (SKIP_DIR_NAMES.has(entry.name)) continue;
    const child = path.join(dir, entry.name);
    let childReal = child;
    try {
      childReal = fs.realpathSync(child);
    } catch {
      continue;
    }
    if (isBareCandidate(childReal) && !openedBares.has(childReal) && childReal !== pickRealpath) {
      if (!isBareGitDir(childReal)) {
        const rel = relativePosix(pickRealpath, childReal);
        const opened = tryOpenBare(childReal);
        if (!opened.ok) {
          addHole(
            holes,
            rel,
            opened.reason === "unread" ? holeCannotRead(rel) : holeNotOpened(rel),
          );
        }
      }
    }
    if (!isBareGitDir(childReal)) {
      inspectUnopenedBares(pickRealpath, childReal, openedBares, holes, visited);
    }
  }
}

function listSubrepoRecords(workTree: string): string[] {
  const found: string[] = [];
  const stack = [workTree];
  while (stack.length) {
    const dir = stack.pop()!;
    if (canReadDir(dir) !== "ok") continue;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const child = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (fs.existsSync(path.join(child, ".gitrepo"))) {
          found.push(relativePosix(workTree, child));
        }
        stack.push(child);
      }
    }
  }
  return found;
}

function tryOpenBare(
  dir: string,
): { ok: true } | { ok: false; reason: "unread" | "unopened" } {
  const readable = canReadDir(dir);
  if (readable !== "ok") return { ok: false, reason: "unread" };
  try {
    fs.readFileSync(path.join(dir, "HEAD"), "utf8");
    fs.readdirSync(path.join(dir, "objects"));
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EACCES" || err.code === "EPERM") {
      return { ok: false, reason: "unread" };
    }
    return { ok: false, reason: "unopened" };
  }
  if (!isBareGitDir(dir)) return { ok: false, reason: "unopened" };
  return { ok: true };
}

function isBareCandidate(dir: string): boolean {
  const name = path.basename(dir);
  if (name.endsWith(".git")) return true;
  return fs.existsSync(path.join(dir, "HEAD")) && fs.existsSync(path.join(dir, "objects"));
}

function looksLikeRepository(dir: string): boolean {
  return (
    isWorkTree(dir) ||
    isBareGitDir(dir) ||
    fs.existsSync(path.join(dir, ".git")) ||
    fs.existsSync(path.join(dir, ".gitrepo"))
  );
}

function hasGitMarker(dir: string): boolean {
  return fs.existsSync(path.join(dir, ".git"));
}

function isEmptyCheckout(dir: string): boolean {
  try {
    const entries = fs.readdirSync(dir).filter((name) => name !== ".gitrepo");
    return entries.length === 0;
  } catch {
    return false;
  }
}

function addRepo(
  repositories: Map<string, DiscoveredRepository>,
  repo: DiscoveredRepository,
): void {
  if (!repositories.has(repo.path)) repositories.set(repo.path, repo);
}

function addHole(
  holes: Map<string, DiscoveryHole>,
  relPath: string,
  text: string,
): void {
  if (!holes.has(relPath)) holes.set(relPath, { path: relPath, text });
}

export function isBarePick(realpath: string): boolean {
  return isBareGitDir(realpath);
}

export { gitDirOf };
