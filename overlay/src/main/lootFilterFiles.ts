import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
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
  fileState,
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
  highlightRarities,
  defenceOf,
  DEFENCES,
  plainMode,
  planFilter,
  renderFilter,
  resolveLooks,
  tiersOf,
  type BaseCatalogue,
  type BundledFilter,
  type FileState,
  type FilterPlan,
  type FilterSources,
  type LookKind,
  type Looks,
  type PlainMode,
  type Rarity,
  type LevellingHide,
  type DefenceId,
  type ResolvedLook,
  strictnessLevel,
} from "./lootFilter.js";
import { adjustFilter, adjustText, cleanAdjust, isAdjusted, mergeAdjust, type Adjust } from "./filterAdjust.js";
import { filterExamples, type FilterExamples } from "./filterExamples.js";
import { filterVersion } from "./filterReader.js";
import { followedCopyName, followedFile, followedFilters, isFollowed, withoutHeader, type FollowedFilter } from "./followedFilters.js";
import { game } from "./game.js";
import { myGamesHint } from "./gameFolders.js";
import { paths } from "./paths.js";
import { localFolder, picksKey, type FilterPicks, type SettingsStore } from "./store.js";

/** The most bases the player can switch on, or off, by hand. */
const MAX_PICKS = 400;
/** The biggest main filter the examples read (bundled ones are about 0.5 MB, big custom ones a few MB). */
const MAX_READ_FILTER_BYTES = 8 * 1024 * 1024;
const COPY_MARKER = "# Copied by PoEssential";

/** NeverSink's filters bundled with the app (MIT, see NeverSink-LICENSE.txt in resources/filters and resources/filters-poe2). */
const BUNDLED_NAME = { poe1: "NeverSink's filter", poe2: "NeverSink's filter for PoE2" } as const;
/** Area level where maps start: from here the base filters hide more, and our levelling blocks stop. */
const MAPS_AREA_LEVEL = { poe1: 68, poe2: 65 } as const;

export interface LootFilterOptions {
  folder?: string;
  /** A bundled id ("neversink-2"), the name of a .filter file in the folder, or a followed filter ("followed~<code>"). */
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
  /** Bases switched on by hand, and bases switched off, for the guide and character in use. */
  extra: string[];
  skipped: string[];
  /** How everything else looks: settings over the whole main filter. */
  adjust: Adjust;
  /** The filter file's name, without ".filter". */
  fileName: string;
  /** Which rarities of the build's items to highlight; the main filter decides about the others. */
  rarities: Rarity[];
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
  /** The filters followed on the Path of Exile website, as the game downloaded them. */
  followed: FollowedFilter[];
  bundled: { id: string; label: string }[];
  /** The colour styles this game bundles (only "default" when there's no choice). */
  styles: { id: string; label: string }[];
  options: LootFilterOptions;
  /** The guide and character the hand-picked bases are for (an opaque key: it only tells when they change). */
  picksFor: string;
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
  /** With "crafting": the plan's bases the hide rule hides while levelling. */
  levellingHidden: string[];
  plan: FilterPlan;
  sourceLabel: string;
  lastFile?: string;
  lastAt?: string;
  message?: { text: string; tone: "ok" | "bad" };
  /** Whether `adjust` reaches the main filter: PoE1 loads the player's own file by name, so that one stays as it is. */
  adjustable: boolean;
  /** What the main filter does with a few common drops; undefined when its file can't be read. */
  examples?: FilterExamples;
  /** Whether the filter file matches what would be written now. */
  file: FileState;
  /** Reset all: "ready" when there are changes made by hand, "undo" right after it, else "none". */
  reset: "ready" | "undo" | "none";
  /** Reset bases, the same way: about the bases picked for the guide and character in use. */
  picksReset: "ready" | "undo" | "none";
}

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

/** Windows doesn't tell C:\\ from c:\\, so a folder picked again in other letters is the same one. */
const samePath = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);

