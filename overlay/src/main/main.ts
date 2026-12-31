import { app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, protocol, screen, session, shell, Tray, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, release, tmpdir, userInfo, version as osVersion } from "node:os";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Character } from "./character.js";
import { Diagnostics } from "./diag.js";
import { decideHover, initialHover } from "./hover.js";
import { itemFacts, parseItemText, setGame as setImporterGame, setGameDataDir, slotCatalog } from "@poe-build-checker/importer";
import { game, gameAtLaunch, GAMES, isGameId, setGame, setTourHidden, tourHidden, writeGameChoice, type GameId } from "./game.js";
import { paths } from "./paths.js";
import { answerUpdate, applyInstallerChoices, checkForUpdatesNow, HIDDEN_ARG, installUpdate, migrateSourceSettings, pendingUpdate, setAutoUpdates, setStartup, shellState, startUpdates } from "./appShell.js";
import { isUpdateChoice } from "./updatePrefs.js";
import { centredOn, panelHeight, panelTop, readWindowPrefs, restoreBounds, writeWindowPrefs, type Rect } from "./windowPlace.js";
import { isTreeSource, PassiveTreeService, treeArtPaths } from "./passiveTree.js";
import { GapStore, GuideGapService } from "./gap/service.js";
import { tradeUrl, type TradeQuery } from "./gap/actions.js";
import { targetTradeQueries } from "./targetTrade.js";
import { isPatchSource, PatchService } from "./patch/service.js";
import { noticeFile, PatchNotice } from "./patch/notice.js";
import { runEngineCheck } from "./engineCheck.js";
import { GemCards } from "./gemCards.js";
import { LootFilters } from "./lootFilterFiles.js";
import { plannerFiles, plannerFolder, plannerState } from "./buildPlanner.js";
import { checkedHands, GuideState, guideFacts, type OverlayPayload } from "./guide.js";
import { DEFAULT_PRICE_MARGIN, DEFAULT_TRADE_STATUS, PRICE_MARGINS, hideoutHotkey, priceHotkey, sameHotkey, type Settings, SettingsStore, validLeague, validPriceCurrency, validPriceMargin, validSelection, validTradeStatus } from "./store.js";
import { effectiveLeague, TradeLeagues } from "./tradeLeagues.js";
import { displayUnit, ExchangePrices } from "./price/exchange.js";
import { CaughtKeys } from "./price/keys.js";
import { priceCurrencies, PriceService } from "./price/service.js";
import { TradeSearch } from "./price/tradeSearch.js";
import { ART_HOSTS, ART_SCHEME, ART_SOURCES, ItemArt, PASSIVE_ART_HOSTS, PASSIVE_ART_SOURCES } from "./itemArt.js";
import { decideVerdict, type Verdict } from "./verdict.js";
import type { PobSection } from "./character.js";
import { clipboardSequence, exeName, foregroundWindow, helperStatus, isPoe, sendChatPaste, sendItemCopy, writePrivateText } from "./platform/index.js";
import { isPlainTextOnly } from "./clipboardKinds.js";
import { myGamesHint } from "./gameFolders.js";
import { cleanDetails, isReportKind, recentLog, reportLink, type Details, type Personal } from "./report.js";

const RENDERER = paths.renderer();
const PRELOAD = paths.preload();
const PRELOAD_OVERLAY = paths.preloadOverlay();
const DISCLAIMER = "This product isn't affiliated with or endorsed by Grinding Gear Games in any way.";
const APP_NAME = "PoEssential";

// Item pictures load from poess-art:// (see itemArt.ts). Schemes must be registered before "ready".
protocol.registerSchemesAsPrivileged([{ scheme: ART_SCHEME, privileges: { standard: true, secure: true } }]);
let itemArt: ItemArt | undefined;
let passiveArt: ItemArt | undefined;

/** Windows without the system title bar; the page draws its own top (see settings.css). */
const WINDOW_CHROME = {
  titleBarStyle: "hidden" as const,
  titleBarOverlay: { color: "#00000000", symbolColor: "#c9ab6c", height: 40 },
};
const OVERLAY_WIDTH = 480;
/** Key hints show in the overlay footer for the first few uses only. */
const HINT_SHOWS = 8;

// ---- Self-test mode (no keys sent): electron . --self-test --guide <file> --item <file>... --shots <dir>
// Test modes read and write arbitrary paths and can run unapproved PoB versions, so the
// installed app ignores them, unless a developer sets POESSENTIAL_DEV_FLAGS=1 to test a
// packaged build (see RELEASING.md). --engine-check only ever runs from source (CI).
const TEST_FLAGS = !app.isPackaged || process.env.POESSENTIAL_DEV_FLAGS === "1";
/** Which game to start with (shortcuts, "Switch game" in the tray). Allowed in the installed app. */
const GAME_ARG = ((i) => (i >= 0 && isGameId(process.argv[i + 1]) ? process.argv[i + 1] : undefined))(process.argv.indexOf("--game"));
const argv = TEST_FLAGS ? process.argv : [...process.argv.filter((a) => a === "--hidden"), ...(GAME_ARG ? ["--game", GAME_ARG] : [])];
const arg = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const SELF_TEST = argv.includes("--self-test");
/** CI: download a PoB release into a temp folder and run the bridge tests on it (see engineCheck.ts). */
const ENGINE_CHECK = !app.isPackaged && argv.includes("--engine-check");
if (SELF_TEST || ENGINE_CHECK) app.setPath("userData", join(tmpdir(), `poe-overlay-selftest-${process.pid}`));

/**
 * Linux: run as an X11 (Xwayland) app, like the game under Proton. Only then can the overlay sit
 * at a chosen spot on top of the game, and can the hotkey and Ctrl+C reach it (platform/linux.ts).
 * Chromium picks X11 or Wayland before this script runs (app.commandLine is too late), so the
 * switch has to be on the command line: start again once with it.
 */
/**
 * Starts the app again with these arguments, then quits this one. Inside an AppImage (Linux),
 * Chromium's own relaunch helper runs from the AppImage's temporary mount, which goes away with
 * this process (and the helper with it). So a shell waits for this process to end (its
 * single-instance lock and mount go with it) and then starts the AppImage file itself.
 */
function relaunchApp(args: string[]): void {
  const appImage = process.env.APPIMAGE;
  if (appImage) {
    // bash: the AppImage's own AppRun needs it, so it's there. The shell first closes every file
    // it inherited (Chromium opens app.asar, icudtl.dat and others without close-on-exec): passed
    // on, they'd keep this AppImage's mount busy, so its runtime could never unmount it and would
    // stay behind. It also drops this mount's folders that AppRun added to PATH and friends.
    const waitThenStart = [
      'for f in /proc/$$/fd/*; do n=${f##*/}; [ "$n" -gt 2 ] 2>/dev/null && eval "exec $n>&-"; done 2>/dev/null',
      'clean() { local IFS=: p out=(); for p in $1; do [[ -n $APPDIR && $p == "$APPDIR"* ]] || out+=("$p"); done; printf %s "${out[*]}"; }',
      'for v in PATH LD_LIBRARY_PATH XDG_DATA_DIRS GSETTINGS_SCHEMA_DIR; do [ -n "${!v}" ] && export "$v=$(clean "${!v}")"; done',
      "unset APPDIR",
      'while kill -0 "$1" 2>/dev/null; do sleep 0.1; done',
      'shift; exec "$@"',
    ].join("\n");
    spawn("/bin/bash", ["-c", waitThenStart, "bash", String(process.pid), appImage, ...args], { detached: true, stdio: "ignore" }).unref();
  } else {
    app.relaunch({ args });
  }
  app.exit(0);
}

/**
 * Linux: draw without the GPU. Through Xwayland on NVIDIA's driver, Chromium's GPU drawing showed
 * only a window's first frame and never updated it (seen on an RTX 3060 Ti, driver 620: black or
 * stuck windows). Software drawing is plenty for these windows; Claude's desktop app runs with
 * --disable-gpu for the same reason. POESSENTIAL_GPU=1 turns GPU drawing back on.
 */
if (process.platform === "linux" && process.env.POESSENTIAL_GPU !== "1") app.disableHardwareAcceleration();

const X11_RESTART =
  process.platform === "linux" && !ENGINE_CHECK && !!process.env.DISPLAY && !process.argv.some((a) => a.startsWith("--ozone-platform"));
if (X11_RESTART) relaunchApp([...process.argv.slice(1), "--ozone-platform=x11"]);
else if (!SELF_TEST && !ENGINE_CHECK && !app.requestSingleInstanceLock()) app.quit();

let store: SettingsStore;
let guide: GuideState;
let diag: Diagnostics;
let character: Character;
let lootFilters: LootFilters;
let overlaySeq = 0;
let tray: Tray | null = null;
let overlay: BrowserWindow | null = null;
let settings: BrowserWindow | null = null;
let updatePrompt: BrowserWindow | null = null;
let treeWindow: BrowserWindow | null = null;
let treeService: PassiveTreeService | undefined;
let gemCards: GemCards | undefined;
let gapWindow: BrowserWindow | null = null;
let gapService: GuideGapService | undefined;
let patchWindow: BrowserWindow | null = null;
let patchService: PatchService | undefined;
let patchNotice: PatchNotice | undefined;
/** Notifications shown, kept so they aren't garbage-collected before they're clicked. */
const notifications = new Set<Notification>();
/** Self-test: notifications the app would have shown. */
const testNotifications: { title: string; body: string }[] = [];
let patchNoticeTimer: NodeJS.Timeout | undefined;
/** Looks for a Path of Building update to report on, a few seconds after something changed. */
function schedulePatchNotice(delayMs = 5000): void {
  // Self-tests drive the notice themselves (--patch-notice), never from a timer.
  if (!patchNotice || SELF_TEST) return;
  if (patchNoticeTimer) clearTimeout(patchNoticeTimer);
  patchNoticeTimer = setTimeout(() => {
    patchNoticeTimer = undefined;
    void patchNotice!.check().catch((err) => diag.log("patch-notice-failed", String(err)));
  }, delayMs);
  patchNoticeTimer.unref?.();
}
/** Self-test: the last trade link Trade search made (it isn't opened). */
let lastTradeUrl: string | undefined;

const TRADE_USER_AGENT = `PoEssential/${app.getVersion()} (+https://github.com/andrius-burba-94/PoEssential)`;
/** For the trade site and the exchange's hourly files: the app's name, a session of its own in memory, no cookies and no redirects. */
const tradeFetch = (url: string, init: RequestInit = {}) =>
  session.fromPartition("trade").fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), "User-Agent": TRADE_USER_AGENT }, credentials: "omit", redirect: "error" });

/**
 * For pictures: the same way, so an image host can't recognise a player by a cookie or send the app
 * on to another address, such as one in the player's own network (security scan 2026-12-30).
 */
const artFetch = (url: string, init: RequestInit) => session.fromPartition("art").fetch(url, { ...init, credentials: "omit", redirect: "error" });

/** The trade site's league lists (tradeLeagues.ts), made once Electron's network is ready. */
let tradeLeagueList: TradeLeagues | undefined;
const tradeLeagues = () => (tradeLeagueList ??= new TradeLeagues(tradeFetch, TRADE_USER_AGENT, (e, d) => diag.log(e, d)));
/** The price check pop-up (price/service.ts). */
let priceCheck: PriceService | undefined;

function createPriceCheck(): PriceService {
  const id = game().id;
  const log = (e: string, d?: unknown) => diag.log(e, d);
  return new PriceService({
    game: id,
    settings: () => {
      const s = store.get();
      return { ...(s.tradeLeague ? { league: s.tradeLeague } : {}), status: s.tradeStatus ?? DEFAULT_TRADE_STATUS, currency: s.priceCurrency ?? "any", margin: s.priceMargin ?? DEFAULT_PRICE_MARGIN, live: s.priceSearch !== false };
    },
    saveLeague: (tradeLeague) => {
      store.update({ tradeLeague });
      pushSettingsState();
    },
    saveMargin: (priceMargin) => {
      store.update({ priceMargin });
      pushSettingsState();
    },
    saveCurrency: (priceCurrency) => {
      store.update({ priceCurrency });
      pushSettingsState();
    },
    leagues: { peek: () => tradeLeagues().peek(id), get: (retryMs) => tradeLeagues().get(id, retryMs) },
    exchange: new ExchangePrices({ game: id, dir: join(paths.gameUserData(), "price-hours"), fetch: tradeFetch, log }),
    search: new TradeSearch({ game: id, file: join(app.getPath("userData"), "trade-limits.json"), fetch: tradeFetch, log }),
    keys: new CaughtKeys(globalShortcut),
    send: (requestId, price) => {
      if (requestId === overlaySeq && overlay && !overlay.isDestroyed()) overlay.webContents.send("overlay:update", { requestId, price });
    },
    // Self-tests record the link instead of opening the player's browser.
    openTrade: (url) => void (SELF_TEST ? (lastTradeUrl = url) : shell.openExternal(url)),
    front: () => exeName(foregroundWindow()),
  });
}

/** The league trade searches use, and the trade site's leagues for the picker (empty when it can't be reached). */
async function tradeLeagueChoice(): Promise<{ league: string | null; leagues: string[]; current: string | null }> {
  const list = await tradeLeagues().get(game().id);
  return { league: effectiveLeague(store.get().tradeLeague, list) ?? null, leagues: list?.leagues ?? [], current: list?.current ?? null };
}

/** The Status dropdown: a pick (saved for both kinds of trade search), then the status searches use. */
function tradeStatusPick(status: unknown): string {
  const valid = validTradeStatus(status);
  if (valid) store.update({ tradeStatus: valid });
  return store.get().tradeStatus ?? DEFAULT_TRADE_STATUS;
}

/** The League dropdown: a pick (saved at once, for both kinds of trade search), then the league and the list, like tradeLeagueChoice. */
async function tradeLeaguePick(league: unknown): Promise<{ error: string } | Awaited<ReturnType<typeof tradeLeagueChoice>>> {
  if (league !== undefined && league !== null) {
    const valid = validLeague(league);
    if (!valid) return { error: "That doesn't look like a league name." };
    store.update({ tradeLeague: valid });
    pushSettingsState();
  }
  return tradeLeagueChoice();
}

/**
 * Opens trade site searches in the player's browser, in their league: their pick (remembered per
 * game; `league` is a new pick) while the trade site has it, otherwise the current league from
 * the site's public league list. This only reads that list and opens the site; the price check is
 * what searches it (price/tradeSearch.ts). `queries` runs only once a league is known.
 */
async function openTradeSearches(league: unknown, queries: () => TradeQuery[] | undefined, nothing: string, tag: string): Promise<{ ok: boolean; needLeague?: boolean; error?: string; league?: string; opened?: number }> {
  if (league !== undefined && league !== null) {
    const valid = validLeague(league);
    if (!valid) return { ok: false, error: "That doesn't look like a league name." };
    store.update({ tradeLeague: valid });
  }
  // No pick and no league list (offline): ask, as before.
  const saved = (await tradeLeagueChoice()).league ?? undefined;
  if (!saved) return { ok: false, needLeague: true };
  const qs = queries();
  if (!qs?.length) return { ok: false, error: nothing };
  const urls = qs.map((q) => tradeUrl(game().id, saved, q));
  diag.log(tag, { league: saved, searches: urls.length, length: Math.max(...urls.map((u) => u.length)) });
  // Self-tests record the link instead of opening the player's browser.
  if (SELF_TEST) lastTradeUrl = urls[urls.length - 1];
  else for (const url of urls) void shell.openExternal(url);
  return { ok: true, league: saved, opened: urls.length };
}
/** A found update is waiting to be asked about (held back while the game is in front). */
let updateAskPending = false;
/** The open update window got an answer (closing it otherwise means "ask me later"). */
let updateAnswered = false;
let poeActive = false;
/** The app's keys: the item check's, the price check's, and the one that travels to the hideout. */
type HotkeyName = "check" | "price" | "hideout";
const HOTKEY_LABELS: Record<HotkeyName, string> = { check: "item check", price: "price check", hideout: "hideout" };
const HOTKEY_NAMES = Object.keys(HOTKEY_LABELS) as HotkeyName[];
const hotkeyRegistered: Record<HotkeyName, string> = { check: "", price: "", hideout: "" };
let busy = false;
let lastError: string | undefined;
let overlayAnchor: { x: number; y: number } | null = null;
let cursorTimer: NodeJS.Timeout | null = null;
/** The view Settings opens on: "start", "targets", or "targets/<slot>". */
let pendingView: string | undefined;
/** The tour's "Don't show this at start" (game.json), and whether the tour already opened this run. */
let hideTour = false;
let tourOpened = false;

