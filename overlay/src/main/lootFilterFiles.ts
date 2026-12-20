import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { filterBaseList, gameData } from "@poe-build-checker/importer";
import {
  BASE_COPY_PREFIX,
  baseCatalogue,
  BUNDLED_FILTERS,
  bundledFilterText,
  cleanLooks,
  DEFAULT_FILTER_NAME,
  FILTER_MARKER,
  FILTER_STYLES,
  filterFileName,
  filterStyle,
  GAME_COLOUR_TABLE,
  highlightColour,
  LOOK_KINDS,
  LOOK_LIMITS,
  MAX_TIERS,
  mergeLook,
  MINIMAP_SHAPES,
  PLAIN_MODES,
  HIDE_BY,
  levellingHide,
  hiddenWhileLevelling,
  defenceOf,
  DEFENCES,
  plainMode,
  planFilter,
  renderFilter,
  resolveLooks,
  tiersOf,
  type BaseCatalogue,
  type BundledFilter,
  type FilterPlan,
  type FilterSources,
  type LookKind,
  type Looks,
  type PlainMode,
  type LevellingHide,
  type DefenceId,
  type ResolvedLook,
  strictnessLevel,
} from "./lootFilter.js";
import { styleSamples, type SampleLook, type StyleTable } from "./filterStyles.js";
import { game } from "./game.js";
import { myGamesHint } from "./gameFolders.js";
import { paths } from "./paths.js";
import { localFolder, type SettingsStore } from "./store.js";

/** The most bases the player can switch on, or off, by hand. */
const MAX_PICKS = 400;
/** The base filter the preview samples read (bundled ones are about 0.5 MB, big custom ones a few MB). */
const MAX_SAMPLE_FILTER_BYTES = 16 * 1024 * 1024;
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
  /** Similar bases: how many tiers of lower-level bases, and of higher-level ones (0 to MAX_TIERS each). */
  tiersBelow: number;
  tiersAbove: number;
  /** Highlight colour for build items, "#rrggbb". */
  colour: string;
  /** The player's own look for each kind of drop; what's left out is automatic. */
  looks: Looks;
  /** Bases switched on by hand, and bases switched off. */
  extra: string[];
  skipped: string[];
  /** The filter file's name, without ".filter". */
  fileName: string;
  /** When normal and magic items on the build's own bases show: while levelling and as crafting bases, as crafting bases only, or always. */
  plain: PlainMode;
  /** With "crafting": which bases lose their levelling highlight (all, by name, or by armour type). */
  levellingHide: LevellingHide;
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
  /** Each kind's look as the filter will write it, automatic choices filled in. */
  looks: Record<LookKind, ResolvedLook>;
  /** What a look can be made of: the game's beam and icon colours, icon shapes, and the limits. */
  palette: { colours: readonly (readonly [string, number, number, number])[]; shapes: readonly string[]; limits: typeof LOOK_LIMITS };
  /** The file the filter is saved as, e.g. "PoEssential.filter". */
  outputFile: string;
  maxTiers: number;
  /** Area level where maps start in this game: the "while levelling" rule ends there. */
  mapsAreaLevel: number;
  /** Armour types to pick from (Crafting only › By armour type). */
  defences: readonly { id: DefenceId; label: string }[];
  /** The defence type of each armour base in the plan (weapons and jewellery have none). */
  planDefences: Record<string, DefenceId>;
  /** With "crafting": the plan's bases that lose their levelling highlight under the current rule. */
  levellingHidden: string[];
  plan: FilterPlan;
  sourceLabel: string;
  lastFile?: string;
  lastAt?: string;
  message?: { text: string; tone: "ok" | "bad" };
  /** A few common drops (Chaos Orb, Exalted Orb) as the base filter shows them, in the chosen style. */
  baseSamples: SampleLook[];
}

/** The drops shown to give an idea of a base filter's look (filterStyles.ts styleSamples). */
const SAMPLE_DROPS = ["Chaos Orb", "Exalted Orb"];

