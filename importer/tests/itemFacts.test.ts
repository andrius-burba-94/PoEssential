import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setGame } from "../src/game.js";
import { parseItemText } from "../src/item.js";
import { itemFacts } from "../src/stats/itemFacts.js";
import { statTexts } from "../src/stats/statText.js";

const facts = (...lines: string[]) => itemFacts(parseItemText(lines.join("\n")));

describe("item facts (what an item is and does by itself)", () => {
  beforeAll(() => setGame("poe2"));
  afterAll(() => setGame("poe1"));

  it("adds local mods, runes and quality to a base's defences, and keeps the base's own", () => {
    const vest = facts("Rarity: RARE", "Hate Shroud", "Corsair Vest", "Item Level: 47", "Sockets: S S", "Rune: Lesser Body Rune", "Rune: Lesser Body Rune", "Implicits: 1", "{enchant}{rune}+60 to maximum Life", "+126 to Evasion Rating", "51% increased Evasion Rating");
    // Maxroll shows 673 for this item.
    expect(vest).toEqual({
      type: "Body Armour",
      itemLevel: 47,
      requires: { level: 45, dex: 72 },
      defences: [{ kind: "evasion", label: "Evasion", value: [673, 673], base: [320, 320] }],
      sockets: { count: 2, runes: ["Lesser Body Rune", "Lesser Body Rune"] },
    });
  });

  it("matches an item in game: rounded defences, lowered attribute requirements", () => {
    const garb = facts("Rarity: RARE", "Eagle Cloak", "Runeforged Ascetic Garb", "Implicits: 0", "+4 to Evasion Rating", "+5 to maximum Energy Shield", "17% increased Evasion and Energy Shield", "15% reduced Attribute Requirements");
    expect(garb.defences?.map((d) => [d.label, d.value[0]])).toEqual([["Evasion", 235], ["Energy Shield", 80], ["Ward", 87]]);
    expect(garb.requires).toEqual({ level: 51, dex: 38, int: 38 });
  });

  it("works out a weapon's damage, speed, crit and DPS", () => {
    const kris = facts("Rarity: RARE", "Brimstone Hunger", "Phantom Kris", "Item Level: 50", "Implicits: 2", "{enchant}{rune}18% increased Physical Damage", "+6 to Maximum Darkness", "Adds 2 to 3 Cold Damage", "95% increased Physical Damage", "9% increased Attack Speed");
    expect(kris.weapon).toMatchObject({
      damage: [{ type: "physical", min: [30, 30], max: [92, 92] }, { type: "cold", min: [2, 2], max: [3, 3] }],
      attacksPerSecond: [1.91, 1.91],
      crit: [15, 15],
      physicalDps: [116.5, 116.5],
      dps: [121.3, 121.3],
      range: 1.4,
      base: { min: 14, max: 43, attacksPerSecond: 1.75, crit: 15 },
    });
  });

  it("leaves out the physical damage a unique takes away", () => {
    const bite = facts("Rarity: UNIQUE", "Winter's Bite", "Glass Shank", "Implicits: 0", "No Physical Damage", "Adds 9 to 17 Cold Damage");
    expect(bite.weapon!.damage).toEqual([{ type: "cold", min: [9, 9], max: [17, 17] }]);
    expect(bite.weapon!.dps).toEqual([24.1, 24.1]);
    expect(bite.weapon!.physicalDps).toBeUndefined();
  });

  it("gives a unique's defences as a range, from its roll ranges", () => {
    const u = facts("Rarity: UNIQUE", "Some Unique", "Corsair Vest", "Implicits: 0", "(50-100)% increased Evasion Rating");
    expect(u.defences![0]!.value).toEqual([480, 640]);
  });

  it("uses the numbers an in-game copy shows", () => {
    const u = facts("Item Class: Body Armours", "Rarity: Rare", "Hate Shroud", "Corsair Vest", "--------", "Evasion Rating: 700 (augmented)", "--------", "Requires: Level 45, 72 Dex", "--------", "Item Level: 47", "--------", "+126 to Evasion Rating");
    expect(u.defences![0]).toEqual({ kind: "evasion", label: "Evasion", value: [700, 700], base: [320, 320] });
  });

  it("says nothing it doesn't know", () => {
    expect(facts("Rarity: RARE", "Odd Thing", "No Such Base", "Implicits: 0")).toEqual({});
  });
});

describe("text for raw stat values", () => {
  beforeAll(() => setGame("poe2"));
  afterAll(() => setGame("poe1"));
  it("writes them as the game does and leaves out unknown ones", () => {
    expect(statTexts({ "local_physical_damage_+%": 18 })).toEqual(["18% increased Physical Damage"]);
    expect(statTexts({ "local_physical_damage_+%": -18 })).toEqual(["18% reduced Physical Damage"]);
    expect(statTexts({ base_maximum_life: 60, no_such_stat: 3 })).toEqual(["+60 to maximum Life"]);
    expect(statTexts({ num_charm_slots: 1 })).toEqual(["+1 Charm Slot"]);
    expect(statTexts({ num_charm_slots: 2 })).toEqual(["+2 Charm Slots"]);
    expect(statTexts({ local_life_leech_from_physical_damage_permyriad: 700 })).toEqual(["Leeches 7% of Physical Damage as Life"]);
    expect(statTexts({ local_minimum_added_cold_damage: 2, local_maximum_added_cold_damage: 3 })).toEqual(["Adds 2 to 3 Cold Damage"]);
  });
});