// ---- Tray icon: the logo (the four-link, see renderer/brand.js) drawn into a BGRA bitmap, no
// image files needed. At tray size the sockets are filled in and the links thicker, so it stays
// sharp; a dark edge keeps it readable on a light taskbar.
let trayImage: Electron.NativeImage | undefined;
function trayIcon(): Electron.NativeImage {
  if (trayImage) return trayImage;
  const size = 32;
  const ss = 4; // supersampling for smooth edges
  const scale = 30 / 108; // pixels per mark unit: the mark is 108 units wide
  const points = [[21, 60], [47, 86], [73, 60], [99, 34]] as const;
  const toSegment = (px: number, py: number, [ax, ay]: readonly number[], [bx, by]: readonly number[]) => {
    const dx = bx! - ax!, dy = by! - ay!;
    const t = Math.max(0, Math.min(1, ((px - ax!) * dx + (py - ay!) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax! - t * dx, py - ay! - t * dy);
  };
  /** Distance to the mark's edge in pixels, negative inside. */
  const dist = (x: number, y: number) => {
    const mx = 60 + (x - size / 2) / scale, my = 60 + (y - size / 2) / scale;
    let d = Infinity;
    for (const [cx, cy] of points) d = Math.min(d, Math.hypot(mx - cx, my - cy) - 15);
    for (let i = 1; i < points.length; i++) d = Math.min(d, toSegment(mx, my, points[i - 1]!, points[i]!) - 7);
    return d * scale;
  };
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let cover = 0, edge = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const d = dist(x + (sx + 0.5) / ss, y + (sy + 0.5) / ss);
          if (d <= 0) {
            cover++;
            if (d > -1.1) edge++;
          }
        }
      }
      if (!cover) continue;
      // Gold, lighter at the top; the outer pixel darker.
      const t = edge / cover;
      const lift = 1 - y / size;
      const gold = [0xb8 + (0xf2 - 0xb8) * lift, 0x97 + (0xd3 - 0x97) * lift, 0x5a + (0x8c - 0x5a) * lift];
      const rim = [0x4a, 0x3e, 0x2b];
      const a = cover / (ss * ss);
      const i = (y * size + x) * 4;
      // BGRA, premultiplied by alpha.
      buf[i] = Math.round((gold[2]! * (1 - t) + rim[2]! * t) * a);
      buf[i + 1] = Math.round((gold[1]! * (1 - t) + rim[1]! * t) * a);
      buf[i + 2] = Math.round((gold[0]! * (1 - t) + rim[0]! * t) * a);
      buf[i + 3] = Math.round(a * 255);
    }
  }
  trayImage = nativeImage.createFromBitmap(buf, { width: size, height: size });
  return trayImage;
}

