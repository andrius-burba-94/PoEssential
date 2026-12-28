import assert from "node:assert/strict";
import { test } from "node:test";
import { gameData, setGame } from "@poe-build-checker/importer";
import type { PriceItem, PriceRow } from "./item.js";
import { priceQuery, tradeCategory } from "./query.js";

const row = (o: Partial<PriceRow>): PriceRow => ({ key: "pseudo.total_life", name: "Total life", unit: "", value: 68, min: 61, step: 3, on: true, searchable: true, from: [], ...o });
const item = (o: Partial<PriceItem>): PriceItem => ({ kind: "gear", name: "Miracle Turn", baseType: "Sapphire Ring", rarity: "RARE", itemClass: "Ring", type: "ring", corrupted: false, mirrored: false, sixLink: false, ids: [], rows: [], ...o });
const picks = (rows: PriceRow[], o = {}) => ({ rows, onlyBase: false, status: "securable" as const, currency: "any" as const, ...o });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = (...a: Parameters<typeof priceQuery>) => priceQuery(...a).query as any;

test("gear: any item of its type, the ticked stats, and the item's own state", () => {
  setGame("poe2");
  const out = q(item({}), picks([row({}), row({ key: "stat_1", on: false })]), false);
  assert.deepEqual(out.stats, [{ type: "and", filters: [{ id: "pseudo.pseudo_total_life", value: { min: 61 } }] }]);
  assert.equal(out.type, undefined);
  assert.deepEqual(out.filters.type_filters.filters, { rarity: { option: "nonunique" }, category: { option: "accessory.ring" } });
  assert.deepEqual(out.filters.misc_filters.filters, { corrupted: { option: "false" }, mirrored: { option: "false" } });
  assert.equal(out.filters.trade_filters, undefined);
});

test("only this base, one currency, DPS, six links, and a reduced stat", () => {
  setGame("poe1");
  const bow = item({ baseType: "Thicket Bow", itemClass: "Bow", sixLink: true, corrupted: true });
  const rows = [row({ key: "dps", min: 400 }), row({ key: "stat_99999999999", min: 43, reduced: true })];
  const out = q(bow, picks(rows, { onlyBase: true, currency: "divine" }), true);
  assert.equal(out.type, "Thicket Bow");
  assert.equal(out.filters.type_filters.filters.category, undefined);
  assert.deepEqual(out.filters.weapon_filters.filters, { dps: { min: 400 } });
  assert.deepEqual(out.filters.socket_filters.filters, { links: { min: 6 } });
  assert.deepEqual(out.filters.trade_filters.filters, { price: { option: "divine" } });
  assert.equal(out.filters.misc_filters.filters.corrupted.option, "true");
  assert.deepEqual(out.stats[0].filters, [{ id: "explicit.stat_99999999999", value: { max: -43 } }]);
});

test("a unique by name and base, an exchange item by name", () => {
  const unique = q(item({ kind: "unique", rarity: "UNIQUE", name: "Goldrim", baseType: "Leather Cap" }), picks([]), true);
  assert.deepEqual([unique.name, unique.type], ["Goldrim", "Leather Cap"]);
  const orb = q(item({ kind: "exchange", rarity: "CURRENCY", name: "Chaos Orb", baseType: undefined }), picks([], { currency: "divine" }), true);
  assert.deepEqual([orb.name, orb.type, orb.filters], [undefined, "Chaos Orb", undefined]);
});

test("every kind of gear in both games has a category to search in", () => {
  for (const game of ["poe1", "poe2"] as const) {
    setGame(game);
    const classes = new Set(Object.values(gameData().bases).map((b) => b.c));
    const without = [...classes].filter((itemClass) => !tradeCategory({ itemClass }, game === "poe1"));
    assert.deepEqual(without, ["HiddenItem"].filter((c) => classes.has(c)), game);
  }
  assert.equal(tradeCategory({ itemClass: "constructor" }, true), undefined);
  assert.equal(tradeCategory({}, true), undefined);
});

test("each game's DPS block, and nothing for a tick the trade site can't search", () => {
  setGame("poe2");
  const rows = [row({ key: "dps", min: 196 }), row({ key: "text:odd line", searchable: false })];
  const poe2 = q(item({ itemClass: "Bow" }), picks(rows), false);
  assert.deepEqual(poe2.filters.equipment_filters.filters, { dps: { min: 196 } });
  assert.equal(poe2.filters.weapon_filters, undefined);
  assert.deepEqual(poe2.stats, [{ type: "and", filters: [] }]);
});

test("a rune's line is only searched as a rune's, and one without a number has no minimum", () => {
  setGame("poe2");
  const out = q(item({}), picks([row({ key: "stat_3299347043", min: 20, from: ["rune"] }), row({ key: "stat_789117908", value: null, min: null })]), false);
  assert.deepEqual(out.stats, [{ type: "and", filters: [{ id: "rune.stat_3299347043", value: { min: 20 } }, { id: "explicit.stat_789117908" }] }]);
});

test("a sanctified item isn't asked for as corrupted, nor as not corrupted", () => {
  const out = q(item({ corrupted: undefined, mirrored: true }), picks([row({})]), false);
  assert.deepEqual(out.filters.misc_filters.filters, { mirrored: { option: "true" } });
});

test("PoE2: evasion on armour is another stat to the site than evasion elsewhere", () => {
  setGame("poe2");
  const ids = (itemClass: string) => q(item({ itemClass }), picks([row({ key: "stat_2144192055", min: 26 })]), false).stats[0].filters.map((f: { id: string }) => f.id);
  assert.deepEqual([ids("Helmet"), ids("Ring")], [["explicit.stat_53045048"], ["explicit.stat_2144192055"]]);
  // Wands, staves and foci each have their own "more Spell Damage".
  const caster = ["Wand", "Staff", "Focus"].map((itemClass) => q(item({ itemClass }), picks([row({ key: "stat_586295982", min: 40 })]), false).stats[0].filters[0].id);
  assert.equal(new Set(caster).size, 3);
  // A stat the site doesn't have makes it refuse the whole search: it is left out.
  assert.deepEqual(q(item({}), picks([row({ key: "stat_99999999999" })]), false).stats, [{ type: "and", filters: [] }]);
});

test("each kind of line is searched as what it is, with as few filters as will do", () => {
  setGame("poe2");
  const kinds = (from: string[]) => q(item({}), picks([row({ key: "stat_3299347043", from })]), false).stats.flatMap((g: { filters: { id: string }[] }) => g.filters.map((f) => f.id.split(".")[0]));
  assert.deepEqual([kinds([]), kinds(["fractured"]), kinds(["desecrated"]), kinds(["implicit"])], [["explicit"], ["fractured"], ["explicit", "desecrated"], ["implicit"]]);
});
