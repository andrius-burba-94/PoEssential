import assert from "node:assert/strict";
import { test } from "node:test";
import type { SlotTarget } from "@poe-build-checker/importer";
import { craftHint, huntFor, huntMatch, tradeQuery, tradeStatId, tradeUrl } from "./actions.js";

const target = (stats: SlotTarget["stats"]): SlotTarget => ({ slot: "Ring 1", source: "guide", stats, niceAtLeast: 0 });
const life = { key: "stat_3299347043", label: "+# to maximum Life", min: 60, priority: "must" as const };
const int = { key: "stat_328541901", label: "+# to Intelligence", min: 30, priority: "must" as const };

// PoB's text for a rare ring: one prefix (life), one suffix (fire resistance).
const ring = (extra = "") => ["Rarity: RARE", "Doom Loop", "Two-Stone Ring", "Item Level: 84", "Implicits: 1", "+12% to Fire and Cold Resistances", "+70 to maximum Life", "+40% to Fire Resistance", extra].filter(Boolean).join("\n");

test("craft hint: a missing stat the bench can add, into an open affix of its kind", () => {
  const hint = craftHint(ring(), target([life, int]), true);
  assert.equal(hint?.label, "+# to Intelligence");
  assert.equal(hint?.affix, "suffix");
  assert.equal(hint?.replacesCraft, false);
});

test("craft hint: none in PoE2, for uniques, or when that affix type is full", () => {
  assert.equal(craftHint(ring(), target([life, int]), false), undefined);
  assert.equal(craftHint(ring(), { ...target([int]), unique: "Kalandra's Touch" }, true), undefined);
  const full = ring("+40% to Cold Resistance\n+30% to Lightning Resistance");
  assert.equal(craftHint(full, target([int]), true), undefined);
  assert.equal(craftHint(undefined, target([int]), true), undefined);
});

test("trade: unique by name, rares by base and must-have stats, the league in the path", () => {
  const q = tradeQuery({ ...target([life]), unique: "Headhunter", guideItem: { name: "Headhunter", baseType: "Leather Belt", rarity: "UNIQUE" } });
  assert.deepEqual(q, { query: { status: { option: "securable" }, name: "Headhunter", type: "Leather Belt" } });
  // Instant Buyout unless the player picked another Status (the same on PoE1's and PoE2's site).
  assert.deepEqual(tradeQuery({ ...target([life]), unique: "Headhunter" }, undefined, undefined, "onlineleague")?.query.status, { option: "onlineleague" });
  const rare = tradeQuery({ ...target([life, { ...int, priority: "nice" }, { key: "pseudo.total_elemental_resistance", label: "+#% total Elemental Resistance", min: 80, priority: "must" }]), baseTypes: ["Two-Stone Ring"] });
  assert.deepEqual(rare, {
    query: {
      status: { option: "securable" }, type: "Two-Stone Ring",
      stats: [
        { type: "and", filters: [{ id: "pseudo.pseudo_total_elemental_resistance", value: { min: 80 } }] },
        // Life on any kind of line: a random affix, an implicit, a fractured mod or a bench craft.
        { type: "count", value: { min: 1 }, filters: ["explicit", "implicit", "fractured", "crafted"].map((k) => ({ id: `${k}.stat_3299347043`, value: { min: 60 } })) },
      ],
    },
  });
  assert.equal(tradeQuery(undefined), undefined);
  const url = tradeUrl("poe1", "Hardcore Mercenaries", rare!);
  assert.ok(url.startsWith("https://www.pathofexile.com/trade/search/Hardcore%20Mercenaries?q=%7B"));
  assert.deepEqual(JSON.parse(decodeURIComponent(url.split("?q=")[1]!)), rare);
  assert.ok(tradeUrl("poe2", "Standard", rare!).startsWith("https://www.pathofexile.com/trade2/search/poe2/Standard?q="));
  assert.equal(tradeStatId("text:foo"), undefined);
});

test("trade: with the character's item, only the stats it lacks or rolls lower", () => {
  const t = { ...target([life, int]), baseTypes: ["Two-Stone Ring"] };
  const q = tradeQuery(t, undefined, ring());
  assert.deepEqual((q!.query.stats as { filters: { id: string }[] }[])[0]!.filters.map((f) => f.id), ["explicit", "implicit", "fractured", "crafted"].map((k) => `${k}.stat_328541901`));
});

test("hunt: the stats the character's item lacks, and how an item found in game stands against them", () => {
  const t = { ...target([life, int]), baseTypes: ["Two-Stone Ring"] };
  const line = { id: "gear:Ring 1", slot: "Ring 1", title: "Ring 1", delta: { dpsPct: 31.2, ehpPct: 4 } };
  const hunt = huntFor(line, "Full DPS", t, ring());
  assert.deepEqual(hunt, { slot: "Ring 1", lineId: "gear:Ring 1", title: "Ring 1", worth: "+31% Full DPS", keys: ["stat_328541901"] });
  const row = (key: string, status: string) => ({ requirement: { key }, status });
  assert.deepEqual(huntMatch(hunt!, { slot: "Ring 1", rows: [row("stat_3299347043", "match"), row("stat_328541901", "match")] }), { matched: 1, total: 1 });
  assert.deepEqual(huntMatch(hunt!, { slot: "Ring 1", rows: [row("stat_328541901", "partial")] }), { matched: 0, total: 1 });
  assert.equal(huntMatch(hunt!, { slot: "Ring 2", rows: [] }), undefined);
  const u = huntFor({ ...line, delta: { dpsPct: 0, ehpPct: 12 } }, "Full DPS", { ...t, unique: "Kalandra's Touch" });
  assert.equal(u?.worth, "+12% EHP");
  assert.deepEqual(huntMatch(u!, { slot: "Ring 1", rows: [], uniqueMatch: true }), { matched: 1, total: 1 });
});
