import { app } from "electron";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { autostartDir, autostartEnabled, setAutostart } from "./autostart.js";
import { appConfig } from "./config.js";
import type { SettingsStore } from "./store.js";
import { applyChoice, decideUpdate, readUpdatePrefs, writeUpdatePrefs, type UpdateChoice } from "./updatePrefs.js";
import { checkUpdateFile } from "./updateSignature.js";

/**
 * The installed app's shell: start with Windows, and app updates (electron-updater, from the
 * releases repo in app-config.json; the player approves each one). Run from source, both are off.
 */

/** Registry name of the "start with Windows" entry (the uninstaller removes it by this name). */
export const LOGIN_ITEM_NAME = "PoEssential";
/** Passed when Windows starts the app at sign-in: start quietly in the tray. */
export const HIDDEN_ARG = "--hidden";

export interface UpdateState {
  /** available: found, waiting for the player (asked, skipped or "remind me later"). */
  state: "off" | "idle" | "checking" | "available" | "downloading" | "ready" | "error";
  version?: string;
  progress?: number;
  message?: string;
  /** The player chose "Skip this version" for this one. */
  skipped?: boolean;
  /** Restarts into it once downloaded ("Install now"), or installs when PoEssential closes ("Not now"). */
  when?: "now" | "on-quit";
  /** The release's page (what's new). */
  notesUrl?: string;
  /** When the last check finished (ms), for "up to date · checked 14:05". */
  checkedAt?: number;
}

export interface ShellState {
  version: string;
  packaged: boolean;
  startup: { available: boolean; enabled: boolean };
  update: UpdateState;
  /** Checks for new versions on their own (Settings > General > Updates). */
  autoUpdates: boolean;
}

let update: UpdateState = { state: "off" };
let notify: () => void = () => undefined;

/**
 * First start of the installed app: bring over settings from the run-from-source app
 * (%APPDATA%\@poe-build-checker\overlay), so guides, characters and targets carry over.
 */
