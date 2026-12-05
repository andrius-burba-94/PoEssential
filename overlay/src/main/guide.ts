import {
  checkAgainstTargets,
  effectiveTargets,
  equippedItems,
  getLoadout,
  importBuild,
  makeLoadout,
  parseBuildXml,
  setsForLevel,
  targetSetFromLoadout,
  type CheckResult,
  type Loadout,
  type PobBuild,
  type SlotTarget,
} from "@poe-build-checker/importer";
import type { PobSection } from "./character.js";
import type { GuideFacts, Verdict } from "./verdict.js";
import type { Selection, SettingsStore, StoredGuide } from "./store.js";

/** What the overlay window draws. `pob` is filled in later, when Path of Building answers. */
export type OverlayPayload = (
  | { kind: "result"; loadout: string; guide: string; results: CheckResult[]; hotkey: string; noGuide?: boolean; guideNote?: string }
  | { kind: "message"; title: string; message: string; hotkey: string }
) & {
  requestId?: number;
  pob?: PobSection;
  verdict?: Verdict;
  item?: { name: string; baseType?: string; rarity: string };
  /** Show the key hints (only for the first few uses). */
  showHint?: boolean;
};

/** The guide facts the combined verdict needs, from the best slot result. */
export function guideFacts(r: CheckResult | undefined): GuideFacts | undefined {
  if (!r) return undefined;
  const rolls = r.rows.map((x) => x.rollQuality).filter((q): q is number => q !== undefined);
  return {
    level: r.verdict.level,
    matched: r.matched,
    total: r.total,
    uniqueMatch: r.uniqueMatch,
    craftable: r.rows.filter((x) => x.status === "missing" && x.craftable && x.requirement.priority === "must").map((x) => x.requirement.label),
    ...(rolls.length ? { rollQuality: rolls.reduce((a, b) => a + b, 0) / rolls.length } : {}),
  };
}

/** Loadout labels without PoB's {id} link tags. */
export const cleanLabel = (s: string) => s.replace(/\s*\{[\w,]+\}\s*/g, " ").replace(/\s+/g, " ").trim();

/** What the settings window shows. */
export interface SettingsState {
  hotkey: string;
  poeActive: boolean;
  level?: number;
  guide?: {
    title: string;
    className?: string;
    ascendancy?: string;
    source: string;
    importedAt: string;
    loadouts: { key: string; label: string; kind: string; levelRange?: { min: number; max?: number } }[];
    canUndo: boolean;
    previousTitle?: string;
    sets: {
      trees: { id: number; title: string }[];
      items: { id: number; title: string }[];
      skills: { id: number; title: string }[];
      configs: { id: number; title: string }[];
    };
    selection: Selection;
    current: { key: string; label: string; treeSpecIndex: number; itemSetId: number; skillSetId: number; configSetId: number };
    slots: { slot: string; item: string; rarity: string }[];
    warnings: string[];
  };
  lastError?: string;
}

export class GuideState {
  build?: PobBuild;
  private targets: Record<string, SlotTarget> = {};
  private loadout?: Loadout;

  constructor(private readonly store: SettingsStore) {
    const g = store.get().guide;
    if (g) {
      try {
        this.build = parseBuildXml(g.xml);
      } catch (err) {
        console.error("[guide] stored guide no longer parses:", err);
      }
    }
    this.refresh();
  }

  async importGuide(input: string): Promise<void> {
    const res = await importBuild(input);
    const sourceLabel = res.source.kind === "url" ? res.source.site : res.source.kind === "code" ? "PoB code" : "PoB XML";
    const guide: StoredGuide = { input: res.source.kind === "url" ? input.trim() : "", sourceLabel, xml: res.xml, hash: res.hash, importedAt: new Date().toISOString() };
    this.build = res.build;
    const sel: Selection = res.build.activeLoadoutKey
      ? { kind: "loadout", key: res.build.activeLoadoutKey }
      : { kind: "sets", choice: {} };
    const old = this.store.get();
    // Keep the replaced guide so the import can be undone.
    this.store.update({ guide, selection: sel, previousGuide: old.guide ? { guide: old.guide, selection: old.selection } : undefined });
    this.refresh();
  }

  /** Puts back the guide that the last import replaced. */
  undoImport(): boolean {
    const prev = this.store.get().previousGuide;
    if (!prev) return false;
    try {
      this.build = parseBuildXml(prev.guide.xml);
    } catch {
      return false;
    }
    this.store.update({ guide: prev.guide, selection: prev.selection, previousGuide: undefined });
    this.refresh();
    return true;
  }

