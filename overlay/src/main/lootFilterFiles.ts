import { app } from "electron";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { filterBaseList, gameData } from "@poe-build-checker/importer";
import {
  BUNDLED_FILTERS,
  bundledFilterText,
  FILTER_MARKER,
  FILTER_STYLES,
  filterStyle,
  gameColourName,
  highlightColour,
  MAX_TIERS,
  planFilter,
  renderFilter,
  type BundledFilter,
  type FilterPlan,
  type FilterSources,
} from "./lootFilter.js";
import { game } from "./game.js";
import { paths } from "./paths.js";
import { localFolder, type SettingsStore } from "./store.js";

/** The filter PoEssential writes, and the prefix of the base filters it copies. */
export const OUTPUT_FILE = "PoEssential.filter";
const COPY_MARKER = "# Copied by PoEssential";

/** NeverSink's filters bundled with the app (MIT, see NeverSink-LICENSE.txt in resources/filters and resources/filters-poe2). */
const BUNDLED_VERSION = { poe1: "NeverSink's filter 8.21.2", poe2: "NeverSink's filter for PoE2 1.0.0a (FilterBlade build 2026.347)" } as const;
/** Area level where maps start: from here the base filters hide more, and our levelling blocks stop. */
const MAPS_AREA_LEVEL = { poe1: 68, poe2: 65 } as const;

export interface LootFilterOptions {
  folder?: string;
  /** A bundled id ("neversink-2") or the name of a .filter file in the folder. */
  base: string;
  /** The colour style of a bundled base (FILTER_STYLES); the player's own filters keep their own colours. */
  style: string;
  fromGuide: boolean;
  fromCharacter: boolean;
  tiers: 0 | 1 | 2 | 3;
  /** Highlight colour for build items, "#rrggbb". */
  colour: string;
}

export interface LootFilterState {
  folder?: string;
  /** Whether that folder looks like PoE's settings folder. */
  folderLooksRight: boolean;
  /** The player's own filters there (not ours). */
  files: string[];
  bundled: { id: string; label: string }[];
  /** The colour styles this game bundles (only "default" when there's no choice). */
  styles: { id: string; label: string }[];
  options: LootFilterOptions;
  /** The game colour the beam and minimap icon get for options.colour (they only take a name). */
  colourName: string;
  maxTiers: number;
  plan: FilterPlan;
  sourceLabel: string;
  lastFile?: string;
  lastAt?: string;
  message?: { text: string; tone: "ok" | "bad" };
}

/** The game's own folder: Documents\My Games\Path of Exile (or "Path of Exile 2"). Electron follows OneDrive-redirected Documents. */
function defaultFolder(): string {
  return join(app.getPath("documents"), "My Games", game().filterFolderName);
}

/** PoE1 writes production_Config.ini there, PoE2 poe2_production_Config.ini. */
const CONFIG_FILE = () => (game().id === "poe2" ? "poe2_production_Config.ini" : "production_Config.ini");

/** True if the file doesn't exist, or PoEssential wrote it (so it may be replaced). */
function ours(file: string): boolean {
  if (!existsSync(file)) return true;
  try {
    const head = readFileSync(file, "utf8").slice(0, 200).replace(/^\uFEFF/, "");
    return head.startsWith(FILTER_MARKER) || head.startsWith(COPY_MARKER);
  } catch {
    return false;
  }
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, "utf8");
  renameSync(tmp, file);
}

export class LootFilters {
  private message?: LootFilterState["message"];

  constructor(
    private readonly store: SettingsStore,
    private readonly sources: () => { guide?: FilterSources; character?: FilterSources; guideLabel?: string; characterLabel?: string },
  ) {}

  options(): LootFilterOptions {
    const s = this.store.get().lootFilter ?? {};
    return {
      ...(s.folder ? { folder: s.folder } : {}),
      // A strictness only the other game bundles (Soft, Very strict... are PoE2 only) falls back to Semi-strict.
      base: s.base && (!/^neversink-\d$/.test(s.base) || BUNDLED_FILTERS[game().id].some((b) => b.id === s.base)) ? s.base : "neversink-2",
      style: filterStyle(game().id, s.style),
      fromGuide: s.fromGuide ?? true,
      fromCharacter: s.fromCharacter ?? false,
      tiers: s.tiers ?? 2,
      colour: highlightColour(s.colour),
    };
  }

  folder(): string {
    return this.options().folder ?? defaultFolder();
  }