export function migrateSourceSettings(): boolean {
  if (!app.isPackaged) return false;
  const target = join(app.getPath("userData"), "settings.json");
  const old = join(app.getPath("appData"), "@poe-build-checker", "overlay", "settings.json");
  if (existsSync(target) || !existsSync(old)) return false;
  try {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(old, target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Linux: what the autostart entry runs. Inside an AppImage, process.execPath is a temporary
 * mount that changes every run, so the AppImage's own path ($APPIMAGE) is used. X11 is asked
 * for straight away (main.ts would otherwise restart once to get it).
 */
const linuxStart = () => ({ exec: process.env.APPIMAGE || process.execPath, args: [HIDDEN_ARG, "--ozone-platform=x11"] });
const linuxAutostartDir = () => autostartDir(process.env, homedir());

export function startupEnabled(): boolean {
  if (!app.isPackaged) return false;
  if (process.platform === "linux") return autostartEnabled(linuxAutostartDir());
  return app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin;
}

export function setStartup(enabled: boolean): void {
  if (!app.isPackaged) return;
  if (process.platform === "linux") {
    const { exec, args } = linuxStart();
    try {
      setAutostart(linuxAutostartDir(), enabled, exec, args);
    } catch (err) {
      console.error("[startup] couldn't change the autostart entry:", err);
    }
    return;
  }
  app.setLoginItemSettings({ openAtLogin: enabled, name: LOGIN_ITEM_NAME, args: [HIDDEN_ARG] });
}

/**
 * Applies the "Start with Windows" choice from the installer wizard (installer-choices.json next
 * to the exe, written by build/installer.nsh) once per install: a fresh install or reinstall
 * writes a new file, and it's applied on the next start. Between installs, the switch in
 * Settings > App decides. No file (e.g. a silent install): nothing changes, so it stays off.
 */
export function applyInstallerChoices(store: SettingsStore): void {
  if (!app.isPackaged) return;
  // Linux has no installer: keep an existing autostart entry pointing at where the app is now
  // (an AppImage can be moved or replaced by a newer one).
  if (process.platform === "linux") {
    if (startupEnabled()) setStartup(true);
    return;
  }
  const file = join(dirname(process.execPath), "installer-choices.json");
  try {
    const written = statSync(file).mtimeMs;
    if (store.get().installerChoicesAt === written) return;
    const raw = JSON.parse(readFileSync(file, "utf8")) as { startWithWindows?: unknown };
    if (typeof raw.startWithWindows === "boolean") setStartup(raw.startWithWindows);
    store.update({ installerChoicesAt: written });
  } catch {
    /* no choice recorded */
  }
}

export function shellState(): ShellState {
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    startup: { available: app.isPackaged, enabled: startupEnabled() },
    update: { ...update },
    autoUpdates: readUpdatePrefs(prefsFile()).autoCheck !== false,
  };
}

type Updater = {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  on(event: string, cb: (...args: unknown[]) => void): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  /** electron-updater's check of a downloaded installer, before it counts as downloaded: an error message, or null. */
  verifySignature?: (file: string) => Promise<string | null>;
  /** electron-updater: installs a downloaded update when the app quits, if autoInstallOnAppQuit is on by then. */
  addQuitHandler?: () => void;
};
/** The update info (latest.yml) of the version found last: what a download is checked against. */
let foundInfo: unknown;
let updater: Updater | undefined;
/** A check the player started (Settings' "Check for updates"): it asks even about a skipped version. */
let manualCheck = false;
let lastChecked: number | undefined;
/** A found update stays on screen while a later check runs. */
const found = () => update.state === "available" || update.state === "downloading" || update.state === "ready";
let log: (event: string, detail?: unknown) => void = () => undefined;
const UNSIGNED_MESSAGE = "The update failed its safety check (it isn't signed by PoEssential), so it wasn't installed.";
/**
 * Linux (AppImage): electron-updater's AppImage updater has no verifySignature hook, so the
 * owner's signature (updateSignature.ts) is checked once the download is done ("update-downloaded"),
 * and only then may it install. Until the check passes, autoInstallOnAppQuit stays off and no
 * quit handler is added; the AppImage is replaced only by quitAndInstall or that handler. A
 * download that fails the check is never installed.
 */
const CHECK_AFTER_DOWNLOAD = process.platform === "linux";
const prefsFile = () => join(app.getPath("userData"), "update.json");

function setUpdate(s: UpdateState): void {
  update = s;
  notify();
}

/** The GitHub release page of a version (its notes), when the build has a releases repo. */
function notesUrl(version: string): string | undefined {
  const repo = appConfig().releasesRepo;
  return repo ? `https://github.com/${repo}/releases/tag/v${encodeURIComponent(version)}` : undefined;
}

/**
 * Starts update checks (on launch and every 6 hours) when the build has an update feed: the
 * latest GitHub release of the releases repo (electron-updater reads its latest.yml). Nothing is
 * downloaded until the player says so: `ask` is called to show the question, unless they skipped
 * this version, asked to be reminded later, or already answered "Not now".
 */
export function startUpdates(logTo: (event: string, detail?: unknown) => void, onChange: () => void, ask: (version: string) => void): void {
  notify = onChange;
  log = logTo;
  // electron-builder writes app-update.yml only when the build was given a releases repo.
  if (!app.isPackaged || !existsSync(join(process.resourcesPath, "app-update.yml"))) return;
  try {
    const require = createRequire(import.meta.url);
    updater = (require("electron-updater") as { autoUpdater: Updater }).autoUpdater;
  } catch (err) {
    log("updater-unavailable", String(err));
    return;
  }
  const u = updater;
  // Every downloaded installer must carry the owner's signature (updateSignature.ts). Without
  // the hook to check it, updates stay off rather than install unchecked, except on Linux,
  // where it's checked after the download instead (see CHECK_AFTER_DOWNLOAD).
  if (typeof u.verifySignature === "function") {
    u.verifySignature = async (file) => {
      const problem = await checkUpdateFile(file, foundInfo);
      if (problem) log("update-refused", problem);
      return problem ?? null;
    };
  } else if (!CHECK_AFTER_DOWNLOAD) {
    log("updater-unavailable", "no signature hook");
    updater = undefined;
    return;
  }
  u.autoDownload = false;
  u.autoInstallOnAppQuit = false;
  u.logger = null;
  u.on("checking-for-update", () => {
    if (!found()) setUpdate({ state: "checking", checkedAt: lastChecked });
  });
  u.on("update-not-available", () => {
    lastChecked = Date.now();
    if (!found()) setUpdate({ state: "idle", checkedAt: lastChecked });
  });
  u.on("update-available", (info) => {
    foundInfo = info;
    const version = (info as { version?: string }).version;
    if (!version) return;
    // Already downloading or downloaded (the 6-hourly check finds it again).
    if ((update.state === "downloading" || update.state === "ready") && update.version === version) return;
    lastChecked = Date.now();
    const prefs = readUpdatePrefs(prefsFile());
    const auto = decideUpdate(version, prefs, Date.now());
    // Asked for by the player: ask again even if this version was skipped or put off.
    const decision = manualCheck && auto === "quiet" ? "ask" : auto;
    log("update-available", { version, decision, manual: manualCheck });
    setUpdate({ state: "available", version, skipped: prefs.skipped === version, notesUrl: notesUrl(version), checkedAt: lastChecked });
    if (decision === "download") download("on-quit");
    else if (decision === "ask") ask(version);
  });
  u.on("download-progress", (p) => {
    setUpdate({ ...update, state: "downloading", progress: ((p as { percent?: number }).percent ?? 0) / 100 });
  });
  u.on("update-downloaded", async (info) => {
    // Checked again here: an installer kept from an earlier download skips the check above.
    const file = (info as { downloadedFile?: string }).downloadedFile;
    const problem = file ? await checkUpdateFile(file, info) : "no downloaded installer";
    if (problem) {
      u.autoInstallOnAppQuit = false;
      log("update-refused", problem);
      setUpdate({ ...update, state: "error", progress: undefined, message: UNSIGNED_MESSAGE });
      return;
    }
    // Linux: the check above passed, so now it may install (when PoEssential closes, or now).
    if (CHECK_AFTER_DOWNLOAD) {
      u.autoInstallOnAppQuit = true;
      u.addQuitHandler?.();
    }
    setUpdate({ ...update, state: "ready", version: (info as { version?: string }).version ?? update.version, progress: undefined });
    log("update-downloaded", { version: update.version, when: update.when });
    if (update.when === "now") u.quitAndInstall(true, true);
  });
  u.on("error", (err) => {
    log("update-error", String(err));
    if (update.state !== "downloading") lastChecked = Date.now();
    const unsigned = (err as { code?: string } | undefined)?.code === "ERR_UPDATER_INVALID_SIGNATURE";
    const message = unsigned
      ? UNSIGNED_MESSAGE
      : update.state === "downloading"
        ? "Couldn't download the update. It tries again later."
        : "Couldn't check for updates. It tries again later.";
    setUpdate({ ...update, state: "error", message });
  });
  update = { state: "idle" };
  // Switched off in Settings: no checks on their own, only the Check for updates button.
  const check = () => {
    if (readUpdatePrefs(prefsFile()).autoCheck === false) return;
    void u.checkForUpdates().catch(() => undefined);
  };
  check();
  setInterval(check, 6 * 60 * 60 * 1000).unref?.();
}

/** Settings' "Check for updates automatically" (on by default). Turning it on checks now. */
export function setAutoUpdates(on: boolean): void {
  const prefs = readUpdatePrefs(prefsFile());
  const next = { ...prefs };
  if (on) delete next.autoCheck;
  else next.autoCheck = false as const;
  writeUpdatePrefs(prefsFile(), next);
  log("update-auto", { on });
  if (on && updater && !found()) void updater.checkForUpdates().catch(() => undefined);
}

/**
 * Settings' "Check for updates": checks the releases now. A new version opens the update window
 * (even one that was skipped or put off); an update already found, downloading or downloaded
 * stays as it is (a found one is asked about again).
 */
export async function checkForUpdatesNow(): Promise<void> {
  const u = updater;
  if (!u) return;
  manualCheck = true;
  if (!found()) setUpdate({ state: "checking", checkedAt: lastChecked });
  try {
    await u.checkForUpdates();
  } catch {
    /* reported through the "error" event */
  } finally {
    manualCheck = false;
  }
}

/** Downloads the found version: "now" restarts into it when done, "on-quit" installs it when PoEssential closes. */
function download(when: "now" | "on-quit"): void {
  const u = updater;
  if (!u || !update.version) return;
  // Either way it installs on quit, so a player who quits before it's done still gets it.
  // Linux: only once the downloaded AppImage passed the signature check (see update-downloaded).
  u.autoInstallOnAppQuit = !CHECK_AFTER_DOWNLOAD || update.state === "ready";
  if (update.state === "ready") {
    setUpdate({ ...update, when });
    if (when === "now") u.quitAndInstall(true, true);
    return;
  }
  const already = update.state === "downloading";
  setUpdate({ ...update, state: "downloading", when, progress: already ? update.progress : 0 });
  if (!already) void u.downloadUpdate().catch(() => undefined);
}

/** The player's answer to "A new version is available" (from the prompt, or Settings' button). */
export function answerUpdate(choice: UpdateChoice): void {
  const version = update.version;
  if (!updater || !version || !["available", "downloading", "ready", "error"].includes(update.state)) return;
  writeUpdatePrefs(prefsFile(), applyChoice(readUpdatePrefs(prefsFile()), version, choice, Date.now()));
  log("update-choice", { version, choice });
  if (choice === "install") download("now");
  else if (choice === "later") download("on-quit");
  else setUpdate({ ...update, skipped: choice === "skip" });
}

/** What the prompt shows: the found version (while it's still waiting for an answer). */
export function pendingUpdate(): { version: string; current: string; notesUrl?: string } | undefined {
  return update.state === "available" && update.version ? { version: update.version, current: app.getVersion(), notesUrl: update.notesUrl } : undefined;
}

/** Settings' button: install the found update now (downloads it first if needed, then restarts). */
export function installUpdate(): void {
  answerUpdate("install");
}
