import { checkItem, tradeStatTypes, type SlotTarget } from "@poe-build-checker/importer";
import { DEFAULT_TRADE_STATUS, type TradeStatus } from "../store.js";

/**
 * Line actions for the guide gap report (docs/spec-guide-gap.md, section 7) that need the
 * item check rather than PoB: the craft hint, and which lines can open the Item targets editor.
 */

export type TradeQuery = { query: Record<string, unknown> };

export interface CraftHint {
  /** The stat as the bench offers it, e.g. "+# to Maximum Frenzy Charges". */
  label: string;
  /** Player-facing name, e.g. "Maximum Frenzy Charges". */
  name: string;
  affix: "prefix" | "suffix";
  /** The item already has a bench craft: this one would replace it. */
  replacesCraft: boolean;
}

/**
 * A guide stat the character's item lacks that the crafting bench can add, into an open prefix or
 * suffix (PoE1 only: PoE2 has no bench). Must-have stats first, in the target's order. Uses the
 * same check as the in-game panel, so the two agree.
 */
export function craftHint(itemText: string | undefined, target: SlotTarget | undefined, poe1: boolean): CraftHint | undefined {
  if (!poe1 || !itemText || !target || target.unique) return undefined;
  let res;
  try {
    res = checkItem(itemText, target);
  } catch {
    return undefined;
  }
  if (res.item.corrupted || res.item.rarity === "UNIQUE" || !res.affixes) return undefined;
  const open = res.affixes;
  const rows = res.rows
    .filter((r) => r.status === "missing" && r.craftable)
    .sort((a, b) => (a.requirement.priority === b.requirement.priority ? 0 : a.requirement.priority === "must" ? -1 : 1));
  for (const r of rows) {
    const affix = r.craftable!;
    if ((affix === "prefix" ? open.openPrefixes : open.openSuffixes) <= 0) continue;
    return {
      label: r.requirement.label,
      name: r.requirement.name ?? r.requirement.label,
      affix,
      replacesCraft: res.extras.some((e) => e.crafted),
    };
  }
  return undefined;
}

/** "stat_3299347043" -> "explicit.stat_3299347043"; "pseudo.total_life" -> "pseudo.pseudo_total_life". */
export function tradeStatId(key: string): string | undefined {
  if (/^stat_\d+$/.test(key)) return `explicit.${key}`;
  const m = /^pseudo\.([a-z_]+)$/.exec(key);
  return m ? `pseudo.pseudo_${m[1]}` : undefined;
}

export type TradeStatFilter = { id: string; value?: { min?: number; max?: number } };
export type TradeStatGroup = { type: "and"; filters: TradeStatFilter[] } | { type: "count"; value: { min: number }; filters: TradeStatFilter[] };

/**
 * Stats as the trade site's stat groups, each found on any kind of line: a stat the site lists
 * under one kind only (explicit, or a pseudo total) goes in the "and" group; one it lists under
 * several (explicit, implicit, fractured, crafted, enchant) gets a "count" group that needs one
 * of them, so a stat on an implicit or a bench craft counts too. Stats it can't search are left out.
 */
export function tradeStatGroups(
  stats: { key: string; min?: number; max?: number }[],
  types: (key: string) => string[] = tradeStatTypes,
): TradeStatGroup[] {
  const and: TradeStatFilter[] = [];
  const any: TradeStatGroup[] = [];
  for (const s of stats) {
    const value = { ...(s.min !== undefined ? { min: s.min } : {}), ...(s.max !== undefined ? { max: s.max } : {}) };
    const filter = (id: string): TradeStatFilter => ({ id, ...(Object.keys(value).length ? { value } : {}) });
    const plain = tradeStatId(s.key);
    if (!plain) continue;
    const kinds = /^stat_\d+$/.test(s.key) ? types(s.key) : [];
    if (kinds.length > 1) any.push({ type: "count", value: { min: 1 }, filters: kinds.map((k) => filter(`${k}.${s.key}`)) });
    else and.push(filter(kinds.length === 1 ? `${kinds[0]}.${s.key}` : plain));
  }
  return [...(and.length ? [{ type: "and" as const, filters: and }] : []), ...any];
}

/**
 * A trade site search for the guide's item in a slot: a unique by name, else the base the guide
 * names (when it names one) with the guide's stats the character's item lacks or rolls lower
 * (must-haves first, at most four), at the guide's minimums. With no item of the character's to
 * compare, the guide's must-have stats.
 */