  setOptions(raw: unknown): void {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const cur = this.store.get().lootFilter ?? {};
    const next = { ...cur };
    if (typeof r.base === "string" && r.base.length <= 200 && !/[\\/:*?"<>|]/.test(r.base)) next.base = r.base;
    if (typeof r.style === "string" && FILTER_STYLES[game().id].some((st) => st.id === r.style)) next.style = r.style;
    if (typeof r.fromGuide === "boolean") next.fromGuide = r.fromGuide;
    if (typeof r.fromCharacter === "boolean") next.fromCharacter = r.fromCharacter;
    if (typeof r.tiers === "number" && Number.isInteger(r.tiers) && r.tiers >= 0 && r.tiers <= MAX_TIERS) next.tiers = r.tiers as LootFilterOptions["tiers"];
    if (typeof r.colour === "string" && /^#[0-9a-f]{6}$/i.test(r.colour)) next.colour = r.colour.toLowerCase();
    this.store.update({ lootFilter: next });
    this.message = undefined;
  }

  setFolder(dir: string): boolean {
    const local = localFolder(dir);
    if (!local) return false;
    this.store.update({ lootFilter: { ...(this.store.get().lootFilter ?? {}), folder: local } });
    this.message = undefined;
    return true;
  }

  private plan(): { plan: FilterPlan; label: string } {
    const o = this.options();
    const s = this.sources();
    const merged: FilterSources = { bases: [], uniques: [] };
    const labels: string[] = [];
    if (o.fromGuide && s.guide) {
      merged.bases.push(...s.guide.bases);
      merged.uniques.push(...s.guide.uniques);
      if (s.guideLabel) labels.push(s.guideLabel);
    }
    if (o.fromCharacter && s.character) {
      merged.bases.push(...s.character.bases);
      merged.uniques.push(...s.character.uniques);
      if (s.characterLabel) labels.push(s.characterLabel);
    }
    return { plan: planFilter(merged, gameData().bases, o.tiers, filterBaseList()), label: labels.join(" + ") || "nothing selected" };
  }

  state(): LootFilterState {
    const o = this.options();
    const folder = this.folder();
    let files: string[] = [];
    try {
      files = readdirSync(folder)
        .filter((f) => f.toLowerCase().endsWith(".filter") && f !== OUTPUT_FILE && !f.startsWith("PoEssential base - "))
        .sort((a, b) => a.localeCompare(b));
    } catch {
      files = [];
    }
    const { plan, label } = this.plan();
    const s = this.store.get().lootFilter ?? {};
    return {
      folder,
      folderLooksRight: existsSync(join(folder, CONFIG_FILE())),
      files,
      bundled: BUNDLED_FILTERS[game().id].map(({ id, label: l }) => ({ id, label: l })),
      styles: FILTER_STYLES[game().id].map(({ id, label: l }) => ({ id, label: l })),
      options: o,
      colourName: gameColourName(o.colour),
      maxTiers: MAX_TIERS,
      plan,
      sourceLabel: label,
      ...(s.lastFile ? { lastFile: s.lastFile } : {}),
      ...(s.lastAt ? { lastAt: s.lastAt } : {}),
      ...(this.message ? { message: this.message } : {}),
    };
  }

  /** Writes PoEssential.filter (and the bundled base filter, if that's the base). */
  write(): void {
    const o = this.options();
    const folder = this.folder();
    const fail = (text: string) => {
      this.message = { text, tone: "bad" };
    };
    if (!existsSync(folder)) return fail(`That folder doesn't exist. Pick ${game().name}'s folder (Documents\\My Games\\${game().filterFolderName}).`);
    const { plan, label } = this.plan();
    if (!plan.exact.length && !plan.uniques.length) return fail("Nothing to highlight yet: import a guide or add a character, and pick what to use.");

    let importFile: string;
    const bundled = BUNDLED_FILTERS[game().id].find((b) => b.id === o.base);
    // PoE2: one self-contained file (our blocks + a copy of the base filter), no Import.
    const inlineBase = game().id === "poe2";
    let inline: { name: string; text: string } | undefined;
    // The bundled file in the chosen style, and how the copy names it ("Semi-strict, Sunprism style").
    const styleLabel = FILTER_STYLES[game().id].find((st) => st.id === o.style)?.label ?? "Default";
    const bundledText = (b: BundledFilter) =>
      bundledFilterText(b, o.style, (file) => {
        const path = join(paths.filtersDir(), file);
        return existsSync(path) ? readFileSync(path, "utf8") : undefined;
      });
    const kind = (label: string) => `${label.replace(/^NeverSink's filter: /, "")}${o.style === "default" ? "" : `, ${styleLabel} style`}`;
    try {
      if (bundled && inlineBase) {
        importFile = bundled.copyAs;
        inline = { name: `${BUNDLED_VERSION.poe2} (${kind(bundled.label)}, MIT licence, (c) NeverSink)`, text: bundledText(bundled) };
      } else if (bundled) {
        const target = join(folder, bundled.copyAs);
        if (!ours(target)) return fail(`"${bundled.copyAs}" already exists and wasn't made by PoEssential, so it was left alone.`);
        const text = bundledText(bundled);
        writeAtomic(target, `${COPY_MARKER} from ${BUNDLED_VERSION.poe1} (${kind(bundled.label)}, MIT licence, (c) NeverSink). Don't edit: it's replaced.\r\n${text}`);
        importFile = bundled.copyAs;
      } else {
        const name = basename(o.base);
        if (!name.toLowerCase().endsWith(".filter") || !existsSync(join(folder, name))) return fail("The base filter isn't in that folder any more. Pick another.");
        importFile = name;
        if (inlineBase) inline = { name, text: readFileSync(join(folder, name), "utf8") };
      }
      const out = join(folder, OUTPUT_FILE);
      if (!ours(out)) return fail(`"${OUTPUT_FILE}" already exists and wasn't made by PoEssential, so it was left alone.`);
      const at = new Date();
      writeAtomic(
        out,
        renderFilter(plan, { source: label, ...(inline ? { inline } : { importFile }), generatedAt: at.toLocaleString(), tiers: o.tiers, colour: o.colour, endgameAreaLevel: MAPS_AREA_LEVEL[game().id] }),
      );
      this.store.update({ lootFilter: { ...(this.store.get().lootFilter ?? {}), lastFile: out, lastAt: at.toISOString() } });
      const again = inline ? " Make it again after your base filter changes too: it holds a copy of it." : "";
      this.message = { text: `Saved ${OUTPUT_FILE}. In game: Options > Game > Item Filter > PoEssential (press Reload after making it again).${again}`, tone: "ok" };
    } catch (err) {
      fail(`Couldn't write the filter: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
