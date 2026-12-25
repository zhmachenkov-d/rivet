import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import type { DiscoveryResult } from "./discovery.js";
import { isBarePick } from "./discovery.js";
import {
  BARE_INSIDE_PROJECT,
  DUPLICATE_FOLDER,
  FOLDER_OVERLAP,
  NESTED_BARE_PARENT,
  NO_CAPS,
  NO_GUARDRAILS,
  type ProviderId,
} from "./messages.js";
import { isInside, lastSegment } from "./paths.js";

export type CapInput = {
  providerId: ProviderId;
  runCap: number | null;
  dailyCap: number | null;
  unit: string;
};

export type GuardrailRecord = Record<string, unknown> | null;

export type CreateStoreInput = {
  folderRealpath: string;
  discovery: DiscoveryResult;
  grants: ProviderId[];
  caps: CapInput[];
  guardrail: GuardrailRecord;
};

export type StoredProject = {
  id: string;
  folderRealpath: string;
  displayName: string;
  createdAt: string;
  repositories: Array<{ path: string; contour: string }>;
  holes: string[];
  grants: Array<{ providerId: string; granted: boolean }>;
  caps: Array<{
    providerId: string;
    runCap: number | null;
    dailyCap: number | null;
    unit: string;
  }>;
  guardrail: GuardrailRecord;
  capsSummary: string;
  guardrailsSummary: string;
};

