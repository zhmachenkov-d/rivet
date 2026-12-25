import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export function git(
  cwd: string,
  args: string[],
): { ok: boolean; stdout: string; stderr: string; code: number | null } {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    code: result.status,
  };
}

export function isBareGitDir(dir: string): boolean {
  if (!fs.existsSync(path.join(dir, "HEAD"))) return false;
  if (!fs.existsSync(path.join(dir, "objects"))) return false;
  if (fs.existsSync(path.join(dir, ".git"))) return false;
  const probe = git(dir, ["rev-parse", "--is-bare-repository"]);
  return probe.ok && probe.stdout.trim() === "true";
}

export function isWorkTree(dir: string): boolean {
  const gitPath = path.join(dir, ".git");
  if (!fs.existsSync(gitPath)) return false;
  const probe = git(dir, ["rev-parse", "--is-inside-work-tree"]);
  return probe.ok && probe.stdout.trim() === "true";
}

export function gitDirOf(workTree: string): string | null {
  const probe = git(workTree, ["rev-parse", "--git-dir"]);
  if (!probe.ok) return null;
  const raw = probe.stdout.trim();
  return path.isAbsolute(raw) ? raw : path.resolve(workTree, raw);
}

export type Remote = { name: string; url: string };

export function listRemotes(repoPath: string): Remote[] {
  const probe = git(repoPath, ["remote", "-v"]);
  if (!probe.ok) return [];
  const remotes = new Map<string, string>();
  for (const line of probe.stdout.split("\n")) {
    const match = line.match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)$/);
    if (!match) continue;
    if (match[3] === "fetch" || !remotes.has(match[1])) {
      remotes.set(match[1], match[2]);
    }
  }
  return [...remotes.entries()].map(([name, url]) => ({ name, url }));
}

export function parseGitHubRepo(
  url: string,
): { owner: string; repo: string } | null {
  const trimmed = url.trim().replace(/\.git$/, "");
  const https = trimmed.match(
    /^(?:https?:\/\/)?(?:[^@]+@)?github\.com[:/]([^/]+)\/([^/]+)$/i,
  );
  if (https) return { owner: https[1], repo: https[2] };
  const ssh = trimmed.match(/^git@github\.com:([^/]+)\/([^/]+)$/i);
  if (ssh) return { owner: ssh[1], repo: ssh[2] };
  return null;
}

export function isGitHubUrl(url: string): boolean {
  return parseGitHubRepo(url) !== null;
}

export function listGitlinks(workTree: string): string[] {
  const probe = git(workTree, ["ls-files", "-s"]);
  if (!probe.ok) return [];
  const links: string[] = [];
  for (const line of probe.stdout.split("\n")) {
    const match = line.match(/^160000\s+\S+\s+\d+\t(.+)$/);
    if (match) links.push(match[1].replace(/\\/g, "/"));
  }
  return links;
}

export function parseGitmodules(workTree: string): string[] {
  const file = path.join(workTree, ".gitmodules");
  if (!fs.existsSync(file)) return [];
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const paths: string[] = [];
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*path\s*=\s*(.+)\s*$/);
    if (match) paths.push(match[1].trim().replace(/\\/g, "/"));
  }
  return paths;
}
