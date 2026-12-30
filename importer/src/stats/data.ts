import { readFileSync } from "node:fs";
import { join } from "node:path";
import { currentGame, dataFolderName, onGameChange } from "../game.js";

/** Shapes of data/generated/*.json (built by scripts/build-data.ts from RePoE). */
export interface StatVariant {
  /** Text with "#" for each number, used as a lookup key. */
  s: string;
  /** Anchored regex source; one capture per number. */
  re: string;
  /** For each capture: index into ids, negate flag, other display handler. */
  a: { i: number; neg?: 1; h?: string }[];
}
export interface StatDef {
  /** Stable key, e.g. "stat_3299347043" (the trade hash). */
  k: string;
  ids: string[];
  /** Display template, e.g. "+# to maximum Life". */
  tpl: string;
  loc?: 1;
  item?: 1;
  v: StatVariant[];
}
export interface ModDef {
  id: string;
  d: string;
  t: string;
  a: "p" | "s";
  l: number;
  st: [string, number, number][];
  sw: [string, number][];
  c?: 1;
  /** Item classes the crafting bench can add this mod to. */
  bc?: string[];
  e?: 1;
  n?: string;
}
export interface BaseDef {
  c: string;
  t: string[];
  /** [level, str, dex, int] */
  r?: [number, number, number, number];
  /** Base defence ranges: armour, evasion, energy shield, ward. */
  p?: { ar?: [number, number]; ev?: [number, number]; es?: [number, number]; wd?: [number, number] };
  /** The item level the base starts dropping at. */
  d?: number;
  /** Weapons: [physical min, physical max, attack time in ms, critical chance in 1/100 %]. */
  w?: [number, number, number, number];
  /** Shields: chance to block, in %. */
  bl?: number;
  /** Melee weapons: range, in 1/10 m. */
  g?: number;
  /** The implicits' text, as the game shows it (ranges as "(20-30)"). */
  i?: string[];
  /** Versions of the base that share its name (Two-Stone Ring): the implicits only that one has, [] for none. */
  o?: string[][];
}
export interface ItemClassDef {
  n: string;
  cat?: string;
  inf?: string[];
}

export interface GameData {
  stats: StatDef[];
  statByKey: Map<string, StatDef>;
  mods: ModDef[];
  bases: Record<string, BaseDef>;
  classes: Record<string, ItemClassDef>;
  /** Lookup: text skeleton -> candidate stats (with the variant that produced the skeleton). */
  bySkeleton: Map<string, { stat: StatDef; variant: StatVariant; re: RegExp }[]>;
  /** Item class display name ("Rings") -> id ("Ring"). */
  classByName: Map<string, string>;
  /** Stat id -> mods that use it. */
  modsByStat: Map<string, ModDef[]>;
  baseNamesByLength: string[];
}

let cached: GameData | undefined;
let dataDir: string | undefined;
/** trade-types.json (scripts/build-trade-types.ts): stat key -> letters; null when the file is missing. */
interface TradeFile {
  /** Every stat the site has is in `t`. */
  all?: true;
  t: Record<string, string>;
  a?: Record<string, string[]>;
  w?: Record<string, [kind: string, key: string][]>;
  x?: Record<string, string>;
}
let tradeTypes: TradeFile | null | undefined;
function tradeFile(): TradeFile | null {
  if (tradeTypes === undefined) {
    try {
      tradeTypes = read<TradeFile>("trade-types.json");
    } catch {
      tradeTypes = null;
    }
  }
  return tradeTypes;
}

/**
 * Where the current game's data is, when it isn't next to this package (e.g. in an installed
 * app). Set it after setGame: each game has its own folder.
 */
export function setGameDataDir(dir: string | undefined): void {
  dataDir = dir;
  cached = undefined;
  tradeTypes = undefined;
}

/** The data folder set with setGameDataDir (installed app), or undefined for this package's own. */
export function gameDataDirOverride(): string | undefined {
  return dataDir;
}

onGameChange(() => {
  cached = undefined;
  tradeTypes = undefined;
});

const read = <T>(file: string): T =>
  JSON.parse(
    readFileSync(dataDir ? join(dataDir, file) : new URL(`../../data/${dataFolderName(currentGame())}/${file}`, import.meta.url), "utf8"),
  ) as T;

const TRADE_TYPE_NAMES: Record<string, string> = { e: "explicit", i: "implicit", f: "fractured", c: "crafted", n: "enchant", r: "rune", d: "desecrated" };

