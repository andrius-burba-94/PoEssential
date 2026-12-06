// Bridge for the Settings window. Sandboxed preloads must be CommonJS.
// The overlay window has its own, smaller bridge (preload-overlay.cjs), and the main process
// only answers these calls when they come from the Settings page itself.
const { contextBridge, ipcRenderer } = require("electron");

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
  locatePob: () => ipcRenderer.invoke("settings:pob-locate"),
  setEngineSource: (source) => ipcRenderer.invoke("settings:engine-source", source),
  checkEngine: () => ipcRenderer.invoke("settings:engine-check"),
  setStartup: (enabled) => ipcRenderer.invoke("settings:startup", enabled === true),
  installUpdate: () => ipcRenderer.invoke("settings:update-install"),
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
