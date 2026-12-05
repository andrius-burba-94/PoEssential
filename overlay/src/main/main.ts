import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, shell, Tray } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Character } from "./character.js";
import { Diagnostics } from "./diag.js";
import { decideHover, initialHover } from "./hover.js";
import { GuideState, type OverlayPayload } from "./guide.js";
import { SettingsStore, type Selection } from "./store.js";
import { exeName, foregroundWindow, helperStatus, isPoe, sendAdvancedCopy } from "./win32.js";

const here = dirname(fileURLToPath(import.meta.url));
const RENDERER = join(here, "..", "..", "src", "renderer");
const PRELOAD = join(RENDERER, "preload.cjs");
const DISCLAIMER = "This product isn't affiliated with or endorsed by Grinding Gear Games in any way.";

// ---- Self-test mode (no keys sent): electron . --self-test --guide <file> --item <file>... --shots <dir>
const argv = process.argv;
const arg = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const SELF_TEST = argv.includes("--self-test");
if (SELF_TEST) app.setPath("userData", join(tmpdir(), `poe-overlay-selftest-${process.pid}`));

if (!SELF_TEST && !app.requestSingleInstanceLock()) app.quit();

let store: SettingsStore;
let guide: GuideState;
let diag: Diagnostics;
let character: Character;
let overlaySeq = 0;
let tray: Tray | null = null;
let overlay: BrowserWindow | null = null;
let settings: BrowserWindow | null = null;
let poeActive = false;
let hotkeyRegistered = "";
let busy = false;
let lastError: string | undefined;
let overlayAnchor: { x: number; y: number } | null = null;
let cursorTimer: NodeJS.Timeout | null = null;

