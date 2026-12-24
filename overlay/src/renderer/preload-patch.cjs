// Bridge for the Patch impact window (docs/spec-patch-impact.md). Sandboxed preloads must be CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poePatch", {
  gemCards: () => ipcRenderer.invoke("gems:cards"),
  status: () => ipcRenderer.invoke("patch:status"),
  run: (source, force) => ipcRenderer.invoke("patch:run", String(source), force === true),
  openNotes: () => ipcRenderer.invoke("patch:notes"),
  onChanged: (cb) => ipcRenderer.on("patch:changed", (_e, status) => cb(status)),
});
