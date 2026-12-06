// Bridge for the in-game overlay window: it only receives panels and reports its height.
// Sandboxed preloads must be CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poeOverlay", {
  onShow: (cb) => ipcRenderer.on("overlay:show", (_e, payload) => cb(payload)),
  onUpdate: (cb) => ipcRenderer.on("overlay:update", (_e, update) => cb(update)),
  resize: (height) => ipcRenderer.send("overlay:resize", Number(height)),
  onLayout: (cb) => ipcRenderer.on("overlay:layout", (_e, layout) => cb(layout)),
});