  /** Character level -> sets whose names match it (e.g. "Level 40-70"), or the matching loadout. */
  matchLevel(level: number): string {
    if (!this.build) return "Import a guide first.";
    const byLoadout = this.build.loadouts.filter((l) => l.levelRange && level >= l.levelRange.min && (l.levelRange.max === undefined || level <= l.levelRange.max));
    const best = byLoadout.sort((a, b) => b.levelRange!.min - a.levelRange!.min)[0];
    if (best) {
      this.select({ kind: "loadout", key: best.key });
      return `Picked ${cleanLabel(best.label)} for level ${level}.`;
    }
    const sets = setsForLevel(this.build, level);
    if (Object.values(sets).some((v) => v !== undefined)) {
      this.store.update({ level, selection: { kind: "sets", choice: sets } });
      this.refresh();
      return `Picked the sets named for level ${level}.`;
    }
    return `This guide doesn't name its loadouts by level, so pick one for level ${level} yourself.`;
  }

  select(selection: Selection): void {
    this.store.update({ selection });
    this.refresh();
  }

  setLevel(level: number | undefined): void {
    this.store.update({ level });
    if (this.build && level !== undefined) {
      this.store.update({ selection: { kind: "sets", choice: setsForLevel(this.build, level) } });
    }
    this.refresh();
  }

  /** Recomputes the active loadout and its targets after any change. */
  refresh(): void {
    this.loadout = undefined;
    this.targets = {};
    if (!this.build) return;
    const sel = this.store.get().selection;
    this.loadout =
      sel?.kind === "sets" ? makeLoadout(this.build, sel.choice) : getLoadout(this.build, sel?.key) ?? getLoadout(this.build);
    if (this.loadout) this.targets = effectiveTargets(targetSetFromLoadout(this.build, this.loadout));
  }

  check(itemText: string, hotkey: string): OverlayPayload {
    if (!this.build || !this.loadout) {
      return { kind: "message", title: "No guide yet", message: "Click the PoEssential tray icon, then import a guide or add your Path of Building character.", hotkey };
    }
    const check = checkAgainstTargets(itemText, this.targets);
    if (check.results.length === 0) {
      const cls = check.itemClass ? `This ${check.itemClass.toLowerCase()}` : "This item";
      return {
        kind: "message",
        title: "Nothing to compare",
        message: `${cls} has no slot in the guide's "${cleanLabel(this.loadout.label)}" gear.`,
        hotkey,
      };
    }
    return { kind: "result", loadout: cleanLabel(this.loadout.label), guide: this.guideTitle(), results: check.results, hotkey };
  }

  private guideTitle(): string {
    const m = this.build?.meta;
    return [m?.ascendClassName, m?.className && m.className !== m.ascendClassName ? `(${m.className})` : ""].filter(Boolean).join(" ") || "Guide";
  }

  settingsState(hotkey: string, poeActive: boolean, lastError?: string): SettingsState {
    const s = this.store.get();
    const base: SettingsState = { hotkey, poeActive, level: s.level, ...(lastError ? { lastError } : {}) };
    const b = this.build;
    const g = s.guide;
    if (!b || !g || !this.loadout) return base;
    const l = this.loadout;
    return {
      ...base,
      guide: {
        title: this.guideTitle(),
        className: b.meta.className,
        ascendancy: b.meta.ascendClassName,
        source: g.input || g.sourceLabel,
        importedAt: g.importedAt,
        loadouts: b.loadouts.map((x) => ({ key: x.key, label: cleanLabel(x.label), kind: x.kind, ...(x.levelRange ? { levelRange: x.levelRange } : {}) })),
        canUndo: !!s.previousGuide,
        previousTitle: s.previousGuide ? s.previousGuide.guide.sourceLabel : undefined,
        sets: {
          trees: b.treeSpecs.map((t) => ({ id: t.index, title: t.title })),
          items: b.itemSets.map((t) => ({ id: t.id, title: t.title })),
          skills: b.skillSets.map((t) => ({ id: t.id, title: t.title })),
          configs: b.configSets.map((t) => ({ id: t.id, title: t.title })),
        },
        selection: s.selection ?? { kind: "loadout", key: l.key },
        current: { key: l.key, label: cleanLabel(l.label), treeSpecIndex: l.treeSpecIndex, itemSetId: l.itemSetId, skillSetId: l.skillSetId, configSetId: l.configSetId },
        slots: equippedItems(b, l).map(({ slot, item }) => ({
          slot,
          item: item.parsed ? (item.parsed.baseType && item.parsed.baseType !== item.parsed.name ? `${item.parsed.name}, ${item.parsed.baseType}` : item.parsed.name) : "(unreadable)",
          rarity: item.parsed?.rarity ?? "?",
        })),
        warnings: b.warnings.map((w) => w.message),
      },
    };
  }
}