// ---- Tray icon: a small gold diamond drawn into a BGRA bitmap (no image files needed).
function trayIcon(): Electron.NativeImage {
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.abs(x - c) + Math.abs(y - c);
      const i = (y * size + x) * 4;
      if (d <= 14) {
        const edge = d > 11.5;
        buf[i] = edge ? 0x3a : 0x6e; // B
        buf[i + 1] = edge ? 0x5a : 0xaa; // G
        buf[i + 2] = edge ? 0x6b : 0xc8; // R
        buf[i + 3] = 0xff;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function createOverlay(): BrowserWindow {
  const win = new BrowserWindow({
    width: 470,
    height: 300,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    // Keep the page running while hidden, so it can lay out the next panel immediately.
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setIgnoreMouseEvents(true);
  panelTakesMouse = false;
  win.loadFile(join(RENDERER, "overlay.html"));
  return win;
}

function openSettings(): void {
  if (settings && !settings.isDestroyed()) {
    settings.show();
    settings.focus();
    return;
  }
  settings = new BrowserWindow({
    width: 980,
    height: 840,
    minWidth: 760,
    minHeight: 560,
    title: "PoE Build Checker",
    icon: trayIcon(),
    backgroundColor: "#0b0a09",
    autoHideMenuBar: true,
    show: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  // No menu bar: with one, Windows uses the Alt key for the menu and the hotkey recorder
  // never sees Alt combinations.
  settings.setMenu(null);
  settings.loadFile(join(RENDERER, "settings.html"));
  settings.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  settings.on("closed", () => (settings = null));
}

function fullState() {
  diag.state.hotkey = store.get().hotkey;
  diag.state.poeActive = poeActive;
  return { ...guide.settingsState(store.get().hotkey, poeActive, lastError), diag: diag.state, character: character.state() };
}

function pushSettingsState(): void {
  if (settings && !settings.isDestroyed()) settings.webContents.send("settings:state", fullState());
}

// ---- Overlay showing / hiding
let lastHeight = 300;
let showFallback: NodeJS.Timeout | null = null;

function showOverlay(payload: OverlayPayload, at?: { x: number; y: number }): void {
  if (!overlay || overlay.isDestroyed()) overlay = createOverlay();
  overlayAnchor = at ?? screen.getCursorScreenPoint();
  overlay.webContents.send("overlay:show", payload);
  // The renderer answers with its height (overlay:resize); the window is placed and shown then.
  // If that answer doesn't come, show it anyway rather than silently doing nothing.
  if (showFallback) clearTimeout(showFallback);
  showFallback = setTimeout(() => {
    diag?.log("overlay-resize-timeout", "showing with the previous size");
    placeAndShow(lastHeight);
  }, 400);
}

function placeAndShow(height: number): void {
  if (showFallback) clearTimeout(showFallback);
  showFallback = null;
  if (!overlay || !overlayAnchor) return;
  lastHeight = height;
  const width = 470;
  const h = Math.min(Math.ceil(height), 1000);
  const display = screen.getDisplayNearestPoint(overlayAnchor);
  const area = display.workArea;
  let x = overlayAnchor.x + 24;
  if (x + width > area.x + area.width) x = overlayAnchor.x - 24 - width;
  let y = overlayAnchor.y - 40;
  y = Math.max(area.y, Math.min(y, area.y + area.height - h));
  x = Math.max(area.x, x);
  overlay.setBounds({ x: Math.round(x), y: Math.round(y), width, height: h });
  if (!overlay.isVisible()) overlay.showInactive();
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.moveTop();
  diag?.log("overlay-shown", { visible: overlay.isVisible(), height: h });
  if (!SELF_TEST) {
    try {
      if (!globalShortcut.isRegistered("Escape")) globalShortcut.register("Escape", () => hideOverlay("Esc"));
    } catch {
      /* already registered */
    }
    startCursorWatch();
  }
}

function hideOverlay(reason = "closed"): void {
  if (overlay && overlay.isVisible()) {
    overlay.hide();
    diag?.log("overlay-hidden", reason);
  }
  if (globalShortcut.isRegistered("Escape")) globalShortcut.unregister("Escape");
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = null;
  setPanelTakesMouse(false);
}

let panelTakesMouse = false;

/** Lets the panel take the mouse while it's hovered (so clicks don't reach the game). */
function setPanelTakesMouse(on: boolean): void {
  if (!overlay || on === panelTakesMouse) return;
  panelTakesMouse = on;
  overlay.setIgnoreMouseEvents(!on);
}

/**
 * Keeps the panel open while the mouse is on it, and closes it when the mouse leaves it, or
 * moves well away from the item without touching it (see hover.ts).
 */
function startCursorWatch(): void {
  if (cursorTimer) clearInterval(cursorTimer);
  const anchor = overlayAnchor!;
  let state = initialHover();
  cursorTimer = setInterval(() => {
    if (!overlay || !overlay.isVisible()) return;
    const d = decideHover(state, screen.getCursorScreenPoint(), overlay.getBounds(), anchor, Date.now());
    state = d.state;
    setPanelTakesMouse(d.onPanel);
    if (d.close) hideOverlay(d.close);
  }, 50);
}

// ---- The hotkey: one Ctrl+Alt+C, one clipboard read, per press.
async function readItemFromGame(): Promise<string> {
  const previous = await clipboard.readText();
  await clipboard.writeText("");
  sendAdvancedCopy();
  let text = "";
  for (let waited = 0; waited < 600; waited += 25) {
    await new Promise((r) => setTimeout(r, 25));
    text = await clipboard.readText();
    if (text) break;
  }
  // Put back what the user had copied before.
  if (previous) await clipboard.writeText(previous);
  else await clipboard.clear();
  return text;
}

async function onHotkey(): Promise<void> {
  if (busy) return;
  // Pressing again shows the item now under the cursor (it replaces the open panel).
  busy = true;
  const hotkey = store.get().hotkey;
  try {
    diag.log("hotkey-fired", hotkey);
    const text = await readItemFromGame();
    if (!/^(Item Class:|Rarity:)/m.test(text)) {
      diag.press(text ? "clipboard had text, but not an item" : "nothing was copied (no item under the cursor, or PoE didn't get Ctrl+Alt+C)");
      showOverlay({ kind: "message", title: "No item copied", message: "Hover an item in game, then press the hotkey.", hotkey });
      return;
    }
    const first = text.split(/\r?\n/).slice(0, 3).join(" / ");
    const payload = guide.check(text, hotkey);
    diag.press(`item copied (${first}) -> ${payload.kind === "result" ? payload.results.map((r) => `${r.slot}: ${r.verdict.label}`).join(", ") : payload.title}`);
    showItemCheck(text, payload);
  } catch (err) {
    diag.press(`error: ${err instanceof Error ? err.message : String(err)}`);
    showOverlay({ kind: "message", title: "Something went wrong", message: String(err instanceof Error ? err.message : err), hotkey });
  } finally {
    busy = false;
    pushSettingsState();
  }
}

/** Manual test outside the game: checks whatever item text is in the clipboard (one read per click). */
async function checkClipboard(): Promise<void> {
  const hotkey = store.get().hotkey;
  const text = await clipboard.readText();
  if (!/^(Item Class:|Rarity:)/m.test(text)) {
    showOverlay({ kind: "message", title: "No item in the clipboard", message: "Copy an item (in game with Ctrl+C, or from PoB/trade), then try again.", hotkey });
    return;
  }
  showItemCheck(text, guide.check(text, hotkey));
}

/**
 * Shows the guide check right away, then asks Path of Building what the item would do to the
 * character and updates the panel when it answers (usually well under a second).
 */
function showItemCheck(text: string, payload: OverlayPayload, at?: { x: number; y: number }): Promise<void> {
  const requestId = ++overlaySeq;
  const initial = character.initialSection();
  showOverlay({ ...payload, requestId, ...(initial ? { pob: initial } : {}) }, at);
  if (!initial || initial.state === "none" || initial.state === "error") return Promise.resolve();
  const preferred = payload.kind === "result" ? payload.results[0]?.slot : undefined;
  const started = Date.now();
  return character.compare(text, preferred).then((pob) => {
    diag.log("pob-compare", { ms: Date.now() - started, state: pob.state, slot: pob.impact?.slot, summary: pob.impact?.summary, message: pob.message });
    if (requestId !== overlaySeq || !overlay || overlay.isDestroyed()) return;
    overlay.webContents.send("overlay:update", { requestId, pob });
  });
}

function syncHotkey(): void {
  const wanted = poeActive ? store.get().hotkey : "";
  if (wanted === hotkeyRegistered) return;
  if (hotkeyRegistered) globalShortcut.unregister(hotkeyRegistered);
  hotkeyRegistered = "";
  diag.state.hotkeyRegistered = false;
  diag.state.hotkeyError = undefined;
  if (wanted) {
    try {
      if (globalShortcut.register(wanted, () => void onHotkey())) {
        hotkeyRegistered = wanted;
        diag.state.hotkeyRegistered = true;
        diag.log("hotkey-registered", wanted);
      } else {
        diag.state.hotkeyError = `Windows refused ${wanted}: another program (e.g. Awakened PoE Trade) already uses it.`;
        diag.log("hotkey-register-failed", wanted);
      }
    } catch (err) {
      diag.state.hotkeyError = `"${wanted}" isn't a valid hotkey.`;
      diag.log("hotkey-invalid", { wanted, err: String(err) });
    }
  } else {
    diag.log("hotkey-unregistered");
  }
}

/** Polls which window is in front, so the hotkey only exists while PoE is focused. */
function watchForeground(): void {
  let lastExe = "";
  setInterval(() => {
    const fg = foregroundWindow();
    const active = isPoe(fg);
    const exe = exeName(fg);
    if (exe !== lastExe) {
      lastExe = exe;
      diag.state.foregroundExe = exe;
      diag.log("foreground", { exe, poe: active });
      pushSettingsState();
    }
    if (active !== poeActive) {
      poeActive = active;
      if (!active) hideOverlay("Path of Exile is no longer the active window");
      syncHotkey();
      updateTray();
      pushSettingsState();
    }
  }, 300);
}

function updateTray(): void {
  if (!tray) return;
  const g = guide.settingsState(store.get().hotkey, poeActive).guide;
  tray.setToolTip(`PoE Build Checker\n${g ? `${g.title} · ${g.current.label}` : "No guide imported"}\n${poeActive ? `Active: press ${store.get().hotkey} on an item` : "Waiting for Path of Exile"}`);
  const loadoutItems: Electron.MenuItemConstructorOptions[] = (g?.loadouts ?? []).map((l) => ({
    label: l.label,
    type: "radio",
    checked: g?.selection.kind === "loadout" && g.selection.key === l.key,
    click: () => {
      guide.select({ kind: "loadout", key: l.key });
      updateTray();
      pushSettingsState();
    },
  }));
  const cs = character.state();
  const characterItems: Electron.MenuItemConstructorOptions[] = cs.characters.map((c) => ({
    label: c.label,
    type: "radio",
    checked: c.id === cs.activeId,
    click: () => void character.select(c.id),
  }));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "PoE Build Checker", enabled: false },
      { label: poeActive ? `Active: ${store.get().hotkey} on an item` : "Waiting for Path of Exile…", enabled: false },
      { type: "separator" },
      { label: "Settings…", click: openSettings },
      { label: "Loadout", submenu: loadoutItems.length ? loadoutItems : [{ label: "Import a guide first", enabled: false }] },
      { label: "Character", submenu: characterItems.length ? characterItems : [{ label: "Add one in Settings", enabled: false }] },
      { label: "Check item in clipboard", click: () => void checkClipboard() },
      { type: "separator" },
      { label: DISCLAIMER, enabled: false },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
}

/** Checks that Windows accepts a hotkey right now (valid and not taken by another program). */
function tryHotkey(accel: string): string | undefined {
  if (accel === hotkeyRegistered) return undefined;
  try {
    if (!globalShortcut.register(accel, () => undefined)) return `${accel} is already used by another program (e.g. Awakened PoE Trade). Pick another.`;
    globalShortcut.unregister(accel);
    return undefined;
  } catch {
    return `"${accel}" isn't a key combination Windows can use as a hotkey.`;
  }
}

function registerIpc(): void {
  ipcMain.handle("settings:get", () => fullState());
  ipcMain.handle("settings:import", async (_e, input: string) => {
    try {
      await guide.importGuide(String(input ?? ""));
      lastError = undefined;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    updateTray();
    return fullState();
  });
  ipcMain.handle("settings:select", (_e, selection: Selection) => {
    guide.select(selection);
    updateTray();
    return fullState();
  });
  ipcMain.handle("settings:level", (_e, level: number | null) => {
    guide.setLevel(typeof level === "number" && level > 0 ? Math.min(100, Math.round(level)) : undefined);
    updateTray();
    return fullState();
  });
  ipcMain.handle("settings:hotkey", (_e, accel: string) => {
    const wanted = String(accel || "").trim();
    const problem = wanted ? tryHotkey(wanted) : "Press a key combination first.";
    if (problem) {
      diag.log("hotkey-rejected", { wanted, problem });
      return { ...fullState(), hotkeyProblem: problem };
    }
    store.update({ hotkey: wanted });
    diag.log("hotkey-changed", wanted);
    if (hotkeyRegistered) globalShortcut.unregister(hotkeyRegistered);
    hotkeyRegistered = "";
    syncHotkey();
    updateTray();
    return fullState();
  });
  ipcMain.handle("settings:check-clipboard", () => checkClipboard());
  const characterAction = async (fn: () => Promise<void>) => {
    try {
      await fn();
      lastError = undefined;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    return fullState();
  };
  ipcMain.handle("settings:character-import", (_e, input: string) => characterAction(() => character.importFromInput(String(input ?? ""))));
  ipcMain.handle("settings:character-file", (_e, file: string) => characterAction(() => character.importFromPobBuilds(String(file ?? ""))));
  ipcMain.handle("settings:character-open", async () => {
    const opts: Electron.OpenDialogOptions = {
      title: "Open a Path of Building build",
      defaultPath: character.state().buildsDir,
      filters: [{ name: "Path of Building build", extensions: ["xml"] }],
      properties: ["openFile"],
    };
    const res = settings && !settings.isDestroyed() ? await dialog.showOpenDialog(settings, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return fullState();
    return characterAction(() => character.importFromFile(res.filePaths[0]!));
  });
  ipcMain.handle("settings:character-select", (_e, id: string) => characterAction(() => character.select(String(id))));
  ipcMain.handle("settings:character-remove", (_e, id: string) => {
    character.remove(String(id));
    return fullState();
  });
  ipcMain.handle("settings:pob-dir", (_e, dir: string) => {
    lastError = character.setPobDir(String(dir ?? "").trim()) ? undefined : "That folder doesn't look like a Path of Building install (no lua51.dll / Launch.lua).";
    return fullState();
  });
  ipcMain.on("overlay:resize", (_e, height: number) => placeAndShow(Number(height) || 200));
}

async function selfTest(): Promise<void> {
  const shots = arg("--shots") ?? join(tmpdir(), "poe-overlay-shots");
  mkdirSync(shots, { recursive: true });
  const log: unknown[] = [];
  const guideArg = arg("--guide");
  if (guideArg) await guide.importGuide(readFileSync(guideArg, "utf8"));
  const characterArg = arg("--character");
  if (characterArg) {
    const t = Date.now();
    await character.importFromInput(readFileSync(characterArg, "utf8"));
    log.push({ characterLoadMs: Date.now() - t, engine: character.state().engine });
  }
  const loadoutArg = arg("--loadout");
  if (loadoutArg) guide.select({ kind: "loadout", key: loadoutArg });
  const items = argv.flatMap((a, i) => (a === "--item" ? [argv[i + 1]!] : []));
  // The Windows helper must load inside Electron, or the hotkey can never turn on.
  const fg = foregroundWindow();
  log.push({ windowsHelper: helperStatus(), foreground: exeName(fg), poe: isPoe(fg), validHotkey: tryHotkey("F7") ?? "ok" });

  overlay = createOverlay();
  await new Promise<void>((r) => overlay!.webContents.once("did-finish-load", () => r()));
  // Each item is shown after the previous panel was hidden, as in real use (that's where the
  // "only works the first time" bug lived).
  const sequence = [...items, ...items];
  for (const [n, file] of sequence.entries()) {
    hideOverlay("self-test");
    await new Promise((r) => setTimeout(r, 300));
    const payload = guide.check(readFileSync(file, "utf8"), store.get().hotkey);
    const answered = new Promise<boolean>((r) => {
      const t = setTimeout(() => r(false), 2000);
      ipcMain.once("overlay:resize", () => {
        clearTimeout(t);
        r(true);
      });
    });
    const text = readFileSync(file, "utf8");
    const pobDone = showItemCheck(text, payload, { x: 200, y: 120 });
    const resizeAnswered = await answered;
    const tPob = Date.now();
    await pobDone;
    const pobMs = Date.now() - tPob;
    await new Promise((r) => setTimeout(r, 400));
    const visible = overlay.isVisible();
    const out = join(shots, `overlay-${n + 1}.png`);
    if (n < items.length) writeFileSync(out, (await overlay.webContents.capturePage()).toPNG());
    log.push({
      item: file,
      round: n < items.length ? 1 : 2,
      resizeAnswered,
      visible,
      pobMs,
      ...(n < items.length ? { shot: out } : {}),
      verdicts: payload.kind === "result" ? payload.results.map((r) => `${r.slot}: ${r.verdict.label}`) : payload.message,
    });
  }
  openSettings();
  await new Promise<void>((r) => settings!.webContents.once("did-finish-load", () => setTimeout(r, 600)));
  const sImg = await settings!.webContents.capturePage();
  const sOut = join(shots, "settings.png");
  writeFileSync(sOut, sImg.toPNG());
  log.push({ shot: sOut });
  console.log(JSON.stringify({ selfTest: "ok", results: log }, null, 2));
  app.exit(0);
}

app.whenReady().then(async () => {
  store = new SettingsStore(app.getPath("userData"));
  diag = new Diagnostics(join(app.getPath("userData"), "overlay.log"), store.get().hotkey);
  const helper = helperStatus();
  diag.state.helperLoaded = helper.loaded;
  diag.state.helperError = helper.error;
  diag.log("start", { version: app.getVersion(), electron: process.versions.electron, helper });
  character = new Character(
    store,
    (e, d) => diag.log(e, d),
    () => {
      if (!character) return; // still starting up
      pushSettingsState();
      updateTray();
    },
    // Self-tests stay isolated from the user's own PoB builds unless asked.
    { autoPick: !SELF_TEST || argv.includes("--auto-character") },
  );
  guide = new GuideState(store);
  registerIpc();
  if (SELF_TEST) {
    try {
      await selfTest();
    } catch (err) {
      console.error("[self-test] failed:", err);
      app.exit(1);
    }
    return;
  }
  overlay = createOverlay();
  tray = new Tray(trayIcon());
  tray.on("click", openSettings);
  updateTray();
  watchForeground();
  if (!store.get().guide) openSettings();
});

app.on("second-instance", openSettings);
// Keep running in the tray when windows close.
app.on("window-all-closed", () => undefined);
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  character?.stop();
});
