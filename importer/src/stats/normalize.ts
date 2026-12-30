import { activeMods } from "../item.js";
import type { ModLine, ParsedItem } from "../model.js";
import { gameData, skeletonKey, type BaseDef, type GameData, type StatDef } from "./data.js";

/** One mod line turned into a stat and numbers. */
export interface NormalizedMod {
  /** Stat key ("stat_3299347043"), or "text:<skeleton>" when no stat matched. */
  key: string;
  statIds: string[];
  /** Display template, e.g. "+# to maximum Life". */
  label: string;
  /** Numbers as shown, signed ("reduced" lines are negative), in stat-id order. */
  values: number[];
  /** One number to compare: the value, or the average for "Adds # to #". */
  value: number;
  /** Raw stat values by stat id (as in mod data), for tier lookup. */
  parts?: { statId: string; raw: number }[];
  /** Roll ranges, when the text carried them ("(40-50)%" or "+72(70-79)"). */
  ranges?: { min: number; max: number }[];
  local: boolean;
  source: ModLine;
  /** The text after resolving PoB ranges. */
  text: string;
}

export interface ItemContext {
  itemClass?: string;
  category?: string;
  baseType?: string;
  base?: BaseDef;
  /** Base tags plus influence tags, for spawn weights. */
  tags: string[];
}

const LOCAL_CATEGORIES = new Set(["Weapon", "Armour", "Shield", "Quiver", "Flask", "Jewel", "AbyssJewel"]);
// Both games' classes (each game's data only has its own): PoE2 adds spears, flails, crossbows,
// talismans, bucklers and foci.
export const ONE_HAND = new Set(["Claw", "Dagger", "Rune Dagger", "One Hand Sword", "Thrusting One Hand Sword", "One Hand Axe", "One Hand Mace", "Sceptre", "Wand", "Spear", "Flail"]);
export const TWO_HAND = new Set(["Bow", "Staff", "Warstaff", "Two Hand Sword", "Two Hand Axe", "Two Hand Mace", "FishingRod", "Crossbow", "Talisman", "TrapTool"]);
/** PoE1's one shield class, and PoE2 1.0's three. Any of them can stand in for another. */
export const SHIELDS = ["Shield", "TowerShield", "Targe", "CrestShield"];
const ARMOUR = new Set(["Helmet", "Body Armour", "Gloves", "Boots", ...SHIELDS, "Buckler", "Focus"]);

/** Which broad category an item class belongs to (for local vs global stats). */
export function classCategory(itemClass?: string): string | undefined {
  if (!itemClass) return undefined;
  if (ONE_HAND.has(itemClass) || TWO_HAND.has(itemClass)) return "Weapon";
  if (ARMOUR.has(itemClass)) return "Armour";
  if (/Flask$/.test(itemClass)) return "Flask";
  if (itemClass === "Jewel" || itemClass === "AbyssJewel") return "Jewel";
  return itemClass;
}

export function isOneHand(itemClass?: string): boolean {
  return !!itemClass && ONE_HAND.has(itemClass);
}
export function isTwoHand(itemClass?: string): boolean {
  return !!itemClass && TWO_HAND.has(itemClass);
}

const INFLUENCE_TAG: Record<string, string> = {
  shaper: "shaper",
  elder: "elder",
  crusader: "crusader",
  redeemer: "eyrie",
  hunter: "basilisk",
  warlord: "adjudicator",
};

/**
 * The item class for the "Item Class:" line. A newer game version can bring classes the bundled
 * data doesn't know yet (PoE2 1.0 split shields into Tower Shields, Crest Shields and Targes):
 * those map to the closest known class, so the item still finds its slot.
 */
export function classFromLine(name: string, data: GameData = gameData()): string | undefined {
  const n = name.trim().toLowerCase();
  const known = data.classByName.get(n) ?? data.classByName.get(n.replace(/s$/, ""));
  if (known) return known;
  if (/\b(shields?|targes?)\b/.test(n)) return data.classByName.get("shields") ?? data.classByName.get("tower shields");
  return undefined;
}

/** Finds the base (also for magic items, whose name wraps the base) and the item class. */
export function itemContext(item: ParsedItem, data: GameData = gameData()): ItemContext {
  let baseType = item.baseType;
  let base = baseType ? data.bases[baseType] : undefined;
  if (!base) {
    const hay = ` ${item.name} ${item.baseType ?? ""} `;
    const found = data.baseNamesByLength.find((n) => hay.includes(` ${n} `));
    if (found) {
      baseType = found;
      base = data.bases[found];
    }
  }
  let itemClass = base?.c;
  if (item.itemClass) itemClass = classFromLine(item.itemClass, data) ?? itemClass;
  const tags = [...(base?.t ?? [])];
  const influenceTags = itemClass ? data.classes[itemClass]?.inf ?? [] : [];
  for (const inf of item.influences) {
    const suffix = INFLUENCE_TAG[inf];
    const tag = suffix && influenceTags.find((t) => t.endsWith(`_${suffix}`));
    if (tag) tags.unshift(tag);
  }
  return { itemClass, category: classCategory(itemClass), baseType, base, tags };
}

const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

/**
 * Resolves roll ranges:
 *  - PoB text "(40-50)%" with {range:x} -> min + (max-min)*x (PoB's default roll is 0.5)
 *  - advanced copy "+72(70-79)" -> 72, keeping the range
 */
