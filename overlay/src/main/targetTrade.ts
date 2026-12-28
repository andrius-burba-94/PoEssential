import type { SlotTarget } from "@poe-build-checker/importer";
import { DEFAULT_TRADE_STATUS, type TradeStatus } from "./store.js";
import { tradeStatGroups, tradeStatId, type TradeQuery } from "./gap/actions.js";

/**
 * Trade site searches from an Item targets slot: the stats and bases the player ticked, as links
 * to the official trade site (these only open the site; the price check is what searches it, see price/).
 * The site searches one base at a time, so several bases make one search each.
 */

/** At most this many searches (browser tabs) per click. */
export const MAX_TRADE_SEARCHES = 5;
/** The trade site's stat filter box takes a handful of lines; more would be cut anyway. */
const MAX_STATS = 12;

/** The slot's item category, for a search with no base picked (slots that hold one kind of item). */
const SLOT_CATEGORY: Record<string, string> = {
  Helmet: "armour.helmet",
  "Body Armour": "armour.chest",
  Gloves: "armour.gloves",
  Boots: "armour.boots",
  Amulet: "accessory.amulet",
  "Ring 1": "accessory.ring",
  "Ring 2": "accessory.ring",
  Belt: "accessory.belt",
};

export interface TargetTradePick {
  /** Stat keys to search for; each must be one of the target's. */
  keys: string[];
  /** Bases to search for; each must be one of the target's. None: any base. */
  bases: string[];
  /** The trade site's Status filter (which listings it shows). Default: Instant Buyout. */
  status?: TradeStatus;
}

/**
 * The searches for a slot: a unique by name, or a rare/magic item with the ticked stats at the
 * target's minimums (and maximums), its minimum item level, and one search per ticked base.
 * Undefined when there is nothing to search for.
 */
export function targetTradeQueries(
  target: SlotTarget | undefined,
  pick: TargetTradePick,
  poe1: boolean,
  idsOf?: (key: string) => string[],
): TradeQuery[] | undefined {
  if (!target) return undefined;
  const status = { option: pick.status ?? DEFAULT_TRADE_STATUS };
  const wanted = new Set(pick.keys);
  // Each stat on any kind of line: a random affix, an implicit, a bench craft (see tradeStatGroups).
  const groups = tradeStatGroups(target.stats.filter((s) => wanted.has(s.key) && tradeStatId(s.key)).slice(0, MAX_STATS), idsOf);
  const stats = groups.length ? { stats: groups } : {};

  const unique = target.unique?.trim();
  if (unique) {
    const type = target.guideItem?.rarity === "UNIQUE" && target.guideItem.name === unique ? target.guideItem.baseType : undefined;
    return [{ query: { status, name: unique, ...(type ? { type } : {}), ...stats } }];
  }

  // Item level sits with the type filters on PoE2's site, with the misc filters on PoE1's.
  const ilvl = target.minItemLevel !== undefined ? { ilvl: { min: target.minItemLevel } } : {};
  const typeFilters = (category?: string) => ({
    rarity: { option: "nonunique" },
    ...(category ? { category: { option: category } } : {}),
    ...(poe1 ? {} : ilvl),
  });
  const filterBlock = (category?: string) => ({
    filters: {
      type_filters: { filters: typeFilters(category) },
      ...(poe1 && target.minItemLevel !== undefined ? { misc_filters: { filters: ilvl } } : {}),
    },
  });

  const known = new Set(target.baseTypes ?? []);
  const bases = [...new Set(pick.bases)].filter((b) => known.has(b)).slice(0, MAX_TRADE_SEARCHES);
  if (!bases.length) {
    if (!groups.length) return undefined;
    return [{ query: { status, ...stats, ...filterBlock(SLOT_CATEGORY[target.slot]) } }];
  }
  return bases.map((type) => ({ query: { status, type, ...stats, ...filterBlock() } }));
}
