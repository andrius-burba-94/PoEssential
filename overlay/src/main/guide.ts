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
import type { Selection, SettingsStore, StoredGuide } from "./store.js";

/** What the overlay window draws. `pob` is filled in later, when Path of Building answers. */
export type OverlayPayload = (
  | { kind: "result"; loadout: string; guide: string; results: CheckResult[]; hotkey: string }
  | { kind: "message"; title: string; message: string; hotkey: string }
) & { requestId?: number; pob?: PobSection };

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
    this.store.update({ guide, selection: sel });
    this.refresh();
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
      return { kind: "message", title: "No guide yet", message: "Open the tray menu → Settings and import a guide or PoB code first.", hotkey };
    }
    const check = checkAgainstTargets(itemText, this.targets);
    if (check.results.length === 0) {
      const cls = check.itemClass ? `This ${check.itemClass.toLowerCase()}` : "This item";
      return {
        kind: "message",
        title: "Nothing to compare",
        message: `${cls} has no matching slot in "${this.loadout.label}". The guide's slots: ${Object.keys(this.targets).join(", ") || "none"}.`,
        hotkey,
      };
    }
    return { kind: "result", loadout: this.loadout.label, guide: this.guideTitle(), results: check.results, hotkey };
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
        loadouts: b.loadouts.map((x) => ({ key: x.key, label: x.label, kind: x.kind, ...(x.levelRange ? { levelRange: x.levelRange } : {}) })),
        sets: {
          trees: b.treeSpecs.map((t) => ({ id: t.index, title: t.title })),
          items: b.itemSets.map((t) => ({ id: t.id, title: t.title })),
          skills: b.skillSets.map((t) => ({ id: t.id, title: t.title })),
          configs: b.configSets.map((t) => ({ id: t.id, title: t.title })),
        },
        selection: s.selection ?? { kind: "loadout", key: l.key },
        current: { key: l.key, label: l.label, treeSpecIndex: l.treeSpecIndex, itemSetId: l.itemSetId, skillSetId: l.skillSetId, configSetId: l.configSetId },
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
