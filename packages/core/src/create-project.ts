import {
  discoverGraph,
  isBarePick,
  type DiscoveryResult,
} from "./discovery.js";
import { readAutoMerge, type AutoMergeDeps, type AutoMergeReport } from "./github-automerge.js";
import {
  KNOWN_PROVIDERS,
  NO_CAPS,
  NO_GUARDRAILS,
  NO_PROVIDER,
  NO_REPOSITORY,
  nonNumericCap,
  unknownProvider,
  type ProviderId,
} from "./messages.js";
import { classifyPick } from "./paths.js";
import {
  listProviders,
  type ProviderCard,
  type ProviderProbe,
} from "./providers.js";
import type { CapInput, GuardrailRecord, ProjectStore, StoredProject } from "./store.js";

export type CapFields = {
  providerId: string;
  runCap?: string | number | null;
  dailyCap?: string | number | null;
};

export type CreateRequest = {
  path: string;
  grants?: string[];
  caps?: CapFields[];
  guardrail?: GuardrailRecord;
};

export type InspectResult = {
  ok: boolean;
  stayOnStep1: boolean;
  error: string | null;
  continueReason: string | null;
  discovery: DiscoveryResult | null;
  warnings: string[];
  providers: ProviderCard[];
};

export type CreateSuccess = {
  ok: true;
  project: StoredProject;
  discovery: DiscoveryResult;
  warnings: string[];
  grants: ProviderId[];
  capsSummary: string;
  guardrailsSummary: string;
};

export type CreateFailure = {
  ok: false;
  error: string;
  stayOnStep1: boolean;
  discovery: DiscoveryResult | null;
  warnings: string[];
};

export type CreateOutcome = CreateSuccess | CreateFailure;

export type CreateDeps = {
  store: ProjectStore;
  providerProbe?: ProviderProbe;
  autoMerge?: AutoMergeDeps;
  discover?: typeof discoverGraph;
};

export class CreateSession {
  grants = new Set<ProviderId>();
  inspectGeneration = 0;
  lastInspect: InspectResult | null = null;

  toggleGrant(id: string, providers: ProviderCard[]): { grants: ProviderId[]; error: string | null } {
    const card = providers.find((item) => item.id === id);
    if (!card || !card.usable) {
      return {
        grants: [...this.grants],
        error: card?.missingCliText ?? unknownProvider(id),
      };
    }
    const providerId = card.id;
    if (this.grants.has(providerId)) this.grants.delete(providerId);
    else this.grants.add(providerId);
    return { grants: [...this.grants], error: null };
  }

  cancel(): void {
    this.grants.clear();
    this.lastInspect = null;
    this.inspectGeneration += 1;
  }
}

export async function inspectPick(
  pickedPath: string,
  deps: CreateDeps,
  generation?: { current: number; token: number },
): Promise<InspectResult> {
  const providers = listProviders(deps.providerProbe);
  if (!pickedPath.trim()) {
    return emptyInspect(providers);
  }
  const discover = deps.discover ?? discoverGraph;
  const outcome = discover(pickedPath);
  if (generation && generation.current !== generation.token) {
    return emptyInspect(providers);
  }
  const stale = () => Boolean(generation && generation.current !== generation.token);
  if (!outcome.ok) {
    return {
      ok: false,
      stayOnStep1: true,
      error: outcome.error,
      continueReason: outcome.error,
      discovery: null,
      warnings: [],
      providers,
    };
  }
  const discovery = outcome.result;
  const auto = await readAutoMerge(discovery.repositories, deps.autoMerge);
  if (stale()) return emptyInspect(providers);
  const autoWarnings = auto.warnings.map((warning) => warning.text);
  if (discovery.holes.length > 0) {
    const hole = discovery.holes[0].text;
    return {
      ok: false,
      stayOnStep1: false,
      error: hole,
      continueReason: hole,
      discovery,
      warnings: autoWarnings,
      providers,
    };
  }
  if (discovery.repositories.length === 0) {
    return {
      ok: false,
      stayOnStep1: true,
      error: NO_REPOSITORY,
      continueReason: NO_REPOSITORY,
      discovery,
      warnings: autoWarnings,
      providers,
    };
  }
  const pickIsBare = isBarePick(discovery.pickRealpath);
  const overlap = deps.store.decideOverlap(discovery.pickRealpath, pickIsBare);
  if (overlap.kind === "duplicate" || overlap.kind === "overlap") {
    return {
      ok: false,
      stayOnStep1: true,
      error: overlap.error,
      continueReason: overlap.error,
      discovery,
      warnings: [],
      providers,
    };
  }
  const warnings: string[] = [];
  if (overlap.kind === "warn") warnings.push(overlap.warning);
  for (const warning of autoWarnings) warnings.push(warning);
  return {
    ok: true,
    stayOnStep1: false,
    error: null,
    continueReason: null,
    discovery,
    warnings,
    providers,
  };
}

