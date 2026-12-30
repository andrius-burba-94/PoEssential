import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { editorSlots, gemArtPath, itemArtPath, parseItemText, type SlotTarget } from "@poe-build-checker/importer";
import type { Character, PobTarget } from "../character.js";
import type { GemView } from "../gemCards.js";
import type { GapSnapshot, PobEngine, WhatIf, WhatIfResult } from "../pob/engine.js";
import type { TradeStatus } from "../store.js";
import { craftHint, huntFor, huntMatch, tradeQuery, type Hunt, type TradeQuery } from "./actions.js";
import { assembleGap, closedGaps, planGap, planSettings, planWhatIfs, type ClosedGap, type GapReport } from "./report.js";

/** A line's picture: the guide's item (gear, flasks, jewels), or the skill's gem (its first gem). */
function artOf(line: GapReport["damage"][number]): string | undefined {
  try {
    if (line.guideItem?.raw) {
      const p = parseItemText(line.guideItem.raw);
      return itemArtPath({ name: p.name, baseType: p.baseType, rarity: p.rarity });
    }
    if ((line.kind === "skill" || line.kind === "newSkill") && line.subtitle) {
      const first = line.subtitle.split(", ")[0]?.trim();
      return first ? gemArtPath(first) : undefined;
    }
  } catch {
    /* no picture: the page shows the line's icon */
  }
  return undefined;
}

/**
 * Runs the guide gap report (docs/spec-guide-gap.md) in its own PoB process, like the passive
 * tree, so the hotkey's build is never touched. Started when the window asks, stopped after a
 * few idle minutes.
 *
 * One report: the character is loaded and read, then the guide (read, and its PoB settings
 * measured against the character's), then the character again for every difference.
 */

export interface GapView extends GapReport {
  /** The character + guide stage this report is for (skipped lines and closed gaps are kept per pair). */
  pair: string;
  createdAt: string;
  /** When the character's build data last changed (file, account download or import). */
  characterUpdatedAt?: string;
  closed: ClosedGap[];
  skipped: string[];
  /** Line ids being hunted (Hunt this). */
  hunted: string[];
}

export interface GapStatus {
  state: "idle" | "running" | "done" | "error";
  /** What it's doing, for the window: "Reading your character"… */
  step?: string;
  /** 0..1 while running. */
  progress?: number;
  error?: string;
  report?: GapView;
}

/** What's kept between runs, per pair: the last report's lines (for closed gaps), skipped ids, closed gaps, hunts. */
interface PairState {
  last?: Pick<GapReport, "damage" | "defence">;
  skipped: string[];
  closed: ClosedGap[];
  hunted: Hunt[];
}

const IDLE_STOP_MS = 5 * 60 * 1000;
const BATCH = 10;
const MAX_PAIRS = 40;

/** guide-gap.json is read whole at every start: a few KB a pair, so more than this isn't ours to load. */
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** Kept lines carry only what closedGaps needs, with names cut: they come from a shared build. */
const cut = (s: string) => s.slice(0, 200);
export const slim = (r: Pick<GapReport, "damage" | "defence">): PairState["last"] => {
  const s = (ls: GapReport["damage"]) => ls.filter((l) => l.id.length <= 200).slice(0, 200).map((l) => ({ ...l, title: cut(l.title), ...(l.subtitle ? { subtitle: cut(l.subtitle) } : {}), before: {}, after: {}, parts: [], notes: [], guideItem: undefined, missingMods: undefined, gems: undefined }));
  return { damage: s(r.damage), defence: s(r.defence) };
};

export class GapStore {
  private data: Record<string, PairState> = {};

  constructor(private readonly file: string) {
    try {
      if (existsSync(file) && statSync(file).size <= MAX_FILE_BYTES) {
        const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) this.data = raw as Record<string, PairState>;
      }
    } catch {
      this.data = {};
    }
  }

  get(pair: string): PairState {
    const s = this.data[pair];
    return {
      ...(s?.last ? { last: s.last } : {}),
      skipped: Array.isArray(s?.skipped) ? s.skipped.filter((x) => typeof x === "string").slice(0, 500) : [],
      closed: Array.isArray(s?.closed) ? s.closed.slice(0, 200) : [],
      hunted: Array.isArray(s?.hunted) ? s.hunted.filter((h) => h && typeof h.slot === "string" && Array.isArray(h.keys)).slice(0, 20) : [],
    };
  }

  set(pair: string, state: PairState): void {
    delete this.data[pair];
    this.data[pair] = state;
    const keys = Object.keys(this.data);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_PAIRS))) delete this.data[k];
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data));
    renameSync(tmp, this.file);
  }
}

