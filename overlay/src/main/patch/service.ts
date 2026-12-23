import { existsSync, readFileSync } from "node:fs";
import { gemArtPath, itemArtPath } from "@poe-build-checker/importer";
import { join } from "node:path";
import type { Character, PobTarget } from "../character.js";
import type { GapSnapshot, PobEngine, PutBack } from "../pob/engine.js";
import { game } from "../game.js";
import { gemView, type GemView } from "../gemCards.js";
import { changedData, readGameData, type GameData } from "./data.js";
import { assemblePatch, changedCodeFiles, lineId, passiveChanges, type PatchReport } from "./report.js";

/**
 * Runs the patch impact report (docs/spec-patch-impact.md): the build in the PoB version before
 * PoEssential's last update, then in the current one, where each changed definition the build
 * uses is put back to its old version on its own. One engine at a time (each takes ~300 MB), in
 * processes of its own, so the hotkey's PoB is never touched.
 */

export type PatchSource = "character" | "guide";
export const isPatchSource = (v: unknown): v is PatchSource => v === "character" || v === "guide";

export interface PatchView extends PatchReport {
  createdAt: string;
  /** Where PoB's release notes for the new version are. */
  notesUrl: string;
}

export interface PatchStatus {
  state: "idle" | "running" | "done" | "error";
  step?: string;
  progress?: number;
  error?: string;
  report?: PatchView;
}

const BATCH = 10;

export class PatchService {
  private status: PatchStatus = { state: "idle" };
  private running?: { source: PatchSource; done: Promise<PatchStatus> };
  private cache = new Map<string, PatchView>();
  /** Game data by PoB folder (read once: ~0.1 s, a few MB). */
  private data = new Map<string, GameData>();
  private engines: PobEngine[] = [];

  constructor(
    private readonly character: Character,
    private readonly log: (event: string, detail?: unknown) => void,
    private readonly onStatus: (s: PatchStatus) => void,
  ) {}

  /** Whether a report can run (and for which builds), or why not. */
  ready(): { ok: boolean; reason?: string; oldVersion?: string; newVersion?: string; sources: { character?: string; guide?: string } } {
    const t = this.character.treeTargets();
    const sources = { ...(t.character ? { character: t.character.label } : {}), ...(t.guide ? { guide: t.guide.label } : {}) };
    const e = this.character.patchEngines();
    if ("reason" in e) return { ok: false, reason: e.reason, sources };
    if (!t.character && !t.guide) return { ok: false, reason: "Import a guide or add your character first.", sources, oldVersion: e.old.version, newVersion: e.new.version };
    return { ok: true, oldVersion: e.old.version, newVersion: e.new.version, sources };
  }

  current(): PatchStatus {
    return this.status;
  }

  /** The gems the report names, for their hover cards. */
  gems(): GemView[] {
    const r = this.status.report;
    return r ? [...r.lines, ...r.noEffect].flatMap((l) => (l.gem ? [l.gem] : [])) : [];
  }

  private setStatus(s: PatchStatus): void {
    this.status = s;
    this.onStatus(s);
  }

  private gameData(dir: string): GameData {
    let d = this.data.get(dir);
    if (!d) {
      d = readGameData(dir);
      this.data.set(dir, d);
    }
    return d;
  }

  /** One run at a time: a run for the same build is shared; one for the other build waits its turn. */
  async run(source: PatchSource, force = false): Promise<PatchStatus> {
    while (this.running) {
      if (this.running.source === source && !force) return this.running.done;
      await this.running.done;
    }
    const done = this.runNow(source, force).finally(() => {
      this.running = undefined;
      this.stopEngines();
    });
    this.running = { source, done };
    return done;
  }