/** The game's own folder: Documents\My Games\Path of Exile (or "Path of Exile 2"); on Linux, inside its Proton prefix. */
function defaultFolder(): string {
  return paths.myGames();
}

/** PoE1 writes production_Config.ini there, PoE2 poe2_production_Config.ini. */
const CONFIG_FILE = () => (game().id === "poe2" ? "poe2_production_Config.ini" : "production_Config.ini");

/** True if PoEssential wrote the file (it starts with our marker). */
function written(file: string): boolean {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const buf = Buffer.alloc(200);
    const head = buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, 0)).replace(/^\uFEFF/, "");
    return head.startsWith(FILTER_MARKER) || head.startsWith(COPY_MARKER);
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** True if the file doesn't exist, or PoEssential wrote it (so it may be replaced). */
function ours(file: string): boolean {
  return !existsSync(file) || written(file);
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, "utf8");
  renameSync(tmp, file);
}

export class LootFilters {
  private message?: LootFilterState["message"];
  /** The base catalogue of one game: it only changes with the game. */
  private catalogue?: { game: string; data: BaseCatalogue };
  /** The base filter's sample drops, for the last base, style and file version asked about. */
  private samples?: { key: string; looks: SampleLook[] };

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
      // Settings saved before tiers were split have one number for both ways.
      ...(({ below, above }) => ({ tiersBelow: below, tiersAbove: above }))(tiersOf({ below: s.tiersBelow ?? s.tiers ?? 2, above: s.tiersAbove ?? s.tiers ?? 2 })),
      colour: highlightColour(s.colour),
      looks: cleanLooks(s.looks),
      extra: [...(s.extra ?? [])],
      skipped: [...(s.skipped ?? [])],
      fileName: filterFileName(s.fileName) ?? DEFAULT_FILTER_NAME,
      plain: plainMode(s.plain),
      levellingHide: levellingHide(s.levellingHide),
    };
  }

  /** With Crafting only: the plan's bases that lose their levelling highlight under the saved rule. */
  private levellingHidden(plan: FilterPlan, o: LootFilterOptions): string[] {
    return o.plain === "crafting" ? hiddenWhileLevelling([...plan.exact, ...plan.similar], gameData().bases, o.levellingHide) : [];
  }

  /** The file the filter is saved as. */
  outputFile(): string {
    return `${this.options().fileName}.filter`;
  }

  /** Every base a filter can name, for the picker and the tooltips. */
  bases(): BaseCatalogue {
    const id = game().id;
    if (this.catalogue?.game !== id) {
      const classes = gameData().classes;
      this.catalogue = { game: id, data: baseCatalogue(gameData().bases, (c) => classes[c]?.n ?? c, filterBaseList()) };
    }
    return this.catalogue.data;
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
    if (PLAIN_MODES.some((m) => m === r.plain)) next.plain = plainMode(r.plain);
    // levellingHide: { by?, names?, defences? }, each part replacing the saved one.
    if (r.levellingHide && typeof r.levellingHide === "object") {
      const part = r.levellingHide as Record<string, unknown>;
      const cur = levellingHide(next.levellingHide);
      next.levellingHide = levellingHide({
        by: HIDE_BY.some((b) => b === part.by) ? part.by : cur.by,
        names: Array.isArray(part.names) ? part.names : cur.names,
        defences: Array.isArray(part.defences) ? part.defences : cur.defences,
      });
    }
    this.store.update({ lootFilter: this.patched(next, r) });
    this.message = undefined;
    // A name the game can't use is said, not silently dropped.
    if ("fileName" in r && r.fileName !== "" && filterFileName(r.fileName) === undefined)
      this.message = { text: 'That name can\'t be used for a file. Leave out \\ / : * ? " < > | and keep it under 60 characters.', tone: "bad" };
  }

  /** The saved settings with the look, tier and colour parts of a patch applied (what a preview needs too). */
  private patched(saved: NonNullable<ReturnType<SettingsStore["get"]>["lootFilter"]>, r: Record<string, unknown>) {
    const next = { ...saved };
    const tier = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_TIERS ? v : undefined);
    const [below, above] = [tier(r.tiersBelow), tier(r.tiersAbove)];
    if (below !== undefined || above !== undefined) {
      const cur = this.options();
      next.tiersBelow = below ?? cur.tiersBelow;
      next.tiersAbove = above ?? cur.tiersAbove;
      delete next.tiers;
    }
    if (typeof r.colour === "string" && /^#[0-9a-f]{6}$/i.test(r.colour)) next.colour = r.colour.toLowerCase();
    // look: { kind, set: { text: "#rrggbb", beam: "off", size: null, ... } }; reset: true clears the kind.
    const look = r.look as { kind?: unknown; set?: unknown; reset?: unknown } | undefined;
    const kind = LOOK_KINDS.find((k) => k === look?.kind);
    if (look && kind) {
      const looks = cleanLooks(next.looks);
      const merged = look.reset === true ? {} : mergeLook(looks[kind], look.set);
      if (Object.keys(merged).length) looks[kind] = merged;
      else delete looks[kind];
      next.looks = looks;
    }
    if (r.fileName === "") delete next.fileName;
    else if (filterFileName(r.fileName) !== undefined) next.fileName = filterFileName(r.fileName)!;
    return next;
  }

  /** How the looks would be with `raw` applied, without saving: for a colour picker that is still being dragged. */
  previewLooks(raw: unknown): Record<LookKind, ResolvedLook> {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const next = this.patched(this.store.get().lootFilter ?? {}, r);
    return resolveLooks(next.colour, cleanLooks(next.looks));
  }

  /**
   * Switches one base on or off by hand. A base the build already highlights (its own, or a
   * similar one) is switched off by skipping it; any other is switched on by adding it.
   */
  setBase(name: unknown, on: unknown): void {
    if (typeof name !== "string" || typeof on !== "boolean" || !this.bases().rows.some((b) => b.n === name && b.gear)) return;
    const o = this.options();
    const auto = this.plan({ extra: [], skipped: [] }).plan;
    const fromBuild = auto.exact.includes(name) || auto.similar.includes(name);
    const extra = new Set(o.extra);
    const skipped = new Set(o.skipped);
    skipped.delete(name);
    extra.delete(name);
    if (on && !fromBuild) extra.add(name);
    if (!on && fromBuild) skipped.add(name);
    if (extra.size > MAX_PICKS || skipped.size > MAX_PICKS) {
      this.message = { text: `That's more than ${MAX_PICKS} bases picked by hand: clear some first.`, tone: "bad" };
      return;
    }
    this.store.update({ lootFilter: { ...(this.store.get().lootFilter ?? {}), extra: [...extra], skipped: [...skipped] } });
    this.message = undefined;
  }

  /** Back to what the build gives: nothing added or switched off by hand. */
  clearPicks(): void {
    const { extra: _e, skipped: _s, ...rest } = this.store.get().lootFilter ?? {};
    this.store.update({ lootFilter: rest });
    this.message = undefined;
  }

  setFolder(dir: string): boolean {
    const local = localFolder(dir);
    if (!local) return false;
    this.store.update({ lootFilter: { ...(this.store.get().lootFilter ?? {}), folder: local } });
    this.message = undefined;
    return true;
  }

  private plan(picks?: { extra: string[]; skipped: string[] }): { plan: FilterPlan; label: string } {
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
    const plan = planFilter(merged, gameData().bases, { below: o.tiersBelow, above: o.tiersAbove }, filterBaseList(), picks ?? { extra: o.extra, skipped: o.skipped });
    return { plan, label: labels.join(" + ") || (plan.picked.length ? "bases you picked" : "nothing selected") };
  }

  state(): LootFilterState {
    const o = this.options();
    const folder = this.folder();
    let files: string[] = [];
    try {
      // The player's own filters: not the one we write, nor any other file PoEssential made
      // (an earlier filter under another name, or a NeverSink copy).
      files = readdirSync(folder)
        .filter((f) => f.toLowerCase().endsWith(".filter") && f.toLowerCase() !== this.outputFile().toLowerCase() && !f.startsWith(BASE_COPY_PREFIX) && !written(join(folder, f)))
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
      looks: resolveLooks(o.colour, o.looks),
      palette: { colours: GAME_COLOUR_TABLE, shapes: MINIMAP_SHAPES, limits: LOOK_LIMITS },
      outputFile: this.outputFile(),
      maxTiers: MAX_TIERS,
      mapsAreaLevel: MAPS_AREA_LEVEL[game().id],
      defences: DEFENCES,
      planDefences: Object.fromEntries([...plan.exact, ...plan.similar].flatMap((n) => {
        const d = defenceOf(gameData().bases[n]);
        return d ? [[n, d]] : [];
      })),
      levellingHidden: this.levellingHidden(plan, o),
      plan,
      sourceLabel: label,
      ...(s.lastFile ? { lastFile: s.lastFile } : {}),
      ...(s.lastAt ? { lastAt: s.lastAt } : {}),
      ...(this.message ? { message: this.message } : {}),
      baseSamples: this.baseSamples(o, folder),
    };
  }

  /** How the base filter (bundled, in its style, or the player's own file) shows a few common drops. */
  private baseSamples(o: LootFilterOptions, folder: string): SampleLook[] {
    const bundled = BUNDLED_FILTERS[game().id].find((b) => b.id === o.base);
    const file = bundled ? join(paths.filtersDir(), bundled.file) : join(folder, basename(o.base));
    let mtime: number;
    try {
      const st = statSync(file);
      // Only a preview: a file far bigger than any real filter isn't read at every refresh.
      if (!st.isFile() || st.size > MAX_SAMPLE_FILTER_BYTES) return [];
      mtime = st.mtimeMs;
    } catch {
      return [];
    }
    const key = `${file}|${mtime}|${bundled ? o.style : ""}`;
    if (this.samples?.key === key) return this.samples.looks;
    let looks: SampleLook[] = [];
    try {
      const text = readFileSync(file, "utf8");
      const tableFile = join(paths.filtersDir(), "styles", `${o.style}.json`);
      const table = bundled && existsSync(tableFile) ? (JSON.parse(readFileSync(tableFile, "utf8")) as StyleTable) : undefined;
      looks = styleSamples(text, table, bundled ? strictnessLevel(bundled) : 0, SAMPLE_DROPS);
    } catch {
      looks = [];
    }
    this.samples = { key, looks };
    return looks;
  }

  /** Writes the filter (and the bundled base filter, if that's the base). */
  write(): void {
    const o = this.options();
    const folder = this.folder();
    const fail = (text: string) => {
      this.message = { text, tone: "bad" };
    };
    if (!existsSync(folder)) return fail(`That folder doesn't exist. Pick ${game().name}'s folder (${myGamesHint(game())}).`);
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
      const outputFile = this.outputFile();
      const out = join(folder, outputFile);
      if (!ours(out)) return fail(`"${outputFile}" already exists and wasn't made by PoEssential, so it was left alone. Give the filter another name.`);
      const at = new Date();
      writeAtomic(
        out,
        renderFilter(plan, { source: label, ...(inline ? { inline } : { importFile }), generatedAt: at.toLocaleString(), tiers: { below: o.tiersBelow, above: o.tiersAbove }, colour: o.colour, looks: o.looks, endgameAreaLevel: MAPS_AREA_LEVEL[game().id], plain: o.plain, levellingHidden: this.levellingHidden(plan, o) }),
      );
      this.store.update({ lootFilter: { ...(this.store.get().lootFilter ?? {}), lastFile: out, lastAt: at.toISOString() } });
      const again = inline ? " Make it again after your base filter changes too: it holds a copy of it." : "";
      this.message = { text: `Saved ${outputFile}. In game: Options > Game > Item Filter > ${o.fileName} (press Reload after making it again).${again}`, tone: "ok" };
    } catch (err) {
      fail(`Couldn't write the filter: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
