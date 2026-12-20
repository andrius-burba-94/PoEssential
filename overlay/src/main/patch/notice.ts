import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Character } from "../character.js";
import type { PatchService, PatchSource } from "./service.js";
import type { PatchReport } from "./report.js";

/**
 * The patch impact report's "after an update" notice (docs/spec-patch-impact.md, section 9): once
 * per Path of Building update, when the game isn't in front, the report runs in the background
 * for the character (or the guide build). If it moves the numbers, one Windows notification says
 * so and opens the report, and Home's button shows the same summary until the report is opened.
 */

export interface NoticeState {
  /** The update this is about: "0.25.0>0.26.0". */
  pair?: string;
  /** "−3.6% Full DPS, −31 life" (only for changes worth telling). */
  summary?: string;
  /** Whose build: the character's or the guide's name. */
  label?: string;
  source?: PatchSource;
  newVersion?: string;
  notified?: boolean;
  opened?: boolean;
}

/** Changes smaller than these aren't worth a notification. */
const NOTABLE = { pct: 0.5, life: 1 };
/** An update older than this (the new engine installed long ago) gets no notification, only the Home summary. */
const FRESH_MS = 14 * 24 * 60 * 60 * 1000;

const MINUS = "−";
const pct = (p: number) => `${p > 0 ? "+" : MINUS}${Math.abs(p) >= 10 ? Math.abs(p).toFixed(0) : Math.abs(p).toFixed(1)}%`;

/** "−3.6% Full DPS, −31 life", or undefined when the update doesn't move the numbers noticeably. */
export function noticeSummary(r: Pick<PatchReport, "total" | "dpsLabel">): string | undefined {
  const t = r.total;
  const parts: string[] = [];
  if (Math.abs(t.dpsPct) >= NOTABLE.pct) parts.push(`${pct(t.dpsPct)} ${r.dpsLabel}`);
  if (Math.abs(t.life) >= NOTABLE.life) parts.push(`${t.life > 0 ? "+" : MINUS}${Math.abs(Math.round(t.life)).toLocaleString("en-US")} life`);
  if (Math.abs(t.ehpPct) >= NOTABLE.pct && parts.length < 2) parts.push(`${pct(t.ehpPct)} EHP`);
  return parts.length ? parts.join(", ") : undefined;
}

export interface NoticeHooks {
  /** Whether Path of Exile is the active window (nothing runs or shows while it is). */
  gameInFront: () => boolean;
  /** Shows the Windows notification; onClick opens the report. */
  notify: (title: string, body: string, onClick: () => void) => void;
  openReport: () => void;
  /** Home's state changed (its button shows the summary). */
  changed: () => void;
  /** When the engine in use was installed (ISO), for "is this update recent". */
  installedAt: (dir: string) => string | undefined;
  log: (event: string, detail?: unknown) => void;
}

/**
 * patch-notice.json as saved, keeping only fields of the right type and a sane length: a file
 * edited by hand or left half-written can't put anything else into Home or a notification.
 */
export function readNoticeState(raw: unknown): NoticeState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : undefined);
  const out: NoticeState = {};
  const pair = text(r.pair, 64);
  const summary = text(r.summary, 200);
  const label = text(r.label, 200);
  const newVersion = text(r.newVersion, 32);
  if (pair !== undefined) out.pair = pair;
  if (summary !== undefined) out.summary = summary;
  if (label !== undefined) out.label = label;
  if (newVersion !== undefined) out.newVersion = newVersion;
  if (r.source === "character" || r.source === "guide") out.source = r.source;
  if (typeof r.notified === "boolean") out.notified = r.notified;
  if (typeof r.opened === "boolean") out.opened = r.opened;
  return out;
}

export class PatchNotice {
  private state: NoticeState = {};
  private busy = false;

  constructor(
    private readonly file: string,
    private readonly character: Character,
    private readonly patch: PatchService,
    private readonly hooks: NoticeHooks,
  ) {
    try {
      if (existsSync(file)) {
        this.state = readNoticeState(JSON.parse(readFileSync(file, "utf8")));
      }
    } catch {
      this.state = {};
    }
  }

  /** For Home: the summary to show on the Patch impact button, until the report is opened. */
  home(): { text: string; version: string } | undefined {
    const s = this.state;
    return s.summary && !s.opened && s.newVersion ? { text: `Game update: ${s.summary}`, version: s.newVersion } : undefined;
  }

  /** The report window opened: the notice has done its job. */
  opened(): void {
    if (!this.state.summary || this.state.opened) return;
    this.save({ ...this.state, opened: true });
    this.hooks.changed();
  }

  private save(next: NoticeState): void {
    this.state = next;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(next));
      renameSync(tmp, this.file);
    } catch (err) {
      this.hooks.log("patch-notice-save-failed", String(err));
    }
  }

  /**
   * Runs the report for an update not looked at yet, if the game isn't in front; a notice that's
   * ready but not shown yet (the game was in front) is shown now. Safe to call often.
   */
  async check(): Promise<void> {
    if (this.busy || this.hooks.gameInFront()) return;
    const e = this.character.patchEngines();
    if ("reason" in e) return;
    const pair = `${e.old.version}>${e.new.version}`;
    if (this.state.pair === pair) {
      this.showIfDue(e.new.dir);
      return;
    }
    const t = this.character.treeTargets();
    const source: PatchSource | undefined = t.character ? "character" : t.guide ? "guide" : undefined;
    if (!source) return;
    this.busy = true;
    try {
      const status = await this.patch.run(source);
      const r = status.report;
      if (!r) {
        this.hooks.log("patch-notice-no-report", status.error);
        // Not retried for this update: the window shows the error when opened.
        this.save({ pair });
        return;
      }
      const summary = noticeSummary(r);
      this.save({ pair, ...(summary ? { summary } : {}), label: r.label, source, newVersion: r.newVersion, notified: false, opened: false });
      this.hooks.log("patch-notice", { pair, summary: summary ?? "no change" });
      this.hooks.changed();
      this.showIfDue(e.new.dir);
    } finally {
      this.busy = false;
    }
  }

  /** One notification per update, for a recent update with a change worth telling, never over the game. */
  private showIfDue(newDir: string): void {
    const s = this.state;
    if (!s.summary || s.notified || s.opened || this.hooks.gameInFront()) return;
    const at = Date.parse(this.hooks.installedAt(newDir) ?? "");
    const recent = Number.isFinite(at) && Date.now() - at < FRESH_MS;
    this.save({ ...s, notified: true });
    if (!recent) return;
    const whose = s.source === "guide" ? "the guide build" : (s.label ?? "your character");
    this.hooks.notify(`Game update: ${s.summary}`, `For ${whose}. See what changed.`, () => {
      this.hooks.openReport();
    });
  }
}

/** Where the notice keeps its state (next to settings.json). */
export const noticeFile = (gameUserData: string) => join(gameUserData, "patch-notice.json");
