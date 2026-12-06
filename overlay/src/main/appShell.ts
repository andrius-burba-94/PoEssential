import { app } from "electron";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import type { SettingsStore } from "./store.js";

/**
 * The installed app's shell: start with Windows, and app updates (electron-updater, from the
 * releases repo in app-config.json). Run from source, both are off.
 */

/** Registry name of the "start with Windows" entry (the uninstaller removes it by this name). */
export const LOGIN_ITEM_NAME = "PoEssential";
/** Passed when Windows starts the app at sign-in: start quietly in the tray. */
export const HIDDEN_ARG = "--hidden";

export interface UpdateState {
  state: "off" | "idle" | "checking" | "downloading" | "ready" | "error";
  version?: string;
  progress?: number;
  message?: string;
}

export interface ShellState {
  version: string;
  packaged: boolean;
  startup: { available: boolean; enabled: boolean };
  update: UpdateState;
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

export function startupEnabled(): boolean {
  if (!app.isPackaged) return false;
  return app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin;
}

export function setStartup(enabled: boolean): void {
  if (!app.isPackaged) return;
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
  };
}

type Updater = {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  on(event: string, cb: (...args: unknown[]) => void): void;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
};
let updater: Updater | undefined;

/** Starts update checks (on launch and every 6 hours) when the build has an update feed. */
export function startUpdates(log: (event: string, detail?: unknown) => void, onChange: () => void): void {
  notify = onChange;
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
  u.autoDownload = true;
  u.autoInstallOnAppQuit = true;
  u.logger = null;
  const set = (s: UpdateState) => {
    update = s;
    notify();
  };
  u.on("checking-for-update", () => set({ ...update, state: update.state === "ready" ? "ready" : "checking" }));
  u.on("update-not-available", () => set({ state: "idle" }));
  u.on("update-available", (info) => set({ state: "downloading", version: (info as { version?: string }).version, progress: 0 }));
  u.on("download-progress", (p) => set({ ...update, state: "downloading", progress: ((p as { percent?: number }).percent ?? 0) / 100 }));
  u.on("update-downloaded", (info) => {
    set({ state: "ready", version: (info as { version?: string }).version });
    log("update-downloaded", update.version);
  });
  u.on("error", (err) => {
    log("update-error", String(err));
    set({ state: "error", message: "Couldn't check for updates. It tries again later." });
  });
  update = { state: "idle" };
  const check = () => void u.checkForUpdates().catch(() => undefined);
  check();
  setInterval(check, 6 * 60 * 60 * 1000).unref?.();
}

/** Restarts into the downloaded update. */
export function installUpdate(): void {
  if (update.state === "ready") updater?.quitAndInstall();
}
