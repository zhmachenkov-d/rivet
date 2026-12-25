export const NO_REPOSITORY = "This folder has no git repository.";
export const PATH_UNREADABLE = "This path cannot be read.";
export const PERMISSION_DENIED = "Rivet cannot read this folder.";
export const NOT_A_FOLDER = "This path is not a folder.";
export const DUPLICATE_FOLDER = "This folder is already a Project.";
export const FOLDER_OVERLAP = "This folder overlaps an existing Project.";
export const BARE_INSIDE_PROJECT =
  "This bare repository is already inside another Project.";
export const NESTED_BARE_PARENT =
  "A bare repository in this folder is already a Project.";
export const NO_PROVIDER = "No provider is granted.";
export const WAIT_DISCOVERY = "Wait for graph discovery.";
export const NO_CAPS = "No caps set";
export const NO_GUARDRAILS = "No guardrails set";
export const NEW_PROJECT = "New project";
export const CREATE_PROJECT = "Create project";

export const KNOWN_PROVIDERS = ["claude-code", "cursor"] as const;
export type ProviderId = (typeof KNOWN_PROVIDERS)[number];

export function holeMissing(relPath: string): string {
  return `Graph hole: ${relPath} is missing.`;
}

export function holeCannotRead(relPath: string): string {
  return `Graph hole: ${relPath} cannot be read.`;
}

export function holeCheckoutEmpty(relPath: string): string {
  return `Graph hole: ${relPath} checkout is empty.`;
}

export function holeNotOpened(relPath: string): string {
  return `Graph hole: ${relPath} was not opened.`;
}

export function autoMergeWarning(relPath: string): string {
  return `GitHub auto-merge is on in ${relPath}. Rivet will not change that setting.`;
}

export function missingCli(providerName: string): string {
  return `${providerName} CLI is not installed.`;
}

export function unknownProvider(id: string): string {
  return `Error: unknown provider ${id}.`;
}

export function nonNumericCap(field: string): string {
  return `${field} must be a number.`;
}

export function cliError(sentence: string): string {
  return sentence.startsWith("Error:") ? sentence : `Error: ${sentence}`;
}

export function cliWarning(sentence: string): string {
  return `Warning: ${sentence}`;
}

export function projectCreated(displayName: string): string {
  return `Project ${displayName} created`;
}
