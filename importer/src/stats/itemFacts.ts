import type { DefenceKind, ParsedItem } from "../model.js";
import { itemBaseDefences } from "./baseDefences.js";
import { DEFENCE_FLAT, DEFENCE_INC, DEFENCE_LABEL, DEFENCE_RANGE_KEY } from "./baseRoll.js";
import { gameData, type GameData } from "./data.js";
import { itemContext, normalizeMod } from "./normalize.js";

/** [lowest, highest]: the same number twice, unless the item's rolls aren't known (a unique's ranges). */
export type Span = [number, number];

export type DamageType = "physical" | "fire" | "cold" | "lightning" | "chaos";

/**
 * What an item is and what it does by itself, apart from its mods: the block at the top of the
 * game's tooltip. Defences and weapon numbers include the item's own (local) mods, quality and
 * runes, computed the way Path of Building does (Item.lua, BuildModListForSlotNum).
 */
export interface ItemFacts {
  /** "Dagger", "Body Armour": what kind of item it is. */
  type?: string;
  itemLevel?: number;
  quality?: number;
  corrupted?: boolean;
  requires?: { level?: number; str?: number; dex?: number; int?: number };
  /** `base`: the base type's own number, before quality, mods and runes. */
  defences?: { kind: DefenceKind; label: string; value: Span; base?: Span }[];
  /** Chance to block, in %. */
  block?: Span;
  weapon?: {
    damage: { type: DamageType; min: Span; max: Span }[];
    /** Average hit × attacks per second, all damage types; `physicalDps` when it isn't all physical. */
    dps: Span;
    physicalDps?: Span;
    attacksPerSecond: Span;
    /** In %. */
    crit: Span;
    /** Melee weapons, in metres. */
    range?: number;
    base: { min: number; max: number; attacksPerSecond: number; crit: number };
  };
  /** PoE2: how many augment sockets, and the runes and soul cores the guide puts in them. */
  sockets?: { count: number; runes: string[] };
}

const DAMAGE: DamageType[] = ["physical", "fire", "cold", "lightning", "chaos"];

/** "Quarterstaves" -> "Quarterstaff", "Daggers" -> "Dagger"; boots and gloves come in pairs. */
function singular(name: string): string {
  if (/^(Boots|Gloves)$/.test(name)) return name;
  if (/staves$/i.test(name)) return name.replace(/staves$/i, (m) => (m[0] === "S" ? "Staff" : "staff"));
  return name.replace(/s$/, "");
}