export async function createProject(
  request: CreateRequest,
  deps: CreateDeps,
): Promise<CreateOutcome> {
  const inspect = await inspectPick(request.path, deps);
  if (!inspect.ok || !inspect.discovery) {
    return {
      ok: false,
      error: inspect.error ?? NO_REPOSITORY,
      stayOnStep1: inspect.stayOnStep1,
      discovery: inspect.discovery,
      warnings: inspect.warnings,
    };
  }

  const grantCheck = normalizeGrants(request.grants ?? []);
  if (!grantCheck.ok) {
    return fail(grantCheck.error, inspect);
  }
  if (grantCheck.grants.length === 0) {
    return fail(NO_PROVIDER, inspect);
  }

  const providers = listProviders(deps.providerProbe);
  for (const grant of grantCheck.grants) {
    const card = providers.find((item) => item.id === grant);
    if (!card?.cliPresent) {
      return fail(card?.missingCliText ?? `${grant} CLI is not installed.`, inspect);
    }
  }

  const caps = parseCaps(request.caps ?? [], providers, grantCheck.grants);
  if (!caps.ok) return fail(caps.error, inspect);

  const project = deps.store.createProject({
    folderRealpath: inspect.discovery.pickRealpath,
    discovery: inspect.discovery,
    grants: grantCheck.grants,
    caps: caps.caps,
    guardrail: request.guardrail ?? null,
  });

  return {
    ok: true,
    project,
    discovery: inspect.discovery,
    warnings: inspect.warnings,
    grants: grantCheck.grants,
    capsSummary: project.capsSummary,
    guardrailsSummary: project.guardrailsSummary,
  };
}

export function normalizeGrants(
  raw: string[],
): { ok: true; grants: ProviderId[] } | { ok: false; error: string } {
  const grants: ProviderId[] = [];
  for (const id of raw) {
    if (!(KNOWN_PROVIDERS as readonly string[]).includes(id)) {
      return { ok: false, error: unknownProvider(id) };
    }
    const providerId = id as ProviderId;
    if (!grants.includes(providerId)) grants.push(providerId);
  }
  return { ok: true, grants };
}

function parseCaps(
  fields: CapFields[],
  providers: ProviderCard[],
  grants: ProviderId[],
): { ok: true; caps: CapInput[] } | { ok: false; error: string } {
  const caps: CapInput[] = [];
  for (const grant of grants) {
    const field = fields.find((item) => item.providerId === grant);
    const card = providers.find((item) => item.id === grant);
    const run = parseCapValue(field?.runCap, runCapFieldName(card));
    if (!run.ok) return run;
    const daily = parseCapValue(field?.dailyCap, dailyCapFieldName(card));
    if (!daily.ok) return daily;
    caps.push({
      providerId: grant,
      runCap: run.value,
      dailyCap: daily.value,
      unit: card?.unit ?? "tokens",
    });
  }
  return { ok: true, caps };
}

function parseCapValue(
  value: string | number | null | undefined,
  field: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value == null) return { ok: true, value: null };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { ok: false, error: nonNumericCap(field) };
    return { ok: true, value };
  }
  const trimmed = value.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (!/^[0-9]+(\.[0-9]+)?$/.test(trimmed)) {
    return { ok: false, error: nonNumericCap(field) };
  }
  return { ok: true, value: Number(trimmed) };
}

function runCapFieldName(card: ProviderCard | undefined): string {
  if (card?.unit === "dollars") return "Run cap (USD est.)";
  return "Run cap (Tokens)";
}

function dailyCapFieldName(card: ProviderCard | undefined): string {
  if (card?.unit === "dollars") return "Daily cap (USD est.)";
  return "Daily cap (Tokens)";
}

function fail(error: string, inspect: InspectResult): CreateFailure {
  return {
    ok: false,
    error,
    stayOnStep1: inspect.stayOnStep1,
    discovery: inspect.discovery,
    warnings: inspect.warnings,
  };
}

function emptyInspect(providers: ProviderCard[]): InspectResult {
  return {
    ok: false,
    stayOnStep1: true,
    error: null,
    continueReason: null,
    discovery: null,
    warnings: [],
    providers,
  };
}

export function discoveredLine(discovery: DiscoveryResult): string {
  const contours = discovery.repositories.length;
  const holes = discovery.holes.length;
  const contourWord = contours === 1 ? "contours" : "contours";
  return `Discovered ${contours} ${contourWord} · ${holes} holes`;
}

export { classifyPick, NO_CAPS, NO_GUARDRAILS };
export type { AutoMergeReport };
