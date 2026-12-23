// Bridge for the Guide gap window (docs/spec-guide-gap.md). Sandboxed preloads must be CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poeGap", {
  gemCards: () => ipcRenderer.invoke("gems:cards"),
  status: () => ipcRenderer.invoke("gap:status"),
  run: (force) => ipcRenderer.invoke("gap:run", force === true),
  editSlot: (slot) => ipcRenderer.invoke("gap:edit-slot", String(slot)),
  league: (league) => ipcRenderer.invoke("gap:league", typeof league === "string" ? league : undefined),
  tradeStatus: (status) => ipcRenderer.invoke("gap:trade-status", typeof status === "string" ? status : undefined),
  trade: (id) => ipcRenderer.invoke("gap:trade", String(id)),
  hunt: (id, on) => ipcRenderer.invoke("gap:hunt", String(id), on !== false),
  skip: (id, skipped) => ipcRenderer.invoke("gap:skip", String(id), skipped !== false),
  onChanged: (cb) => ipcRenderer.on("gap:changed", (_e, status) => cb(status)),
});
