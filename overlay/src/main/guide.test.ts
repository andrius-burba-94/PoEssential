import assert from "node:assert/strict";
import { test } from "node:test";
import type { SlotTarget } from "@poe-build-checker/importer";
import { gearName, targetSummary } from "./guide.js";

test("guide gear names: bases for rares, names for uniques, no PoB placeholder", () => {
  assert.equal(gearName({ name: "New Item", baseType: "Amethyst Ring", rarity: "RARE" }), "Amethyst Ring");
  assert.equal(gearName({ name: "Dusk Coil", baseType: "Amethyst Ring", rarity: "RARE" }), "Amethyst Ring");
  assert.equal(gearName({ name: "Goldrim", baseType: "Leather Cap", rarity: "UNIQUE" }), "Goldrim, Leather Cap");
  assert.equal(gearName({ name: "Iron Ring", rarity: "NORMAL" }), "Iron Ring");
  assert.equal(gearName({ name: "New Item", rarity: "RARE" }), "Item");
});

test("hover card summary of a slot's targets", () => {
  const t: SlotTarget = {
    slot: "Ring 1",
    source: "guide",
    baseTypes: ["Amethyst Ring"],
    stats: [
      { key: "a", label: "+# to maximum Life", name: "Life", unit: "", min: 70, priority: "must" },
      { key: "b", label: "+#% to Cold Resistance", name: "Cold Resistance", unit: "%", min: 30, priority: "nice" },
      { key: "c", label: "+#% to Fire Resistance", name: "Fire Resistance", unit: "%", min: 20, max: 40, priority: "nice" },
    ],
    niceAtLeast: 1,
  };
  assert.deepEqual(targetSummary(t, false), {
    bases: ["Amethyst Ring"],
    must: ["Life 70+"],
    nice: ["Cold Resistance 30%+", "Fire Resistance 20–40%"],
    niceAtLeast: 1,
    edited: false,
  });
});
