import {
  editorSlots as gameEditorSlots,
  checkAgainstTargets,
  effectiveTargets,
  equippedItems,
  gemArtPath,
  itemArtPath,
  getLoadout,
  importBuild,
  importBuildFiles,
  makeLoadout,
  parseBuildXml,
  repairGuideXml,
  setsForLevel,
  targetSetFromLoadout,
  type CheckResult,
  type Loadout,
  type PobBuild,
  type SlotTarget,
} from "@poe-build-checker/importer";
import type { GuidePobTarget, PobSection } from "./character.js";
import type { FilterSources } from "./lootFilter.js";
import type { GuideFacts, Verdict } from "./verdict.js";
import { DEFAULT_TIER_SLACK, type Selection, type SettingsStore, type StoredGuide } from "./store.js";
import { applyEdits, editorSlots, sanitizeTarget } from "./targets.js";

/** What the overlay window draws. `pob` is filled in later, when Path of Building answers. */
export type OverlayPayload = (
  | { kind: "result"; loadout: string; guide: string; results: CheckResult[]; hotkey: string; noGuide?: boolean; guideNote?: string }
  | { kind: "message"; title: string; message: string; hotkey: string }
) & {
  requestId?: number;
  pob?: PobSection;
  verdict?: Verdict;
  item?: { name: string; baseType?: string; rarity: string; itemLevel?: number; quality?: number; sockets?: string; flags?: string[] };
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
    ...(r.target.source === "custom" ? { custom: true } : {}),
    ...(rolls.length ? { rollQuality: rolls.reduce((a, b) => a + b, 0) / rolls.length } : {}),
  };
}

/**
 * Loadout labels without PoB's {id} link tags. Titles come from shared builds, so they're cut
 * to a sane length first and only linear-time patterns run on them.
 */
export const cleanLabel = (s: string) => s.slice(0, 300).replace(/\{[\w,]+\}/g, " ").replace(/\s+/g, " ").trim();

/** One gem group of the guide's skill set, as the settings window draws it. */
export interface SkillGroupView {
  label: string;
  slot?: string;
  gems: { name: string; support: boolean; level?: number; quality?: number; enabled: boolean; art?: string }[];
}

const isSupportGem = (g: { skillId?: string; gemId?: string }) => /^Support/i.test(g.skillId ?? "") || /SupportGem|\/Support/i.test(g.gemId ?? "");

/** Gem groups of the loadout's skill set (enabled, not granted by items; at most 12, in PoB's order). */
export function skillGroups(b: PobBuild, l: Loadout): SkillGroupView[] {
  const set = b.skillSets.find((s) => s.id === l.skillSetId) ?? b.skillSets[0];
  return (set?.skills ?? [])
    .filter((s) => s.enabled && !s.source && s.gems.some((g) => g.nameSpec))
    .map((s) => {
      const gems = s.gems
        .filter((g) => g.nameSpec)
        .map((g) => ({
          name: cleanLabel(g.nameSpec).slice(0, 80),
          support: isSupportGem(g),
          ...(g.level ? { level: g.level } : {}),
          ...(g.quality ? { quality: g.quality } : {}),
          enabled: g.enabled,
          ...(gemArtPath(cleanLabel(g.nameSpec)) ? { art: gemArtPath(cleanLabel(g.nameSpec)) } : {}),
        }));
      const main = gems.find((g) => !g.support) ?? gems[0]!;
      return { label: cleanLabel(s.label ?? "").slice(0, 80) || main.name, ...(s.slot ? { slot: s.slot } : {}), gems };
    })
    .slice(0, 12);
}

/**
 * How a guide item is listed in Settings. Uniques by name ("Goldrim, Leather Cap"); rares and
 * magic items by base, since their names are random or PoB's placeholder "New Item".
 */
export function gearName(p: { name: string; baseType?: string; rarity: string }): string {
  const placeholder = /^New Item\b/i.test(p.name);
  if (p.rarity === "UNIQUE" || p.rarity === "RELIC") return p.baseType && p.baseType !== p.name && !placeholder ? `${p.name}, ${p.baseType}` : p.baseType ?? p.name;
  return p.baseType ?? (placeholder ? "Item" : p.name);
}

/** What items in a slot are checked against, for the hover card in Settings. */
export interface TargetSummary {
  bases?: string[];
  unique?: string;
  minItemLevel?: number;
  must: string[];
  nice: string[];
  niceAtLeast: number;
  edited: boolean;
  /** Shown for reference only: the player checks items against their own list. */
  reference?: boolean;
}