export class GuideGapService {
  private engine?: PobEngine;
  private engineDir?: string;
  private idle?: NodeJS.Timeout;
  private status: GapStatus = { state: "idle" };
  private running?: Promise<GapStatus>;
  /** The last report per (pair + both builds' hashes + DPS choice): opening the window again is instant. */
  private cache = new Map<string, GapView>();
  /** The character's items (PoB text by slot) in the report shown, for trade searches. */
  private charItems = new Map<string, string>();

  constructor(
    private readonly character: Character,
    private readonly store: GapStore,
    private readonly log: (event: string, detail?: unknown) => void,
    private readonly onStatus: (s: GapStatus) => void,
    /** The guide's target for a slot (with the player's edits), for craft hints. */
    private readonly slotTarget: (slot: string) => SlotTarget | undefined = () => undefined,
    private readonly poe1: () => boolean = () => true,
  ) {}

  /** Whether a report can run, and why not. */
  ready(): { ok: boolean; reason?: string; guide?: string; character?: string } {
    const t = this.character.treeTargets();
    if (!t.guide) return { ok: false, reason: "Import a guide first." };
    if (!t.character) return { ok: false, reason: "Add your character first.", guide: t.guide.label };
    if (!this.character.pobDir()) return { ok: false, reason: "Path of Building isn't set up yet." };
    return { ok: true, guide: t.guide.label, character: t.character.label };
  }

  current(): GapStatus {
    // A cached report for builds that changed since is no longer shown.
    if (this.status.report && this.status.state === "done" && this.keyNow() !== this.cacheKeyOf(this.status.report)) {
      return { state: "idle" };
    }
    return this.status;
  }

  /** The gems the report on screen names, for their hover cards (also one opened again from the cache). */
  gems(): GemView[] {
    const r = this.status.report;
    return r ? [...[...r.damage, ...r.defence].flatMap((l) => l.gems ?? []), ...(r.noteGems ?? [])] : [];
  }

  private setStatus(s: GapStatus): void {
    this.status = s;
    this.onStatus(s);
  }

  private pairKey(c: PobTarget, g: PobTarget): string {
    return `${this.character.active()?.id ?? c.label}|${g.hash}`;
  }

  private keyNow(): string | undefined {
    const t = this.character.treeTargets();
    if (!t.guide || !t.character) return undefined;
    const focus = this.character.dpsFocus();
    return `${this.pairKey(t.character, t.guide)}|${t.character.hash}|${focus.mode}:${focus.skill ?? ""}`;
  }

  private cacheKeyOf(r: GapView): string | undefined {
    for (const [k, v] of this.cache) if (v === r) return k;
    return undefined;
  }

  /** Runs the report (or answers from the cache when nothing changed); one run at a time. */
  run(force = false): Promise<GapStatus> {
    if (this.running) return this.running;
    const key = this.keyNow();
    const cached = key ? this.cache.get(key) : undefined;
    if (cached && !force) {
      this.setStatus({ state: "done", report: this.withPairState(cached) });
      return Promise.resolve(this.status);
    }
    this.running = this.runNow(key).finally(() => (this.running = undefined));
    return this.running;
  }

  private withPairState(r: GapView): GapView {
    const st = this.store.get(r.pair);
    return { ...r, skipped: st.skipped, closed: st.closed, hunted: st.hunted.map((h) => h.lineId) };
  }

