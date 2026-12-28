import {
  exchangeIds,
  identifyAffix,
  itemFacts,
  normalizeItem,
  parseItemText,
  PSEUDO_STATS,
  pseudoValue,
  statName,
  tierLadder,
  type NormalizedMod,
} from "@poe-build-checker/importer";
import { rowIds, tradeCategory } from "./query.js";

/**
 * What a price check makes of a copied item: whether the Currency Exchange or a live search can
 * price it, and for gear the stats to search by, with the ones that matter ticked
 * (docs/spec-price-check.md, "Which stats of a rare are ticked").
 */

export interface PriceRow {
  /** Stat key ("stat_3299347043", "pseudo.total_life"), or DPS_KEY. */
  key: string;
  /** "Total life", "Increased Cast Speed". */
  name: string;
  unit: "" | "%";
  /** The item's own roll; null for a line without a number to compare. */
  value: number | null;
  /** The minimum to search for (null with no number). */
  min: number | null;
  /** How much minus and plus change it by. */
  step: number;
  on: boolean;
  /** The trade site can search it. */
  searchable: boolean;
  /** A "reduced" line, where more is lower: value and min are shown as positive numbers. */
  reduced?: true;
  /** What gave the line, when it isn't a normal affix. Several, when lines were added up. */
  from: string[];
}

export interface PriceItem {
  /** exchange: priced from the hourly data. unique, gear: by live search. none: can't be priced. */
  kind: "exchange" | "unique" | "gear" | "none";
  reason?: "unidentified" | "unsupported";
  name: string;
  /** The base as the trade site names it, when it's known. */
  baseType?: string;
  rarity: string;
  itemLevel?: number;
  /** Item class id ("Body Armour"), and in words ("body armour"). */
  itemClass?: string;
  type?: string;
  /** Undefined when a search shouldn't ask (a sanctified item can't be changed, but isn't corrupted). */
  corrupted?: boolean;
  mirrored: boolean;
  /** PoE1: all six sockets linked. */
  sixLink: boolean;
  /** The exchange's ids for the item (kind "exchange"). */
  ids: string[];
  rows: PriceRow[];
  /** Gear as a base to craft on: what to search its base by. Undefined when the base has no name to search. */
  base?: PriceRow[];
}