export function targetSummary(t: SlotTarget, edited: boolean): TargetSummary {
  const line = (r: SlotTarget["stats"][number]) => {
    const name = r.name ?? r.label;
    const unit = r.unit ?? "";
    if (r.min !== undefined && r.max !== undefined) return `${name} ${r.min}–${r.max}${unit}`;
    if (r.min !== undefined) return `${name} ${r.min}${unit}+`;
    if (r.max !== undefined) return `${name} up to ${r.max}${unit}`;
    return name;
  };
  return {
    ...(t.baseTypes?.length ? { bases: t.baseTypes } : {}),
    ...(t.unique ? { unique: t.unique } : {}),
    ...(t.minItemLevel ? { minItemLevel: t.minItemLevel } : {}),
    must: t.stats.filter((s) => s.priority === "must").map(line),
    nice: t.stats.filter((s) => s.priority === "nice").map(line),
    niceAtLeast: t.niceAtLeast,
    edited,
  };
}

/** What the settings window shows. */
export interface SettingsState {
  hotkey: string;
  poeActive: boolean;
  level?: number;
  targets: { mode: "guide" | "custom"; customCount: number; editedCount: number };
  setupDone: boolean;
  /** Tiers below the guide's roll that still count as a match. */
  tierSlack: 0 | 1 | 2;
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
    /** `art`: the item's picture path (see itemArt.ts), when the game data knows it. */
    slots: { slot: string; item: string; rarity: string; art?: string; target?: TargetSummary }[];
    /** The loadout's gem groups, drawn under the flasks in the gear view. */
    skills: SkillGroupView[];
    warnings: string[];
  };
  lastError?: string;
}

export class GuideState {
  build?: PobBuild;
  private targets: Record<string, SlotTarget> = {};
  private guideTargets: Record<string, SlotTarget> = {};
  private loadout?: Loadout;

  // ---- Item targets: guide gear (with edits) or the player's own list

  mode(): "guide" | "custom" {
    const s = this.store.get();
    if (s.targetMode === "custom" || !this.build) return "custom";
    return "guide";
  }

  setMode(mode: "guide" | "custom"): void {
    this.store.update({ targetMode: mode });
    this.refresh();
  }

  private editKey(): string | undefined {
    const g = this.store.get().guide;
    return g && this.loadout ? `${g.hash}:${this.loadout.key}` : undefined;
  }

  private edits(): Record<string, SlotTarget | null> {
    const k = this.editKey();
    return (k && this.store.get().targetEdits?.[k]) || {};
  }

  editorState() {
    const s = this.store.get();
    const mode = this.mode();
    return {
      mode,
      guideAvailable: !!this.build,
      loadoutLabel: this.loadout ? cleanLabel(this.loadout.label) : undefined,
      customCount: Object.keys(s.customTargets ?? {}).length,
      slots: editorSlots(gameEditorSlots(), mode, this.guideTargets, this.edits(), s.customTargets ?? {}),
    };
  }

  /** Saves one slot from the editor. */
  setSlot(slot: string, raw: unknown): void {
    const s = this.store.get();
    if (this.mode() === "custom") {
      this.store.update({ customTargets: { ...(s.customTargets ?? {}), [slot]: sanitizeTarget(raw, slot, "custom") } });
    } else {
      const k = this.editKey();
      if (!k) return;
      const t = sanitizeTarget(raw, slot, "guide", this.guideTargets[slot]?.guideItem);
      this.store.update({ targetEdits: { ...(s.targetEdits ?? {}), [k]: { ...this.edits(), [slot]: t } } });
    }
    this.refresh();
  }

  /** Guide mode: back to the guide's own target. */
  resetSlot(slot: string): void {
    const k = this.editKey();
    if (!k) return;
    const e = { ...this.edits() };
    delete e[slot];
    this.store.update({ targetEdits: { ...(this.store.get().targetEdits ?? {}), [k]: e } });
    this.refresh();
  }

  /** Stops checking items for a slot. */
  clearSlot(slot: string): void {
    const s = this.store.get();
    if (this.mode() === "custom") {
      const c = { ...(s.customTargets ?? {}) };
      delete c[slot];
      this.store.update({ customTargets: c });
    } else {
      const k = this.editKey();
      if (!k) return;
      this.store.update({ targetEdits: { ...(s.targetEdits ?? {}), [k]: { ...this.edits(), [slot]: null } } });
    }
    this.refresh();
  }

  /** Starts "My own list" from the guide's current gear (with edits). */
  copyGuideToCustom(): void {
    const copy: Record<string, SlotTarget> = {};
    for (const [slot, t] of Object.entries(applyEdits(this.guideTargets, this.edits()))) {
      const { guideItem: _g, ...rest } = t;
      copy[slot] = { ...rest, source: "custom" };
    }
    this.store.update({ customTargets: copy, targetMode: "custom" });
    this.refresh();
  }

