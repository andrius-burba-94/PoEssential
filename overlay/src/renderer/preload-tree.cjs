// Bridge for the Passive tree window. Sandboxed preloads must be CommonJS. The main window has
// the same calls under poeSettings.tree (preload.cjs).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poeTree", {
  sources: () => ipcRenderer.invoke("tree:sources"),
  load: (source) => ipcRenderer.invoke("tree:load", String(source)),
  toggle: (id, set) => ipcRenderer.invoke("tree:toggle", Number(id), Number(set) || 0),
  weaponSet: (set) => ipcRenderer.invoke("tree:weapon-set", Number(set) || 0),
  reset: () => ipcRenderer.invoke("tree:reset"),
  hover: (id, set) => ipcRenderer.invoke("tree:hover", Number(id), Number(set) || 0),
  whatIf: (ids, sets) => ipcRenderer.invoke("tree:what-if", Array.isArray(ids) ? ids.map(Number) : [], sets && typeof sets === "object" ? sets : undefined),
  selectSet: (key) => ipcRenderer.invoke("tree:select-set", String(key)),
  openWindow: () => ipcRenderer.invoke("tree:open-window"),
  onChanged: (cb) => ipcRenderer.on("tree:changed", (_e, spec) => cb(spec)),
});
