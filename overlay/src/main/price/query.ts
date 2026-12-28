import { tradeStatIds } from "@poe-build-checker/importer";
import { tradeStatGroups, type TradeQuery } from "../gap/actions.js";
import type { PriceCurrency, TradeStatus } from "../store.js";
import { DPS_KEY, ITEM_LEVEL_KEY, QUALITY_KEY, SOCKETS_KEY, type PriceItem, type PriceRow } from "./item.js";

/**
 * The trade site search for a priced item: what Search sends and what Trade opens in the browser.
 *
 * The trade site's API isn't documented and can't be reached from where this was written, so
 * every name marked UNVERIFIED is taken from the site's own links or other tools and still has
 * to be tried in game. They are all in this file.
 */

/** Item class -> the trade site's category, the same in both games. UNVERIFIED but for the armour and accessory ones. */
const CATEGORY: Record<string, string> = {
  Helmet: "armour.helmet",
  "Body Armour": "armour.chest",
  Gloves: "armour.gloves",
  Boots: "armour.boots",
  Quiver: "armour.quiver",
  Amulet: "accessory.amulet",
  Ring: "accessory.ring",
  Belt: "accessory.belt",
  Claw: "weapon.claw",
  "Rune Dagger": "weapon.runedagger",
  "One Hand Sword": "weapon.onesword",
  "Thrusting One Hand Sword": "weapon.onesword",
  "One Hand Axe": "weapon.oneaxe",
  "One Hand Mace": "weapon.onemace",
  Sceptre: "weapon.sceptre",
  Wand: "weapon.wand",
  Bow: "weapon.bow",
  Warstaff: "weapon.warstaff",
  "Two Hand Sword": "weapon.twosword",
  "Two Hand Axe": "weapon.twoaxe",
  "Two Hand Mace": "weapon.twomace",
  FishingRod: "weapon.rod",
};
/** UNVERIFIED. */
const POE1_CATEGORY: Record<string, string> = {
  Shield: "armour.shield",
  Dagger: "weapon.basedagger",
  Staff: "weapon.basestaff",
  Jewel: "jewel.base",
  AbyssJewel: "jewel.abyss",
  LifeFlask: "flask",
  ManaFlask: "flask",
  HybridFlask: "flask",
  UtilityFlask: "flask",
};
/** UNVERIFIED. */
const POE2_CATEGORY: Record<string, string> = {
  TowerShield: "armour.towershield",
  Targe: "armour.targe",
  CrestShield: "armour.crestshield",
  Buckler: "armour.buckler",
  Focus: "armour.focus",
  Dagger: "weapon.dagger",
  Staff: "weapon.staff",
  Spear: "weapon.spear",
  Flail: "weapon.flail",
  Crossbow: "weapon.crossbow",
  Talisman: "weapon.talisman",
  TrapTool: "weapon.trap",
  Jewel: "jewel",
  LifeFlask: "flask.life",
  ManaFlask: "flask.mana",
  UtilityFlask: "flask.charm",
};

/** The trade site's category for an item's class, or undefined for a class it can't be searched by. */
export function tradeCategory(item: { itemClass?: string }, poe1: boolean): string | undefined {
  const table = { ...CATEGORY, ...(poe1 ? POE1_CATEGORY : POE2_CATEGORY) };
  return item.itemClass && Object.hasOwn(table, item.itemClass) ? table[item.itemClass] : undefined;
}

const AFFIX_KINDS = ["explicit", "fractured", "crafted", "desecrated"];
const SHIELDS = /^armour\.(shield|towershield|targe|crestshield|buckler)$/;

/**
 * The trade site's ids for a row, on the kind of line it is on this item. As few as will do: the site
 * turns down a search with too many ("Query is too complex"). None: it can't be searched.
 */