export function tradeQuery(target: SlotTarget | undefined, guideItem?: { name?: string; base?: string; rarity?: string }, charItemText?: string, pick: TradeStatus = DEFAULT_TRADE_STATUS): TradeQuery | undefined {
  // The trade site's Status filter: Instant Buyout unless the player picked another (store.ts).
  const status = { option: pick };
  const uniqueName = target?.unique ?? (guideItem?.rarity === "UNIQUE" ? guideItem.name : undefined);
  if (uniqueName) {
    const type = target?.guideItem?.baseType ?? guideItem?.base;
    return { query: { status, name: uniqueName, ...(type ? { type } : {}) } };
  }
  if (!target) return undefined;
  const stats = tradeStatGroups(
    lackingStats(target, charItemText)
      .filter((s) => tradeStatId(s.key))
      .slice(0, 8)
      .map((s) => ({ key: s.key, ...(s.min !== undefined ? { min: s.min } : {}) })),
  );
  const type = target.baseTypes?.length === 1 ? target.baseTypes[0] : undefined;
  if (!stats.length && !type) return undefined;
  return { query: { status, ...(type ? { type } : {}), ...(stats.length ? { stats } : {}) } };
}

/** The trade site's address for a search (PoE2's site has its own path). */
export function tradeUrl(game: "poe1" | "poe2", league: string, q: TradeQuery): string {
  const site = game === "poe2" ? "https://www.pathofexile.com/trade2/search/poe2" : "https://www.pathofexile.com/trade/search";
  return `${site}/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(q))}`;
}

/**
 * The guide's stats the character's item lacks or rolls lower, must-haves first (at most four);
 * with no item to compare (or one the check can't read), the guide's must-have stats.
 */
export function lackingStats(target: SlotTarget, charItemText?: string): SlotTarget["stats"] {
  const musts = target.stats.filter((s) => s.priority === "must");
  if (!charItemText) return musts;
  try {
    const lacking = new Set(checkItem(charItemText, target).rows.filter((r) => r.status !== "match").map((r) => r.requirement.key));
    const rank = (s: SlotTarget["stats"][number]) => (s.priority === "must" ? 0 : 1);
    const missing = target.stats.filter((s) => lacking.has(s.key)).sort((a, b) => rank(a) - rank(b));
    return missing.length ? missing.slice(0, 4) : musts;
  } catch {
    return musts;
  }
}

/** A slot the player is hunting (Guide gap's "Hunt this"): what an item there needs to close the gap. */
export interface Hunt {
  slot: string;
  /** The report line it came from. */
  lineId: string;
  /** "Gloves" */
  title: string;
  /** What closing it is worth, e.g. "+31% Full DPS". */
  worth: string;
  /** Stat keys the character's item lacks (rares); empty for a unique. */
  keys: string[];
  /** Hunting the guide's unique instead. */
  unique?: string;
}

/** What hunting a line means: the unique, or the stats the character's item lacks. */
export function huntFor(
  line: { id: string; slot: string; title: string; delta: { dpsPct: number; ehpPct: number } },
  dpsLabel: string,
  target: SlotTarget | undefined,
  charItemText?: string,
): Hunt | undefined {
  if (!target) return undefined;
  const pct = (p: number) => `+${p >= 10 ? p.toFixed(0) : p.toFixed(1)}%`;
  const worth = line.delta.dpsPct >= 1 ? `${pct(line.delta.dpsPct)} ${dpsLabel}` : `${pct(line.delta.ehpPct)} EHP`;
  const base = { slot: line.slot, lineId: line.id, title: line.title, worth };
  if (target.unique) return { ...base, keys: [], unique: target.unique };
  const keys = lackingStats(target, charItemText).map((s) => s.key);
  return keys.length ? { ...base, keys } : undefined;
}

/** How an item checked in game stands against a hunt for its slot: the hunted stats it has. */
export function huntMatch(
  hunt: Hunt,
  r: { slot: string; rows: { requirement: { key: string }; status: string }[]; uniqueMatch?: boolean },
): { matched: number; total: number } | undefined {
  if (r.slot !== hunt.slot) return undefined;
  if (hunt.unique) return { matched: r.uniqueMatch ? 1 : 0, total: 1 };
  const have = new Set(r.rows.filter((x) => x.status === "match").map((x) => x.requirement.key));
  return { matched: hunt.keys.filter((k) => have.has(k)).length, total: hunt.keys.length };
}
