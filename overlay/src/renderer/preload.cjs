// Bridge between the windows and the main process. Sandboxed preloads must be CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poeOverlay", {
  onShow: (cb) => ipcRenderer.on("overlay:show", (_e, payload) => cb(payload)),
  onUpdate: (cb) => ipcRenderer.on("overlay:update", (_e, update) => cb(update)),
  resize: (height) => ipcRenderer.send("overlay:resize", height),
});

contextBridge.exposeInMainWorld("poeSettings", {
  get: () => ipcRenderer.invoke("settings:get"),
  importGuide: (input) => ipcRenderer.invoke("settings:import", input),
  select: (selection) => ipcRenderer.invoke("settings:select", selection),
  setLevel: (level) => ipcRenderer.invoke("settings:level", level),
  setHotkey: (accel) => ipcRenderer.invoke("settings:hotkey", accel),
  checkClipboard: () => ipcRenderer.invoke("settings:check-clipboard"),
  importCharacter: (input) => ipcRenderer.invoke("settings:character-import", input),
  importCharacterFile: (file) => ipcRenderer.invoke("settings:character-file", file),
  openCharacterFile: () => ipcRenderer.invoke("settings:character-open"),
  selectCharacter: (id) => ipcRenderer.invoke("settings:character-select", id),
  removeCharacter: (id) => ipcRenderer.invoke("settings:character-remove", id),
  setPobDir: (dir) => ipcRenderer.invoke("settings:pob-dir", dir),
  locatePob: () => ipcRenderer.invoke("settings:pob-locate"),
  undoGuide: () => ipcRenderer.invoke("settings:guide-undo"),
  restoreCharacter: () => ipcRenderer.invoke("settings:character-restore"),
  levelFromCharacter: () => ipcRenderer.invoke("settings:level-from-character"),
  onState: (cb) => ipcRenderer.on("settings:state", (_e, state) => cb(state)),
  onView: (cb) => ipcRenderer.on("settings:view", (_e, view) => cb(view)),
  setupDone: () => ipcRenderer.invoke("setup:done"),
  targets: () => ipcRenderer.invoke("targets:get"),
  catalog: (slot) => ipcRenderer.invoke("targets:catalog", slot),
  setSlot: (slot, target) => ipcRenderer.invoke("targets:set-slot", slot, target),
  resetSlot: (slot) => ipcRenderer.invoke("targets:reset-slot", slot),
  clearSlot: (slot) => ipcRenderer.invoke("targets:clear-slot", slot),
  setTargetMode: (mode) => ipcRenderer.invoke("targets:mode", mode),
  copyGuideToCustom: () => ipcRenderer.invoke("targets:copy-guide"),
});
