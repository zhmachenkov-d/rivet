import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("rivet", {
  inspect: (pickedPath: string) => ipcRenderer.invoke("rivet:inspect", pickedPath),
  providers: () => ipcRenderer.invoke("rivet:providers"),
  toggleGrant: (id: string) => ipcRenderer.invoke("rivet:toggleGrant", id),
  sessionGrants: () => ipcRenderer.invoke("rivet:sessionGrants"),
  create: (payload: unknown) => ipcRenderer.invoke("rivet:create", payload),
  cancelSession: () => ipcRenderer.invoke("rivet:cancelSession"),
  currentProject: () => ipcRenderer.invoke("rivet:currentProject"),
  browse: () => ipcRenderer.invoke("rivet:browse"),
});
