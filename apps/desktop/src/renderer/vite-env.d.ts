/// <reference types="vite/client" />

type RivetApi = {
  inspect: (pickedPath: string) => Promise<import("@rivet/core").InspectResult>;
  providers: () => Promise<import("@rivet/core").ProviderCard[]>;
  toggleGrant: (id: string) => Promise<{ grants: string[]; error: string | null }>;
  sessionGrants: () => Promise<string[]>;
  create: (payload: {
    path: string;
    grants: string[];
    caps?: Array<{
      providerId: string;
      runCap?: string | null;
      dailyCap?: string | null;
    }>;
    guardrail?: Record<string, unknown> | null;
  }) => Promise<import("@rivet/core").CreateOutcome>;
  cancelSession: () => Promise<void>;
  currentProject: () => Promise<import("@rivet/core").StoredProject | null>;
  browse: () => Promise<string | null>;
};

interface Window {
  rivet: RivetApi;
}