  private async runNow(source: PatchSource, force: boolean): Promise<PatchStatus> {
    const e = this.character.patchEngines();
    if ("reason" in e) {
      this.setStatus({ state: "error", error: e.reason });
      return this.status;
    }
    const target: PobTarget | undefined = this.character.treeTargets()[source];
    if (!target) {
      this.setStatus({ state: "error", error: source === "guide" ? "Import a guide first." : "Add your character first." });
      return this.status;
    }
    const focus = this.character.dpsFocus();
    const key = `${e.old.version}>${e.new.version}|${source}|${target.hash}|${focus.mode}:${focus.skill ?? ""}`;
    const cached = this.cache.get(key);
    if (cached && !force) {
      this.setStatus({ state: "done", report: cached });
      return this.status;
    }
    const started = Date.now();
    const step = (s: string, progress: number) => this.setStatus({ state: "running", step: s, progress });
    const open = async (dir: string): Promise<{ engine: PobEngine; snap: GapSnapshot; nodes: Record<string, { name?: string; sd: string[] }> }> => {
      const engine = this.character.engineAt(dir);
      this.engines.push(engine);
      await engine.loadCharacter(target.xml, target.hash, target.label, target.sets);
      await engine.applyDps(focus);
      const snap = await engine.gapSnapshot();
      if (!snap.ok) throw new Error(snap.error ?? "Path of Building couldn't read the build.");
      const nodes = (await engine.nodeStats(snap.nodes.map((n) => n.id))).nodes ?? {};
      return { engine, snap, nodes };
    };
    try {
      step("Your build before the update", 0.05);
      const before = await open(e.old.dir);
      before.engine.stop();
      step("Your build after the update", 0.3);
      const after = await open(e.new.dir);

      step("Finding what changed", 0.45);
      const used = {
        skills: [...new Set(after.snap.groups.flatMap((g) => g.gems.map((x) => x.effectId)).filter((x): x is string => !!x))],
        bases: [...new Set(after.snap.items.map((i) => i.base).filter((x): x is string => !!x))],
        uniques: [...new Set(after.snap.items.filter((i) => i.fromList && i.name).map((i) => i.name!))],
      };
      // The same skill can be in several groups: the first one stands for it.
      const gems = new Map<string, GemView>();
      for (const x of after.snap.groups.flatMap((g) => g.gems)) {
        if (x.effectId && !gems.has(x.effectId)) gems.set(x.effectId, { ...gemView(x), art: gemArtPath(x.name || x.nameSpec || "", x.effectId) });
      }
      const dataChanges = changedData(this.gameData(e.old.dir), this.gameData(e.new.dir), used);
      const { changed: passives, removed } = passiveChanges(before.nodes, after.nodes);
      const sameFile = (rel: string) => {
        const a = join(e.old.dir, rel);
        const b = join(e.new.dir, rel);
        return existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));
      };
      const miscChanged = !sameFile(join("Data", "Misc.lua"));
      const file = (rel: string) => join(e.old.dir, rel).replace(/\\/g, "/");
      const list: PutBack[] = [
        ...dataChanges.map((c): PutBack =>
          c.kind === "skill" ? { id: lineId.data(c), kind: "skill", skillId: c.id, file: file(c.old.file) }
          : c.kind === "base" ? { id: lineId.data(c), kind: "base", name: c.id, key: c.old.id, file: file(c.old.file) }
          : { id: lineId.data(c), kind: "unique", name: c.id, text: c.old.text }),
        ...passives.map((p): PutBack => ({ id: lineId.passive(p.node), kind: "node", node: p.node, sd: p.oldSd })),
        ...(miscChanged ? [{ id: lineId.misc, kind: "misc", file: file("Data/Misc.lua") } as PutBack] : []),
      ];
      const putBack = new Map<string, { ok: boolean; error?: string; stats?: Record<string, number> }>();
      for (let i = 0; i < list.length; i += BATCH) {
        step(`Measuring each change (${Math.min(i + BATCH, list.length)} of ${list.length})`, 0.5 + (0.4 * i) / Math.max(1, list.length));
        const res = await after.engine.putBack(list.slice(i, i + BATCH));
        if (!res.ok) throw new Error(res.error ?? "Path of Building couldn't measure the changes.");
        for (const r of res.results) if (r.id) putBack.set(r.id, r);
      }
      after.engine.stop();

      // Passives the new tree no longer has: what they were worth, in the old version.
      let removedInfo: { names: string[]; without?: Record<string, number>; error?: string } | undefined;
      if (removed.length) {
        step("Passives the update removed", 0.92);
        const again = await open(e.old.dir);
        const r = (await again.engine.whatIfBatch([{ id: "removed", nodes: { ids: [], remove: removed.map((x) => x.node) } }])).results[0];
        removedInfo = { names: removed.map((x) => x.name), ...(r?.ok && r.stats ? { without: r.stats } : { error: r?.error ?? "couldn't be measured" }) };
        again.engine.stop();
      }

      const manifest = (dir: string) => {
        try {
          return readFileSync(join(dir, "manifest.xml"), "utf8");
        } catch {
          return "";
        }
      };
      const report = assemblePatch({
        game: game().id, oldVersion: e.old.version, newVersion: e.new.version, source, label: target.label,
        oldStats: before.snap.stats ?? {}, newStats: after.snap.stats ?? {},
        dataChanges, gems, passiveChanges: passives, miscChanged, putBack,
        ...(removedInfo ? { removed: removedInfo } : {}),
        codeFiles: changedCodeFiles(manifest(e.old.dir), manifest(e.new.dir)),
      });
      const repo = game().id === "poe2" ? "PathOfBuildingCommunity/PathOfBuilding-PoE2" : "PathOfBuildingCommunity/PathOfBuilding";
      // Pictures for the lines the page can show one for.
      for (const l of report.lines) {
        const art = l.kind === "skill" ? gemArtPath(l.name) : l.kind === "unique" ? itemArtPath({ name: l.name, rarity: "UNIQUE" }) : l.kind === "base" ? itemArtPath({ baseType: l.name }) : undefined;
        if (art) l.art = art;
      }
      const view: PatchView = { ...report, createdAt: new Date().toISOString(), notesUrl: `https://github.com/${repo}/releases/tag/v${e.new.version}` };
      this.cache.set(key, view);
      this.log("patch-report", { ms: Date.now() - started, from: e.old.version, to: e.new.version, source, changes: list.length, lines: report.lines.length, errors: report.errors.length });
      this.setStatus({ state: "done", report: view });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log("patch-report-failed", { error: message });
      this.setStatus({ state: "error", error: message });
    }
    return this.status;
  }

  private stopEngines(): void {
    for (const e of this.engines) e.stop();
    this.engines = [];
  }

  stop(): void {
    this.stopEngines();
  }
}
