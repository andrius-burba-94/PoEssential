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
}
export interface ItemClassDef {
  n: string;
  cat?: string;
  inf?: string[];
}

export interface GameData {
  stats: StatDef[];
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
let tradeTypes: Record<string, string> | null | undefined;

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

const TRADE_TYPE_NAMES: Record<string, string> = { e: "explicit", i: "implicit", f: "fractured", c: "crafted", n: "enchant" };

/**
 * The kinds of item line the trade site lists a stat under ("explicit", "implicit", "fractured",
 * "crafted", "enchant"), for searches that should find it on any line. Explicit when not known.
 */
export function tradeStatTypes(key: string): string[] {
  if (tradeTypes === undefined) {
    try {
      tradeTypes = read<{ t: Record<string, string> }>("trade-types.json").t;
    } catch {
      tradeTypes = null;
    }
  }
  const letters = tradeTypes && Object.hasOwn(tradeTypes, key) && typeof tradeTypes[key] === "string" ? tradeTypes[key] : "e";
  const types = [...letters].map((c) => TRADE_TYPE_NAMES[c]).filter((t): t is string => !!t);
  return types.length ? types : ["explicit"];
}

/** Loads the bundled game data once (about 4 MB of JSON). */
export function gameData(): GameData {
  if (cached) return cached;
  const { stats } = read<{ stats: StatDef[] }>("stats.json");
  const { mods } = read<{ mods: ModDef[] }>("mods.json");
  const { bases } = read<{ bases: Record<string, BaseDef> }>("bases.json");
  const { classes } = read<{ classes: Record<string, ItemClassDef> }>("item-classes.json");

  const bySkeleton = new Map<string, { stat: StatDef; variant: StatVariant; re: RegExp }[]>();
  for (const stat of stats) {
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
  cached = { stats, mods, bases, classes, bySkeleton, classByName, modsByStat, baseNamesByLength };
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