  constructor(private readonly store: SettingsStore) {
    this.repairSaved();
    const g = store.get().guide;
    if (g) {
      try {
        this.build = parseBuildXml(g.xml);
      } catch (err) {
        console.error("[guide] stored guide no longer parses:", err);
      }
    }
    try {
      this.refresh();
    } catch (err) {
      // A saved choice that no longer fits the guide must not stop the app from starting.
      console.error("[guide] saved loadout choice doesn't work, using the default:", err);
      store.update({ selection: undefined });
      this.refresh();
    }
  }

  /**
   * Guides are converted once, at import. A fix in that conversion (e.g. Mobalytics' gem names in
   * 0.6.2) reaches guides saved before it here, without a new import. The hash stays: it names the
   * import, and the player's gear edits are kept under it.
   */
  private repairSaved(): void {
    const s = this.store.get();
    try {
      const xml = s.guide && repairGuideXml(s.guide.xml);
      const prev = s.previousGuide && repairGuideXml(s.previousGuide.guide.xml);
      if (s.guide && xml !== s.guide.xml) this.store.update({ guide: { ...s.guide, xml: xml! } });
      if (s.previousGuide && prev !== s.previousGuide.guide.xml) this.store.update({ previousGuide: { ...s.previousGuide, guide: { ...s.previousGuide.guide, xml: prev! } } });
    } catch (err) {
      console.error("[guide] couldn't update the saved guide:", err);
    }
  }

  async importGuide(input: string): Promise<void> {
    this.adopt(await importBuild(input), input);
  }

  /** PoE2 Build Planner files of one guide (each file a loadout). */
  async importGuideFiles(files: { name: string; text: string }[], label: string): Promise<void> {
    this.adopt(await importBuildFiles(files), "", `Build Planner: ${label}`.slice(0, 280));
  }

  private adopt(res: Awaited<ReturnType<typeof importBuild>>, input: string, label?: string): void {
    const s = res.source;
    const sourceLabel =
      label ?? (s.kind === "url" ? s.site : s.kind === "guide" ? `${s.site} guide` : s.kind === "buildFile" ? "Build Planner files" : s.kind === "code" ? "PoB code" : "PoB XML");
    const keepInput = s.kind === "url" || s.kind === "guide";
    const guide: StoredGuide = { input: keepInput ? input.trim() : "", sourceLabel, xml: res.xml, hash: res.hash, importedAt: new Date().toISOString() };
    this.build = res.build;
    const sel: Selection = res.build.activeLoadoutKey
      ? { kind: "loadout", key: res.build.activeLoadoutKey }
      : { kind: "sets", choice: {} };
    const old = this.store.get();
    // Keep the replaced guide so the import can be undone.
    this.store.update({ guide, selection: sel, targetMode: "guide", previousGuide: old.guide ? { guide: old.guide, selection: old.selection } : undefined });
    this.refresh();
  }

  setupDone(): void {
    this.store.update({ setupDone: true });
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
    this.guideTargets = {};
    if (this.build) {
      const sel = this.store.get().selection;
      this.loadout =
        sel?.kind === "sets" ? makeLoadout(this.build, sel.choice) : getLoadout(this.build, sel?.key) ?? getLoadout(this.build);
      if (this.loadout) this.guideTargets = effectiveTargets(targetSetFromLoadout(this.build, this.loadout));
    }
    this.targets = this.mode() === "custom" ? { ...(this.store.get().customTargets ?? {}) } : applyEdits(this.guideTargets, this.edits());
  }

  check(itemText: string, hotkey: string): OverlayPayload {
    const custom = this.mode() === "custom";
    if (!Object.keys(this.targets).length) {
      return custom && this.store.get().guide === undefined && !Object.keys(this.store.get().customTargets ?? {}).length
        ? { kind: "message", title: "No guide yet", message: "Click the PoEssential tray icon, then import a guide, add your Path of Building character, or make your own item list.", hotkey }
        : { kind: "message", title: "Nothing to compare", message: custom ? "Your item list has no slots yet. Add some in Settings → Item targets." : "The guide's gear has no slots left to check.", hotkey };
    }
    const where = custom ? "your item list" : `the guide's "${cleanLabel(this.loadout?.label ?? "")}" gear`;
    const check = checkAgainstTargets(itemText, this.targets, undefined, { tierSlack: this.tierSlack() });
    if (check.results.length === 0) {
      const cls = check.itemClass ? `This ${check.itemClass.toLowerCase()}` : "This item";
      return { kind: "message", title: "Nothing to compare", message: `${cls} has no slot in ${where}.`, hotkey };
    }
    return { kind: "result", loadout: custom ? "Your targets" : cleanLabel(this.loadout?.label ?? ""), guide: custom ? "Your targets" : this.guideTitle(), results: check.results, hotkey };
  }

