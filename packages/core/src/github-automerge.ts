import { spawnSync } from "node:child_process";
import { autoMergeWarning } from "./messages.js";
import {
  isGitHubUrl,
  listRemotes,
  parseGitHubRepo,
  type Remote,
} from "./git.js";
import type { DiscoveredRepository } from "./discovery.js";

export type GitHubRead =
  | { status: "skip" }
  | { status: "unread" }
  | { status: "read"; culprit: boolean };

export type AutoMergeCulprit = {
  path: string;
  text: string;
};

export type AutoMergeReport = {
  warnings: AutoMergeCulprit[];
};

export type GitHubClient = {
  getRepo(owner: string, repo: string): Promise<{ allow_auto_merge?: boolean } | "unread">;
  listOpenPulls(
    owner: string,
    repo: string,
  ): Promise<Array<{ auto_merge?: unknown }> | "unread">;
};

export type AutoMergeDeps = {
  client?: GitHubClient;
  remotesOf?: (repoAbsPath: string) => Remote[];
};

export function selectGitHubRemote(remotes: Remote[]): Remote | "none" | "unread" {
  const github = remotes.filter((remote) => isGitHubUrl(remote.url));
  const origin = remotes.find((remote) => remote.name === "origin");
  if (origin && isGitHubUrl(origin.url)) return origin;
  if (github.length === 1) return github[0];
  if (github.length > 1) return "unread";
  return "none";
}

export async function readAutoMerge(
  repositories: DiscoveredRepository[],
  deps: AutoMergeDeps = {},
): Promise<AutoMergeReport> {
  const client = deps.client ?? defaultGitHubClient();
  const remotesOf = deps.remotesOf ?? listRemotes;
  const warnings: AutoMergeCulprit[] = [];

  for (const repository of repositories) {
    const remotes = remotesOf(repository.absPath);
    const selected = selectGitHubRemote(remotes);
    if (selected === "none") continue;
    if (selected === "unread") continue;
    const parsed = parseGitHubRepo(selected.url);
    if (!parsed) continue;
    const read = await readOne(client, parsed.owner, parsed.repo);
    if (read.status === "read" && read.culprit) {
      warnings.push({
        path: repository.path,
        text: autoMergeWarning(repository.path),
      });
    }
  }

  return { warnings };
}

async function readOne(
  client: GitHubClient,
  owner: string,
  repo: string,
): Promise<GitHubRead> {
  const info = await client.getRepo(owner, repo);
  if (info === "unread") return { status: "unread" };
  let culprit = Boolean(info.allow_auto_merge);
  const pulls = await client.listOpenPulls(owner, repo);
  if (pulls === "unread") {
    return culprit ? { status: "read", culprit: true } : { status: "unread" };
  }
  if (pulls.some((pull) => pull.auto_merge)) culprit = true;
  return { status: "read", culprit };
}

export function defaultGitHubClient(): GitHubClient {
  return {
    async getRepo(owner, repo) {
      return githubJson(`/repos/${owner}/${repo}`);
    },
    async listOpenPulls(owner, repo) {
      const data = await githubJson(
        `/repos/${owner}/${repo}/pulls?state=open&per_page=100`,
      );
      if (data === "unread") return "unread";
      return Array.isArray(data) ? data : "unread";
    },
  };
}

async function githubJson(pathname: string): Promise<any | "unread"> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "rivet-control-plane",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const token = ghToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const response = await fetch(`https://api.github.com${pathname}`, {
      headers,
      method: "GET",
    });
    if (!response.ok) return "unread";
    return await response.json();
  } catch {
    return "unread";
  }
}

function ghToken(): string | null {
  const result = spawnSync("gh", ["auth", "token"], { encoding: "utf8" });
  if (result.status !== 0) return null;
  const token = (result.stdout ?? "").trim();
  return token || null;
}