export const DPS_KEY = "dps";
/** Rows that aren't stats, but filters of their own on the trade site. */
export const ITEM_LEVEL_KEY = "ilvl";
export const QUALITY_KEY = "quality";
export const SOCKETS_KEY = "sockets";
/** A unique's rolls are ticked when this many or fewer can differ between copies (as Exiled Exchange 2 does). */
const MAX_UNIQUE_ROLLS = 3;
/** From this item level on, a base can roll everything; wands and staves get there a level earlier. */
const TOP_LEVEL = { poe1: 86, poe2: 82 };
const TWO_SOCKETS = /^(Body Armour|Two Hand .+|Staff|Warstaff|Bow|Crossbow|Talisman)$/;
/** Ticked at most. */
const MAX_TICKS = 4;
const MAX_ROWS = 20;
/** A roll in this many of the best tiers counts as high, if there are more tiers than that. */
const HIGH_TIERS = 3;
const DPS_PART = /^local_(physical_damage_\+%|attack_speed_\+%|(minimum|maximum)_added_\w+_damage)$/;
/** Names from the game's text that go into a search: short, and only what names are written with. */
const NAME = /^[\p{L}\p{N} '’,.:()\-]{1,80}$/u;

const okName = (s: string | undefined) => (s && NAME.test(s) ? s : undefined);
const round2 = (n: number) => Math.round(n * 100) / 100;
/** The value less the player's margin (0, 10 or 20%), rounded down; small values as they are. */
export const minimumFor = (v: number, margin: number) => (v < 10 || !margin ? v : Math.floor((v * (100 - margin)) / 100));

const numbers = (value: number, margin: number) => {
  const v = round2(value);
  return { value: v, min: minimumFor(v, margin), step: Math.max(1, Math.round(v * 0.05)) };
};

/** A weapon's DPS from the numbers its tooltip shows: average hit, all damage types, times attacks per second. */
function shownDps(text: string): number | undefined {
  const perSecond = /^Attacks per Second: (\d+(?:\.\d+)?)/m.exec(text)?.[1];
  if (!perSecond) return undefined;
  let hit = 0;
  for (const line of text.matchAll(/^(?:Physical|Elemental|Fire|Cold|Lightning|Chaos) Damage: (.{1,200})$/gm)) {
    for (const [, min, max] of line[1]!.matchAll(/(\d{1,6})-(\d{1,6})/g)) hit += (Number(min) + Number(max)) / 2;
  }
  return hit * Number(perSecond) || undefined;
}

/** Reads a copied item. Throws when the text isn't an item. `margin`: how far below the item the minimums start, in percent. */
export function readPriceItem(text: string, poe1: boolean, margin: number): PriceItem {
  const parsed = parseItemText(text);
  const n = normalizeItem(parsed);
  const facts = itemFacts(parsed);
  const { rarity } = parsed;
  const unique = rarity === "UNIQUE" || rarity === "RELIC";
  // "Corrupted" itself: the parser's flag also covers items that just can't be changed any more.
  const corrupted = /^(Twice )?Corrupted\s*$/m.test(text);
  const baseType = okName((n.ctx.baseType ?? parsed.baseType)?.replace(/^(Superior|Exceptional) /, ""));
  const item: PriceItem = {
    kind: "none",
    name: parsed.name.replace(/^(Superior|Exceptional) /, "").slice(0, 100),
    ...(baseType ? { baseType } : {}),
    rarity,
    ...(parsed.itemLevel !== undefined ? { itemLevel: parsed.itemLevel } : {}),
    ...(n.ctx.itemClass ? { itemClass: n.ctx.itemClass } : {}),
    ...(facts.type ? { type: facts.type.toLowerCase() } : {}),
    ...(corrupted || !parsed.corrupted ? { corrupted } : {}),
    mirrored: parsed.mirrored,
    sixLink: poe1 && /^[A-Z](-[A-Z]){5}$/.test(parsed.sockets ?? ""),
    ids: [],
    rows: [],
  };
  if (parsed.unidentified) return { ...item, reason: "unidentified" };

  if (!unique && rarity !== "RARE" && rarity !== "MAGIC") {
    // PoE2 names an uncut gem without its level, which it gives on a line of its own.
    const level = /^Level: (\d{1,2})\b/m.exec(text)?.[1];
    for (const name of [item.name, ...(level ? [`${item.name} (Level ${level})`] : [])]) {
      const ids = exchangeIds(name);
      if (ids.length) return { ...item, kind: "exchange", name, ids };
    }
    if (rarity === "NORMAL" && item.baseType && tradeCategory(item, poe1)) return { ...item, kind: "gear", base: baseRows(item, parsed, [], poe1) };
    return { ...item, reason: "unsupported" };
  }
  if (unique) {
    if (!okName(parsed.name)) return { ...item, reason: "unsupported" };
    // A line without a number is on every copy of the unique.
    const rolls = lineRows(n.mods, item, poe1, margin).filter((r) => r.value !== null);
    const varying = rolls.filter((r) => r.varies && r.searchable).length;
    return { ...item, kind: "unique", rows: rolls.slice(0, MAX_ROWS).map(({ varies, ...r }) => ({ ...r, on: !!varies && r.searchable && varying <= MAX_UNIQUE_ROLLS })) };
  }
  if (!tradeCategory(item, poe1) || / Cluster Jewel\b/.test(`${parsed.name} ${parsed.baseType ?? ""}`)) return { ...item, reason: "unsupported" };

  /** The line's tier when it's one of the best three, of more than three this base can roll. */
  const highTier = (m: NormalizedMod): number | undefined => {
    if (m.source.crafted) return undefined;
    const { tier, tierCount } = identifyAffix(m, n.mods, n.ctx);
    if (!tier || tier > HIGH_TIERS) return undefined;
    return (tierCount ?? tierLadder(m.key, n.ctx)?.length ?? 0) > HIGH_TIERS ? tier : undefined;
  };
  const own = n.mods.filter((m) => m.source.section !== "rune");
  const has = (m: NormalizedMod, test: (id: string) => boolean) => (m.parts ?? []).some((p) => test(p.statId));
  const covered = new Set<NormalizedMod>();
  const totals: PriceRow[] = [];

  const dps = shownDps(text);
  if (dps && own.some((m) => (m.parts ?? []).some((p) => DPS_PART.test(p.statId) && p.raw > 0))) {
    totals.push({ key: DPS_KEY, name: "DPS", unit: "", ...numbers(dps, margin), on: true, searchable: true, from: [] });
    for (const m of n.mods) if (has(m, (id) => DPS_PART.test(id))) covered.add(m);
  }
  for (const [key, name, unit, main] of [
    // Strength adds to total life, but an item with only strength on it isn't a life item.
    ["pseudo.total_life", "Total life", "", (id: string) => id === "base_maximum_life"],
    ["pseudo.total_elemental_resistance", "Total elemental resistance", "%", () => true],
  ] as const) {
    const parts = PSEUDO_STATS[key]!.parts;
    const lines = own.filter((m) => has(m, (id) => id in parts));
    const total = pseudoValue(key, own);
    if (!total || total < 0 || !lines.some((m) => has(m, main))) continue;
    totals.push({ key, name, unit, ...numbers(total, margin), on: lines.length > 1 || lines.some((m) => highTier(m) !== undefined), searchable: true, from: [] });
    // A line that also gives something else (strength, chaos resistance) keeps its own row.
    for (const m of lines) if (has(m, main) && !has(m, (id) => id.includes("chaos"))) covered.add(m);
  }

  const lines = lineRows(n.mods.filter((m) => !covered.has(m)), item, poe1, margin, highTier);
  const high = lines.filter((r) => r.tier !== undefined && r.searchable && r.value !== null).sort((a, b) => a.tier! - b.tier!);
  const wanted = [...totals.filter((r) => r.on), ...high];
  const rows: LineRow[] = [...wanted, ...totals.filter((r) => !r.on), ...lines.filter((r) => !high.includes(r))];
  const ticks = Math.min(MAX_TICKS, wanted.length);
  const plain = ({ tier: _tier, varies: _varies, ...r }: LineRow, on: boolean): PriceRow => ({ ...r, on });
  const fractured = lineRows(own.filter((m) => m.source.fractured), item, poe1, margin).filter((r) => r.searchable).map((r) => plain(r, true));
  return {
    ...item,
    kind: "gear",
    rows: rows.slice(0, MAX_ROWS).map((r, i) => plain(r, i < ticks)),
    ...(item.baseType ? { base: baseRows(item, parsed, fractured, poe1) } : {}),
  };
}

/** What makes a base worth more: item level, quality above what a player can add, extra rune sockets, a fractured line. */
function baseRows(item: PriceItem, parsed: { quality?: number; sockets?: string }, fractured: PriceRow[], poe1: boolean): PriceRow[] {
  const row = (key: string, name: string, unit: "" | "%", value: number, min: number, on: boolean): PriceRow => ({ key, name, unit, value, min, step: 1, on, searchable: true, from: [] });
  const top = poe1 ? TOP_LEVEL.poe1 : TOP_LEVEL.poe2 - (/^(Wand|Staff)$/.test(item.itemClass ?? "") ? 1 : 0);
  const jewel = /Jewel$/.test(item.itemClass ?? "");
  const quality = parsed.quality ?? 0;
  const sockets = poe1 ? 0 : (parsed.sockets?.match(/S/g)?.length ?? 0);
  return [
    ...(item.itemLevel && !jewel ? [row(ITEM_LEVEL_KEY, "Item level", "", item.itemLevel, Math.min(item.itemLevel, top), true)] : []),
    ...(quality > 0 ? [row(QUALITY_KEY, "Quality", "%", quality, quality, quality > 20)] : []),
    ...(sockets > 0 ? [row(SOCKETS_KEY, "Rune sockets", "", sockets, sockets, sockets > (TWO_SOCKETS.test(item.itemClass ?? "") ? 2 : 1))] : []),
    ...fractured,
  ];
}

/** `tier`: the best of its lines'. `varies`: other copies of the item can have another roll. */
type LineRow = PriceRow & { tier?: number; varies?: true };

/** One row per stat and kind of line, equal ones added up, as the trade site does: a fractured line counts apart from a plain one. */
function lineRows(mods: NormalizedMod[], item: PriceItem, poe1: boolean, margin: number, tierOf: (m: NormalizedMod) => number | undefined = () => undefined): LineRow[] {
  const groups = new Map<string, NormalizedMod[]>();
  for (const m of mods) {
    const { section, fractured, crafted, desecrated } = m.source;
    const id = [section, !!fractured, !!crafted, !!desecrated, m.key].join("|");
    groups.set(id, [...(groups.get(id) ?? []), m]);
  }
  return [...groups.values()].map((lines) => {
    const first = lines[0]!;
    const { source } = first;
    const total = lines.reduce((t, m) => t + m.value, 0);
    // "48% reduced …" is a negative number to the trade site; "-10 to …" is just a low one, searched without a minimum.
    const reduced = total < 0 && !/-\d/.test(first.text);
    const value = first.values.length && total && (total > 0 || reduced) ? Math.abs(total) : undefined;
    const template = reduced ? first.text.replace(/\d+(?:\.\d+)?/g, "#") : first.label;
    const { name: short, unit } = statName(template);
    // "Regenerate #% of maximum Life", "#% of Armour also applies to …": they only read right with their number.
    let at = 0;
    const name = /#|^Of /.test(short) ? template.replace(/ \((?:Local|Global)\)$/, "").replace(/#/g, () => String(Math.abs(first.values[at++] ?? 0))) : short;
    const from = [
      ...(source.section === "explicit" ? [] : [source.section]),
      ...(["fractured", "crafted", "desecrated"] as const).filter((k) => lines.some((m) => m.source[k])),
    ];
    const tiers = lines.map(tierOf).filter((t): t is number => t !== undefined);
    return {
      key: first.key,
      name: name.slice(0, 120),
      unit,
      ...(value === undefined ? { value: null, min: null, step: 1 } : numbers(value, margin)),
      on: false,
      searchable: rowIds({ key: first.key, from }, item, poe1).length > 0,
      ...(reduced ? { reduced: true as const } : {}),
      from,
      ...(tiers.length ? { tier: Math.min(...tiers) } : {}),
      ...(lines.some((m) => m.ranges?.some((r) => r.min !== r.max)) ? { varies: true as const } : {}),
    };
  });
}