  /**
   * Bases and uniques for the loot filter: what items are checked against now (the guide's
   * gear with your edits, or your own list).
   */
  filterSources(): { sources: FilterSources; label: string } | undefined {
    const targets = Object.values(this.targets);
    if (!targets.length) return undefined;
    const bases: string[] = [];
    const uniques: { name: string; base: string }[] = [];
    for (const t of targets) {
      if (t.unique) {
        const base = t.guideItem?.baseType;
        if (base) uniques.push({ name: t.unique, base });
      } else {
        bases.push(...(t.baseTypes ?? []));
      }
    }
    const label = this.mode() === "custom" ? "your item list" : `the guide's "${cleanLabel(this.loadout?.label ?? "")}" gear (${this.guideTitle()})`;
    return { sources: { bases, uniques }, label };
  }

  /** The guide's loadouts for the Passive tree's set picker: which is picked, or the sets chosen on Home. */
  setChoices(): { loadouts: { key: string; label: string; kind: string; levelRange?: { min: number; max?: number } }[]; selected?: string; current: string } | undefined {
    const b = this.build;
    const l = this.loadout;
    if (!b || !l) return undefined;
    const sel = this.store.get().selection;
    return {
      loadouts: b.loadouts.map((x) => ({ key: x.key, label: cleanLabel(x.label), kind: x.kind, ...(x.levelRange ? { levelRange: x.levelRange } : {}) })),
      ...(sel?.kind === "loadout" ? { selected: sel.key } : sel ? {} : { selected: l.key }),
      current: cleanLabel(l.label),
    };
  }

  /** The guide build for Path of Building, switched to the picked loadout. */
  pobTarget(): GuidePobTarget | undefined {
    const g = this.store.get().guide;
    const l = this.loadout;
    if (!this.build || !g || !l) return undefined;
    return {
      label: `Guide build · ${this.guideTitle()}`,
      xml: g.xml,
      hash: `${g.hash}:${l.treeSpecIndex}:${l.itemSetId}:${l.skillSetId}:${l.configSetId}`,
      sets: [l.treeSpecIndex, l.itemSetId, l.skillSetId, l.configSetId],
      build: this.build,
      loadout: l,
    };
  }

  tierSlack(): 0 | 1 | 2 {
    return this.store.get().tierSlack ?? DEFAULT_TIER_SLACK;
  }

  setTierSlack(v: 0 | 1 | 2): void {
    this.store.update({ tierSlack: v });
  }

  private guideTitle(): string {
    const m = this.build?.meta;
    return [m?.ascendClassName, m?.className && m.className !== m.ascendClassName ? `(${m.className})` : ""].filter(Boolean).join(" ") || "Guide";
  }

  settingsState(hotkey: string, poeActive: boolean, lastError?: string): SettingsState {
    const s = this.store.get();
    const base: SettingsState = {
      hotkey,
      poeActive,
      level: s.level,
      targets: { mode: this.mode(), customCount: Object.keys(s.customTargets ?? {}).length, editedCount: Object.keys(this.edits()).length },
      setupDone: !!s.setupDone,
      tierSlack: this.tierSlack(),
      ...(lastError ? { lastError } : {}),
    };
    const b = this.build;
    const g = s.guide;
    if (!b || !g || !this.loadout) return base;
    const l = this.loadout;
    // The gear view always shows the guide's items, so its hover cards show the guide's targets
    // (with the player's edits). In "my own list" mode they're marked as reference only.
    const edits = this.edits();
    const guideSet = applyEdits(this.guideTargets, edits);
    const custom = this.mode() === "custom";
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
        slots: equippedItems(b, l, { includeSwap: true }).map(({ slot, item }) => ({
          slot,
          item: item.parsed ? gearName(item.parsed) : "(unreadable)",
          rarity: item.parsed?.rarity ?? "?",
          ...(item.parsed && itemArtPath(item.parsed) ? { art: itemArtPath(item.parsed) } : {}),
          ...(guideSet[slot] ? { target: { ...targetSummary(guideSet[slot]!, slot in edits), ...(custom ? { reference: true } : {}) } } : {}),
        })),
        skills: skillGroups(b, l),
        warnings: b.warnings.map((w) => w.message),
      },
    };
  }
}
