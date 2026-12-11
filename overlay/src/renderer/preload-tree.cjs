// Bridge for the Passive tree window. Sandboxed preloads must be CommonJS. The main window has
// the same calls under poeSettings.tree (preload.cjs).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poeTree", {
  sources: () => ipcRenderer.invoke("tree:sources"),
  load: (source) => ipcRenderer.invoke("tree:load", String(source)),
  toggle: (id) => ipcRenderer.invoke("tree:toggle", Number(id)),
  reset: () => ipcRenderer.invoke("tree:reset"),
  hover: (id) => ipcRenderer.invoke("tree:hover", Number(id)),
  whatIf: (ids) => ipcRenderer.invoke("tree:what-if", Array.isArray(ids) ? ids.map(Number) : []),
  selectSet: (key) => ipcRenderer.invoke("tree:select-set", String(key)),
  openWindow: () => ipcRenderer.invoke("tree:open-window"),
  onChanged: (cb) => ipcRenderer.on("tree:changed", (_e, spec) => cb(spec)),
});