  private getEngine(): PobEngine | undefined {
    this.touch();
    const dir = this.character.pobDir();
    if (this.engine && this.engineDir !== dir) this.stop();
    if (!this.engine && dir) {
      this.engine = this.character.newEngine(() => undefined);
      this.engineDir = dir;
    }
    return this.engine;
  }

  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.log("gap-engine-idle-stop");
      this.engine?.stop();
      this.engine = undefined;
    }, IDLE_STOP_MS);
    this.idle.unref?.();
  }

  private async runNow(key: string | undefined): Promise<GapStatus> {
    const t = this.character.treeTargets();
    const ready = this.ready();
    if (!ready.ok || !t.guide || !t.character || !key) {
      this.setStatus({ state: "error", error: ready.reason ?? "Nothing to compare." });
      return this.status;
    }
    const engine = this.getEngine();
    if (!engine) {
      this.setStatus({ state: "error", error: "Path of Building isn't set up yet." });
      return this.status;
    }
    const started = Date.now();
    const step = (s: string, progress: number) => this.setStatus({ state: "running", step: s, progress });
    const focus = this.character.dpsFocus();
    const load = async (target: PobTarget): Promise<GapSnapshot> => {
      await engine.loadCharacter(target.xml, target.hash, target.label, target.sets);
      await engine.applyDps(focus);
      const snap = await engine.gapSnapshot();
      if (!snap.ok) throw new Error(snap.error ?? `Path of Building couldn't read ${target.label}.`);
      return snap;
    };
    const batch = async (list: WhatIf[], from: number, to: number, label: string): Promise<Map<string, WhatIfResult>> => {
      const out = new Map<string, WhatIfResult>();
      for (let i = 0; i < list.length; i += BATCH) {
        step(label, from + ((to - from) * i) / Math.max(1, list.length));
        this.touch();
        const res = await engine.whatIfBatch(list.slice(i, i + BATCH));
        if (!res.ok) throw new Error(res.error ?? "Path of Building couldn't run the comparison.");
        for (const r of res.results) if (r.id) out.set(r.id, r);
      }
      return out;
    };
    try {
      step("Reading your character", 0.02);
      const c = await load(t.character);
      step("Reading the guide", 0.12);
      const g = await load(t.guide);
      const settingsPlan = planSettings(c, g);
      const guideResults = await batch(settingsPlan.whatIfs, 0.2, 0.4, "Checking the guide's Path of Building settings");
      step("Reading your character again", 0.42);
      await engine.loadCharacter(t.character.xml, t.character.hash, t.character.label, t.character.sets);
      await engine.applyDps(focus);
      const nodeGroups = await engine.gapNodeGroups(g.nodes.map((n) => n.id));
      if (!nodeGroups.ok) throw new Error(nodeGroups.error ?? "Path of Building couldn't compare the trees.");
      const plan = planGap(c, g, nodeGroups);
      const charResults = await batch(planWhatIfs(plan), 0.45, 0.98, "Trying the guide's gear, skills and passives on your character");
      const report = assembleGap({
        character: c, guide: g, labels: { character: t.character.label, guide: t.guide.label },
        plan, settings: settingsPlan.settings, charResults, guideResults,
      });
      this.addActions(report, c);
      const pair = this.pairKey(t.character, t.guide);
      const now = new Date().toISOString();
      const st = this.store.get(pair);
      // Gaps closed since the last report join the ones closed before; a gap that opens again leaves the list.
      const open = new Set([...report.damage, ...report.defence].map((l) => l.id));
      const closed = [...closedGaps(st.last, report, now), ...st.closed.filter((x) => !open.has(x.id))]
        .filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i)
        .slice(0, 50);
      // A hunt whose gap has closed (or gone) ends.
      const hunted = st.hunted.filter((h) => open.has(h.lineId));
      this.store.set(pair, { last: slim(report), skipped: st.skipped, closed, hunted });
      const updatedAt = this.character.active()?.updatedAt ?? this.character.active()?.importedAt;
      const view: GapView = { ...report, pair, createdAt: now, ...(updatedAt ? { characterUpdatedAt: updatedAt } : {}), closed, skipped: st.skipped, hunted: hunted.map((h) => h.lineId) };
      this.cache.clear();
      this.cache.set(key, view);
      this.log("gap-report", { ms: Date.now() - started, whatIfs: planWhatIfs(plan).length + settingsPlan.whatIfs.length, damage: report.damage.length, defence: report.defence.length, errors: report.errors.length });
      this.setStatus({ state: "done", report: view });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log("gap-report-failed", { error: message });
      this.setStatus({ state: "error", error: message });
    }
    return this.status;
  }

  /** Line actions that come from the item check, not PoB: craft hints, and the slots the Item targets editor has. */
  private addActions(report: GapReport, c: GapSnapshot): void {
    const editable = new Set(editorSlots());
    if (this.slotTarget("Ring 3")) editable.add("Ring 3"); // only builds with a third ring slot have it
    const mine = new Map(c.items.map((i) => [i.slot, i.raw]));
    for (const gem of report.noteGems ?? []) gem.art = gemArtPath(gem.name, gem.skillId);
    this.charItems = mine;
    for (const line of new Set([...report.damage, ...report.defence])) {
      const art = artOf(line);
      if (art) line.art = art;
      for (const gem of line.gems ?? []) gem.art = gemArtPath(gem.name, gem.skillId);
      if (!line.slot || (line.kind !== "gear" && line.kind !== "flask" && line.kind !== "jewel")) continue;
      if (tradeQuery(line.kind === "jewel" ? undefined : this.slotTarget(line.slot), line.guideItem)) line.trade = true;
      if (line.kind === "jewel") continue;
      if (editable.has(line.slot)) line.editSlot = line.slot;
      if (huntFor({ ...line, slot: line.slot }, report.dpsLabel, this.slotTarget(line.slot), mine.get(line.slot))) line.huntable = true;
      const craft = line.kind === "gear" ? craftHint(mine.get(line.slot), this.slotTarget(line.slot), this.poe1()) : undefined;
      if (craft) line.craft = craft;
    }
  }

  /** The trade search for a line of the report shown now (the guide's item in that slot). */
  tradeQueryFor(lineId: string, status?: TradeStatus): TradeQuery | undefined {
    const r = this.status.report;
    const line = r && [...r.damage, ...r.defence].find((l) => l.id === lineId);
    if (!line?.slot || !line.trade) return undefined;
    return tradeQuery(line.kind === "jewel" ? undefined : this.slotTarget(line.slot), line.guideItem, this.charItems.get(line.slot), status);
  }

  /** Starts or stops hunting a line's slot (one hunt per slot) for this character and guide stage. */
  hunt(lineId: string, on: boolean): GapStatus {
    const r = this.status.report;
    const line = r && [...r.damage, ...r.defence].find((l) => l.id === lineId);
    if (!r || !line?.slot) return this.status;
    const st = this.store.get(r.pair);
    let hunted = st.hunted.filter((h) => h.lineId !== lineId && h.slot !== line.slot);
    if (on) {
      const h = huntFor({ ...line, slot: line.slot }, r.dpsLabel, this.slotTarget(line.slot), this.charItems.get(line.slot));
      if (h) hunted = [...hunted, h];
    }
    this.store.set(r.pair, { ...st, hunted });
    this.setStatus({ ...this.status, report: { ...r, hunted: hunted.map((h) => h.lineId) } });
    return this.status;
  }

  /**
   * For the in-game panel: an item checked against a slot the player is hunting (for the character
   * and guide stage picked now), and how many of the hunted stats it has.
   */
  huntNote(result: { slot: string; rows: { requirement: { key: string }; status: string }[]; uniqueMatch?: boolean }): { title: string; worth: string; matched: number; total: number } | undefined {
    const t = this.character.treeTargets();
    if (!t.guide || !t.character) return undefined;
    const hunt = this.store.get(this.pairKey(t.character, t.guide)).hunted.find((h) => h.slot === result.slot);
    const m = hunt && huntMatch(hunt, result);
    return hunt && m && m.matched > 0 ? { title: hunt.title, worth: hunt.worth, ...m } : undefined;
  }

  /** Hides a line (or shows it again) for this character and guide stage. */
  skip(id: string, skipped: boolean): GapStatus {
    const r = this.status.report;
    if (!r) return this.status;
    const st = this.store.get(r.pair);
    const set = new Set(st.skipped);
    if (skipped) set.add(id);
    else set.delete(id);
    this.store.set(r.pair, { ...st, skipped: [...set] });
    this.setStatus({ ...this.status, report: { ...r, skipped: [...set] } });
    return this.status;
  }

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
    this.engine?.stop();
    this.engine = undefined;
  }
}