/** A filter file's text; some editors save UTF-16. Throws when it's far larger than any filter. */
function readFilter(file: string): string {
  const st = statSync(file);
  if (!st.isFile() || st.size > MAX_READ_FILTER_BYTES) throw new Error("your main filter is far too large to be a loot filter.");
  const raw = readFileSync(file);
  return raw[0] === 0xff && raw[1] === 0xfe ? raw.toString("utf16le") : raw.toString("utf8");
}

/**
 * Written next to the file, then renamed over it. Under a new name each time and never onto something
 * that's there: a link waiting at a fixed name would send the text to the file it points to.
 */
export function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, text, { encoding: "utf8", flag: "wx" });
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/** The main filter as read: its text without the player's adjustments, our own blocks, and what the two give. */
interface MainRead {
  text?: string;
  ours: string;
  examples?: FilterExamples;
  print: string;
}

type SavedFilter = NonNullable<ReturnType<SettingsStore["get"]>["lootFilter"]>;

export class LootFilters {
  private message?: LootFilterState["message"];
  /** The base catalogue of one game: it only changes with the game. */
  private catalogue?: { game: string; data: BaseCatalogue };
  /** The main filter's examples and the would-be file's fingerprint, for the last settings asked about. */
  private read?: MainRead & { key: string };
  /** What Reset all took away, until something is changed by hand again (or the app closes). */
  private beforeReset?: { saved: Pick<SavedFilter, "colour" | "looks" | "adjust">; picks: FilterPicks; picksFor: string };
  /** What Reset bases took away, until a base is picked by hand again (or the app closes). */
  private picksBefore?: { picks: FilterPicks; picksFor: string };

  constructor(
    private readonly store: SettingsStore,
    private readonly sources: () => { guide?: FilterSources; character?: FilterSources; guideLabel?: string; characterLabel?: string },
  ) {}