const round = (n: number, decimals = 0) => {
  const f = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/** `extraMods`: the item's mods when the text leaves them out (a unique named by the guide only). */
export function itemFacts(item: ParsedItem, extraMods: string[] = [], data: GameData = gameData()): ItemFacts {
  const ctx = itemContext(item, data);
  const base = ctx.base;
  const lines = [
    ...item.mods.filter((m) => !m.variants || item.selectedVariant === undefined || m.variants.includes(item.selectedVariant)),
    ...extraMods.map((text) => ({ text, section: "explicit" as const })),
  ];
  // Unique items show their roll ranges, so their totals are ranges too.
  const unique = item.rarity === "UNIQUE" || item.rarity === "RELIC";
  const totals = (unique && item.format === "pob" ? [0, 1] : [undefined]).map((range) => {
    const sums = new Map<string, number>();
    for (const m of lines) {
      const n = normalizeMod(range === undefined ? m : { ...m, range }, ctx, data);
      for (const p of n.parts ?? []) if (p.statId.startsWith("local_")) sums.set(p.statId, (sums.get(p.statId) ?? 0) + p.raw);
    }
    return (...ids: string[]) => ids.reduce((t, id) => t + (sums.get(id) ?? 0), 0);
  });
  const span = (f: (sum: (...ids: string[]) => number) => number): Span => {
    const v = totals.map(f);
    return [Math.min(...v), Math.max(...v)];
  };
  const quality = 1 + (item.quality ?? 0) / 100;
  const out: ItemFacts = {};

  const cls = ctx.itemClass ? data.classes[ctx.itemClass]?.n : undefined;
  if (cls) out.type = singular(cls);
  if (item.itemLevel) out.itemLevel = item.itemLevel;
  if (item.quality) out.quality = item.quality;
  if (item.corrupted) out.corrupted = true;

  // Requirements: the text's own (an in-game copy, a PoB item), else the base's.
  const own = item.requirements;
  const [level, str, dex, int] = base?.r ?? [0, 0, 0, 0];
  const less = totals.length ? 1 + totals[0]!("local_attribute_requirements_+%") / 100 : 1;
  const none = totals[0]!("local_no_attribute_requirements") > 0;
  const attr = (shown: number | undefined, of: number) => shown ?? (none ? 0 : round(of * less));
  const req = { level: Math.max(own.level ?? 0, level), str: attr(own.str, str), dex: attr(own.dex, dex), int: attr(own.int, int) };
  const needs = Object.fromEntries(Object.entries(req).filter(([k, v]) => v > (k === "level" ? 1 : 0)));
  if (Object.keys(needs).length) out.requires = needs;

  const ranges = itemBaseDefences({ name: item.name, ...(ctx.baseType ? { baseType: ctx.baseType } : {}), rarity: item.rarity }, data);
  const defences: NonNullable<ItemFacts["defences"]> = [];
  for (const kind of ["armour", "evasion", "energyShield", "ward"] as const) {
    const r = ranges?.[DEFENCE_RANGE_KEY[kind]];
    const shown = item.defences?.[kind];
    if (!r && !shown) continue;
    let value: Span;
    if (shown !== undefined) value = [shown, shown];
    else {
      const roll = item.basePercentile?.[kind];
      const at = (n: number) => span((sum) => round((n + sum(...DEFENCE_FLAT[kind])) * (1 + sum(...DEFENCE_INC[kind]) / 100) * quality));
      const [lo, hi] = roll === undefined ? r! : [r![0] + (r![1] - r![0]) * roll, r![0] + (r![1] - r![0]) * roll];
      value = [at(lo)[0], at(hi)[1]];
    }
    defences.push({ kind, label: DEFENCE_LABEL[kind], value, ...(r ? { base: r } : {}) });
  }
  if (defences.length) out.defences = defences;
  if (base?.bl) out.block = span((sum) => Math.floor(base.bl! * (1 + sum("local_block_chance_+%") / 100)));

  if (base?.w) {
    const [min, max, time, crit] = base.w;
    const rate = round(1000 / time, 2);
    const damage: NonNullable<ItemFacts["weapon"]>["damage"] = [];
    const noPhysical = lines.some((m) => m.text === "No Physical Damage");
    const hit = (type: DamageType, end: "minimum" | "maximum") => (sum: (...ids: string[]) => number) => {
      const flat = sum(`local_${end}_added_${type}_damage`);
      if (type !== "physical") return flat;
      if (noPhysical) return 0;
      return round(((end === "minimum" ? min : max) + flat) * (1 + sum("local_physical_damage_+%") / 100) * quality);
    };
    for (const type of DAMAGE) {
      const d = { type, min: span(hit(type, "minimum")), max: span(hit(type, "maximum")) };
      if (d.max[1] > 0) damage.push(d);
    }
    const speed = (sum: (...ids: string[]) => number) => round(rate * (1 + sum("local_attack_speed_+%") / 100), 2);
    const dps = (types: DamageType[]) => span((sum) => round(types.reduce((t, x) => t + (hit(x, "minimum")(sum) + hit(x, "maximum")(sum)) / 2, 0) * speed(sum), 1));
    out.weapon = {
      damage,
      dps: dps(DAMAGE),
      ...(damage.length > 1 && damage[0]!.type === "physical" ? { physicalDps: dps(["physical"]) } : {}),
      attacksPerSecond: span(speed),
      crit: span((sum) => round(((crit + sum("local_critical_strike_chance")) / 100) * (1 + sum("local_critical_strike_chance_+%") / 100), 2)),
      ...(base.g ? { range: round((base.g + totals[0]!("local_weapon_range_+")) / 10, 1) } : {}),
      base: { min, max, attacksPerSecond: rate, crit: round(crit / 100, 2) },
    };
  }

  // PoE2 sockets only ("S S"); PoE1's are colours and links, which guides keep with the gems.
  const count = /^S( S)*$/.test(item.sockets ?? "") ? item.sockets!.split(" ").length : 0;
  const runes = item.runes ?? [];
  if (count || runes.length) out.sockets = { count: Math.max(count, runes.length), runes };
  return out;
}
