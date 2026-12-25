export const SOCKET_NAME = "rivet.sock";
export const PIPE_NAME = "\\\\.\\pipe\\rivet-control-plane";

export type RpcRequest =
  | { id: string; method: "inspect"; params: { path: string } }
  | {
      id: string;
      method: "create";
      params: {
        path: string;
        grants: string[];
        caps?: Array<{
          providerId: string;
          runCap?: string | number | null;
          dailyCap?: string | number | null;
        }>;
        guardrail?: Record<string, unknown> | null;
      };
    }
  | { id: string; method: "providers"; params: Record<string, never> }
  | { id: string; method: "currentProject"; params: Record<string, never> }
  | { id: string; method: "toggleGrant"; params: { id: string } }
  | { id: string; method: "sessionGrants"; params: Record<string, never> }
  | { id: string; method: "cancelSession"; params: Record<string, never> }
  | { id: string; method: "ping"; params: Record<string, never> };

export type RpcResponse = {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
};
