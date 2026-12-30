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
  uniqueStatLines,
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
  /** "Total life", "Increased Cast Speed", "Adds 7 to 10 Physical Damage to Attacks". */
  name: string;
  unit: "" | "%";
  /** The item's own roll; null for a line without a number to compare. */
  value: number | null;
  /** The minimum to search for (null with no number). */
  min: number | null;
  /** The line has a low and a high number ("Adds 7 to 10 …"): value, min and range are their average, which the trade site compares. */
  average?: true;
  /** How much minus and plus change it by. */
  step: number;
  on: boolean;
  /** The trade site can search it. */
  searchable: boolean;
  /** A "reduced" line, where more is lower: value and min are shown as positive numbers. */
  reduced?: true;
  /** What gave the line, when it isn't a normal affix. Several, when lines were added up. */
  from: string[];
  /** The tiers of the affixes behind it (1 is the best), when they're known. */
  tiers?: number[];
  /** What that tier can roll, when one line gave the whole value. */
  range?: { min: number; max: number };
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
/** One row each, whichever lines give it. */
const RESISTANCES = ["fire", "cold", "lightning", "chaos"] as const;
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
    // A line without a number is on every copy of the unique, and so is one whose numbers never change.
    const rolls = lineRows(n.mods, item, poe1, margin, undefined, fixedLines(parsed.name)).filter((r) => r.value !== null && !r.fixed);
    const varying = rolls.filter((r) => r.varies && r.searchable).length;
    return { ...item, kind: "unique", rows: rolls.slice(0, MAX_ROWS).map(({ varies, fixed: _fixed, ...r }) => ({ ...r, on: !!varies && r.searchable && varying <= MAX_UNIQUE_ROLLS })) };
  }
  if (!tradeCategory(item, poe1) || / Cluster Jewel\b/.test(`${parsed.name} ${parsed.baseType ?? ""}`)) return { ...item, reason: "unsupported" };

  /** The line's tier, and whether it's one of the best three, of more than three this base can roll. */
  const tierOf = (m: NormalizedMod): LineTier | undefined => {
    if (m.source.crafted) return undefined;
    const { tier, tierCount, range } = identifyAffix(m, n.mods, n.ctx);
    if (!tier) return undefined;
    const high = tier <= HIGH_TIERS && (tierCount ?? tierLadder(m.key, n.ctx)?.length ?? 0) > HIGH_TIERS;
    const rolls = shownRange(m) ?? range;
    return { tier, high, ...(rolls ? { range: rolls } : {}) };
  };
  const own = n.mods.filter((m) => m.source.section !== "rune");
  const has = (m: NormalizedMod, test: (id: string) => boolean) => (m.parts ?? []).some((p) => test(p.statId));
  const covered = new Set<NormalizedMod>();
  const totals: PriceRow[] = [];
  const resistances: LineRow[] = [];

  const dps = shownDps(text);
  if (dps && own.some((m) => (m.parts ?? []).some((p) => DPS_PART.test(p.statId) && p.raw > 0))) {
    totals.push({ key: DPS_KEY, name: "DPS", unit: "", ...numbers(dps, margin), on: true, searchable: true, from: [] });
    for (const m of n.mods) if (has(m, (id) => DPS_PART.test(id))) covered.add(m);
  }
  // Strength adds to total life, but an item with only strength on it isn't a life item.
  const lifeLines = own.filter((m) => has(m, (id) => id === "base_maximum_life"));
  const life = pseudoValue("pseudo.total_life", own);
  if (life && life > 0 && lifeLines.length) {
    const lines = own.filter((m) => has(m, (id) => id in PSEUDO_STATS["pseudo.total_life"]!.parts));
    const { high, tiers, range } = tiersOf(lifeLines, tierOf);
    totals.push({ key: "pseudo.total_life", name: "Total life", unit: "", ...numbers(life, margin), on: lines.length > 1 || high !== undefined, searchable: true, from: [], ...(tiers ? { tiers } : {}), ...(range && lines.length === 1 ? { range } : {}) });
    for (const m of lifeLines) covered.add(m);
  }
  // Each resistance by itself, an implicit added to it. A line that gives several ("to all Elemental
  // Resistances") keeps its own row, and counts in the total.
  for (const kind of RESISTANCES) {
    const id = `base_${kind}_damage_resistance_%`;
    const lines = own.filter((m) => m.parts?.length === 1 && m.parts[0]!.statId === id);
    const value = lines.reduce((t, m) => t + m.value, 0);
    if (value <= 0) continue;
    resistances.push({ key: `pseudo.total_${kind}_resistance`, name: `${kind[0]!.toUpperCase()}${kind.slice(1)} Resistance`, unit: "%", ...numbers(value, margin), on: false, searchable: true, from: [], ...tiersOf(lines, tierOf) });
    for (const m of lines) covered.add(m);
  }
  // All of them together, for the player to tick instead. With one resistance it would say the same twice.
  const resisting = own.filter((m) => has(m, (id) => id in PSEUDO_STATS["pseudo.total_resistance"]!.parts));
  const resistance = pseudoValue("pseudo.total_resistance", own);
  if (resistance && resistance > 0 && (resistances.length > 1 || resisting.some((m) => !covered.has(m)))) {
    totals.push({ key: "pseudo.total_resistance", name: "Total resistance", unit: "%", ...numbers(resistance, margin), on: false, searchable: true, from: [] });
  }

  const lines = [...resistances, ...lineRows(n.mods.filter((m) => !covered.has(m)), item, poe1, margin, tierOf)];
  const high = lines.filter((r) => r.high !== undefined && r.searchable && r.value !== null).sort((a, b) => a.high! - b.high!);
  const wanted = [...totals.filter((r) => r.on), ...high];
  const rows: LineRow[] = [...wanted, ...totals.filter((r) => !r.on), ...lines.filter((r) => !high.includes(r))];
  const ticks = Math.min(MAX_TICKS, wanted.length);
  const plain = ({ high: _high, varies: _varies, ...r }: LineRow, on: boolean): PriceRow => ({ ...r, on });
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

