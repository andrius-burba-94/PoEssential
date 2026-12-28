// Bridge for the in-game overlay window: it receives panels, reports its height, and for the price
// check says what the player did, in row numbers, minimums and places in lists it was sent.
// Sandboxed preloads must be CommonJS.
const { contextBridge, ipcRenderer } = require("electron");

const price = (id, action) => ipcRenderer.send("overlay:price", { id: Number(id), ...action });

contextBridge.exposeInMainWorld("poeOverlay", {
  onShow: (cb) => ipcRenderer.on("overlay:show", (_e, payload) => cb(payload)),
  onUpdate: (cb) => ipcRenderer.on("overlay:update", (_e, update) => cb(update)),
  // room: how tall the panel may become (price check only), so it can open where it needn't move.
  resize: (height, room) => ipcRenderer.send("overlay:resize", Number(height), Number(room)),
  onLayout: (cb) => ipcRenderer.on("overlay:layout", (_e, layout) => cb(layout)),
  // The price check. `id` is the panel's requestId; the answer is an update with a new `price`.
  price: {
    tick: (id, row, on) => price(id, { do: "tick", row: Number(row), on: on === true }),
    min: (id, row, value) => price(id, { do: "min", row: Number(row), value: Number(value) }),
    onlyBase: (id, on) => price(id, { do: "base", on: on === true }),
    by: (id, by) => price(id, { do: "by", by: String(by) }),
    league: (id, index) => price(id, { do: "league", index: Number(index) }),
    currency: (id, index) => price(id, { do: "currency", index: Number(index) }),
    margin: (id, index) => price(id, { do: "margin", index: Number(index) }),
    type: (id, row) => price(id, { do: "type", row: Number(row) }),
    endTyping: (id) => price(id, { do: "endTyping" }),
    search: (id) => price(id, { do: "search" }),
    trade: (id) => price(id, { do: "trade" }),
  },
});
