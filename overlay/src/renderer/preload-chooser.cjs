// Bridge for the game chooser shown at start. Sandboxed preloads must be CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("poeChooser", {
  info: () => ipcRenderer.invoke("chooser:info"),
  choose: (game, remember) => ipcRenderer.invoke("chooser:choose", game, remember === true),
});