  options(): LootFilterOptions {
    const s = this.store.get().lootFilter ?? {};
    const picks = s.picks?.[picksKey(this.store.get())];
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
      adjust: cleanAdjust(s.adjust),
      extra: [...(picks?.extra ?? [])],
      skipped: [...(picks?.skipped ?? [])],
      fileName: filterFileName(s.fileName) ?? DEFAULT_FILTER_NAME,
      rarities: highlightRarities(s.rarities),
      plain: plainMode(s.plain),
      levellingHide: levellingHide(s.levellingHide),
    };
  }

  /** With Crafting only: the plan's bases the saved hide rule hides while levelling. */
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
    if (Array.isArray(r.rarities)) next.rarities = highlightRarities(r.rarities);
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
    // adjust: the settings to change; null goes back to the main filter's own look.
    if (r.adjust === null) delete next.adjust;
    else if (r.adjust) next.adjust = mergeAdjust(cleanAdjust(next.adjust), r.adjust);
    this.store.update({ lootFilter: this.patched(next, r) });
    this.message = undefined;
    if ("adjust" in r || "colour" in r || "look" in r) this.beforeReset = undefined;
    // A name the game can't use is said, not silently dropped.
    if ("fileName" in r && r.fileName !== "" && filterFileName(r.fileName) === undefined)
      this.message = { text: 'That name can\'t be used for a file. Leave out \\ / : * ? " < > | and keep it under 60 characters.', tone: "bad" };
  }

  /** The saved settings with the look, tier and colour parts of a patch applied (what a preview needs too). */
  private patched(saved: SavedFilter, r: Record<string, unknown>) {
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

  /** The examples with `raw` applied to the look of everything else, without saving: for a slider that is still being dragged. */
  previewAdjust(raw: unknown): FilterExamples | undefined {
    const o = this.options();
    const { text, ours, examples } = this.readMain(o, this.folder(), this.plan().plan);
    if (text === undefined || !this.adjustable(o)) return examples;
    return filterExamples(game().id, adjustFilter(text, mergeAdjust(o.adjust, raw)), ours, gameData().bases);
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
    this.savePicks({ extra: [...extra], skipped: [...skipped] });
    this.beforeReset = this.picksBefore = undefined;
  }

  /**
   * Reset bases: back to what the build gives, nothing added or switched off by hand for this guide
   * and character. The looks and everything else stay.
   */
  resetPicks(): void {
    const { extra, skipped } = this.options();
    if (!extra.length && !skipped.length) return;
    this.picksBefore = { picks: { extra, skipped }, picksFor: picksKey(this.store.get()) };
    this.savePicks({ extra: [], skipped: [] });
    this.beforeReset = undefined;
  }

  /** Puts back the bases Reset bases took away, for the guide and character they were picked for. */
  undoPicks(): void {
    if (this.picksReset(this.options()) !== "undo") return;
    this.savePicks(this.picksBefore!.picks);
    this.beforeReset = this.picksBefore = undefined;
  }

  private picksReset(o: LootFilterOptions): LootFilterState["picksReset"] {
    if (o.extra.length || o.skipped.length) return "ready";
    return this.picksBefore?.picksFor === picksKey(this.store.get()) ? "undo" : "none";
  }

  /** Whether anything was changed by hand: the looks, the bases picked, or how everything else looks. */
  private changedByHand(o: LootFilterOptions): boolean {
    return o.colour !== highlightColour(undefined) || Object.keys(o.looks).length > 0 || isAdjusted(o.adjust) || o.extra.length > 0 || o.skipped.length > 0;
  }

  /**
   * Takes back everything changed by hand: the looks and their colour, the bases picked for the
   * guide and character in use, and how everything else looks. What is chosen from the page's lists
   * and ticks (main filter, style, rarities, similar bases, the file) stays.
   */
  resetAll(): void {
    const o = this.options();
    if (!this.changedByHand(o)) return;
    const { colour, looks, adjust, ...rest } = this.store.get().lootFilter ?? {};
    this.beforeReset = { saved: { colour, looks, adjust }, picks: { extra: o.extra, skipped: o.skipped }, picksFor: picksKey(this.store.get()) };
    this.store.update({ lootFilter: rest });
    this.savePicks({ extra: [], skipped: [] });
  }

  /** Puts back what Reset all took away; the picks go to the guide and character they were for. */
  undoReset(): void {
    const b = this.beforeReset;
    if (!b) return;
    this.beforeReset = undefined;
    const saved = Object.fromEntries(Object.entries(b.saved).filter(([, v]) => v !== undefined));
    this.store.update({ lootFilter: { ...(this.store.get().lootFilter ?? {}), ...saved } });
    if (b.picks.extra.length || b.picks.skipped.length) this.savePicks(b.picks, b.picksFor);
    this.message = undefined;
  }

  /** Saves the hand-picked bases of a guide and character (the ones in use); the others keep theirs. */
  private savePicks(p: FilterPicks, key = picksKey(this.store.get())): void {
    const s = this.store.get();
    const { [key]: _old, ...others } = s.lootFilter?.picks ?? {};
    const picks = p.extra.length || p.skipped.length ? { ...others, [key]: p } : others;
    this.store.update({ lootFilter: { ...(s.lootFilter ?? {}), picks } });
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
    const now = this.readMain(o, folder, plan);
    const out = join(folder, this.outputFile());
    const file = fileState({ ...(s.lastFile ? { file: samePath(s.lastFile) } : {}), exists: !!s.lastFile && existsSync(s.lastFile), ...(s.lastPrint ? { print: s.lastPrint } : {}) }, { file: samePath(out), print: now.print });
    return {
      folder,
      folderLooksRight: existsSync(join(folder, CONFIG_FILE())),
      files,
      followed: followedFilters(folder),
      bundled: BUNDLED_FILTERS[game().id].map(({ id, label: l }) => ({ id, label: l })),
      styles: FILTER_STYLES[game().id].map(({ id, label: l }) => ({ id, label: l })),
      options: o,
      picksFor: picksKey(this.store.get()),
      looks: resolveLooks(o.colour, o.looks),
      adjustable: this.adjustable(o),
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
      ...(now.examples ? { examples: now.examples } : {}),
      file,
      reset: this.changedByHand(o) ? "ready" : this.beforeReset ? "undo" : "none",
      picksReset: this.picksReset(o),
    };
  }

  /** Our own part of the filter. `when` and `source` only go in its comments. */
  private ours(plan: FilterPlan, o: LootFilterOptions, rest: { source: string; when: string; importFile?: string; inline?: { name: string; text: string } }): string {
    return renderFilter(plan, {
      source: rest.source,
      ...(rest.inline ? { inline: rest.inline } : rest.importFile ? { importFile: rest.importFile } : {}),
      generatedAt: rest.when,
      tiers: { below: o.tiersBelow, above: o.tiersAbove },
      colour: o.colour,
      looks: o.looks,
      endgameAreaLevel: MAPS_AREA_LEVEL[game().id],
      rarities: o.rarities,
      plain: o.plain,
      levellingHide: o.levellingHide,
    });
  }

  /** Whether the main filter's text ends up in a file we write: always, except the player's own file on PoE1 (imported by name). */
  private adjustable(o: LootFilterOptions): boolean {
    return game().id === "poe2" || isFollowed(o.base) || BUNDLED_FILTERS[game().id].some((b) => b.id === o.base);
  }

  /** The included filter `b` in the chosen style. */
  private bundledText(b: BundledFilter, style: string): string {
    return bundledFilterText(b, style, (file) => {
      const path = join(paths.filtersDir(), file);
      return existsSync(path) ? readFileSync(path, "utf8") : undefined;
    });
  }

  /**
   * Reads the main filter (included, in its style, or the player's own file): what it does with a
   * few common drops, and a fingerprint of the file that would be written now. Read again only
   * when the settings or the file change.
   */
  private readMain(o: LootFilterOptions, folder: string, plan: FilterPlan): MainRead {
    const bundled = BUNDLED_FILTERS[game().id].find((b) => b.id === o.base);
    const followed = followedFile(folder, o.base);
    const file = bundled ? join(paths.filtersDir(), bundled.file) : (followed ?? join(folder, basename(o.base)));
    const ours = this.ours(plan, o, { source: "", when: "" });
    let stamp = "missing";
    let readable = false;
    try {
      const st = statSync(file);
      stamp = `${st.size}|${st.mtimeMs}`;
      readable = st.isFile() && st.size <= MAX_READ_FILTER_BYTES;
    } catch {
      // Not there any more: no examples, and the file can't be up to date.
    }
    // PoE1's file imports the main filter by name (the player's own, or our copy of an included one): without it, ours is broken.
    const imported = game().id === "poe2" ? "" : existsSync(join(folder, bundled ? bundled.copyAs : followed ? followedCopyName(o.base) : basename(o.base))) ? "there" : "missing";
    const key = [game().id, file, stamp, bundled ? o.style : "", imported, JSON.stringify(o.adjust), ours].join("\n");
    if (this.read?.key === key) return this.read;
    let text: string | undefined;
    try {
      if (readable) text = bundled ? this.bundledText(bundled, o.style) : followed ? withoutHeader(readFilter(file)) : readFilter(file);
    } catch {
      text = undefined;
    }
    // The player's own filter on PoE1 is imported by name: its text isn't part of our file.
    const adjust = this.adjustable(o);
    const seen = text !== undefined && adjust ? adjustFilter(text, o.adjust) : text;
    const copied = adjust ? (seen ?? `${stamp}${isAdjusted(o.adjust) ? JSON.stringify(o.adjust) : ""}`) : "";
    const print = createHash("sha256").update([ours, o.base, imported, copied].join("\0")).digest("hex");
    const examples = seen === undefined ? undefined : filterExamples(game().id, seen, ours, gameData().bases);
    this.read = { key, print, ours, ...(text === undefined ? {} : { text }), ...(examples ? { examples } : {}) };
    return this.read;
  }

  /** Writes the filter (and the included main filter, if that's the one picked). */
  write(): void {
    const o = this.options();
    const folder = this.folder();
    const fail = (text: string) => {
      this.message = { text, tone: "bad" };
    };
    if (!existsSync(folder)) return fail(`That folder doesn't exist. Pick ${game().name}'s folder (${myGamesHint(game())}).`);
    const { plan, label } = this.plan();
    if (!plan.exact.length && !plan.uniques.length) return fail("Import a guide, add a character or pick a base first.");

    let importFile: string;
    const bundled = BUNDLED_FILTERS[game().id].find((b) => b.id === o.base);
    const followed = followedFile(folder, o.base);
    // PoE2: one self-contained file (our blocks + a copy of the base filter), no Import.
    const inlineBase = game().id === "poe2";
    let inline: { name: string; text: string } | undefined;
    // How the copy is named inside the file ("Semi-strict, Sunprism style").
    const styleLabel = FILTER_STYLES[game().id].find((st) => st.id === o.style)?.label ?? "Default";
    const changes = isAdjusted(o.adjust) ? `, changed in PoEssential: ${adjustText(o.adjust)}` : "";
    const named = (b: BundledFilter, text: string) => {
      const version = filterVersion(text);
      return `${BUNDLED_NAME[game().id]}${version ? ` ${version}` : ""} (${b.label.replace(/^NeverSink's filter: /, "")}${o.style === "default" ? "" : `, ${styleLabel} style`}, MIT licence, (c) NeverSink)${changes}`;
    };
    try {
      if (bundled && inlineBase) {
        importFile = bundled.copyAs;
        const text = this.bundledText(bundled, o.style);
        inline = { name: named(bundled, text), text: adjustFilter(text, o.adjust) };
      } else if (bundled) {
        const target = join(folder, bundled.copyAs);
        if (!ours(target)) return fail(`"${bundled.copyAs}" already exists and wasn't made by PoEssential, so it was left alone.`);
        const text = this.bundledText(bundled, o.style);
        writeAtomic(target, `${COPY_MARKER} from ${named(bundled, text)}. Don't edit: it's replaced.\r\n${adjustFilter(text, o.adjust)}`);
        importFile = bundled.copyAs;
      } else if (followed) {
        if (!existsSync(followed)) return fail("The filter you followed isn't in the game's folder any more. Pick another.");
        const f = followedFilters(folder).find((x) => x.id === o.base);
        const name = `${f?.name ?? "a filter"}${f?.version ? ` ${f.version}` : ""} (followed on the Path of Exile website)${changes}`;
        const text = adjustFilter(withoutHeader(readFilter(followed)), o.adjust);
        importFile = followedCopyName(o.base);
        if (inlineBase) inline = { name, text };
        else {
          const target = join(folder, importFile);
          if (!ours(target)) return fail(`"${importFile}" already exists and wasn't made by PoEssential, so it was left alone.`);
          writeAtomic(target, `${COPY_MARKER} from ${name}. Don't edit: it's replaced.\r\n${text}`);
        }
      } else {
        const name = basename(o.base);
        if (!name.toLowerCase().endsWith(".filter") || !existsSync(join(folder, name))) return fail("Your main filter isn't in that folder any more. Pick another.");
        importFile = name;
        if (inlineBase) inline = { name: `${name}${changes}`, text: adjustFilter(readFilter(join(folder, name)), o.adjust) };
      }
      const outputFile = this.outputFile();
      const out = join(folder, outputFile);
      if (!ours(out)) return fail(`"${outputFile}" already exists and wasn't made by PoEssential, so it was left alone. Give the filter another name.`);
      const at = new Date();
      const saved = this.store.get().lootFilter ?? {};
      const again = !!saved.lastFile && existsSync(saved.lastFile);
      writeAtomic(out, this.ours(plan, o, { source: label, when: at.toLocaleString(), ...(inline ? { inline } : { importFile }) }));
      const { print } = this.readMain(o, folder, plan);
      this.store.update({ lootFilter: { ...saved, lastFile: out, lastAt: at.toISOString(), lastPrint: print } });
      this.message = { text: again ? "The filter is updated." : "The filter is saved.", tone: "ok" };
    } catch (err) {
      fail(`Couldn't write the filter: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
