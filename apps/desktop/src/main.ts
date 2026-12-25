import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Tray,
} from "electron";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  attachAddress,
  CreateSession,
  createProject,
  inspectPick,
  listProviders,
  ProjectStore,
  storePath,
  type RpcRequest,
  type RpcResponse,
} from "@rivet/core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let store: ProjectStore | null = null;
const session = new CreateSession();
let inspectGeneration = 0;

function userDataDir(): string {
  return process.env.RIVET_USER_DATA || app.getPath("userData");
}

function getStore(): ProjectStore {
  if (!store) store = new ProjectStore(storePath(userDataDir()));
  return store;
}

function deps() {
  return { store: getStore() };
}

async function handleRpc(request: RpcRequest): Promise<RpcResponse> {
  try {
    if (request.method === "ping") {
      return { id: request.id, ok: true, result: { ok: true } };
    }
    if (request.method === "inspect") {
      inspectGeneration += 1;
      const token = inspectGeneration;
      const result = await inspectPick(request.params.path, deps(), {
        get current() {
          return inspectGeneration;
        },
        token,
      });
      if (token !== inspectGeneration) {
        return { id: request.id, ok: true, result };
      }
      session.lastInspect = result;
      return { id: request.id, ok: true, result };
    }
    if (request.method === "providers") {
      return { id: request.id, ok: true, result: listProviders() };
    }
    if (request.method === "toggleGrant") {
      const providers = listProviders();
      const result = session.toggleGrant(request.params.id, providers);
      return { id: request.id, ok: true, result };
    }
    if (request.method === "sessionGrants") {
      return { id: request.id, ok: true, result: [...session.grants] };
    }
    if (request.method === "cancelSession") {
      session.cancel();
      return { id: request.id, ok: true, result: { cancelled: true } };
    }
    if (request.method === "currentProject") {
      return { id: request.id, ok: true, result: getStore().currentProject() };
    }
    if (request.method === "create") {
      const grants =
        request.params.grants.length > 0
          ? request.params.grants
          : [...session.grants];
      const result = await createProject(
        {
          path: request.params.path,
          grants,
          caps: request.params.caps,
          guardrail: request.params.guardrail ?? null,
        },
        deps(),
      );
      if (result.ok) session.cancel();
      return {
        id: request.id,
        ok: result.ok,
        result,
        error: result.ok ? undefined : result.error,
      };
    }
    return { id: "unknown", ok: false, error: "Unknown method." };
  } catch (error) {
    return {
      id: (request as RpcRequest).id,
      ok: false,
      error: error instanceof Error ? error.message : "Create failed.",
    };
  }
}

function startSocket(): void {
  const address = attachAddress(userDataDir());
  if (process.platform !== "win32") {
    try {
      fs.unlinkSync(address);
    } catch {
      /* ignore */
    }
  }
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        void (async () => {
          try {
            const request = JSON.parse(line) as RpcRequest;
            const response = await handleRpc(request);
            socket.write(`${JSON.stringify(response)}\n`);
          } catch (error) {
            socket.write(
              `${JSON.stringify({
                id: "invalid",
                ok: false,
                error: error instanceof Error ? error.message : "Invalid request.",
              })}\n`,
            );
          }
        })();
      }
    });
  });
  server.listen(address, () => {
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(address, 0o600);
      } catch {
        /* ignore */
      }
    }
  });
}

function createWindow(): void {
  if (mainWindow) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    backgroundColor: "#F8FAFC",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const indexHtml = path.join(__dirname, "renderer", "index.html");
  void mainWindow.loadFile(indexHtml);
  mainWindow.on("close", (event) => {
    if (!(app as typeof app & { quitting?: boolean }).quitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function createTray(): void {
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip("Rivet");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Rivet", click: () => createWindow() },
      {
        label: "Quit",
        click: () => {
          (app as typeof app & { quitting?: boolean }).quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("click", () => createWindow());
}

app.setName("Rivet");

if (process.env.RIVET_USER_DATA) {
  app.setPath("userData", process.env.RIVET_USER_DATA);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => createWindow());
  app.whenReady().then(() => {
    fs.mkdirSync(userDataDir(), { recursive: true });
    getStore();
    startSocket();
    createTray();
    if (process.env.RIVET_HEADLESS !== "1") createWindow();

    ipcMain.handle("rivet:inspect", async (_event, pickedPath: string) => {
      const response = await handleRpc({
        id: "ui",
        method: "inspect",
        params: { path: pickedPath },
      });
      return response.result;
    });
    ipcMain.handle("rivet:providers", async () => listProviders());
    ipcMain.handle("rivet:toggleGrant", async (_event, id: string) => {
      return session.toggleGrant(id, listProviders());
    });
    ipcMain.handle("rivet:sessionGrants", async () => [...session.grants]);
    ipcMain.handle("rivet:cancelSession", async () => {
      session.cancel();
    });
    ipcMain.handle("rivet:currentProject", async () => getStore().currentProject());
    ipcMain.handle("rivet:browse", async () => {
      const picked = await dialog.showOpenDialog({
        properties: ["openDirectory"],
      });
      if (picked.canceled || picked.filePaths.length === 0) return null;
      return picked.filePaths[0];
    });
    ipcMain.handle("rivet:create", async (_event, payload: {
      path: string;
      grants: string[];
      caps?: Array<{
        providerId: string;
        runCap?: string | number | null;
        dailyCap?: string | number | null;
      }>;
      guardrail?: Record<string, unknown> | null;
    }) => {
      const response = await handleRpc({
        id: "ui",
        method: "create",
        params: payload,
      });
      return response.result;
    });
  });
}

app.on("window-all-closed", () => {
  /* keep the Electron process in the tray */
});

app.on("before-quit", () => {
  store?.close();
});