function createOverlay(): BrowserWindow {
  const win = new BrowserWindow({
    width: OVERLAY_WIDTH,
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
    webPreferences: { preload: PRELOAD_OVERLAY, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setIgnoreMouseEvents(true);
  panelTakesMouse = false;
  win.loadFile(join(RENDERER, "overlay.html"));
  return win;
}

/** A folder that exists: shell.openPath on a file would run it (security audit 2026-12-19). */
function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

// ---- Where windows open (windowPlace.ts): the main window where the player left it, the others
// centred on the main window's monitor.
const windowPrefsFile = () => join(app.getPath("userData"), "window.json");
const MAIN_MIN = { width: 760, height: 560 };

/** The monitor the main window is on (else the one under the mouse): where other windows open. */
function homeWorkArea(): Rect {
  const test = testDisplay();
  if (test) return test.workArea;
  if (settings && !settings.isDestroyed() && !settings.isMinimized()) return screen.getDisplayMatching(settings.getBounds()).workArea;
  const saved = restoreBounds(readWindowPrefs(windowPrefsFile()).main, screen.getAllDisplays().map((d) => d.workArea), MAIN_MIN);
  if (saved) return screen.getDisplayMatching(saved).workArea;
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
}

/** Bounds for a window of up to `size`, centred on the main window's monitor. */
function besideMain(size: { width: number; height: number }): Rect {
  return centredOn(homeWorkArea(), size);
}

/** Keeps window.json up to date as the main window moves, resizes or (un)maximizes. */
function rememberMainWindow(win: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    writeWindowPrefs(windowPrefsFile(), { main: { ...win.getNormalBounds(), ...(win.isMaximized() ? { maximized: true } : {}) } });
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  };
  for (const e of ["move", "resize", "maximize", "unmaximize"] as const) win.on(e as "move", later);
  win.on("close", () => {
    clearTimeout(timer);
    save();
  });
}

/** Opens Settings, optionally on a view ("start" screen or "targets" editor). */
function openSettings(view?: "start" | "targets", slot?: string): void {
  if (settings && !settings.isDestroyed()) {
    settings.show();
    settings.focus();
    if (view) settings.webContents.send("settings:view", view, slot);
    scheduleTreeWarmUp();
    return;
  }
  pendingView = view && slot ? `${view}/${encodeURIComponent(slot)}` : view;
  // Where the player left it (any monitor), else wide enough for guide | gear | character side by
  // side, on the monitor under the mouse, without outgrowing it.
  const saved = restoreBounds(readWindowPrefs(windowPrefsFile()).main, screen.getAllDisplays().map((d) => d.workArea), MAIN_MIN);
  const bounds = saved ?? centredOn(testDisplay()?.workArea ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, { width: 1320, height: 880 });
  settings = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: MAIN_MIN.width,
    minHeight: MAIN_MIN.height,
    title: `${APP_NAME} · ${game().short} · Settings`,
    icon: trayIcon(),
    backgroundColor: "#0b0a09",
    autoHideMenuBar: true,
    // No Windows title bar: the page's own bar is the top of the window (it's the drag area),
    // with the window buttons drawn over its right end in the app's colours.
    ...WINDOW_CHROME,
    titleBarOverlay: { ...WINDOW_CHROME.titleBarOverlay, height: 58 },
    show: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  // No menu bar: with one, Windows uses the Alt key for the menu and the hotkey recorder
  // never sees Alt combinations.
  settings.setMenu(null);
  if (saved?.maximized) settings.maximize();
  rememberMainWindow(settings);
  settings.loadFile(join(RENDERER, "settings.html"), pendingView ? { hash: pendingView } : undefined);
  pendingView = undefined;
  settings.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  settings.on("closed", () => (settings = null));
  settings.on("focus", () => scheduleTreeWarmUp());
  scheduleTreeWarmUp();
}

function fullState() {
  diag.state.hotkey = store.get().hotkey;
  diag.state.poeActive = poeActive;
  const g = game();
  return {
    ...guide.settingsState(store.get().hotkey, poeActive, lastError),
    // Home's Patch impact button: the last Path of Building update's summary, until the report is opened.
    patchNotice: patchNotice?.home(),
    diag: diag.state,
    character: character.state(),
    shell: shellState(),
    price: priceState(),
    hideout: { hotkey: hotkeyFor("hideout"), hotkeyRegistered: diag.state.hideoutHotkeyRegistered === true, hotkeyError: diag.state.hideoutHotkeyError },
    // The tour opens with the main window once per start, until the player hides it.
    tour: { atStart: !SELF_TEST && !hideTour && !tourOpened, hidden: hideTour },
    itemArt: { available: !!ART_SOURCES[g.id], enabled: store.get().itemArt !== false, host: ART_HOSTS[g.id], passiveHost: PASSIVE_ART_HOSTS[g.id] },
    game: { id: g.id, name: g.name, short: g.short, pob: g.pobName, filterFolder: g.filterFolderName, folderHint: myGamesHint(g), other: otherGame().name },
  };
}

/** Settings' Price check section. */
function priceState() {
  const s = store.get();
  return {
    hotkey: priceHotkey(s),
    hotkeyRegistered: diag.state.priceHotkeyRegistered === true,
    hotkeyError: diag.state.priceHotkeyError,
    search: s.priceSearch !== false,
    currency: s.priceCurrency ?? "any",
    margin: s.priceMargin ?? DEFAULT_PRICE_MARGIN,
    margins: PRICE_MARGINS,
    currencies: priceCurrencies(game().id),
    unit: displayUnit(game().id),
    league: effectiveLeague(s.tradeLeague, tradeLeagues().peek(game().id)) ?? null,
  };
}

// ---- Report a problem (report.ts)
/** What must not end up in a public issue: the Windows or Linux user, characters, the guide. */
function personal(): Personal {
  const s = store.get();
  const file = (f?: string) => (f ? [basename(f), basename(f, extname(f))] : []);
  const names = [
    ...(s.characters ?? []).flatMap((c) => [c.sourceLabel, c.account?.name, ...file(c.file)]),
    s.guide?.sourceLabel,
    guide.settingsState("", false).guide?.title,
  ];
  // "Build" is what a build without a name is called.
  return { home: homedir(), user: userInfo().username, names: names.filter((n): n is string => !!n && n !== "Build") };
}

function reportDetails(): Details {
  const d = diag.state;
  const s = store.get();
  const pob = character.state();
  const key = (error: string | undefined, on: boolean | undefined) => error ?? (on ? "on" : `off (${game().name} isn't the active window)`);
  const price = priceHotkey(s);
  const hideout = hideoutHotkey(s);
  const desktop = process.platform === "linux" ? ` (${process.env.XDG_CURRENT_DESKTOP ?? "unknown desktop"}, ${process.env.XDG_SESSION_TYPE ?? "unknown session"})` : "";
  return cleanDetails(
    [
      ["PoEssential", `${app.getVersion()}${app.isPackaged ? "" : " (run from source)"}`],
      ["System", `${osVersion()} ${release()}${desktop}`],
      ["Game", game().name],
      ["Path of Building", `${pob.pobVersion ?? "not found"} (${pob.engineSource === "managed" ? "PoEssential's copy" : "the player's own"}), ${pob.engine.state}${"reason" in pob.engine ? `: ${pob.engine.reason}` : ""}`],
      ["System helper", d.helperLoaded ? "loaded" : `not loaded: ${d.helperError ?? "unknown error"}`],
      [`Item check ${s.hotkey}`, key(d.hotkeyError, d.hotkeyRegistered)],
      ...(price ? ([[`Price check ${price}`, key(d.priceHotkeyError, d.priceHotkeyRegistered)]] as Details) : []),
      ...(hideout ? ([[`Hideout ${hideout}`, key(d.hideoutHotkeyError, d.hideoutHotkeyRegistered)]] as Details) : []),
      ["Last press", d.lastPress ? `${d.lastPress.at}: ${d.lastPress.outcome}` : "none yet"],
    ],
    personal(),
  );
}
/** What the report window last did, for self-tests (which leave the browser and the clipboard alone). */
let lastReport: { url?: string; copied?: string } = {};
async function copyForReport(text: string): Promise<void> {
  if (SELF_TEST) lastReport.copied = text;
  else await clipboard.writeText(text);
}

function pushSettingsState(): void {
  if (settings && !settings.isDestroyed()) settings.webContents.send("settings:state", fullState());
}

// ---- Overlay showing / hiding
let lastHeight = 300;
let showFallback: NodeJS.Timeout | null = null;
/** Where the current panel was put. It only moves up (when it grows) or widens, never jumps around. */
let placed: { x: number; y: number; width: number } | null = null;
/** Two columns: used when one column would be taller than the screen. */
let wide = false;
let shownRequestId: number | undefined;
/** Price check: the tallest its panel has been. It never gets shorter: the mouse would be off it, which closes it. */
let priceHeight: number | undefined;
/** Two-column width, and the narrowest screen worth widening on. */
const WIDE_WIDTH = 940;
const MIN_WIDE_AREA = 700;
/** Self-tests can pretend the screen is shorter, to see the two-column layout. */
const AREA_CAP = Number(arg("--panel-max-height")) || undefined;
/** Self-tests: where the panel opens (default near the top left; `--panel-anchor 200,980` to test low on the screen). */
const PANEL_ANCHOR = ((a) => (a && a.length === 2 && a.every(Number.isFinite) ? { x: a[0]!, y: a[1]! } : { x: 200, y: 120 }))(arg("--panel-anchor")?.split(",").map(Number));
/**
 * Self-tests: `--test-display <name or number>` opens every window on that monitor (by the name
 * Windows shows, e.g. "P2425DE", or 1-based in Electron's order), so a test run stays off the
 * player's main screen. The panel's anchor is then relative to that monitor.
 */
function testDisplay(): Electron.Display | undefined {
  const want = SELF_TEST ? arg("--test-display") : undefined;
  if (!want) return undefined;
  const all = screen.getAllDisplays();
  return all.find((d) => d.label.toLowerCase().includes(want.toLowerCase())) ?? all[Number(want) - 1];
}
const testAnchor = () => {
  const d = testDisplay();
  return d ? { x: d.workArea.x + PANEL_ANCHOR.x, y: d.workArea.y + PANEL_ANCHOR.y } : PANEL_ANCHOR;
};

function showOverlay(payload: OverlayPayload, at?: { x: number; y: number }): void {
  if (!overlay || overlay.isDestroyed()) overlay = createOverlay();
  const isPrice = payload.kind === "price";
  // The old panel's watch would close the new item before it shows; placeAndShow starts a new one.
  if (isPrice) stopCursorWatch();
  else priceCheck?.close();
  priceHeight = isPrice ? 0 : undefined;
  overlayAnchor = at ?? screen.getCursorScreenPoint();
  placed = null;
  wide = false;
  shownRequestId = payload.requestId;
  const shows = (isPrice ? store.get().priceShows : store.get().overlayShows) ?? 0;
  if (!SELF_TEST) store.update(isPrice ? { priceShows: shows + 1 } : { overlayShows: shows + 1 });
  overlay.webContents.send("overlay:show", { ...payload, showHint: shows < HINT_SHOWS, priceHotkey: hotkeyFor("price") });
  // The renderer answers with its height (overlay:resize); the window is placed and shown then.
  // If that answer doesn't come, show it anyway rather than silently doing nothing.
  if (showFallback) clearTimeout(showFallback);
  showFallback = setTimeout(() => {
    diag?.log("overlay-resize-timeout", "showing with the previous size");
    placeAndShow(lastHeight);
  }, 400);
}

function panelArea(anchor: { x: number; y: number }): Electron.Rectangle {
  const a = screen.getDisplayNearestPoint(anchor).workArea;
  return AREA_CAP ? { ...a, height: Math.min(a.height, AREA_CAP) } : a;
}

/** Beside the cursor: right if it fits, else left, else on screen on the roomier side. */
function panelX(area: Electron.Rectangle, anchor: { x: number }, width: number): number {
  const right = anchor.x + 24;
  if (right + width <= area.x + area.width) return right;
  const left = anchor.x - 24 - width;
  if (left >= area.x) return left;
  const roomRight = area.x + area.width - anchor.x;
  return anchor.x - area.x > roomRight ? area.x : area.x + area.width - width;
}

/**
 * Sizes the panel to its content, so it doesn't need a scrollbar (an extra mouse movement in an
 * already busy game):
 *  1. it opens beside the cursor at the height it needs;
 *  2. when it grows (Path of Building's numbers arrive), it moves up just enough to fit;
 *  3. if one column is taller than the whole screen, it widens to two columns (guide | character);
 *  4. only if even that doesn't fit does it scroll.
 * A price check says how tall it may become (`room`), and never widens.
 */
function placeAndShow(height: number, room = 0): void {
  if (showFallback) clearTimeout(showFallback);
  showFallback = null;
  if (!overlay || !overlayAnchor) return;
  // A height that comes in just after the price check closed mustn't open it again.
  if (priceHeight !== undefined && !priceCheck?.isOpen) return;
  lastHeight = height;
  const area = panelArea(overlayAnchor);
  if (priceHeight !== undefined) {
    height = Math.max(priceHeight, height);
    height = priceHeight = panelHeight(area, placed?.y ?? panelTop(area, overlayAnchor.y, height), height, room);
  }
  const bottom = area.y + area.height;

  if (!wide && priceHeight === undefined && height > area.height && area.width >= MIN_WIDE_AREA) {
    // Too tall for one column: widen, and wait for the height of the two-column layout.
    wide = true;
    const width = Math.min(WIDE_WIDTH, area.width);
    placed = null;
    overlay.setBounds({ x: Math.round(panelX(area, overlayAnchor, width)), y: area.y, width, height: area.height });
    overlay.webContents.send("overlay:layout", { requestId: shownRequestId, wide: true, width });
    diag?.log("overlay-wide", { oneColumn: Math.round(height), screen: area.height });
    showFallback = setTimeout(() => placeAndShow(lastHeight), 400);
    return;
  }

  const width = wide ? Math.min(WIDE_WIDTH, area.width) : OVERLAY_WIDTH;
  const h = Math.max(80, Math.min(Math.ceil(height), area.height));
  if (!placed || placed.width !== width) {
    placed = { x: Math.round(panelX(area, overlayAnchor, width)), y: panelTop(area, overlayAnchor.y, h), width };
  } else if (placed.y + h > bottom) {
    placed.y = Math.round(Math.max(area.y, bottom - h));
  }
  overlay.setBounds({ x: placed.x, y: placed.y, width, height: h });
  if (!overlay.isVisible()) overlay.showInactive();
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.moveTop();
  diag?.log("overlay-shown", { visible: overlay.isVisible(), y: placed.y, height: h, width, wide, scrolls: height > h + 1 });
  if (!SELF_TEST) {
    try {
      if (!globalShortcut.isRegistered("Escape")) globalShortcut.register("Escape", () => priceCheck?.escape() || hideOverlay("Esc"));
    } catch {
      /* already registered */
    }
    startCursorWatch();
  }
}

function hideOverlay(reason = "closed"): void {
  priceCheck?.close();
  if (overlay && overlay.isVisible()) {
    overlay.hide();
    diag?.log("overlay-hidden", reason);
  }
  if (globalShortcut.isRegistered("Escape")) globalShortcut.unregister("Escape");
  stopCursorWatch();
  setPanelTakesMouse(false);
}

function stopCursorWatch(): void {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = null;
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
  stopCursorWatch();
  const anchor = overlayAnchor!;
  let state = initialHover();
  cursorTimer = setInterval(() => {
    if (!overlay || !overlay.isVisible()) return;
    const d = decideHover(state, screen.getCursorScreenPoint(), overlay.getBounds(), anchor, Date.now());
    state = d.state;
    setPanelTakesMouse(d.onPanel);
    if (!d.onPanel) priceCheck?.endTyping();
    if (d.close) hideOverlay(d.close);
  }, 50);
}

// ---- The hotkeys: one Ctrl+C and one clipboard read, or one chat command, per press.

/** Linux: KDE's "don't keep this" hint, honoured by Klipper and most clipboard managers. */
const LINUX_PRIVATE_HINT = 'electron application/osclipboard;format="x-kde-passwordManagerHint"';

/** What the user had copied (each entry: MIME type -> data), read in full before the game's copy. */
type ClipboardSnapshot = Record<string, string | Blob | Electron.ClipboardBookmark>[];

async function snapshotClipboard(): Promise<ClipboardSnapshot> {
  try {
    const items = await clipboard.read();
    return await Promise.all(items.map(async (item) => Object.fromEntries(await Promise.all(item.types.map(async (t) => [t, await item.getType(t)] as const)))));
  } catch (err) {
    diag.log("clipboard-snapshot-failed", String(err));
    return [];
  }
}

/** Copies text marked private, so clipboard history and managers skip it. False: it couldn't. */
async function copyPrivately(text: string): Promise<boolean> {
  if (process.platform === "linux") {
    await clipboard.write([new ClipboardItem({ "text/plain": text, [LINUX_PRIVATE_HINT]: "secret" })]);
    return true;
  }
  const hwnd = overlay && !overlay.isDestroyed() ? overlay.getNativeWindowHandle() : undefined;
  return !!hwnd && writePrivateText(text, hwnd.readBigInt64LE(0));
}

/**
 * Puts back what the user had copied. Plain text (what password managers copy) goes back marked
 * private, so it doesn't reappear in Windows clipboard history or cloud sync, or in Linux
 * clipboard managers (Klipper and others skip text with KDE's password-manager hint). Other
 * content (images, formatted text) is restored as it was.
 */
async function restoreClipboard(prev: ClipboardSnapshot): Promise<void> {
  const types = prev.flatMap((item) => Object.keys(item));
  if (!types.length) {
    clipboard.clear();
    return;
  }
  // Plain text, possibly already marked private by a password manager.
  if (isPlainTextOnly(types)) {
    const value = prev[0]?.["text/plain"];
    const text = typeof value === "string" ? value : value instanceof Blob ? await value.text() : "";
    // If that fails the game's text simply stays on the clipboard (never re-published in the open).
    if (!(await copyPrivately(text))) diag.log("clipboard-restore-skipped");
    return;
  }
  await clipboard.write(prev.map((item) => new ClipboardItem(item)));
}

async function readItemFromGame(): Promise<string> {
  const before = clipboardSequence();
  const previous = await snapshotClipboard();
  // Without the system helper there's no change counter: fall back to clearing first.
  if (before === undefined) await clipboard.writeText("");
  const sendStarted = Date.now();
  const sent = await sendItemCopy();
  // Linux waits for the hotkey's key to come up first (platform/linux.ts): how long it took.
  if (process.platform === "linux") diag.log("copy-sent", { sent, ms: Date.now() - sendStarted });
  let text = "";
  for (let waited = 0; waited < 600; waited += 25) {
    await new Promise((r) => setTimeout(r, 25));
    if (before !== undefined && clipboardSequence() === before) continue; // the game hasn't copied yet
    text = await clipboard.readText();
    if (text) break;
  }
  // Only put the old content back if the clipboard still holds what the game just copied
  // (if something else was copied meanwhile, that wins). Nothing copied: nothing was touched.
  if (text && (await clipboard.readText()) === text) {
    try {
      await restoreClipboard(previous);
    } catch (err) {
      diag.log("clipboard-restore-failed", String(err));
    }
  }
  return text;
}

const HIDEOUT_COMMAND = "/hideout";
/**
 * How long the command stays on the clipboard. A game that's slow to paste must not find what the
 * player had copied there instead: that would go out as a chat message.
 */
const CHAT_PASTE_MS = 500;

/** Travels to the hideout: sends the game's own chat command, once. */
async function travelToHideout(): Promise<void> {
  const previous = await snapshotClipboard();
  if (!(await copyPrivately(HIDEOUT_COMMAND))) await clipboard.writeText(HIDEOUT_COMMAND);
  // Never paste anything else into the chat.
  if ((await clipboard.readText()) !== HIDEOUT_COMMAND) {
    diag.press("couldn't copy /hideout, so nothing was sent");
    return;
  }
  const sent = await sendChatPaste(() => isPoe(foregroundWindow()));
  if (sent) await new Promise((r) => setTimeout(r, CHAT_PASTE_MS));
  // As with an item: something copied meanwhile wins.
  if ((await clipboard.readText()) === HIDEOUT_COMMAND) {
    try {
      await restoreClipboard(previous);
    } catch (err) {
      diag.log("clipboard-restore-failed", String(err));
    }
  }
  diag.press(sent ? "sent /hideout to the chat" : "/hideout wasn't sent: the hotkey was held down too long, or the game was no longer in front");
}

/** Tells a message panel that it answers the price check's key. */
const pricing = (which: HotkeyName) => (which === "price" ? { which } : {});
const hotkeyFor = (which: HotkeyName) => ({ check: (s: Settings) => s.hotkey, price: priceHotkey, hideout: hideoutHotkey })[which](store.get());

async function onHotkey(which: HotkeyName): Promise<void> {
  priceCheck?.endTyping();
  if (busy) return;
  // Pressing again shows the item now under the cursor (it replaces the open panel).
  busy = true;
  const hotkey = hotkeyFor(which);
  try {
    diag.log("hotkey-fired", hotkey);
    if (which === "hideout") {
      await travelToHideout();
      return;
    }
    const text = await readItemFromGame();
    if (!/^(Item Class:|Rarity:)/m.test(text)) {
      diag.press(text ? "clipboard had text, but not an item" : "nothing was copied (no item under the cursor, or PoE didn't get Ctrl+C)");
      showOverlay({ kind: "message", title: "No item copied", message: `Hover an item in game, then press ${hotkey}.`, hotkey, ...pricing(which) });
      return;
    }
    // Developers only: keep each copied item to check parsing against real ones.
    if (TEST_FLAGS && process.env.POESSENTIAL_SAVE_ITEMS === "1") {
      const dir = join(paths.gameUserData(), "items-seen");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${Date.now()}.txt`), text);
    }
    const first = text.split(/\r?\n/).slice(0, 3).join(" / ");
    if (which === "price") {
      diag.press(`item copied (${first}) -> price: ${showPrice(text)}`);
      return;
    }
    const payload = guide.check(text, hotkey);
    diag.press(`item copied (${first}) -> ${payload.kind === "result" ? payload.results.map((r) => `${r.slot}: ${r.verdict.label}`).join(", ") : payload.title}`);
    showItemCheck(text, payload);
  } catch (err) {
    diag.press(`error: ${err instanceof Error ? err.message : String(err)}`);
    showOverlay({ kind: "message", title: "Something went wrong", message: String(err instanceof Error ? err.message : err), hotkey, ...pricing(which) });
  } finally {
    busy = false;
    pushSettingsState();
  }
}

/** Manual test outside the game: checks whatever item text is in the clipboard (one read per click). */
async function checkClipboard(which: HotkeyName): Promise<void> {
  const hotkey = hotkeyFor(which);
  const text = await clipboard.readText();
  if (!/^(Item Class:|Rarity:)/m.test(text)) {
    showOverlay({ kind: "message", title: "No item in the clipboard", message: "Copy an item (in game with Ctrl+C, or from PoB/trade), then try again.", hotkey, ...pricing(which) });
    return;
  }
  if (which === "check") {
    showItemCheck(text, guide.check(text, hotkey));
    return;
  }
  try {
    showPrice(text);
  } catch (err) {
    showOverlay({ kind: "message", title: "Something went wrong", message: err instanceof Error ? err.message : String(err), hotkey, which: "price" });
  }
}

/** Opens the price check on an item, from what's here already; the network's answers follow as updates. Returns what kind of item it is. */
function showPrice(text: string, at?: { x: number; y: number }): string {
  const requestId = ++overlaySeq;
  const price = priceCheck!.open(requestId, text);
  showOverlay({ kind: "price", price, requestId, hotkey: hotkeyFor("price") }, at);
  void priceCheck!.start();
  return price.kind;
}

/**
 * Shows the guide check right away, then asks Path of Building what the item would do to the
 * character and updates the panel when it answers (usually well under a second).
 */
function showItemCheck(text: string, guidePayload: OverlayPayload, at?: { x: number; y: number }): Promise<void> {
  const requestId = ++overlaySeq;
  const initial = character.initialSection();
  let payload = guidePayload;
  // No guide (or the guide has no slot for this item) but a character: PoB alone decides.
  if (payload.kind === "message" && initial && /^(No guide yet|Nothing to compare)$/.test(payload.title)) {
    payload = {
      kind: "result",
      loadout: "",
      guide: "",
      results: [],
      hotkey: payload.hotkey,
      noGuide: true,
      ...(payload.title === "Nothing to compare" ? { guideNote: payload.message } : {}),
    };
  }
  const facts = payload.kind === "result" ? guideFacts(payload.results[0]) : undefined;
  // What kind of item it is, in words ("buckler"), for the no-slot verdict.
  let kind = "an item like this";
  try {
    const cls = parseItemText(text).itemClass?.toLowerCase();
    // "Bucklers" -> "a buckler"; boots and gloves stay as they are.
    if (cls) kind = /^(boots|gloves)$/.test(cls) ? cls : ((w) => `${/^[aeiou]/.test(w) ? "an" : "a"} ${w}`)(cls.replace(/s$/, ""));
  } catch {
    /* keep the plain words */
  }
  const verdictFor = (pob?: PobSection): Verdict => {
    // Neither the guide's gear nor the character has a slot for it: say so plainly, it isn't for this build.
    if (payload.kind === "result" && payload.noGuide && pob?.noSlot) {
      const who = pob.comparing === "guide" ? "the guide build" : "your character";
      const reason = payload.guideNote ? `Neither the guide's gear nor ${who} uses ${kind}.` : `${who.charAt(0).toUpperCase()}${who.slice(1)} doesn't use ${kind}.`;
      return { action: "skip", title: "Not for this build", reason, tone: "dim" };
    }
    if (payload.kind === "result" && payload.noGuide && pob && pob.state !== "loading" && pob.state !== "ready") {
      return { action: "maybe", title: "Unknown", reason: pob.message ?? "Path of Building couldn't check it", tone: "dim" };
    }
    return decideVerdict(facts, pob?.impact, pob?.state === "loading", pob?.pair);
  };
  let item: OverlayPayload["item"];
  try {
    const p = parseItemText(text);
    const flags = [
      p.corrupted ? "Corrupted" : "",
      p.mirrored ? "Mirrored" : "",
      p.fractured ? "Fractured" : "",
      p.synthesised ? "Synthesised" : "",
      p.unidentified ? "Unidentified" : "",
      ...p.influences.map((i) => ({ exarch: "Searing Exarch", eater: "Eater of Worlds" })[i] ?? i.charAt(0).toUpperCase() + i.slice(1)),
    ].filter(Boolean);
    item = {
      name: p.name,
      ...(p.baseType && p.baseType !== p.name ? { baseType: p.baseType } : {}),
      rarity: p.rarity,
      ...(p.itemLevel !== undefined ? { itemLevel: p.itemLevel } : {}),
      ...(p.quality ? { quality: p.quality } : {}),
      ...(p.sockets ? { sockets: p.sockets } : {}),
      ...(flags.length ? { flags } : {}),
      facts: itemFacts(p),
    };
  } catch {
    item = undefined;
  }
  const best = payload.kind === "result" ? payload.results[0] : undefined;
  const hunt = best ? gapService?.huntNote(best) : undefined;
  const full: OverlayPayload = {
    ...payload,
    requestId,
    ...(hunt ? { hunt } : {}),
    ...(item ? { item } : {}),
    ...(initial ? { pob: initial } : {}),
    ...(payload.kind === "result" ? { verdict: verdictFor(initial) } : {}),
  };
  showOverlay(full, at);
  if (payload.kind !== "result" || !initial || initial.state === "none" || initial.state === "error") return Promise.resolve();
  const preferred = payload.results[0]?.slot;
  const started = Date.now();
  return character.compare(text, preferred, checkedHands(payload.results)).then((pob) => {
    diag.log("pob-compare", { ms: Date.now() - started, state: pob.state, slot: pob.impact?.slot, summary: pob.impact?.summary, message: pob.message });
    if (requestId !== overlaySeq || !overlay || overlay.isDestroyed()) return;
    overlay.webContents.send("overlay:update", { requestId, pob, verdict: verdictFor(pob) });
  });
}

/** Turns a key on while the game is in front, and off otherwise. Each on its own: one being taken doesn't stop the other. */
function syncHotkey(which: HotkeyName): void {
  const wanted = poeActive ? hotkeyFor(which) : "";
  if (wanted === hotkeyRegistered[which]) return;
  if (hotkeyRegistered[which]) globalShortcut.unregister(hotkeyRegistered[which]);
  hotkeyRegistered[which] = "";
  let error: string | undefined;
  if (wanted) {
    try {
      if (globalShortcut.register(wanted, () => void onHotkey(which))) {
        hotkeyRegistered[which] = wanted;
        diag.log("hotkey-registered", wanted);
      } else {
        error = `${wanted} is taken: another program (e.g. Awakened PoE Trade) already uses it.`;
        diag.log("hotkey-register-failed", wanted);
      }
    } catch (err) {
      error = `"${wanted}" isn't a valid hotkey.`;
      diag.log("hotkey-invalid", { wanted, err: String(err) });
    }
  } else {
    diag.log("hotkey-unregistered");
  }
  const registered = !!hotkeyRegistered[which];
  if (which === "check") Object.assign(diag.state, { hotkeyRegistered: registered, hotkeyError: error });
  else Object.assign(diag.state, { [`${which}HotkeyRegistered`]: registered, [`${which}HotkeyError`]: error });
}

function syncHotkeys(): void {
  for (const which of HOTKEY_NAMES) syncHotkey(which);
}

/** A guide update was taken: everything that uses the guide catches up. */
function afterGuideUpdate(): void {
  lastError = undefined;
  character.targetChanged();
  updateTray();
  diag.log("guide-updated", { source: store.get().guide?.sourceLabel });
}

/**
 * Looks for guide updates now and then (see GUIDE_AUTO_CHECK_MS for how often a guide is actually
 * downloaded). The first look waits a little, so starting the app doesn't add to the downloads
 * PoB and the item pictures make.
 */
function watchGuideUpdates(): void {
  const look = async () => {
    if (!guide.dueForAutoCheck()) return;
    const promise = guide.refetch(false);
    pushSettingsState();
    const res = await promise;
    diag.log("guide-check", { status: res.status });
    if (res.status === "updated") {
      afterGuideUpdate();
      if (settings && !settings.isDestroyed()) settings.webContents.send("settings:guide-check", res);
    }
    pushSettingsState();
  };
  setTimeout(() => void look(), 2 * 60 * 1000);
  setInterval(() => void look(), 15 * 60 * 1000);
}

/** Polls which window is in front, so the hotkey only exists while PoE is focused. */
function watchForeground(): void {
  let lastExe = "";
  setInterval(() => {
    const fg = foregroundWindow();
    const active = isPoe(fg);
    const exe = exeName(fg);
    priceCheck?.frontIs(exe);
    // Shown live in Troubleshooting, but not written to the log: only the game's focus is.
    if (exe !== lastExe) {
      lastExe = exe;
      diag.state.foregroundExe = exe;
      pushSettingsState();
    }
    if (active !== poeActive) {
      poeActive = active;
      diag.log(active ? "poe-focused" : "poe-unfocused");
      if (!active) hideOverlay("Path of Exile is no longer the active window");
      if (!active) showUpdatePrompt();
      // Out of the game: a patch report that waited for that can run or show now.
      if (!active) schedulePatchNotice(3000);
      syncHotkeys();
      updateTray();
      pushSettingsState();
      // Read the game data now, so the first key press doesn't wait for it.
      if (active) setTimeout(() => priceCheck?.warm(), 0);
    }
  }, 300);
}

function updateTray(): void {
  if (!tray) return;
  const g = guide.settingsState(store.get().hotkey, poeActive).guide;
  tray.setToolTip(`${APP_NAME} · ${game().short}\n${g ? `${g.title} · ${g.current.label}` : "No guide imported"}\n${poeActive ? `Active: press ${store.get().hotkey} on an item` : `Waiting for ${game().name}`}`);
  const loadoutItems: Electron.MenuItemConstructorOptions[] = (g?.loadouts ?? []).map((l) => ({
    label: l.label,
    type: "radio",
    checked: g?.selection.kind === "loadout" && g.selection.key === l.key,
    click: () => {
      guide.select({ kind: "loadout", key: l.key });
      character.targetChanged();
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
      { label: `${APP_NAME} · ${game().name}`, enabled: false },
      { label: poeActive ? `Active: ${store.get().hotkey} on an item` : `Waiting for ${game().name}…`, enabled: false },
      { type: "separator" },
      { label: "Settings…", click: () => openSettings() },
      { label: "Item targets…", click: () => openSettings("targets") },
      { label: "Start screen…", click: () => openSettings("start") },
      { label: "Loadout", submenu: loadoutItems.length ? loadoutItems : [{ label: "Import a guide first", enabled: false }] },
      { label: "Character", submenu: characterItems.length ? characterItems : [{ label: "Add one in Settings", enabled: false }] },
      { label: "Check item in clipboard", click: () => void checkClipboard("check") },
      { type: "separator" },
      { label: `Switch to ${otherGame().name}`, click: () => switchGame(otherGame().id) },
      { label: "Ask which game at start", type: "checkbox", checked: !rememberGame, click: (mi) => setRememberGame(!mi.checked) },
      { type: "separator" },
      { label: DISCLAIMER, enabled: false },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
}

/** Checks that Windows accepts a hotkey right now (valid and not taken by another program). */
function tryHotkey(accel: string): string | undefined {
  if (Object.values(hotkeyRegistered).includes(accel)) return undefined;
  try {
    if (!globalShortcut.register(accel, () => undefined)) return `${accel} is already used by another program (e.g. Awakened PoE Trade). Pick another.`;
    globalShortcut.unregister(accel);
    return undefined;
  } catch {
    return `"${accel}" isn't a key combination ${process.platform === "win32" ? "Windows" : "the system"} can use as a hotkey.`;
  }
}

function registerIpc(): void {
  handleSettings("settings:get", () => fullState());
  handleSettings("settings:import", async (input: string) => {
    try {
      await guide.importGuide(String(input ?? ""));
      lastError = undefined;
      character.targetChanged();
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    updateTray();
    return fullState();
  });
  // ---- Loot filter
  handleSettings("filter:state", () => lootFilters.state());
  handleSettings("filter:options", (opts: unknown) => {
    lootFilters.setOptions(opts);
    return lootFilters.state();
  });
  handleSettings("filter:bases", () => lootFilters.bases());
  handleSettings("filter:preview", (opts: unknown) => lootFilters.previewLooks(opts));
  handleSettings("filter:preview-adjust", (opts: unknown) => lootFilters.previewAdjust(opts));
  handleSettings("filter:base", (name: unknown, on: unknown) => {
    lootFilters.setBase(name, on);
    return lootFilters.state();
  });
  handleSettings("filter:reset-picks", (undo: unknown) => {
    if (undo === true) lootFilters.undoPicks();
    else lootFilters.resetPicks();
    return lootFilters.state();
  });
  handleSettings("filter:reset", (undo: unknown) => {
    if (undo === true) lootFilters.undoReset();
    else lootFilters.resetAll();
    return lootFilters.state();
  });
  handleSettings("filter:write", () => {
    lootFilters.write();
    return lootFilters.state();
  });
  handleSettings("filter:open-folder", async () => {
    const folder = lootFilters.folder();
    if (isFolder(folder)) await shell.openPath(folder);
    return lootFilters.state();
  });
  handleSettings("filter:locate", async () => {
    const opts: Electron.OpenDialogOptions = { title: `Find ${game().name}'s folder (${myGamesHint(game())})`, properties: ["openDirectory"], defaultPath: lootFilters.folder() };
    const res = settings && !settings.isDestroyed() ? await dialog.showOpenDialog(settings, opts) : await dialog.showOpenDialog(opts);
    if (!res.canceled && res.filePaths[0]) lootFilters.setFolder(res.filePaths[0]);
    return lootFilters.state();
  });
  handleSettings("settings:compare-with", (v: unknown) => {
    character.setCompareWith(v === "guide" ? "guide" : v === "character" ? "character" : "auto");
    return fullState();
  });
  handleSettings("settings:select", (raw: unknown) => {
    const selection = validSelection(raw);
    if (!selection) return fullState();
    guide.select(selection);
    character.targetChanged();
    updateTray();
    return fullState();
  });
  handleSettings("settings:level", (level: number | null) => {
    guide.setLevel(typeof level === "number" && level > 0 ? Math.min(100, Math.round(level)) : undefined);
    character.targetChanged();
    updateTray();
    return fullState();
  });
  // `name`: "price" or "hideout" for those keys, which can also be removed (""); otherwise the item check's.
  handleSettings("settings:hotkey", (accel: string, name: unknown) => {
    const which: HotkeyName = name === "price" || name === "hideout" ? name : "check";
    const wanted = String(accel || "").trim();
    const other = wanted ? HOTKEY_NAMES.find((n) => n !== which && sameHotkey(wanted, hotkeyFor(n))) : undefined;
    const taken = other ? `${wanted} is already your ${HOTKEY_LABELS[other]} key. Pick another.` : undefined;
    const problem = taken ?? (wanted ? tryHotkey(wanted) : which === "check" ? "Press a key combination first." : undefined);
    if (problem) {
      diag.log("hotkey-rejected", { wanted, problem });
      return { ...fullState(), hotkeyProblem: problem };
    }
    store.update(which === "check" ? { hotkey: wanted } : { [`${which}Hotkey`]: wanted });
    diag.log("hotkey-changed", wanted);
    if (which !== "check") diag.state[`${which}HotkeyError`] = undefined;
    if (hotkeyRegistered[which]) globalShortcut.unregister(hotkeyRegistered[which]);
    hotkeyRegistered[which] = "";
    syncHotkeys();
    updateTray();
    return fullState();
  });
  handleSettings("report:info", () => ({ details: reportDetails(), log: recentLog(diag.state.logFile, personal()) }));
  handleSettings("report:copy-log", async () => {
    const log = recentLog(diag.state.logFile, personal());
    if (log) await copyForReport(log);
    return !!log;
  });
  // Opens the filled-in issue in the browser; nothing is sent until the player submits it there.
  handleSettings("report:open", async (kind: unknown, text: unknown) => {
    if (!isReportKind(kind) || typeof text !== "string") return { ok: false };
    const { url, paste } = reportLink(kind, text, reportDetails());
    try {
      if (paste) await copyForReport(paste);
      if (SELF_TEST) lastReport.url = url;
      else await shell.openExternal(url);
      return { ok: true, pasted: !!paste };
    } catch (err) {
      diag.log("report-open-failed", String(err));
      return { ok: false };
    }
  });
  handleSettings("settings:check-clipboard", (name: unknown) => checkClipboard(name === "price" ? "price" : "check"));
  handleSettings("settings:price-search", (on: unknown) => {
    store.update({ priceSearch: on === true });
    return fullState();
  });
  handleSettings("settings:price-currency", (currency: unknown) => {
    const valid = validPriceCurrency(currency);
    if (valid) store.update({ priceCurrency: valid });
    return fullState();
  });
  handleSettings("settings:price-margin", (margin: unknown) => {
    const valid = validPriceMargin(margin);
    if (valid !== undefined) store.update({ priceMargin: valid });
    return fullState();
  });
  const characterAction = async (fn: () => Promise<void>) => {
    try {
      await fn();
      lastError = undefined;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    return fullState();
  };
  handleSettings("settings:character-import", (input: string) => characterAction(() => character.importFromInput(String(input ?? ""))));
  handleSettings("settings:character-file", (file: string) => characterAction(() => character.importFromPobBuilds(String(file ?? ""))));
  // PoE2: the character Path of Building downloaded from the account last (no input from the page).
  handleSettings("settings:character-account", () => characterAction(() => character.importFromAccount()));
  handleSettings("settings:character-open", async () => {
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
  handleSettings("settings:character-select", (id: string) => characterAction(() => character.select(String(id))));
  handleSettings("settings:character-remove", (id: string) => {
    character.remove(String(id));
    return fullState();
  });
  // The PoB folder decides which lua51.dll is loaded, so it can only be picked in the system
  // folder dialog (no path is accepted from the page), and only on a local drive.
  handleSettings("settings:pob-locate", async () => {
    const opts: Electron.OpenDialogOptions = { title: "Find your Path of Building folder", properties: ["openDirectory"] };
    const res = settings && !settings.isDestroyed() ? await dialog.showOpenDialog(settings, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths[0]) return fullState();
    lastError = character.setPobDir(res.filePaths[0])
      ? undefined
      : process.platform === "linux"
        ? `That folder isn't a Path of Building install on this PC. Pick the folder that has Launch.lua in it (the Path of Building Flatpak's is ~/.var/app/community.pathofbuilding.PathOfBuilding/data/${game().id === "poe2" ? "RustyPathOfBuilding2" : "RustyPathOfBuilding1"}; network folders aren't used).`
        : "That folder isn't a Path of Building install on this PC. Pick the folder that has Path of Building.exe in it (network folders aren't used).";
    return fullState();
  });
  handleSettings("settings:engine-source", async (source: unknown) => {
    character.setEngineSource(source === "install" ? "install" : "managed");
    lastError = undefined;
    return fullState();
  });
  handleSettings("settings:dps", async (focus: unknown) => {
    const f = focus && typeof focus === "object" ? (focus as Record<string, unknown>) : {};
    const skill = typeof f.skill === "string" && f.skill.length <= 100 ? f.skill : undefined;
    character.setDpsFocus({ mode: f.mode === "skill" ? "skill" : "full", ...(skill ? { skill } : {}) });
    return fullState();
  });
  handleSettings("settings:engine-check", async () => {
    await character.checkEngineNow();
    return fullState();
  });
  handleSettings("settings:startup", (enabled: unknown) => {
    setStartup(enabled === true);
    return fullState();
  });
  handleSettings("settings:auto-updates", (on: unknown) => {
    setAutoUpdates(on === true);
    return fullState();
  });
  handleSettings("settings:update-check", async () => {
    await checkForUpdatesNow();
    return fullState();
  });
  handleSettings("settings:update-install", () => {
    installUpdate();
    return fullState();
  });
  handleSettings("settings:guide-refetch", async () => {
    const promise = guide.refetch(true);
    pushSettingsState(); // shows "Checking…"
    const res = await promise;
    if (res.status === "updated") afterGuideUpdate();
    return { ...fullState(), guideCheck: res };
  });
  handleSettings("settings:guide-auto-update", (on: unknown) => {
    guide.setAutoUpdate(on === true);
    return fullState();
  });
  handleSettings("settings:guide-undo", () => {
    lastError = guide.undoImport() ? undefined : "There's no earlier guide to go back to.";
    character.targetChanged();
    updateTray();
    return fullState();
  });
  handleSettings("settings:character-restore", () => characterAction(() => character.restore()));
  handleSettings("settings:level-from-character", () => {
    const level = character.state().active?.level;
    const notice = level ? guide.matchLevel(level) : "Your character's level isn't known yet.";
    character.targetChanged();
    updateTray();
    return { ...fullState(), notice };
  });
  // ---- Item targets (slot editor)
  const slotName = (v: unknown) => String(v ?? "").slice(0, 60);
  const targetsChanged = () => {
    updateTray();
    pushSettingsState();
    return guide.editorState();
  };
  handleSettings("targets:get", () => guide.editorState());
  handleSettings("targets:catalog", (slot: string) => slotCatalog(slotName(slot)));
  handleSettings("targets:set-slot", (slot: string, target: unknown) => {
    guide.setSlot(slotName(slot), target);
    return targetsChanged();
  });
  handleSettings("targets:reset-slot", (slot: string) => {
    guide.resetSlot(slotName(slot));
    return targetsChanged();
  });
  handleSettings("targets:clear-slot", (slot: string) => {
    guide.clearSlot(slotName(slot));
    return targetsChanged();
  });
  handleSettings("targets:mode", (mode: string) => {
    guide.setMode(mode === "custom" ? "custom" : "guide");
    return targetsChanged();
  });
  // Search the trade site: the slot's saved target, with the stats and bases the player ticked.
  handleSettings("targets:trade", (slot: unknown, keys: unknown, bases: unknown) => {
    const list = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length <= 200).slice(0, max) : []);
    return openTradeSearches(
      undefined,
      () => targetTradeQueries(guide.slotTarget(slotName(slot)), { keys: list(keys, 40), bases: list(bases, 10), status: store.get().tradeStatus }, game().id === "poe1"),
      "Tick a stat or a base to search for.",
      "targets-trade",
    );
  });
  // Which listings Item targets' searches show (the trade site's Status filter): read, or set and read.
  handleSettings("targets:trade-status", (status: unknown) => tradeStatusPick(status));
  // The League dropdown: a pick is saved at once (Guide gap's searches use it too).
  handleSettings("targets:trade-league", (league: unknown) => tradeLeaguePick(league));
  handleSettings("targets:copy-guide", () => {
    guide.copyGuideToCustom();
    return targetsChanged();
  });
  // ---- PoE2 Build Planner folder
  handleSettings("guide:planner", () => plannerState());
  handleSettings("guide:planner-import", async (key: unknown) => {
    try {
      const k = String(key ?? "").slice(0, 600);
      const g = plannerState().guides.find((x) => x.key === k);
      await guide.importGuideFiles(plannerFiles(k), g?.name ?? "Build Planner");
      lastError = undefined;
      character.targetChanged();
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    updateTray();
    return fullState();
  });
  handleSettings("guide:planner-open", async () => {
    const folder = plannerFolder();
    if (isFolder(folder)) await shell.openPath(folder);
    return plannerState();
  });
  handleSettings("settings:item-art", (v: unknown) => {
    store.update({ itemArt: v === true });
    return fullState();
  });
  handleSettings("settings:tier-slack", (v: unknown) => {
    guide.setTierSlack(v === 0 || v === 1 || v === 2 ? v : 2);
    return fullState();
  });
  handleSettings("settings:switch-game", () => {
    switchGame(otherGame().id);
    return fullState();
  });
  handleSettings("setup:done", () => {
    guide.setupDone();
    return fullState();
  });
  handleSettings("tour:shown", () => {
    tourOpened = true;
    return true;
  });
  handleSettings("tour:hide", (hidden: unknown) => {
    hideTour = hidden === true;
    setTourHidden(app.getPath("userData"), hideTour);
    return fullState();
  });
  // `room`: how tall a price check may become (left out by the item check).
  ipcMain.on("overlay:resize", (e: IpcMainEvent, height: unknown, room: unknown) => {
    if (!fromPage(e, overlay, "overlay.html")) return refused("overlay:resize");
    const pixels = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(Number(v), 10_000) : undefined);
    placeAndShow(pixels(height) ?? 200, pixels(room));
  });
  // The price check: what the player did on the panel (checked against the open item in price/service.ts).
  ipcMain.on("overlay:price", (e: IpcMainEvent, action: unknown) => {
    if (!fromPage(e, overlay, "overlay.html")) return refused("overlay:price");
    priceCheck?.act(action);
  });
}

/** True when an IPC message comes from our own page, in the main frame of the window we expect. */
function fromPage(e: IpcMainInvokeEvent | IpcMainEvent, win: BrowserWindow | null, page: string): boolean {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return false;
  const frame = e.senderFrame;
  if (!frame || frame.parent) return false;
  try {
    const url = new URL(frame.url);
    return url.protocol === "file:" && fileURLToPath(url).toLowerCase() === join(RENDERER, page).toLowerCase();
  } catch {
    return false;
  }
}

function refused(channel: string): void {
  diag.log("ipc-refused", channel);
}

/** Registers a Settings-window call; anything else asking is refused. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function handleSettings(channel: string, fn: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
    if (!fromPage(e, settings, "settings.html")) {
      refused(channel);
      throw new Error("Not allowed.");
    }
    return fn(...args);
  });
}

async function selfTest(): Promise<void> {
  const shots = arg("--shots") ?? join(tmpdir(), "poe-overlay-shots");
  mkdirSync(shots, { recursive: true });
  const log: unknown[] = [];
  const guideArg = arg("--guide");
  if (guideArg) await guide.importGuide(readFileSync(guideArg, "utf8"));
  // --guide-planner: the newest guide in the game's Build Planner folder (read only).
  if (argv.includes("--guide-planner")) {
    const p = plannerState();
    const g = p.guides[0];
    if (g) await guide.importGuideFiles(plannerFiles(g.key), g.name);
    log.push({ planner: g ? { name: g.name, variants: g.variants } : "no .build files", folder: p.folder });
  }
  const characterArg = arg("--character");
  if (characterArg) {
    const t = Date.now();
    await character.importFromInput(readFileSync(characterArg, "utf8"));
    log.push({ characterLoadMs: Date.now() - t, engine: character.state().engine });
  }
  const loadoutArg = arg("--loadout");
  // A loadout key, or just its name ("Live Gear"): Chromium won't start with "title:…" arguments.
  if (loadoutArg) guide.select({ kind: "loadout", key: loadoutArg.includes(":") ? loadoutArg : `title:${loadoutArg}` });
  // "My own list" mode, started from the guide's gear, with one slot changed.
  if (argv.includes("--custom-list")) {
    guide.copyGuideToCustom();
    guide.setSlot("Helmet", {
      baseTypes: ["Lion Pelt"],
      stats: [
        { key: "pseudo.total_life", label: "+# total maximum Life", min: 70, priority: "must" },
        { key: "pseudo.total_elemental_resistance", label: "+#% total Elemental Resistance", min: 60, priority: "nice" },
      ],
      niceAtLeast: 1,
    });
  }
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
    const pobDone = showItemCheck(text, payload, testAnchor());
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
  const priceItems = argv.flatMap((a, i) => (a === "--price-item" ? [argv[i + 1]!] : []));
  if (priceItems.length) log.push({ price: await priceSelfTest(shots, priceItems) });
  // A plain message panel too (what a miss looks like).
  hideOverlay("self-test");
  await new Promise((r) => setTimeout(r, 300));
  showOverlay({ kind: "message", title: "No item copied", message: `Hover an item in game, then press ${store.get().hotkey}.`, hotkey: store.get().hotkey }, testAnchor());
  await new Promise((r) => setTimeout(r, 700));
  const mOut = join(shots, "overlay-message.png");
  writeFileSync(mOut, (await overlay.webContents.capturePage()).toPNG());
  log.push({ shot: mOut });
  openSettings();
  await new Promise<void>((r) => settings!.webContents.once("did-finish-load", () => setTimeout(r, 600)));
  // Item pictures download on first use (a fresh cache here): wait until they stop arriving.
  for (let last = -1, same = 0, t = Date.now(); Date.now() - t < 12_000 && same < 3; ) {
    await new Promise((r) => setTimeout(r, 500));
    const n = Number(await settings!.webContents.executeJavaScript('document.querySelectorAll(".gslot.has-art").length'));
    same = n === last ? same + 1 : 0;
    last = n;
  }
  const sImg = await settings!.webContents.capturePage();
  const sOut = join(shots, "settings.png");
  writeFileSync(sOut, sImg.toPNG());
  // Which monitor the windows opened on (--test-display).
  const onDisplay = (w: BrowserWindow | null) => (w && !w.isDestroyed() ? { bounds: w.getBounds(), display: screen.getDisplayMatching(w.getBounds()).label } : undefined);
  log.push({ shot: sOut, windows: { settings: onDisplay(settings), overlay: onDisplay(overlay), gap: onDisplay(gapWindow), patch: onDisplay(patchWindow) } });
  // The first gem's hover card, with Path of Building's text (it may still be starting).
  const gemCard = await settings!.webContents.executeJavaScript(`(async () => {
    const gem = document.querySelector(".gem");
    if (!gem) return null;
    const t = Date.now();
    gem.dispatchEvent(new MouseEvent("mouseenter"));
    const tip = document.getElementById("gear-tip");
    while (/^Reading/.test(tip.querySelector(".gem-wait")?.textContent ?? "") && Date.now() - t < 60000) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 200));
    return { ms: Date.now() - t, text: tip.innerText.slice(0, 400) };
  })()`);
  const gOut = join(shots, "settings-gem.png");
  writeFileSync(gOut, (await settings!.webContents.capturePage()).toPNG());
  await settings!.webContents.executeJavaScript('document.querySelector(".gem")?.dispatchEvent(new MouseEvent("mouseleave"))');
  log.push({ shot: gOut, gemCard });
  // The report dialog's buttons sit below the title bar, where Windows doesn't take the clicks
  // (its drag area and window buttons are above every page element).
  const reportHead = await settings!.webContents.executeJavaScript(`(async () => {
    const d = document.getElementById("report-dialog");
    if (!d) return null;
    d.showModal();
    await new Promise((r) => setTimeout(r, 300));
    const bar = navigator.windowControlsOverlay?.getTitlebarAreaRect?.();
    const appbar = document.querySelector(".appbar")?.getBoundingClientRect();
    const titleBottom = Math.max(bar?.bottom ?? 0, appbar?.bottom ?? 0);
    const buttons = ["report-window", "report-close"].map((id) => document.getElementById(id).getBoundingClientRect());
    d.close();
    return { titleBottom, buttonsTop: Math.min(...buttons.map((b) => b.top)), clear: buttons.every((b) => b.top >= titleBottom) };
  })()`, true);
  log.push({ reportHead });
  // The loot filter: the page as it opens, and a file really written (only with --filter-folder: a scratch one).
  settings!.webContents.send("settings:view", "filter");
  await new Promise((r) => setTimeout(r, 900));
  const fOut = join(shots, "settings-filter.png");
  writeFileSync(fOut, (await settings!.webContents.capturePage()).toPNG());
  const filterPage = await settings!.webContents.executeJavaScript(`(async () => {
    const $ = (s) => document.querySelector(s);
    const size = () => [".fb-own", ".fb-rest", ".fb-save"].map((s) => { const r = $(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(","); }).join(" ");
    const before = size();
    const said = [$(".fb-status").textContent];
    if (${arg("--filter-folder") ? "true" : "false"}) {
      const press = async (s) => { $(s).click(); await new Promise((r) => setTimeout(r, 600)); said.push($(".fb-status").textContent); };
      await press(".fb-create");
      // Without rares: the file is out of date until it is updated, and then has no rule of ours for them.
      await press("#filter-rarity-rare");
      await press(".fb-create");
      // Blue items get a look of their own: a rule apart from the white ones.
      $("[data-rarity=Magic]").click();
      $("#fb-l-border").value = "#5577ff";
      $("#fb-l-border").dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 600));
      said.push($(".fb-status").textContent);
      // A base left out by hand: Reset bases takes back that alone, and is its own undo.
      const picks = async (s) => { if (s) await press(s); const f = await poeSettings.filterState(); said.push([f.options.skipped.length, f.picksReset, f.options.looks.baseMagic?.border].join(" ")); };
      $(".fb-own-links .btn").click();
      await picks(".fb-p-list input");
      $(".fb-own .fb-done").click();
      await picks(".fb-picks-reset");
      await picks(".fb-picks-reset");
      // Reset all takes that look back and leaves Rare unticked; pressed again, it undoes itself.
      await press(".fb-reset-all");
      await press(".fb-reset-all");
      await press(".fb-create");
    }
    return { shows: document.querySelectorAll(".fb-ex-shows li").length, hides: document.querySelectorAll(".fb-ex-hides li").length, said, sameSize: before === size() };
  })()`, true);
  log.push({ shot: fOut, filterPage, filterFile: lootFilters.state().file, rarities: lootFilters.options().rarities, looks: lootFilters.options().looks });
  // The other views: the slot editor and the start screen.
  for (const view of ["targets", "start"] as const) {
    settings!.webContents.send("settings:view", view);
    await new Promise((r) => setTimeout(r, 900));
    const out = join(shots, `settings-${view}.png`);
    writeFileSync(out, (await settings!.webContents.capturePage()).toPNG());
    log.push({ shot: out });
  }
  // Report a problem: the real details and log, and the link and clipboard text it would use.
  await settings!.webContents.executeJavaScript(
    `(async () => { document.querySelector("[data-feedback=bug]").click(); await new Promise((r) => setTimeout(r, 600)); document.getElementById("feedback-text").value = "Self-test report"; document.getElementById("feedback-copy").click(); await new Promise((r) => setTimeout(r, 200)); document.getElementById("feedback-open").click(); await new Promise((r) => setTimeout(r, 400)); })()`,
    true,
  );
  const rOut = join(shots, "settings-report.png");
  const rPng = await capturePng(settings!);
  if (rPng) writeFileSync(rOut, rPng);
  const status = (await settings!.webContents.executeJavaScript('(() => { const s = document.getElementById("feedback-status").textContent; document.getElementById("feedback-dialog").close(); return s; })()', true)) as string;
  log.push({ shot: rOut, report: { ...lastReport, status } });
  // The tour (it doesn't open by itself in a self-test): its first screen, and the video in full
  // screen (the one permission the window may have).
  settings!.webContents.send("settings:view", "start");
  await settings!.webContents.executeJavaScript('document.getElementById("tour-open").click()', true);
  await new Promise((r) => setTimeout(r, 1500));
  const tOut = join(shots, "settings-tour.png");
  writeFileSync(tOut, (await settings!.webContents.capturePage()).toPNG());
  const video = (await settings!.webContents.executeJavaScript(
    '(async () => { const v = document.getElementById("tour-video"); await new Promise((r) => (v.readyState >= 2 ? r() : (v.onloadeddata = v.onerror = r))); document.getElementById("tour-expand").click(); await new Promise((r) => setTimeout(r, 900)); const full = document.fullscreenElement === v; if (full) await document.exitFullscreen(); return { src: v.currentSrc.split("/").slice(-3).join("/"), loaded: v.readyState >= 2, playing: !v.paused, seconds: Math.round(v.duration), fullScreen: full }; })()',
    true,
  )) as Record<string, unknown>;
  // "Don't show this at start" is kept for the next start (game.json, in this test's own folder).
  await settings!.webContents.executeJavaScript('document.getElementById("tour-hide").click(); document.getElementById("tour").close()', true);
  await new Promise((r) => setTimeout(r, 300));
  log.push({ shot: tOut, tourVideo: video, tourHiddenAtNextStart: tourHidden(app.getPath("userData")) });
  // --tree: the Passive tree with real PoB (both builds, an allocation, hover, reset, comparison).
  if (argv.includes("--tree") && treeService) log.push({ tree: await treeSelfTest(shots) });
  // --gap: the Guide gap report with real PoB (needs --character and --guide), and its window.
  if (argv.includes("--gap") && gapService) log.push({ gap: await gapSelfTest(shots) });
  // --patch: the Patch impact report with real PoB (needs two installed managed engines, --managed-engine).
  if (argv.includes("--patch") && patchService) log.push({ patch: await patchSelfTest(shots) });
  // --patch-notice: the after-update notice (report in the background, notification, Home's summary).
  if (argv.includes("--patch-notice") && patchNotice) {
    await patchNotice.check();
    const home = patchNotice.home();
    openSettings();
    settings?.webContents.send("settings:view", "setup");
    await new Promise((res) => setTimeout(res, 1500));
    const button = await settings?.webContents.executeJavaScript('(() => { const b = document.getElementById("patch-open"); return b ? { text: b.textContent, notice: b.classList.contains("notice"), hidden: b.hidden } : null; })()', true);
    const shot = join(shots, "settings-patch-notice.png");
    const png = settings ? await capturePng(settings) : undefined;
    if (png) writeFileSync(shot, png);
    openPatchWindow();
    await new Promise((res) => setTimeout(res, 800));
    patchWindow?.close();
    log.push({ patchNotice: { home, notifications: testNotifications, button, afterOpening: patchNotice.home() ?? null, shot } });
  }
  // The game chooser shown at start.
  void chooseGame(game().id);
  await new Promise((r) => setTimeout(r, 900));
  const chooser = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("chooser.html"));
  if (chooser) {
    const cOut = join(shots, "chooser.png");
    const cPng = await capturePng(chooser);
    if (cPng) writeFileSync(cOut, cPng);
    log.push({ shot: cOut });
    chooser.close();
  }
  console.log(JSON.stringify({ selfTest: "ok", results: log }, null, 2));
  // --hold keeps the last overlay and the settings window open (for design reviews / DevTools).
  if (argv.includes("--hold")) {
    if (items.length) {
      const lastText = readFileSync(items[items.length - 1]!, "utf8");
      await showItemCheck(lastText, guide.check(lastText, store.get().hotkey), testAnchor());
    }
    return;
  }
  app.exit(0);
}

/** A window's picture for a self-test; a window that isn't painted yet can't be captured
 * (Chromium's UnknownVizError): show it and try again. */
async function capturePng(win: BrowserWindow): Promise<Buffer | undefined> {
  for (let i = 0; i < 3; i++) {
    try {
      return (await win.webContents.capturePage()).toPNG();
    } catch {
      win.show();
      await new Promise((res) => setTimeout(res, 800));
    }
  }
  return undefined;
}

/**
 * Self-test of the price check (--price-item <file>, repeatable): each item near the top of the
 * screen and low on it, before and after Search. Point pathofexile.com at a made-up local server
 * with --host-resolver-rules, so the real trade site isn't asked. Catches no keys.
 */
async function priceSelfTest(shots: string, files: string[]): Promise<unknown[]> {
  const out: unknown[] = [];
  const page = (js: string) => overlay!.webContents.executeJavaScript(js) as Promise<unknown>;
  const state = async () => ({
    bounds: overlay!.getBounds(),
    // Where Search is on the screen, whether the content is cut off or scrolls, and what it says.
    ...((await page(`(() => {
      const p = document.querySelector(".panel"), b = document.querySelector("[data-act=search]")?.getBoundingClientRect();
      return { searchY: b ? Math.round(window.screenY + b.top) : null, scrolls: p ? p.scrollHeight > p.clientHeight + 1 : null, wide: p ? p.scrollWidth > p.clientWidth + 1 : null, text: p?.innerText.slice(0, 1500) };
    })()`)) as object),
  });
  const top = testAnchor();
  const area = screen.getDisplayNearestPoint(top).workArea;
  for (const [n, file] of files.entries()) {
    const text = readFileSync(file, "utf8");
    for (const [where, at] of [["top", top], ["low", { x: top.x, y: area.y + area.height - 200 }]] as const) {
      hideOverlay("self-test");
      await new Promise((r) => setTimeout(r, 300));
      const t = performance.now();
      const kind = showPrice(text, at);
      while (!overlay!.isVisible() && performance.now() - t < 2000) await new Promise((r) => setTimeout(r, 2));
      const shownMs = Math.round(performance.now() - t);
      const opened = await state();
      writeFileSync(join(shots, `price-${n + 1}-${where}-open.png`), (await overlay!.webContents.capturePage()).toPNG());
      const clicked = await page(`(() => { const b = document.querySelector("[data-act=search]:not(:disabled)"); b?.click(); return !!b; })()`);
      // The mock may be slow on purpose: the search gives up after 8 seconds.
      for (let i = 0; i < 100 && (i < 10 || priceCheck!.busy); i++) await new Promise((r) => setTimeout(r, 100));
      writeFileSync(join(shots, `price-${n + 1}-${where}-done.png`), (await overlay!.webContents.capturePage()).toPNG());
      out.push({ item: file, where, kind, shownMs, clicked, opened, done: await state() });
    }
  }
  return out;
}

/** Self-test of the Patch impact report: each source's outline, and the window. */
async function patchSelfTest(shots: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { ready: patchService!.ready() };
  for (const source of ["character", "guide"] as const) {
    if (!character.treeTargets()[source]) continue;
    const t0 = Date.now();
    const s = await patchService!.run(source, true);
    const r = s.report;
    out[source] = {
      state: s.state, error: s.error, ms: Date.now() - t0,
      ...(r ? {
        versions: `${r.oldVersion} -> ${r.newVersion}`, dps: r.dpsLabel, total: r.total,
        lines: r.lines.map((l) => `${l.kind} ${l.name}: ${l.delta.dpsPct.toFixed(2)}% DPS, life ${Math.round(l.delta.life)}, EHP ${l.delta.ehpPct.toFixed(2)}%`),
        noEffect: r.noEffect.length, other: r.other, codeFiles: r.codeFiles.length, errors: r.errors,
      } : {}),
    };
  }
  openPatchWindow();
  await new Promise<void>((res) => patchWindow!.webContents.once("did-finish-load", () => setTimeout(res, 1500)));
  await patchWindow!.webContents.executeJavaScript('document.querySelector(".rl")?.click(); true', true);
  await new Promise((res) => setTimeout(res, 500));
  out.gemCards = await gemLinksTest(patchWindow!);
  const shot = join(shots, "patch-window.png");
  const png = await capturePng(patchWindow!);
  if (png) writeFileSync(shot, png);
  // Closed again, so the later steps' windows can be captured.
  patchWindow?.close();
  return { ...out, ...(png ? { shot } : { shotError: "the window couldn't be captured" }) };
}

/** A JavaScript string literal safe to put in a script: JSON, with characters that could end the script escaped. */
function jsString(v: string): string {
  return JSON.stringify(v).replace(/[<>/\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Self-tests: the card of every gem a report page names, opened as the mouse would ("name: first line of what it says"). */
async function gemLinksTest(w: BrowserWindow): Promise<string[]> {
  return (await w.webContents.executeJavaScript(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const out = [];
    document.querySelectorAll("details.report-fold").forEach((d) => (d.open = true));
    for (const link of [...document.querySelectorAll(".gem-link")].slice(0, 30)) {
      link.dispatchEvent(new MouseEvent("mouseenter"));
      await wait(350);
      const tip = document.getElementById("gear-tip");
      // Only while it's being read: "no description" and errors are answers too.
      for (let i = 0; /^Reading/.test(tip?.querySelector(".gem-wait")?.textContent ?? "") && i < 200; i++) await wait(100);
      out.push(link.textContent + ": " + (tip?.matches(":popover-open") ? (tip.querySelector(".gem-desc, .gem-stats li, .gem-wait")?.textContent ?? "(empty)").slice(0, 70) : "closed"));
      link.dispatchEvent(new MouseEvent("mouseleave"));
    }
    return out;
  })()`, true)) as string[];
}

/** Self-test of the Guide gap report against real PoB: the report's outline, and the window. */
async function gapSelfTest(shots: string): Promise<Record<string, unknown>> {
  const t0 = Date.now();
  const status = await gapService!.run(true);
  const r = status.report;
  const out: Record<string, unknown> = {
    state: status.state, error: status.error, ms: Date.now() - t0,
    ...(r ? {
      dps: r.dpsLabel, total: r.total, settings: r.settings.map((s) => `${s.label}: ${s.guide} vs ${s.yours} (${s.dpsPct.toFixed(1)}% / ${s.ehpPct.toFixed(1)}%)`),
      smallSettings: r.smallSettings,
      damage: r.damage.map((l) => `${l.title} [${l.subtitle ?? ""}]: ${l.delta.dpsPct.toFixed(1)}% (${l.parts.length} parts)`),
      defence: r.defence.map((l) => `${l.title}: EHP ${l.delta.ehpPct.toFixed(1)}%, life ${Math.round(l.delta.life)}`),
      other: r.other, notes: r.notes, errors: r.errors,
    } : {}),
  };
  openGapWindow();
  await new Promise<void>((res) => gapWindow!.webContents.once("did-finish-load", () => setTimeout(res, 1500)));
  const shot = join(shots, "gap-window.png");
  writeFileSync(shot, (await gapWindow!.webContents.capturePage()).toPNG());
  // The side panel for the first line, as hovering shows it.
  await gapWindow!.webContents.executeJavaScript('document.querySelector(".rl")?.dispatchEvent(new MouseEvent("mouseenter")); true', true);
  await new Promise((res) => setTimeout(res, 400));
  const detailShot = join(shots, "gap-window-detail.png");
  writeFileSync(detailShot, (await gapWindow!.webContents.capturePage()).toPNG());
  // A skill line, pinned: the cards of the gems it names, and one of them open.
  await gapWindow!.webContents.executeJavaScript('[...document.querySelectorAll(".rl")].find((b) => /^(new)?skill:/i.test(b.dataset.id))?.click(); true', true);
  out.gemCards = await gemLinksTest(gapWindow!);
  await gapWindow!.webContents.executeJavaScript('document.querySelector(".report-detail .gem-link")?.dispatchEvent(new MouseEvent("mouseenter")); true', true);
  await new Promise((res) => setTimeout(res, 400));
  const gemShot = join(shots, "gap-window-gem.png");
  writeFileSync(gemShot, (await gapWindow!.webContents.capturePage()).toPNG());
  // The Defence tab, with its first line pinned (a click keeps it in the side panel).
  await gapWindow!.webContents.executeJavaScript('[...document.querySelectorAll(".seg-btn")].find((b) => b.textContent === "Defence")?.click(); setTimeout(() => document.querySelector(".rl")?.click(), 100); true', true);
  await new Promise((res) => setTimeout(res, 600));
  const defenceShot = join(shots, "gap-window-defence.png");
  writeFileSync(defenceShot, (await gapWindow!.webContents.capturePage()).toPNG());
  // Line actions: craft hints, and "Edit slot rule" opening Item targets on that slot.
  const lines = r ? [...new Set([...r.damage, ...r.defence])] : [];
  out.craftHints = lines.filter((l) => l.craft).map((l) => `${l.slot}: ${l.craft!.label} (${l.craft!.affix})`);
  const editable = lines.find((l) => l.editSlot && l.editSlot !== "Weapon 1");
  out.editable = lines.filter((l) => l.editSlot).map((l) => l.editSlot);
  const shotsOut = [shot, detailShot, gemShot, defenceShot];
  if (editable) {
    await gapWindow!.webContents.executeJavaScript(`const b = [...document.querySelectorAll(".rl")].find((b) => b.dataset.id === ${jsString(editable.id)}); if (b && b.getAttribute("aria-pressed") !== "true") b.click(); true`, true);
    await new Promise((res) => setTimeout(res, 400));
    const pinnedShot = join(shots, "gap-window-actions.png");
    writeFileSync(pinnedShot, (await gapWindow!.webContents.capturePage()).toPNG());
    await gapWindow!.webContents.executeJavaScript('[...document.querySelectorAll(".rd-actions .btn")].find((b) => b.textContent.includes("Edit slot rule"))?.click(); true', true);
    await new Promise((res) => setTimeout(res, 4000));
    out.targetsShown = await settings?.webContents.executeJavaScript('!document.getElementById("view-targets").hidden', true);
    out.editSlotOpened = await settings?.webContents.executeJavaScript('document.querySelector(".tg-slot[aria-pressed=\\"true\\"]")?.dataset.slot ?? null', true);
    out.editSlotWanted = editable.editSlot;
    const targetsShot = join(shots, "gap-edit-slot.png");
    if (settings) writeFileSync(targetsShot, (await settings.webContents.capturePage()).toPNG());
    shotsOut.push(pinnedShot, targetsShot);
    // Trade search: no question, the current league from the trade site's list (tradeLeagues.ts).
    await gapWindow!.webContents.executeJavaScript('[...document.querySelectorAll(".rd-actions .btn")].find((b) => b.textContent.includes("Trade search"))?.click(); true', true);
    await new Promise((res) => setTimeout(res, 2500));
    const leagueShot = join(shots, "gap-trade-league.png");
    writeFileSync(leagueShot, (await gapWindow!.webContents.capturePage()).toPNG());
    out.leagueAsked = await gapWindow!.webContents.executeJavaScript('!!document.querySelector(".rd-trade-msg")', true);
    out.gapTradePicks = await gapWindow!.webContents.executeJavaScript('({ status: document.querySelector("#rd-trade-status")?.value ?? null, league: document.querySelector("#rd-trade-league")?.value ?? null })', true);
    out.tradeUrl = lastTradeUrl ?? null;
    out.leagueSaved = store.get().tradeLeague ?? null;
    out.leagueChoice = await tradeLeagueChoice();
    shotsOut.push(leagueShot);
    // Item targets' own trade search, on the slot Edit slot rule opened; then its League picker.
    if (settings) {
      lastTradeUrl = undefined;
      await settings.webContents.executeJavaScript('(() => { const b = document.querySelector(".tg-trade-go"); b?.scrollIntoView({ block: "end" }); b?.click(); return !!b; })()', true);
      await new Promise((res) => setTimeout(res, 800));
      out.targetsTradeUrl = lastTradeUrl ?? null;
      // The Status and League dropdowns under the picks.
      out.targetsStatus = await settings.webContents.executeJavaScript('document.querySelector("#tg-trade-status")?.value ?? null', true);
      out.targetsLeagueOptions = await settings.webContents.executeJavaScript('(() => { const s = document.querySelector("select#tg-trade-league"); return s ? { value: s.value, options: [...s.options].map((o) => o.textContent) } : null; })()', true);
      await settings.webContents.executeJavaScript('document.querySelector(".tg-trade-go")?.scrollIntoView({ block: "center" }); true', true);
      const tradeShot = join(shots, "targets-trade.png");
      writeFileSync(tradeShot, (await settings.webContents.capturePage()).toPNG());
      shotsOut.push(tradeShot);
    }
    // Hunt this: hunt the line, then check the guide's own item for that slot in the in-game panel.
    const hunted = gapService!.hunt(editable.id, true);
    out.hunted = hunted.report?.hunted ?? [];
    const raw = editable.guideItem?.raw;
    if (raw) {
      await showItemCheck(raw, guide.check(raw, store.get().hotkey), testAnchor());
      await new Promise((res) => setTimeout(res, 700));
      out.huntNote = await overlay?.webContents.executeJavaScript('document.querySelector(".line.hunt")?.textContent ?? null', true);
      const huntShot = join(shots, "overlay-hunt.png");
      if (overlay) writeFileSync(huntShot, (await overlay.webContents.capturePage()).toPNG());
      shotsOut.push(huntShot);
    }
  }
  return { ...out, shots: shotsOut };
}

/** Self-test of the Passive tree against real PoB: returns what happened, writes screenshots. */
async function treeSelfTest(shots: string): Promise<Record<string, unknown>> {
  const t = treeService!;
  const out: Record<string, unknown> = { sources: t.sources() };
  const t0 = Date.now();
  const src = t.sources().character ? "character" : "guide";
  // --tree-warm: as when the app window warmed the tree up before the tab was opened.
  if (argv.includes("--tree-warm")) {
    openSettings();
    scheduleTreeWarmUp();
    // Started by the window opening, once the hotkey's PoB is done; warmUp() waits for it.
    for (let i = 0; i < 600 && !t.sources().warm; i++) await new Promise((r) => setTimeout(r, 100));
    out.warmStarted = t.sources().warm;
    await t.warmUp();
    out.warmMs = Date.now() - t0;
  }
  const tLoad = Date.now();
  const view = await t.load(src);
  out.viewLoadMs = Date.now() - tLoad;
  out.loadMs = Date.now() - t0;
  if (!view.ok || !view.nodes) return { ...out, error: view.error };
  const alloc = new Set(view.current?.allocated ?? []);
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const neighbours = (id: number) => view.nodes!.filter((n) => n.l.includes(id)).map((n) => n.id).concat(byId.get(id)?.l ?? []);
  // A passive next to the tree that isn't a mastery or a start.
  const target = view.nodes.find((n) => !alloc.has(n.id) && (n.t === "n" || n.t === "N") && !n.a && neighbours(n.id).some((o) => alloc.has(o) && (byId.get(o)?.t !== "C" || byId.get(o)?.start)));
  Object.assign(out, {
    source: src,
    treeVersion: view.current?.treeVersion,
    className: view.current?.className,
    ascendancy: view.current?.ascendancy,
    nodes: view.nodes.length,
    types: view.nodes.reduce<Record<string, number>>((m, n) => ((m[n.t] = (m[n.t] ?? 0) + 1), m), {}),
    arcs: view.nodes.filter((n) => n.r).length,
    bentLinks: view.nodes.reduce((k, n) => k + Object.keys(n.c ?? {}).length, 0),
    icons: view.nodes.filter((n) => n.ic).length,
    iconSample: view.nodes.find((n) => n.t === "N" && n.ic)?.ic,
    allocated: alloc.size,
    points: view.current?.points,
    dps: view.current?.stats?.FullDPS ?? view.current?.stats?.CombinedDPS,
    life: view.current?.stats?.Life,
  });
  if (target) {
    const hover = await t.hover(target.id);
    const toggled = await t.toggle(target.id);
    const hoverAlloc = await t.hover(target.id);
    const reset = await t.reset();
    out.edit = {
      node: `${target.n} (${target.id})`,
      hover: { ok: hover.ok, reachable: hover.reachable, pathLength: hover.pathLength, pathIds: hover.pathIds, lifeBefore: hover.base?.Life, lifeAfter: hover.node?.Life },
      toggle: { ok: toggled.ok, error: toggled.error, allocated: toggled.allocated?.length, added: toggled.allocated?.includes(target.id) },
      hoverWhenAllocated: { ok: hoverAlloc.ok, alloc: hoverAlloc.alloc, pathIds: hoverAlloc.pathIds },
      reset: { ok: reset.ok, allocated: reset.allocated?.length, backToStart: reset.allocated?.length === alloc.size },
    };
    // A mastery or an unreachable passive is refused with a message, not an error.
    const far = view.nodes.find((n) => n.t === "K" && !alloc.has(n.id) && !neighbours(n.id).some((o) => alloc.has(o)));
    if (far) out.farKeystone = await t.toggle(far.id).then((r) => ({ ok: r.ok, error: r.error, allocated: r.allocated?.length }));
    await t.reset();
    // PoE2 weapon sets: allocate into set II, numbers for set II, keystones refused in a set.
    if (view.current?.weaponSetsOn) {
      const count = (s?: Record<string, number[]>) => Object.fromEntries(Object.entries(s ?? {}).map(([k, v]) => [k, v.length]));
      const hover2 = await t.hover(target.id, 2);
      const into2 = await t.toggle(target.id, 2);
      const nearKeystone = view.nodes.find((n) => n.t === "K" && !alloc.has(n.id) && neighbours(n.id).some((o) => alloc.has(o)));
      const keystoneInSet = nearKeystone ? await t.toggle(nearKeystone.id, 1) : undefined;
      const set2 = await t.weaponSet(2);
      const back = await t.weaponSet(0);
      const sets = view.current.weaponSets ?? {};
      const setMap = Object.fromEntries(Object.entries(sets).flatMap(([k, ids]) => ids.map((id) => [String(id), Number(k)])));
      const whatIfSets = await t.whatIf(view.current.allocated ?? [], setMap);
      await t.reset();
      out.weaponSets = {
        loaded: count(view.current.weaponSets),
        points: view.current.points,
        activeWeaponSet: view.current.activeWeaponSet,
        hoverSet2: { ok: hover2.ok, reachable: hover2.reachable, blocked: hover2.blocked, pathLength: hover2.pathLength },
        intoSet2: { ok: into2.ok, error: into2.error, inSet2: into2.weaponSets?.["2"]?.includes(target.id), sets: count(into2.weaponSets), points: into2.points },
        keystoneInSet: keystoneInSet && { node: nearKeystone?.n, ok: keystoneInSet.ok, error: keystoneInSet.error },
        numbersForSet2: { ok: set2.ok, active: set2.activeWeaponSet, dps: set2.stats?.FullDPS, life: set2.stats?.Life },
        backToOwnSet: { ok: back.ok, active: back.activeWeaponSet, dps: back.stats?.FullDPS },
        whatIfSameTree: { ok: whatIfSets.ok, error: whatIfSets.error, dpsBase: whatIfSets.base?.FullDPS, dpsWith: whatIfSets.stats?.FullDPS },
      };
    }
  }
  // The comparison: the other build's passives on this build.
  const other = src === "character" ? "guide" : "character";
  if (t.sources()[other]) {
    const o = await t.load(other);
    const back = await t.load(src);
    const w = await t.whatIf(o.current?.allocated ?? []);
    out.compare = { otherNodes: o.current?.allocated?.length, otherClass: o.current?.className, whatIf: { ok: w.ok, error: w.error, dpsBase: w.base?.FullDPS, dpsWith: w.stats?.FullDPS, lifeBase: w.base?.Life, lifeWith: w.stats?.Life }, reloaded: back.ok };
  }
  // The tab and the window, as the player sees them.
  showSettingsView("tree");
  await new Promise((r) => setTimeout(r, 6000));
  const tabOut = join(shots, "settings-tree.png");
  writeFileSync(tabOut, (await settings!.webContents.capturePage()).toPNG());
  openTreeWindow();
  await new Promise<void>((r) => treeWindow!.webContents.once("did-finish-load", () => setTimeout(r, 6000)));
  const winOut = join(shots, "tree-window.png");
  writeFileSync(winOut, (await treeWindow!.webContents.capturePage()).toPNG());
  // Zoomed out (the - key), so the middle shows, with the logo where there is room for it.
  await treeWindow!.webContents.executeJavaScript(`for (let i = 0; i < 4; i++) document.querySelector(".tree-canvas")?.dispatchEvent(new KeyboardEvent("keydown", { key: "-" }))`);
  await new Promise((r) => setTimeout(r, 1000));
  const fitOut = join(shots, "tree-fit.png");
  writeFileSync(fitOut, (await treeWindow!.webContents.capturePage()).toPNG());
  out.shots = [tabOut, winOut, fitOut];
  return out;
}

function showSettingsView(view: string): void {
  settings?.webContents.send("settings:view", view);
}

// ---- The game: picked at start, switched by restarting (see game.ts).

/** "Don't ask again" in the chooser (the tray's "Ask which game at start" is its opposite). */
let rememberGame = false;

function readRemember(): boolean {
  try {
    return (JSON.parse(readFileSync(join(app.getPath("userData"), "game.json"), "utf8")) as { remember?: unknown }).remember === true;
  } catch {
    return false;
  }
}

function setRememberGame(remember: boolean): void {
  rememberGame = remember;
  writeGameChoice(app.getPath("userData"), { last: game().id, remember });
  updateTray();
}

const otherGame = () => GAMES[game().id === "poe1" ? "poe2" : "poe1"];

/** Sets the game for the whole app (importer data, build sites, PoB) before anything loads. */
function startGame(id: GameId): void {
  setGame(id);
  setImporterGame(id);
  setGameDataDir(paths.gameData());
}

/** Restarts PoEssential for the other game (everything game-specific is loaded at start). */
function switchGame(id: GameId): void {
  writeGameChoice(app.getPath("userData"), { last: id, remember: rememberGame });
  diag?.log("game-switch", { from: game().id, to: id });
  const keep = process.argv.slice(1).filter((a, i, all) => a !== "--game" && all[i - 1] !== "--game" && a !== HIDDEN_ARG);
  relaunchApp([...keep, "--game", id]);
}

/** Shows the game chooser and waits for a pick; undefined when it's closed without one. */
function chooseGame(last: GameId): Promise<GameId | undefined> {
  return new Promise((resolve) => {
    let done = false;
    const win = new BrowserWindow({
      // The page's size: the chooser fits it without scrolling. On the main window's monitor.
      ...besideMain({ width: 600, height: 430 }),
      useContentSize: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      title: APP_NAME,
      icon: trayIcon(),
      backgroundColor: "#0b0a09",
      autoHideMenuBar: true,
      ...WINDOW_CHROME,
      show: true,
      webPreferences: { preload: paths.preloadChooser(), contextIsolation: true, sandbox: true },
    });
    win.setMenu(null);
    const cleanup = () => {
      ipcMain.removeHandler("chooser:info");
      ipcMain.removeHandler("chooser:choose");
    };
    const fromChooser = (e: IpcMainInvokeEvent) => fromPage(e, win, "chooser.html");
    ipcMain.handle("chooser:info", (e) => (fromChooser(e) ? { last } : undefined));
    ipcMain.handle("chooser:choose", (e, picked: unknown, remember: unknown) => {
      if (!fromChooser(e) || !isGameId(picked) || done) return false;
      done = true;
      rememberGame = remember === true;
      cleanup();
      win.close();
      resolve(picked);
      return true;
    });
    win.on("closed", () => {
      cleanup();
      if (!done) resolve(undefined);
    });
    void win.loadFile(join(RENDERER, "chooser.html"));
  });
}

// ---- Passive tree (see passiveTree.ts): a tab in the main window, and its own window.

let treeWarmTimer: NodeJS.Timeout | undefined;
/**
 * While the app window is open, gets the tree's PoB ready in the background (after an import,
 * a loadout or character change, or when the window opens), so the tab opens quickly.
 * Waits while the hotkey's PoB is starting or loading, so the two don't slow each other down
 * (that one says when it's done, which asks again).
 */
function scheduleTreeWarmUp(): void {
  if ((SELF_TEST && !argv.includes("--tree-warm")) || !treeService) return;
  if (treeWarmTimer) clearTimeout(treeWarmTimer);
  treeWarmTimer = setTimeout(() => {
    treeWarmTimer = undefined;
    const open = [settings, treeWindow].some((w) => w && !w.isDestroyed() && w.isVisible());
    const busy = ["starting", "loading"].includes(character.state().engine.state);
    // The gem cards come from the same PoB: fetched now, they open at once.
    if (open && !busy) void treeService!.warmUp().then(() => (character.pobDir() ? gemCards!.cards() : undefined));
  }, 1500);
  treeWarmTimer.unref?.();
}

/** Opens the Passive tree in its own window (one at a time). */
function openTreeWindow(): void {
  if (treeWindow && !treeWindow.isDestroyed()) {
    if (treeWindow.isMinimized()) treeWindow.restore();
    treeWindow.focus();
    return;
  }
  // On the main window's monitor.
  treeWindow = new BrowserWindow({
    ...besideMain({ width: 1400, height: 900 }),
    minWidth: 720,
    minHeight: 480,
    title: `${APP_NAME} · ${game().short} · Passive tree`,
    icon: trayIcon(),
    backgroundColor: "#0b0a09",
    autoHideMenuBar: true,
    ...WINDOW_CHROME,
    titleBarOverlay: { ...WINDOW_CHROME.titleBarOverlay, height: 48 },
    show: true,
    webPreferences: { preload: paths.preloadTree(), contextIsolation: true, sandbox: true },
  });
  treeWindow.setMenu(null);
  void treeWindow.loadFile(join(RENDERER, "tree.html"));
  treeWindow.on("closed", () => (treeWindow = null));
}

/** The tree calls, answered for the main window's tab and the tree window; anything else is refused. */
function registerTreeIpc(): void {
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!fromPage(e, settings, "settings.html") && !fromPage(e, treeWindow, "tree.html")) {
        refused(channel);
        throw new Error("Not allowed.");
      }
      return fn(...args);
    });
  const nodeId = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 1e8 ? (v as number) : undefined);
  // An edit made in one view shows in the other (both use the same PoB process).
  const changed = (r: unknown) => {
    for (const w of [settings, treeWindow]) if (w && !w.isDestroyed()) w.webContents.send("tree:changed", r);
    return r;
  };
  handle("tree:sources", () => ({ ...treeService!.sources(), guideSets: guide.setChoices(), game: game().short, standalone: !!treeWindow && !treeWindow.isDestroyed() }));
  // The set picker: the same choice as Home's (the overlay compares against it too).
  handle("tree:load", (source) => (isTreeSource(source) ? treeService!.load(source) : { ok: false, error: "Unknown tree." }));
  /** PoE2 weapon sets: 0 normal points / the build's own set, 1-3 weapon set I-III. */
  const weaponSet = (v: unknown) => (v === 1 || v === 2 || v === 3 ? v : 0);
  handle("tree:toggle", async (id, set) => {
    const n = nodeId(id);
    return n ? changed(await treeService!.toggle(n, weaponSet(set))) : { ok: false };
  });
  handle("tree:weapon-set", async (set) => changed(await treeService!.weaponSet(weaponSet(set))));
  handle("tree:reset", async () => changed(await treeService!.reset()));
  handle("tree:hover", (id, set) => {
    const n = nodeId(id);
    return n ? treeService!.hover(n, weaponSet(set)) : { ok: false };
  });
  handle("tree:what-if", (ids, sets, options) => {
    const list = Array.isArray(ids) ? ids.map(nodeId).filter((n): n is number => n !== undefined).slice(0, 5000) : [];
    // The other tree's weapon set passives: { [id]: 1-3 }, only for ids in the list.
    const inList = new Set(list);
    const setMap: Record<string, number> = {};
    if (sets && typeof sets === "object") {
      for (const [k, v] of Object.entries(sets as Record<string, unknown>).slice(0, 5000)) {
        const n = nodeId(Number(k));
        if (n && inList.has(n) && weaponSet(v)) setMap[String(n)] = weaponSet(v);
      }
    }
    // The options the other tree picked: { [id]: effect id }, both ids like a passive's.
    const optionMap: Record<string, number> = {};
    if (options && typeof options === "object") {
      for (const [k, v] of Object.entries(options as Record<string, unknown>).slice(0, 100)) {
        const n = nodeId(Number(k));
        const option = nodeId(v);
        if (n && option && inList.has(n)) optionMap[String(n)] = option;
      }
    }
    return treeService!.whatIf(list, Object.keys(setMap).length ? setMap : undefined, Object.keys(optionMap).length ? optionMap : undefined);
  });
  handle("tree:open-window", () => {
    openTreeWindow();
    return true;
  });
}

// ---- Guide gap (see gap/service.ts and docs/spec-guide-gap.md): its own window.

/** Opens the Guide gap report in its own window (one at a time). */
function openGapWindow(): void {
  if (gapWindow && !gapWindow.isDestroyed()) {
    if (gapWindow.isMinimized()) gapWindow.restore();
    gapWindow.focus();
    return;
  }
  // On the main window's monitor.
  gapWindow = new BrowserWindow({
    ...besideMain({ width: 1180, height: 900 }),
    minWidth: 640,
    minHeight: 480,
    title: `${APP_NAME} · ${game().short} · Guide gap`,
    icon: trayIcon(),
    backgroundColor: "#0b0a09",
    autoHideMenuBar: true,
    ...WINDOW_CHROME,
    titleBarOverlay: { ...WINDOW_CHROME.titleBarOverlay, height: 48 },
    show: true,
    webPreferences: { preload: paths.preloadGap(), contextIsolation: true, sandbox: true },
  });
  gapWindow.setMenu(null);
  void gapWindow.loadFile(join(RENDERER, "gap.html"));
  gapWindow.on("closed", () => (gapWindow = null));
}

/** Reads a new report's gem cards ahead of the mouse, only while a window is open (Patch impact also runs on its own, in game). */
function prefetchGemCards(): void {
  if ([settings, gapWindow, patchWindow].some((w) => w && !w.isDestroyed() && w.isVisible())) void gemCards!.cards();
}

/** The gem cards, for the pages that name gems: Home, and the two reports in their dialog or windows. */
function registerGemIpc(): void {
  ipcMain.handle("gems:cards", (e: IpcMainInvokeEvent) => {
    if (!fromPage(e, settings, "settings.html") && !fromPage(e, gapWindow, "gap.html") && !fromPage(e, patchWindow, "patch.html")) {
      refused("gems:cards");
      throw new Error("Not allowed.");
    }
    return gemCards!.cards();
  });
}

/** The Guide gap window's calls (and the main window's button that opens it); anything else is refused. */
function registerGapIpc(): void {
  const handle = (channel: string, pages: [() => BrowserWindow | null, string][], fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!pages.some(([w, page]) => fromPage(e, w(), page))) {
        refused(channel);
        throw new Error("Not allowed.");
      }
      return fn(...args);
    });
  // The report runs in its own window or in the main window's report dialog: both may call.
  const gapPage: [() => BrowserWindow | null, string][] = [[() => gapWindow, "gap.html"], [() => settings, "settings.html"]];
  handle("gap:status", gapPage, () => ({ ...gapService!.current(), ready: gapService!.ready() }));
  handle("gap:run", gapPage, (force) => gapService!.run(force === true));
  // "Edit slot rule": Settings' Item targets editor, on that slot.
  handle("gap:edit-slot", gapPage, (slot) => {
    if (typeof slot !== "string" || slot.length > 60) return false;
    openSettings("targets", slot);
    return true;
  });
  // Trade search: the guide's item for that slot on the official trade site, in the player's league
  // (the current one unless they picked another; see openTradeSearches).
  // The Status and League dropdowns under a line's actions: the same picks as Item targets'.
  handle("gap:league", gapPage, (league) => tradeLeaguePick(league));
  handle("gap:trade-status", gapPage, (status) => tradeStatusPick(status));
  handle("gap:trade", gapPage, async (lineId) => {
    const r = await openTradeSearches(undefined, () => {
      const q = typeof lineId === "string" ? gapService!.tradeQueryFor(lineId, store.get().tradeStatus) : undefined;
      return q ? [q] : undefined;
    }, "Nothing to search for on this line.", "gap-trade");
    return { ok: r.ok, ...(r.needLeague ? { needLeague: true } : {}), ...(r.error ? { error: r.error } : {}), ...(r.league ? { league: r.league } : {}) };
  });
  handle("gap:hunt", gapPage, (id, on) => (typeof id === "string" && id.length < 300 ? gapService!.hunt(id, on !== false) : gapService!.current()));
  handle("gap:skip", gapPage, (id, skipped) => (typeof id === "string" && id.length < 300 ? gapService!.skip(id, skipped !== false) : gapService!.current()));
  handle("gap:open-window", [[() => settings, "settings.html"]], () => {
    openGapWindow();
    return true;
  });
}

// ---- Patch impact (see patch/service.ts and docs/spec-patch-impact.md): its own window.

/** Opens the Patch impact report in its own window (one at a time). */
function openPatchWindow(): void {
  if (patchWindow && !patchWindow.isDestroyed()) {
    if (patchWindow.isMinimized()) patchWindow.restore();
    patchWindow.focus();
    return;
  }
  // On the main window's monitor.
  patchWindow = new BrowserWindow({
    ...besideMain({ width: 1180, height: 900 }),
    minWidth: 640,
    minHeight: 480,
    title: `${APP_NAME} · ${game().short} · Patch impact`,
    icon: trayIcon(),
    backgroundColor: "#0b0a09",
    autoHideMenuBar: true,
    ...WINDOW_CHROME,
    titleBarOverlay: { ...WINDOW_CHROME.titleBarOverlay, height: 48 },
    show: true,
    webPreferences: { preload: paths.preloadPatch(), contextIsolation: true, sandbox: true },
  });
  patchWindow.setMenu(null);
  void patchWindow.loadFile(join(RENDERER, "patch.html"));
  // The report is open: Home's summary of the last update has done its job.
  patchNotice?.opened();
  patchWindow.on("closed", () => (patchWindow = null));
}

/** The Patch impact window's calls (and the main window's button that opens it); anything else is refused. */
function registerPatchIpc(): void {
  const handle = (channel: string, pages: [() => BrowserWindow | null, string][], fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!pages.some(([w, page]) => fromPage(e, w(), page))) {
        refused(channel);
        throw new Error("Not allowed.");
      }
      return fn(...args);
    });
  // Its own window, or the main window's report dialog.
  const pages: [() => BrowserWindow | null, string][] = [[() => patchWindow, "patch.html"], [() => settings, "settings.html"]];
  const main: [() => BrowserWindow | null, string][] = [[() => settings, "settings.html"]];
  handle("patch:status", pages, () => ({ ...patchService!.current(), ready: patchService!.ready() }));
  handle("patch:run", pages, (source, force) => (isPatchSource(source) ? patchService!.run(source, force === true) : patchService!.current()));
  // Opened in the main window's dialog: Home's summary of the last update has done its job.
  handle("patch:opened", main, () => {
    patchNotice?.opened();
    pushSettingsState();
    return true;
  });
  // Only PoB's own release notes on GitHub.
  handle("patch:notes", pages, () => {
    const url = patchService!.current().report?.notesUrl;
    if (url && /^https:\/\/github\.com\/PathOfBuildingCommunity\/PathOfBuilding(-PoE2)?\/releases\/tag\/v[\d.]+$/.test(url)) void shell.openExternal(url);
    return true;
  });
  handle("patch:open-window", main, () => {
    openPatchWindow();
    return true;
  });
}

// ---- "Update available" (see appShell.ts): asked in a small window, never over the game.

/** Shows the update question, unless Path of Exile is in front (then it waits until it isn't). */
function showUpdatePrompt(): void {
  if (!updateAskPending || poeActive || !pendingUpdate()) return;
  updateAskPending = false;
  if (updatePrompt && !updatePrompt.isDestroyed()) {
    updatePrompt.show();
    updatePrompt.focus();
    return;
  }
  updateAnswered = false;
  const win = new BrowserWindow({
    ...besideMain({ width: 520, height: 330 }),
    useContentSize: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    title: `${APP_NAME} · Update`,
    icon: trayIcon(),
    backgroundColor: "#0b0a09",
    autoHideMenuBar: true,
    ...WINDOW_CHROME,
    show: true,
    webPreferences: { preload: paths.preloadUpdate(), contextIsolation: true, sandbox: true },
  });
  win.setMenu(null);
  updatePrompt = win;
  win.on("closed", () => {
    updatePrompt = null;
    // Closed with the X (or Alt+F4): ask again later.
    if (!updateAnswered && pendingUpdate()) answerUpdate("remind");
  });
  void win.loadFile(join(RENDERER, "update.html"));
}

/** The update window's calls; anything else asking is refused. */
function registerUpdatePrompt(): void {
  const fromPrompt = (e: IpcMainInvokeEvent) => {
    if (fromPage(e, updatePrompt, "update.html")) return true;
    refused("update");
    return false;
  };
  ipcMain.handle("update:info", (e) => (fromPrompt(e) ? (pendingUpdate() ?? null) : null));
  ipcMain.handle("update:notes", (e) => {
    const url = fromPrompt(e) ? pendingUpdate()?.notesUrl : undefined;
    if (url && /^https:\/\/github\.com\//.test(url)) void shell.openExternal(url);
  });
  ipcMain.handle("update:choose", (e, choice: unknown) => {
    if (!fromPrompt(e) || !isUpdateChoice(choice)) return false;
    updateAnswered = true;
    answerUpdate(choice);
    updatePrompt?.close();
    return true;
  });
}

// ---- Window safety: our pages never navigate, open windows or ask for permissions.
app.on("web-contents-created", (_e, contents) => {
  contents.on("will-navigate", (e) => e.preventDefault());
  contents.on("will-redirect", (e) => e.preventDefault());
  contents.on("will-attach-webview", (e) => e.preventDefault());
  // The Settings window replaces this with one that opens https links in the browser.
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

app.whenReady().then(async () => {
  // Windows shows notifications under the app's id (the same one the installer's shortcuts carry).
  if (process.platform === "win32") app.setAppUserModelId("com.poessential.app");
  // The one thing a page may ask for: the main window's tour videos in full screen.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) =>
    callback(permission === "fullscreen" && !!settings && !settings.isDestroyed() && wc === settings.webContents),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  // Which game: the --game argument, the remembered choice, or the chooser.
  const launch = gameAtLaunch(arg("--game"), argv.includes(HIDDEN_ARG) || SELF_TEST || ENGINE_CHECK, app.getPath("userData"));
  rememberGame = readRemember();
  hideTour = tourHidden(app.getPath("userData"));
  const picked: GameId | undefined = launch.game ?? (await chooseGame(launch.last));
  if (!picked) {
    app.quit();
    return;
  }
  startGame(picked);
  if (!SELF_TEST && !ENGINE_CHECK) writeGameChoice(app.getPath("userData"), { last: picked, remember: rememberGame });
  const migrated = !SELF_TEST && !ENGINE_CHECK && game().id === "poe1" && migrateSourceSettings();
  store = new SettingsStore(paths.gameUserData());
  lastError = store.problem;
  // Cookies picture hosts could leave before 0.9.50; nothing here needs any.
  void session.defaultSession.clearStorageData({ storages: ["cookies"] }).catch(() => undefined);
  itemArt = new ItemArt({
    cacheDir: join(paths.gameUserData(), "item-art"),
    source: ART_SOURCES[game().id],
    fetch: artFetch,
    userAgent: `PoEssential/${app.getVersion()}`,
    enabled: () => store.get().itemArt !== false,
  });
  // The passive tree's icons: same setting and cache rules, only paths from a loaded tree.
  passiveArt = new ItemArt({
    cacheDir: join(paths.gameUserData(), "passive-art"),
    source: PASSIVE_ART_SOURCES[game().id],
    fetch: artFetch,
    userAgent: `PoEssential/${app.getVersion()}`,
    enabled: () => store.get().itemArt !== false,
    known: () => treeArtPaths,
    host: "passive",
    concurrency: 4,
  });
  protocol.handle(ART_SCHEME, async (req) => {
    const art = req.url.startsWith(`${ART_SCHEME}://passive/`) ? passiveArt : itemArt;
    const r: { status: number; body?: Buffer; type?: string } = art ? await art.handle(req.url) : { status: 404 };
    return new Response(r.status === 200 && r.body ? new Uint8Array(r.body) : null, {
      status: r.status,
      headers: { "Content-Type": r.type ?? "image/png", "Cache-Control": "max-age=86400", "X-Content-Type-Options": "nosniff" },
    });
  });
  diag = new Diagnostics(join(paths.gameUserData(), "overlay.log"), store.get().hotkey);
  if (store.problem) diag.log("settings-unreadable", store.problem);
  if (migrated) diag.log("settings-migrated", "from the run-from-source app");
  const helper = helperStatus();
  diag.state.helperLoaded = helper.loaded;
  diag.state.helperError = helper.error;
  diag.log("start", { version: app.getVersion(), electron: process.versions.electron, packaged: app.isPackaged, helper, game: game().id });
  if (ENGINE_CHECK) {
    app.exit(await runEngineCheck(argv, (e, d) => diag.log(e, d)));
    return;
  }
  // Self-tests use the PoB install (fast) unless asked to test the managed engine.
  if (SELF_TEST && !argv.includes("--managed-engine")) store.update({ pobEngine: "install" });
  const enginesDir = arg("--engines-dir");
  character = new Character(
    store,
    (e, d) => diag.log(e, d),
    () => {
      if (!character) return; // still starting up
      pushSettingsState();
      updateTray();
      scheduleTreeWarmUp();
      // A new Path of Building version, a new character or guide: maybe a patch to report on.
      schedulePatchNotice();
    },
    // Self-tests stay isolated from the user's own PoB builds unless asked.
    { autoPick: !SELF_TEST || argv.includes("--auto-character"), ...(enginesDir ? { enginesDir } : {}) },
  );
  guide = new GuideState(store);
  treeService = new PassiveTreeService(character, (e, d) => diag.log(e, d));
  gemCards = new GemCards(
    () => {
      const dps = character.dpsGem();
      return [...guide.gems(), ...(dps ? [dps] : []), ...(gapService?.gems() ?? []), ...(patchService?.gems() ?? [])];
    },
    (gems) => treeService!.gemCards(gems),
    () => character.pobDir(),
  );
  gapService = new GuideGapService(
    character,
    new GapStore(join(paths.gameUserData(), "guide-gap.json")),
    (e, d) => diag.log(e, d),
    (s) => {
      for (const w of [gapWindow, settings]) if (w && !w.isDestroyed()) w.webContents.send("gap:changed", s);
      // The gems it names: their cards are ready when the player points at one.
      if (s.state === "done") prefetchGemCards();
    },
    (slot) => guide.slotTarget(slot),
    () => game().id === "poe1",
  );
  patchService = new PatchService(character, (e, d) => diag.log(e, d), (s) => {
    for (const w of [patchWindow, settings]) if (w && !w.isDestroyed()) w.webContents.send("patch:changed", s);
    if (s.state === "done") prefetchGemCards();
  });
  patchNotice = new PatchNotice(noticeFile(paths.gameUserData()), character, patchService, {
    gameInFront: () => poeActive,
    notify: (title, body, onClick) => {
      if (SELF_TEST) {
        testNotifications.push({ title, body });
        return;
      }
      if (!Notification.isSupported()) return;
      const n = new Notification({ title, body, icon: trayIcon() });
      notifications.add(n);
      const done = () => notifications.delete(n);
      n.on("click", () => {
        done();
        onClick();
      });
      n.on("close", done);
      n.show();
    },
    openReport: () => openPatchWindow(),
    changed: () => pushSettingsState(),
    installedAt: (dir) => {
      try {
        return (JSON.parse(readFileSync(join(dir, "engine.json"), "utf8")) as { installedAt?: string }).installedAt;
      } catch {
        return undefined;
      }
    },
    log: (e, d) => diag.log(e, d),
  });
  // With no character added (or by choice), Path of Building uses the guide build.
  character.setGuideSource(() => guide.pobTarget());
  character.targetChanged();
  // Self-tests write filters to a scratch folder, never to the player's PoE folder.
  const testFilterFolder = SELF_TEST ? arg("--filter-folder") : undefined;
  if (testFilterFolder) store.update({ lootFilter: { ...(store.get().lootFilter ?? {}), folder: testFilterFolder } });
  lootFilters = new LootFilters(store, () => {
    const g = guide.filterSources();
    const c = character.filterSources();
    return { guide: g?.sources, character: c?.sources, guideLabel: g?.label, characterLabel: c?.label };
  });
  priceCheck = createPriceCheck();
  registerIpc();
  registerTreeIpc();
  registerGemIpc();
  registerGapIpc();
  registerPatchIpc();
  if (SELF_TEST) {
    if (argv.includes("--managed-engine")) {
      const t = Date.now();
      await character.checkEngineNow();
      console.log(JSON.stringify({ managedEngine: character.state().managed, pobDir: character.state().pobDir, ms: Date.now() - t }));
    }
    try {
      await selfTest();
    } catch (err) {
      console.error("[self-test] failed:", err instanceof Error ? (err.stack ?? err.message) : err);
      app.exit(1);
    }
    return;
  }
  overlay = createOverlay();
  tray = new Tray(trayIcon());
  tray.on("click", () => openSettings());
  updateTray();
  watchForeground();
  applyInstallerChoices(store);
  character.startEngineUpdates();
  watchGuideUpdates();
  registerUpdatePrompt();
  // A Path of Building update since the last start: report on it once things have settled.
  schedulePatchNotice(30_000);
  startUpdates((e, d) => diag.log(e, d), () => pushSettingsState(), () => {
    updateAskPending = true;
    showUpdatePrompt();
  });
  // Started by Windows at sign-in: stay in the tray. Otherwise (the player started it, picked a
  // game, or switched games) open the main window, ready to import a build: the start screen
  // until the first guide or character is set up.
  const s0 = store.get();
  const nothingSetUp = !s0.guide && !s0.characters?.length && !Object.keys(s0.customTargets ?? {}).length;
  if (!argv.includes(HIDDEN_ARG)) openSettings(nothingSetUp && !s0.setupDone ? "start" : undefined);
});

// Started again: with a different --game (e.g. the other game's shortcut), switch to it.
app.on("second-instance", (_e, args) => {
  const i = args.indexOf("--game");
  const wanted = i >= 0 ? args[i + 1] : undefined;
  if (store && isGameId(wanted) && wanted !== game().id) switchGame(wanted);
  else if (store) openSettings();
});
// Keep running in the tray when windows close.
app.on("window-all-closed", () => undefined);
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  character?.stop();
  treeService?.stop();
  gapService?.stop();
  patchService?.stop();
});
