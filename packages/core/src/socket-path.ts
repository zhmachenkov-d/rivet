import path from "node:path";
import { PIPE_NAME, SOCKET_NAME } from "./protocol.js";

export function attachAddress(userDataDir: string): string {
  if (process.platform === "win32") return PIPE_NAME;
  return path.join(userDataDir, SOCKET_NAME);
}
