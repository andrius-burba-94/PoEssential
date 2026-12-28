import assert from "node:assert/strict";
import { test } from "node:test";
import type { SlotTarget } from "@poe-build-checker/importer";
import { MAX_TRADE_SEARCHES, targetTradeQueries } from "./targetTrade.js";

const ring: SlotTarget = {
  slot: "Ring 1",
  source: "custom",
  baseTypes: ["Gold Ring", "Prismatic Ring"],
  minItemLevel: 75,
  stats: [
    { key: "stat_3299347043", label: "+# to maximum Life", min: 50, priority: "must" },
    { key: "pseudo.total_elemental_resistance", label: "+#% total Elemental Resistance", min: 60, max: 90, priority: "must" },
    { key: "stat_2923486259", label: "+#% to Chaos Resistance", priority: "nice" },
    { key: "text:odd line", label: "odd line", priority: "nice" },
  ],
  niceAtLeast: 0,
};

const explicitOnly = (key: string) => [`explicit.${key}`];
const statsOf = (q: { query: Record<string, unknown> }) => (q.query.stats as { filters: unknown[] }[] | undefined)?.[0]?.filters;

test("the ticked stats, at the target's minimum and maximum", () => {
  const [q] = targetTradeQueries(ring, { keys: ["stat_3299347043", "pseudo.total_elemental_resistance", "text:odd line"], bases: [] }, false, explicitOnly)!;
  assert.deepEqual(statsOf(q!), [
    { id: "explicit.stat_3299347043", value: { min: 50 } },
    { id: "pseudo.pseudo_total_elemental_resistance", value: { min: 60, max: 90 } },
  ]);
});

test("a stat with no minimum is searched for at any value", () => {
  const [q] = targetTradeQueries(ring, { keys: ["stat_2923486259"], bases: [] }, true, explicitOnly)!;
  assert.deepEqual(statsOf(q!), [{ id: "explicit.stat_2923486259" }]);
});

test("one search per ticked base; bases the target doesn't list are ignored", () => {
  const qs = targetTradeQueries(ring, { keys: ["stat_3299347043"], bases: ["Gold Ring", "Prismatic Ring", "Evil Ring"] }, false, explicitOnly)!;
  assert.deepEqual(qs.map((q) => q.query.type), ["Gold Ring", "Prismatic Ring"]);
  for (const q of qs) assert.equal(statsOf(q)?.length, 1);
});

test("no base: the slot's category keeps the search to rings", () => {
  const [q] = targetTradeQueries(ring, { keys: ["stat_3299347043"], bases: [] }, false, explicitOnly)!;
  assert.equal(q!.query.type, undefined);
  const f = q!.query.filters as { type_filters: { filters: Record<string, unknown> } };
  assert.deepEqual(f.type_filters.filters, { rarity: { option: "nonunique" }, category: { option: "accessory.ring" }, ilvl: { min: 75 } });
});

test("item level goes with the misc filters on PoE1's site", () => {
  const [q] = targetTradeQueries(ring, { keys: [], bases: ["Gold Ring"] }, true, explicitOnly)!;
  const f = q!.query.filters as Record<string, { filters: Record<string, unknown> }>;
  assert.deepEqual(f.misc_filters!.filters, { ilvl: { min: 75 } });
  assert.equal(f.type_filters!.filters.ilvl, undefined);
});

test("nothing ticked and no base: nothing to search for", () => {
  assert.equal(targetTradeQueries(ring, { keys: [], bases: [] }, false, explicitOnly), undefined);
  assert.equal(targetTradeQueries(undefined, { keys: ["stat_3299347043"], bases: [] }, false, explicitOnly), undefined);
});

test("a unique is searched by name, with the guide's base and any ticked rolls", () => {
  const u: SlotTarget = {
    slot: "Helmet",
    source: "guide",
    unique: "Goldrim",
    stats: [{ key: "stat_2901986750", label: "+#% to all Elemental Resistances", priority: "nice" }],
    niceAtLeast: 0,
    guideItem: { name: "Goldrim", baseType: "Leather Cap", rarity: "UNIQUE" },
  };
  const qs = targetTradeQueries(u, { keys: ["stat_2901986750"], bases: [] }, false, explicitOnly)!;
  assert.equal(qs.length, 1);
  assert.equal(qs[0]!.query.name, "Goldrim");
  assert.equal(qs[0]!.query.type, "Leather Cap");
  assert.equal(qs[0]!.query.filters, undefined);
  assert.equal(statsOf(qs[0]!)?.length, 1);
});

test("never more searches than the cap", () => {
  const many: SlotTarget = { ...ring, baseTypes: Array.from({ length: 9 }, (_, i) => `Ring ${i}`) };
  const qs = targetTradeQueries(many, { keys: [], bases: many.baseTypes! }, false, explicitOnly)!;
  assert.equal(qs.length, MAX_TRADE_SEARCHES);
});

test("a stat the site lists on several kinds of line matches on any of them", () => {
  const kinds = (key: string) => (key === "stat_3299347043" ? ["explicit", "implicit", "crafted"] : ["explicit"]).map((k) => `${k}.${key}`);
  const [q] = targetTradeQueries(ring, { keys: ["stat_3299347043", "stat_2923486259", "pseudo.total_elemental_resistance"], bases: ["Gold Ring"] }, true, kinds)!;
  assert.deepEqual(q!.query.stats, [
    { type: "and", filters: [{ id: "pseudo.pseudo_total_elemental_resistance", value: { min: 60, max: 90 } }, { id: "explicit.stat_2923486259" }] },
    { type: "count", value: { min: 1 }, filters: [
      { id: "explicit.stat_3299347043", value: { min: 50 } },
      { id: "implicit.stat_3299347043", value: { min: 50 } },
      { id: "crafted.stat_3299347043", value: { min: 50 } },
    ] },
  ]);
});

test("the bundled data: PoE1 life is searched as explicit, implicit, fractured and crafted", () => {
  const [q] = targetTradeQueries(ring, { keys: ["stat_3299347043"], bases: [] }, true)!;
  const groups = q!.query.stats as { type: string; filters: { id: string }[] }[];
  assert.deepEqual(groups.map((g) => g.type), ["count"]);
  assert.deepEqual(groups[0]!.filters.map((f) => f.id.split(".")[0]), ["explicit", "implicit", "fractured", "crafted"]);
});

test("both games search Instant Buyout unless another status is picked", () => {
  for (const poe1 of [true, false]) {
    const [q] = targetTradeQueries(ring, { keys: [], bases: ["Gold Ring"] }, poe1, explicitOnly)!;
    assert.deepEqual(q!.query.status, { option: "securable" });
  }
  for (const status of ["available", "onlineleague", "online", "any"] as const) {
    const [rare] = targetTradeQueries(ring, { keys: ["stat_3299347043"], bases: [], status }, false, explicitOnly)!;
    assert.deepEqual(rare!.query.status, { option: status });
    const [uniq] = targetTradeQueries({ ...ring, unique: "Kalandra's Touch" }, { keys: [], bases: [], status }, true, explicitOnly)!;
    assert.deepEqual(uniq!.query.status, { option: status });
  }
});
