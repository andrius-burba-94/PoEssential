// Bridge for the "Update available" window. Sandboxed preloads must be CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poeUpdate", {
  info: () => ipcRenderer.invoke("update:info"),
  choose: (choice) => ipcRenderer.invoke("update:choose", String(choice)),
  notes: () => ipcRenderer.invoke("update:notes"),
});