export function resolveRanges(line: string, range = 0.5): { text: string; ranges: { min: number; max: number }[] } {
  const ranges: { min: number; max: number }[] = [];
  // (?<![\d.]): a match only starts at a number's first digit, so long digit runs stay linear.
  let text = line.replace(/(?<![\d.])(\d+(?:\.\d+)?)\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (_m, v: string, a: string, b: string) => {
    ranges.push({ min: Math.min(+a, +b), max: Math.max(+a, +b) });
    return v;
  });
  text = text.replace(RANGE, (_m, a: string, b: string) => {
    const min = Number(a);
    const max = Number(b);
    ranges.push({ min: Math.min(min, max), max: Math.max(min, max) });
    // toFixed throws above 100, and the text is a shared build's.
    const decimals = Math.min(6, Math.max(decimalsOf(a), decimalsOf(b)));
    const v = min + (max - min) * range;
    return decimals ? v.toFixed(decimals) : String(Math.round(v));
  });
  return { text, ranges };
}

function decimalsOf(s: string): number {
  return s.includes(".") ? s.split(".")[1]!.length : 0;
}

/**
 * A mod written as its range, with no roll chosen ("(8-12)% increased Ignite Magnitude"): a guide
 * that names the mod without a number, so any roll of it will do. Path of Building marks the
 * rolls it knows with {range:x}.
 */
export function isAnyRoll(mod: ModLine): boolean {
  return mod.range === undefined && /(?<![\d.])\(-?\d+(?:\.\d+)?--?\d+(?:\.\d+)?\)/.test(mod.text);
}

/** A mod at its lowest roll when the guide accepts any of them (see isAnyRoll), else as it is. */
export function lowestRoll(mod: ModLine, ctx: ItemContext, data: GameData = gameData()): NormalizedMod {
  if (!isAnyRoll(mod)) return normalizeMod(mod, ctx, data);
  const ends = [0, 1].map((range) => ({ ...normalizeMod({ ...mod, range }, ctx, data), source: mod }));
  return ends[0]!.value <= ends[1]!.value ? ends[0]! : ends[1]!;
}

/** Matches one mod line to a stat. Returns a "text:" stat when nothing matches. */
export function normalizeMod(mod: ModLine, ctx: ItemContext, data: GameData = gameData()): NormalizedMod {
  const { text, ranges } = resolveRanges(mod.text, mod.range ?? 0.5);
  const key = skeletonKey(text);
  const candidates = data.bySkeleton.get(key) ?? [];
  const preferLocal = ctx.category ? LOCAL_CATEGORIES.has(ctx.category) : false;

  const scored = candidates
    .map((c) => {
      const m = c.re.exec(text);
      if (!m) return null;
      let score = 0;
      if (c.stat.item) score += 4;
      if (!!c.stat.loc === preferLocal) score += 2;
      return { c, m, score };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best) {
    const nums = [...text.matchAll(/[+-]?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
    return {
      key: `text:${key}`,
      statIds: [],
      label: text.replace(/[+-]?\d+(?:\.\d+)?/g, "#"),
      values: nums,
      value: average(nums),
      ...(ranges.length ? { ranges } : {}),
      local: false,
      source: mod,
      text,
    };
  }
  const { stat, variant } = best.c;
  const values = variant.a.map((arg, idx) => {
    const v = Number(best.m[idx + 1]);
    return arg.neg ? -v : v;
  });
  const parts = variant.a
    .map((arg, idx) => ({ statId: stat.ids[arg.i]!, raw: displayToRaw(values[idx]!, arg.h) }))
    .filter((p) => p.statId !== undefined);
  return {
    key: stat.k,
    statIds: stat.ids,
    label: stat.tpl.replace(/ \(Local\)$/, ""),
    values,
    parts,
    value: average(values),
    ...(ranges.length ? { ranges } : {}),
    local: !!stat.loc,
    source: mod,
    text,
  };
}

function average(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

export interface NormalizedItem {
  item: ParsedItem;
  ctx: ItemContext;
  mods: NormalizedMod[];
}

export function normalizeItem(item: ParsedItem, data: GameData = gameData()): NormalizedItem {
  const ctx = itemContext(item, data);
  return { item, ctx, mods: activeMods(item).map((m) => normalizeMod(m, ctx, data)) };
}

/** Converts a raw stat value from mod data to the value the game shows (990 -> 9.9 for "divide_by_one_hundred"). */
export function rawToDisplay(value: number, handler?: string): number {
  return value / displayToRaw(1, handler);
}

/** Converts a shown value back to the raw stat value used in mod data. */
export function displayToRaw(value: number, handler?: string): number {
  switch (handler) {
    case "divide_by_one_hundred":
    case "divide_by_one_hundred_2dp":
    case "divide_by_one_hundred_2dp_if_required":
      return value * 100;
    case "per_minute_to_per_second":
    case "per_minute_to_per_second_0dp":
    case "per_minute_to_per_second_1dp":
    case "per_minute_to_per_second_2dp":
    case "per_minute_to_per_second_2dp_if_required":
      return value * 60;
    case "milliseconds_to_seconds":
    case "milliseconds_to_seconds_0dp":
    case "milliseconds_to_seconds_1dp":
    case "milliseconds_to_seconds_2dp":
    case "milliseconds_to_seconds_2dp_if_required":
      return value * 1000;
    case "deciseconds_to_seconds":
    case "divide_by_ten_0dp":
    case "divide_by_ten_1dp":
    case "divide_by_ten_1dp_if_required":
      return value * 10;
    case "double":
      return value / 2;
    default:
      return value;
  }
}

export function statDefByKey(key: string, data: GameData = gameData()): StatDef | undefined {
  return data.statByKey.get(key);
}