/** The lines a unique has with the same numbers on every copy. None for PoE1, whose uniques aren't in the data. */
function fixedLines(name: string): ReadonlySet<string> {
  const own = uniqueStatLines(name);
  return new Set(own ? [...own.implicit, ...own.explicit] : []);
}

/**
 * `high`: the best of its lines' high tiers. `varies`: other copies of the item can have another roll.
 * `fixed`: every copy of the unique has the same numbers.
 */
type LineRow = PriceRow & { high?: number; varies?: true; fixed?: true };
interface LineTier {
  tier: number;
  /** Good enough to search by from the start. */
  high: boolean;
  range?: { min: number; max: number };
}

/** The range the copied text gives beside the roll ("+72(70-79)"), as one number like the line's value. */
function shownRange(m: NormalizedMod): LineTier["range"] {
  if (!m.ranges?.length || m.ranges.length !== m.values.length) return undefined;
  const mean = (end: "min" | "max") => m.ranges!.reduce((t, r) => t + r[end], 0) / m.ranges!.length;
  return { min: mean("min"), max: mean("max") };
}
/** What a row says about the tiers of its lines. A range only makes sense for a single one. */
function tiersOf(lines: NormalizedMod[], tierOf: (m: NormalizedMod) => LineTier | undefined): Pick<LineRow, "high" | "tiers" | "range"> {
  const known = lines.map(tierOf).filter((t): t is LineTier => t !== undefined);
  const high = known.filter((t) => t.high).map((t) => t.tier);
  const ends = lines.length === 1 && known[0]?.range ? [known[0].range.min, known[0].range.max].map((n) => round2(Math.abs(n))) : [];
  return {
    ...(high.length ? { high: Math.min(...high) } : {}),
    ...(known.length ? { tiers: known.map((t) => t.tier).sort((a, b) => a - b) } : {}),
    // The same at both ends: the tier has one roll, and there's nothing to say.
    ...(ends.length && ends[0] !== ends[1] ? { range: { min: Math.min(...ends), max: Math.max(...ends) } } : {}),
  };
}

/** The copied text gives the line a range, so other copies can have another roll. */
const rolled = (m: NormalizedMod) => m.ranges?.some((r) => r.min !== r.max) ?? false;

/** One row per stat and kind of line, equal ones added up, as the trade site does: a fractured line counts apart from a plain one. */
function lineRows(mods: NormalizedMod[], item: PriceItem, poe1: boolean, margin: number, tierOf: (m: NormalizedMod) => LineTier | undefined = () => undefined, fixed: ReadonlySet<string> = new Set()): LineRow[] {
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
    const average = first.values.length === 2 && /# to #/.test(template);
    // "Regenerate #% of maximum Life", "#% of Armour also applies to …", "Adds # to # …": they only read right with their numbers.
    const shown = first.values.map((_, i) => round2(Math.abs(average ? lines.reduce((t, m) => t + (m.values[i] ?? 0), 0) : first.values[i]!)));
    let at = 0;
    const name = average || /#|^Of /.test(short) ? template.replace(/ \((?:Local|Global)\)$/, "").replace(/#/g, () => String(shown[at++] ?? 0)) : short;
    const from = [
      ...(source.section === "explicit" ? [] : [source.section]),
      ...(["fractured", "crafted", "desecrated"] as const).filter((k) => lines.some((m) => m.source[k])),
    ];
    return {
      key: first.key,
      name: name.slice(0, 120),
      unit,
      ...(value === undefined ? { value: null, min: null, step: 1 } : numbers(value, margin)),
      on: false,
      searchable: rowIds({ key: first.key, from }, item, poe1).length > 0,
      ...(reduced ? { reduced: true as const } : {}),
      ...(average ? { average: true as const } : {}),
      from,
      ...tiersOf(lines, tierOf),
      ...(lines.some(rolled) ? { varies: true as const } : {}),
      ...(lines.every((m) => fixed.has(m.text) && !rolled(m) && ["implicit", "explicit"].includes(m.source.section)) ? { fixed: true as const } : {}),
    };
  });
}