export function rowIds(row: Pick<PriceRow, "key" | "from">, item: { itemClass?: string; rarity: string }, poe1: boolean): string[] {
  const { from } = row;
  const category = tradeCategory(item, poe1) ?? "";
  const isKind = (kind: string) =>
    kind === "ARMOUR" ? category.startsWith("armour.") && category !== "armour.quiver"
    : kind === "WEAPON" ? category.startsWith("weapon.")
    : kind === "Shield" ? SHIELDS.test(category)
    : kind === "Unique" ? item.rarity === "UNIQUE"
    : kind === item.itemClass;
  const own = ["rune", "implicit", "enchant", "fractured"].find((k) => from.includes(k));
  if (own) return tradeStatIds(row.key, [own], isKind);
  const kinds = ["explicit", ...["crafted", "desecrated"].filter((k) => from.includes(k))];
  const ids = tradeStatIds(row.key, kinds, isKind);
  return ids.length ? ids : tradeStatIds(row.key, AFFIX_KINDS, isKind);
}

export interface QueryPicks {
  rows: readonly PriceRow[];
  onlyBase: boolean;
  /** As a base to craft on: its base name and `rows` of PriceItem.base. */
  asBase?: boolean;
  status: TradeStatus;
  currency: PriceCurrency;
}

/** The search for an item with the ticked rows at their minimums. */
export function priceQuery(item: PriceItem, picks: QueryPicks, poe1: boolean): TradeQuery {
  const on = picks.rows.filter((r) => r.on && r.searchable);
  const gear = item.kind === "gear";
  const asBase = gear && picks.asBase === true;
  const listed = gear || item.kind === "unique";
  const own = (key: string) => on.find((r) => r.key === key)?.min ?? undefined;
  const atLeast = (name: string, min: number | undefined) => (min ? { [name]: { min } } : {});

  // One group per row: tradeStatGroups takes the ids by stat key, and two rows can share one.
  const groups = on.filter((r) => ![DPS_KEY, ITEM_LEVEL_KEY, QUALITY_KEY, SOCKETS_KEY].includes(r.key)).flatMap((r) => {
    const limit = r.min === null ? {} : r.reduced ? { max: -r.min } : { min: r.min };
    return tradeStatGroups([{ key: r.key, ...limit }], () => rowIds(r, item, poe1));
  });
  const stats = [
    { type: "and" as const, filters: groups.flatMap((g) => (g.type === "and" ? g.filters : [])) },
    ...groups.filter((g) => g.type === "count"),
  ];

  const option = (v: string) => ({ option: v });
  const type = gear && !picks.onlyBase && !asBase ? undefined : (item.baseType ?? (item.kind === "none" && item.rarity === "MAGIC" ? undefined : item.name));
  const category = gear && !type ? tradeCategory(item, poe1) : undefined;
  // Item level and quality sit with the type filters on PoE2's site, with the misc filters on PoE1's.
  const level = { ...atLeast("ilvl", own(ITEM_LEVEL_KEY)), ...atLeast("quality", own(QUALITY_KEY)) };
  const blocks: Record<string, Record<string, unknown>> = {
    // A base is compared with others of its rarity: a normal or magic one can still become anything.
    type_filters: { ...(gear ? { rarity: option(asBase && item.rarity === "NORMAL" ? "normal" : asBase && item.rarity === "MAGIC" ? "magic" : "nonunique") } : {}), ...(poe1 ? {} : level), ...(category ? { category: option(category) } : {}) },
    // UNVERIFIED: both blocks' names, and "dps".
    [poe1 ? "weapon_filters" : "equipment_filters"]: { ...atLeast("dps", own(DPS_KEY)), ...atLeast("rune_sockets", own(SOCKETS_KEY)) },
    // UNVERIFIED: "links" as { min }.
    socket_filters: gear && item.sixLink ? { links: { min: 6 } } : {},
    // UNVERIFIED: "corrupted" and "mirrored" as "true"/"false".
    misc_filters: listed
      ? { ...(item.corrupted === undefined ? {} : { corrupted: option(String(item.corrupted)) }), mirrored: option(String(item.mirrored)), ...(poe1 ? level : {}) }
      : {},
    // UNVERIFIED: the block, "price", and the three currency ids. Left out for any currency.
    trade_filters: listed && picks.currency !== "any" ? { price: option(picks.currency) } : {},
  };
  const filters = Object.fromEntries(Object.entries(blocks).filter(([, f]) => Object.keys(f).length).map(([k, f]) => [k, { filters: f }]));
  return {
    query: {
      status: { option: picks.status },
      ...(item.kind === "unique" ? { name: item.name } : {}),
      ...(type ? { type } : {}),
      stats,
      ...(Object.keys(filters).length ? { filters } : {}),
    },
  };
}