/**
 * The kinds of item line the trade site lists a stat under ("explicit", "implicit", "fractured",
 * "crafted", "enchant", PoE2 also "rune" and "desecrated"). A stat that isn't in the list is
 * explicit in PoE1, whose list leaves those out; PoE2's is complete, so there it can't be searched.
 */
export function tradeStatTypes(key: string): string[] {
  const file = tradeFile();
  const letters = file && Object.hasOwn(file.t, key) && typeof file.t[key] === "string" ? file.t[key] : file?.all ? "" : "e";
  const types = [...letters].map((c) => TRADE_TYPE_NAMES[c]).filter((t): t is string => !!t);
  return types.length || file?.all ? types : ["explicit"];
}

/**
 * The trade site's ids for a stat ("explicit.stat_3299347043"), one for each kind of line it lists it
 * under. Evasion on armour is another stat there than Evasion on a ring: with `isKind` ("ARMOUR",
 * "WEAPON", "Wand"…) the one for that item, else all of them. A line of its own ("text:…") is
 * looked up by its text. `kinds`: only these. By default all but a rune's, which isn't part of the
 * item; in PoE2 explicit and implicit are enough, since the site turns down a search with too many.
 */
export function tradeStatIds(key: string, kinds?: readonly string[], isKind?: (kind: string) => boolean): string[] {
  const file = tradeFile();
  const own = <T>(map: Record<string, T> | undefined, k: string): T | undefined => (map && Object.hasOwn(map, k) ? map[k] : undefined);
  const stat = key.startsWith("text:") ? own(file?.x, key.slice(5)) : key;
  if (!stat || !/^stat_\d+$/.test(stat)) return [];
  const keys = [stat, ...(own(file?.a, stat) ?? [])];
  const idsOf = (list: string[]) => list.flatMap((k) => tradeStatTypes(k).filter((t) => (kinds ? kinds.includes(t) : t !== "rune")).map((t) => `${t}.${k}`));
  const pairs = isKind && keys.map((k) => own(file?.w, k)).find(Boolean);
  const pick = pairs && (pairs.find(([kind]) => kind && isKind(kind)) ?? pairs.find(([kind]) => !kind));
  const usual = file?.all && !kinds ? idsOf(keys).filter((id) => /^(explicit|implicit)\./.test(id)) : [];
  if (usual.length && !pick) return usual;
  const picked = pick ? idsOf([pick[1]]) : [];
  return picked.length ? picked : idsOf(keys);
}

/** Loads the bundled game data once (about 4 MB of JSON). */
export function gameData(): GameData {
  if (cached) return cached;
  const { stats } = read<{ stats: StatDef[] }>("stats.json");
  const { mods } = read<{ mods: ModDef[] }>("mods.json");
  const { bases } = read<{ bases: Record<string, BaseDef> }>("bases.json");
  const { classes } = read<{ classes: Record<string, ItemClassDef> }>("item-classes.json");

  const bySkeleton = new Map<string, { stat: StatDef; variant: StatVariant; re: RegExp }[]>();
  const statByKey = new Map<string, StatDef>();
  for (const stat of stats) {
    if (!statByKey.has(stat.k)) statByKey.set(stat.k, stat);
    for (const variant of stat.v) {
      const key = skeletonKey(variant.s);
      let list = bySkeleton.get(key);
      if (!list) bySkeleton.set(key, (list = []));
      list.push({ stat, variant, re: new RegExp(variant.re, "i") });
    }
  }
  const classByName = new Map<string, string>();
  for (const [id, c] of Object.entries(classes)) {
    classByName.set(c.n.toLowerCase(), id);
    classByName.set(id.toLowerCase(), id);
  }
  const modsByStat = new Map<string, ModDef[]>();
  for (const m of mods) {
    for (const [sid] of m.st) {
      let list = modsByStat.get(sid);
      if (!list) modsByStat.set(sid, (list = []));
      list.push(m);
    }
  }
  const baseNamesByLength = Object.keys(bases).sort((a, b) => b.length - a.length);
  cached = { stats, statByKey, mods, bases, classes, bySkeleton, classByName, modsByStat, baseNamesByLength };
  return cached;
}

/** "+72% to Fire Resistance" and "{0}% to Fire Resistance" both become "#% to fire resistance". */
export function skeletonKey(text: string): string {
  return text
    .replace(/[+-]?\d+(?:\.\d+)?/g, "#")
    .replace(/\+#/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
