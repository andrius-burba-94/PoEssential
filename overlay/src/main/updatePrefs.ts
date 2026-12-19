import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * The player's answers to "A new version is available" (update.json in the settings folder,
 * shared by both games). Kept apart from electron so the decisions can be tested.
 */
export interface UpdatePrefs {
  /** "Skip this version": never asked about this version again (Settings can still install it). */
  skipped?: string;
  /** "Remind me later" (or the window closed): not asked again before this time (ms). */
  remindAfter?: number;
  /** "Install now" or "Not now": downloaded (again after a failed download, without asking) and installed. */
  installLater?: string;
  /** Settings' "Check for updates automatically" switched off: only the Check button looks. */
  autoCheck?: false;
}

/** How long "Remind me later" waits. */
export const REMIND_LATER_MS = 24 * 60 * 60 * 1000;

export type UpdateChoice = "install" | "later" | "skip" | "remind";
export const UPDATE_CHOICES: readonly UpdateChoice[] = ["install", "later", "skip", "remind"];
export const isUpdateChoice = (v: unknown): v is UpdateChoice => typeof v === "string" && (UPDATE_CHOICES as readonly string[]).includes(v);

/** What to do when a check finds `version`: ask, download quietly (already said yes), or nothing. */
export function decideUpdate(version: string, prefs: UpdatePrefs, now: number): "ask" | "download" | "quiet" {
  if (prefs.installLater === version) return "download";
  if (prefs.skipped === version) return "quiet";
  if (prefs.remindAfter !== undefined && now < prefs.remindAfter) return "quiet";
  return "ask";
}

/** The prefs after answering the prompt for `version`. */
export function applyChoice(prefs: UpdatePrefs, version: string, choice: UpdateChoice, now: number): UpdatePrefs {
  const next: UpdatePrefs = { ...prefs, remindAfter: undefined };
  if (choice === "skip") next.skipped = version;
  if (choice === "remind") next.remindAfter = now + REMIND_LATER_MS;
  if (choice === "install" || choice === "later") {
    next.installLater = version;
    next.skipped = undefined;
  }
  return next;
}

export function readUpdatePrefs(file: string): UpdatePrefs {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const version = (v: unknown) => (typeof v === "string" && /^\d+\.\d+\.\d+[\w.+-]*$/.test(v) ? v : undefined);
    const prefs: UpdatePrefs = {};
    const skipped = version(raw.skipped);
    const installLater = version(raw.installLater);
    if (skipped) prefs.skipped = skipped;
    if (installLater) prefs.installLater = installLater;
    if (typeof raw.remindAfter === "number" && Number.isFinite(raw.remindAfter)) prefs.remindAfter = raw.remindAfter;
    if (raw.autoCheck === false) prefs.autoCheck = false;
    return prefs;
  } catch {
    return {};
  }
}

export function writeUpdatePrefs(file: string, prefs: UpdatePrefs): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(prefs, null, 2));
  } catch {
    /* not saved: asked again next time */
  }
}