export type OverlapDecision =
  | { kind: "ok" }
  | { kind: "duplicate"; error: string }
  | { kind: "overlap"; error: string }
  | { kind: "warn"; warning: string };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS project (
  id TEXT PRIMARY KEY,
  folder_realpath TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_current (
  project_id TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES project(id)
);
CREATE TABLE IF NOT EXISTS project_repository (
  project_id TEXT NOT NULL,
  repository_path TEXT NOT NULL,
  contour TEXT NOT NULL,
  PRIMARY KEY (project_id, repository_path),
  FOREIGN KEY (project_id) REFERENCES project(id)
);
CREATE TABLE IF NOT EXISTS project_hole (
  project_id TEXT NOT NULL,
  hole_name TEXT NOT NULL,
  PRIMARY KEY (project_id, hole_name),
  FOREIGN KEY (project_id) REFERENCES project(id)
);
CREATE TABLE IF NOT EXISTS project_grant (
  project_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  granted INTEGER NOT NULL,
  PRIMARY KEY (project_id, provider_id),
  FOREIGN KEY (project_id) REFERENCES project(id)
);
CREATE TABLE IF NOT EXISTS project_provider_cap (
  project_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  run_cap REAL,
  daily_cap REAL,
  unit TEXT NOT NULL,
  PRIMARY KEY (project_id, provider_id),
  FOREIGN KEY (project_id) REFERENCES project(id)
);
CREATE TABLE IF NOT EXISTS project_guardrail (
  project_id TEXT PRIMARY KEY,
  record TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES project(id)
);
`;

export class ProjectStore {
  readonly db: Database.Database;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  listProjects(): Array<{ id: string; folderRealpath: string; displayName: string }> {
    return this.db
      .prepare(
        "SELECT id, folder_realpath as folderRealpath, display_name as displayName FROM project ORDER BY created_at",
      )
      .all() as Array<{ id: string; folderRealpath: string; displayName: string }>;
  }

  currentProject(): StoredProject | null {
    const row = this.db
      .prepare("SELECT project_id as projectId FROM project_current LIMIT 1")
      .get() as { projectId: string } | undefined;
    if (!row) return null;
    return this.getProject(row.projectId);
  }

  getProject(id: string): StoredProject | null {
    const project = this.db
      .prepare(
        "SELECT id, folder_realpath as folderRealpath, display_name as displayName, created_at as createdAt FROM project WHERE id = ?",
      )
      .get(id) as
      | {
          id: string;
          folderRealpath: string;
          displayName: string;
          createdAt: string;
        }
      | undefined;
    if (!project) return null;
    const repositories = this.db
      .prepare(
        "SELECT repository_path as path, contour FROM project_repository WHERE project_id = ? ORDER BY repository_path",
      )
      .all(id) as Array<{ path: string; contour: string }>;
    const holes = (
      this.db
        .prepare("SELECT hole_name as holeName FROM project_hole WHERE project_id = ?")
        .all(id) as Array<{ holeName: string }>
    ).map((row) => row.holeName);
    const grants = this.db
      .prepare(
        "SELECT provider_id as providerId, granted FROM project_grant WHERE project_id = ?",
      )
      .all(id) as Array<{ providerId: string; granted: number }>;
    const caps = this.db
      .prepare(
        "SELECT provider_id as providerId, run_cap as runCap, daily_cap as dailyCap, unit FROM project_provider_cap WHERE project_id = ?",
      )
      .all(id) as Array<{
      providerId: string;
      runCap: number | null;
      dailyCap: number | null;
      unit: string;
    }>;
    const guardrailRow = this.db
      .prepare("SELECT record FROM project_guardrail WHERE project_id = ?")
      .get(id) as { record: string } | undefined;
    const guardrail = guardrailRow ? (JSON.parse(guardrailRow.record) as GuardrailRecord) : null;
    return {
      ...project,
      repositories,
      holes,
      grants: grants.map((row) => ({
        providerId: row.providerId,
        granted: Boolean(row.granted),
      })),
      caps,
      guardrail,
      capsSummary: caps.length === 0 ? NO_CAPS : caps
        .map((cap) => {
          const run = cap.runCap == null ? "unset" : String(cap.runCap);
          const daily = cap.dailyCap == null ? "unset" : String(cap.dailyCap);
          return `${cap.providerId} run ${run} daily ${daily} ${cap.unit}`;
        })
        .join("; "),
      guardrailsSummary: guardrail ? JSON.stringify(guardrail) : NO_GUARDRAILS,
    };
  }

  decideOverlap(folderRealpath: string, pickIsBare: boolean): OverlapDecision {
    const existing = this.listProjects();
    for (const project of existing) {
      if (project.folderRealpath === folderRealpath) {
        return { kind: "duplicate", error: DUPLICATE_FOLDER };
      }
    }

    const warnings: string[] = [];
    for (const project of existing) {
      const existingIsBare = isBarePickSafe(project.folderRealpath);
      const newContainsExisting = isInside(folderRealpath, project.folderRealpath);
      const existingContainsNew = isInside(project.folderRealpath, folderRealpath);

      if (pickIsBare && existingContainsNew) {
        warnings.push(BARE_INSIDE_PROJECT);
        continue;
      }
      if (!pickIsBare && existingIsBare && newContainsExisting) {
        warnings.push(NESTED_BARE_PARENT);
        continue;
      }
      if (newContainsExisting || existingContainsNew) {
        return { kind: "overlap", error: FOLDER_OVERLAP };
      }
    }
    if (warnings.includes(NESTED_BARE_PARENT)) {
      return { kind: "warn", warning: NESTED_BARE_PARENT };
    }
    if (warnings.includes(BARE_INSIDE_PROJECT)) {
      return { kind: "warn", warning: BARE_INSIDE_PROJECT };
    }
    return { kind: "ok" };
  }

  createProject(input: CreateStoreInput): StoredProject {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const displayName = lastSegment(input.folderRealpath);
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          "INSERT INTO project (id, folder_realpath, display_name, created_at) VALUES (?, ?, ?, ?)",
        )
        .run(id, input.folderRealpath, displayName, createdAt);
      const insertRepo = this.db.prepare(
        "INSERT INTO project_repository (project_id, repository_path, contour) VALUES (?, ?, ?)",
      );
      for (const repo of input.discovery.repositories) {
        insertRepo.run(id, repo.path, repo.contour);
      }
      const insertHole = this.db.prepare(
        "INSERT INTO project_hole (project_id, hole_name) VALUES (?, ?)",
      );
      for (const hole of input.discovery.holes) {
        insertHole.run(id, hole.path);
      }
      const insertGrant = this.db.prepare(
        "INSERT INTO project_grant (project_id, provider_id, granted) VALUES (?, ?, 1)",
      );
      for (const grant of input.grants) {
        insertGrant.run(id, grant);
      }
      const insertCap = this.db.prepare(
        "INSERT INTO project_provider_cap (project_id, provider_id, run_cap, daily_cap, unit) VALUES (?, ?, ?, ?, ?)",
      );
      for (const cap of input.caps) {
        if (cap.runCap == null && cap.dailyCap == null) continue;
        insertCap.run(id, cap.providerId, cap.runCap, cap.dailyCap, cap.unit);
      }
      if (input.guardrail && Object.keys(input.guardrail).length > 0) {
        this.db
          .prepare("INSERT INTO project_guardrail (project_id, record) VALUES (?, ?)")
          .run(id, JSON.stringify(input.guardrail));
      }
      this.db.prepare("DELETE FROM project_current").run();
      this.db.prepare("INSERT INTO project_current (project_id) VALUES (?)").run(id);
    });
    tx();
    const stored = this.getProject(id);
    if (!stored) throw new Error("Create transaction did not persist the Project.");
    return stored;
  }
}

function isBarePickSafe(folderRealpath: string): boolean {
  try {
    return isBarePick(folderRealpath);
  } catch {
    return false;
  }
}

export function storePath(userDataDir: string): string {
  return path.join(userDataDir, "rivet.sqlite");
}
