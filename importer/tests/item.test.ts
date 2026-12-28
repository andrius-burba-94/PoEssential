import { describe, expect, it } from "vitest";
import { activeMods, parseItemText } from "../src/index.js";
import { GOLDRIM, LEGION_SWORD, RARE_RING } from "./helpers/makeBuild.js";

describe("parseItemText: PoB format", () => {
  it("splits implicits and explicits using the Implicits count", () => {
    const item = parseItemText(RARE_RING);
    expect(item).toMatchObject({
      format: "pob",
      rarity: "RARE",
      name: "Storm Loop",
      baseType: "Two-Stone Ring",
      uniqueId: "abc123",
      itemLevel: 84,
      requirements: { level: 64 },
    });
    expect(item.mods.map((m) => [m.section, m.text])).toEqual([
      ["implicit", "+14% to Fire and Cold Resistances"],
      ["explicit", "+72 to maximum Life"],
      ["explicit", "+38% to Lightning Resistance"],
      ["explicit", "+24% to Chaos Resistance"],
      ["explicit", "+21 to Intelligence"],
    ]);
    expect(item.mods[0]!.tags).toEqual(["resistance"]);
    expect(item.mods[2]!.fractured).toBe(true);
    expect(item.mods[4]!.crafted).toBe(true);
  });

  it("reads sockets, quality and requirements", () => {
    const item = parseItemText(LEGION_SWORD);
    expect(item).toMatchObject({ quality: 20, sockets: "G-G-R", requirements: { level: 62 } });
  });

  it("handles unique variants and roll ranges", () => {
    const item = parseItemText(GOLDRIM);
    expect(item.variantNames).toEqual(["Pre 3.0.0", "Current"]);
    expect(item.selectedVariant).toBe(2);
    const texts = activeMods(item).map((m) => m.text);
    expect(texts).toContain("+(30-40)% to all Elemental Resistances");
    expect(texts).not.toContain("+(20-30)% to all Elemental Resistances");
    expect(activeMods(item, 1).map((m) => m.text)).toContain("+(20-30)% to all Elemental Resistances");
    expect(item.mods.find((m) => m.text.startsWith("+(30-40)"))!.range).toBe(0.6);
  });

  it("PoB 0.28 versions: only the selected version's mods and base, the last one when none is selected", () => {
    const lines = (selected: string[], base = "Linen Belt") => ["Rarity: UNIQUE", "Midnight Braid", base, "Version: Pre 1.0.0", "Version: Current", ...selected];
    const mods = ["Implicits: 2", "{version:1}{tags:charm}Has (1-3) Charm Slot", "{version:2}{tags:charm}Has (1-2) Charm Slot", "{version:1,2}+(40-60) to maximum Life", "{version:2}Zealot's Oath", "Unbreakable"];
    const bases = ["{version:1}Rawhide Belt", "{version:2}Linen Belt"];
    const texts = (item: ReturnType<typeof parseItemText>) => activeMods(item).map((m) => [m.section, m.text]);
    const current = [["implicit", "Has (1-2) Charm Slot"], ["explicit", "+(40-60) to maximum Life"], ["explicit", "Zealot's Oath"], ["explicit", "Unbreakable"]];
    const old = [["implicit", "Has (1-3) Charm Slot"], ["explicit", "+(40-60) to maximum Life"], ["explicit", "Unbreakable"]];

    // As a build has it: the chosen base on its own line, all of them before "Implicits:".
    const item = parseItemText([...lines(["Selected Version: 2", ...bases]), ...mods].join("\n"));
    expect(item.versionNames).toEqual(["Pre 1.0.0", "Current"]);
    expect(item.baseType).toBe("Linen Belt");
    expect(texts(item)).toEqual(current);
    expect(item.mods.map((m) => m.text)).not.toContain("Rawhide Belt");
    expect(texts(parseItemText([...lines(["Selected Version: 1", ...bases], "Rawhide Belt"), ...mods].join("\n")))).toEqual(old);
    expect(texts(parseItemText([...lines([]), ...mods].join("\n")))).toEqual(current);
  });

  it("PoB 0.28 groups of variants: one option each, in the selected version", () => {
    const text = (extra: string[]) =>
      ["Rarity: UNIQUE", "Byrnabas", "Wide Belt", "Version: Pre 1.0.0", "Version: Current", "Variant: Lightning", "Variant: Cold", ...extra, "Implicits: 0",
        "{version:1}Cannot be Shocked or Chilled", "{version:2}{variant:1}{group:1}Cannot be Shocked", "{version:2}{variant:2}{group:1}Cannot be Chilled"].join("\n");
    const active = (extra: string[]) => activeMods(parseItemText(text(extra))).map((m) => m.text);
    expect(active([])).toEqual(["Cannot be Shocked"]);
    expect(active(["Selected Variant Group: 1=2"])).toEqual(["Cannot be Chilled"]);
    expect(active(["Selected Version: 1"])).toEqual(["Cannot be Shocked or Chilled"]);
  });

  it("counts a granted skill as one of PoB's implicits", () => {
    const item = parseItemText("Rarity: UNIQUE\nAshcaller\nSearing Wand\nImplicits: 1\nGrants Skill: Level (1-20) Burning Effigy\n(49-59)% more Spell Fire Damage");
    expect(item.mods.map((m) => [m.section, m.text])).toEqual([["explicit", "(49-59)% more Spell Fire Damage"]]);
  });

  it("reads influences and status lines", () => {
    const item = parseItemText(`Rarity: RARE\nDoom Visor\nLion Pelt\nShaper Item\nHunter Item\nImplicits: 0\n+94 to maximum Life\nCorrupted`);
    expect(item.influences).toEqual(["shaper", "hunter"]);
    expect(item.corrupted).toBe(true);
    expect(item.mods.map((m) => m.text)).toEqual(["+94 to maximum Life"]);
  });

  it("keeps magic item names whole (base needs game data)", () => {
    const item = parseItemText(`Rarity: MAGIC\nSeething Divine Life Flask of Staunching\nImplicits: 0\n+50% increased Amount Recovered`);
    expect(item.name).toBe("Seething Divine Life Flask of Staunching");
    expect(item.baseType).toBeUndefined();
  });

  it("throws on empty text", () => {
    expect(() => parseItemText("  \n ")).toThrow();
  });
});

describe("parseItemText: in-game clipboard", () => {
  it("parses a Ctrl+C copy", () => {
    const item = parseItemText(`Item Class: One Hand Swords
Rarity: Rare
Viper Fang
Legion Sword
--------
One Handed Sword
Quality: +20% (augmented)
Physical Damage: 176-330 (augmented)
Chaos Damage: 37-68 (augmented)
Critical Strike Chance: 5.00%
Attacks per Second: 1.42 (augmented)
Weapon Range: 1.1 metres
--------
Requirements:
Level: 62
Str: 122
Dex: 104
--------
Sockets: G-G-R
--------
Item Level: 84
--------
40% increased Global Accuracy Rating (implicit)
--------
Adds 37 to 68 Chaos Damage
142% increased Physical Damage
+36% to Cold Resistance
+21 to Intelligence (crafted)
--------
Corrupted`);
    expect(item).toMatchObject({
      format: "game",
      itemClass: "One Hand Swords",
      rarity: "RARE",
      name: "Viper Fang",
      baseType: "Legion Sword",
      quality: 20,
      sockets: "G-G-R",
      itemLevel: 84,
      requirements: { level: 62, str: 122, dex: 104 },
      corrupted: true,
    });
    expect(item.mods.map((m) => [m.section, m.text, !!m.crafted])).toEqual([
      ["implicit", "40% increased Global Accuracy Rating", false],
      ["explicit", "Adds 37 to 68 Chaos Damage", false],
      ["explicit", "142% increased Physical Damage", false],
      ["explicit", "+36% to Cold Resistance", false],
      ["explicit", "+21 to Intelligence", true],
    ]);
  });

  it("reads tiers and affix names from a Ctrl+Alt+C copy", () => {
    const item = parseItemText(`Item Class: Rings
Rarity: Rare
Storm Loop
Two-Stone Ring
--------
Requirements:
Level: 64
--------
Item Level: 84
--------
{ Implicit Modifier — Elemental, Fire, Cold, Resistance }
+14% to Fire and Cold Resistances (implicit)
--------
{ Prefix Modifier "Rotund" (Tier: 2) — Life }
+72(70-79) to maximum Life
{ Suffix Modifier "of the Thunderhead" (Tier: 3) — Elemental, Lightning, Resistance }
+38(36-41)% to Lightning Resistance
{ Master Crafted Suffix Modifier "of Craft" (Rank: 1) — Attribute }
+21(15-25) to Intelligence (crafted)`);
    expect(item.mods.map((m) => [m.section, m.affix, m.tier, m.affixName])).toEqual([
      ["implicit", undefined, undefined, undefined],
      ["explicit", "prefix", 2, "Rotund"],
      ["explicit", "suffix", 3, "of the Thunderhead"],
      ["explicit", "suffix", 1, "of Craft"],
    ]);
    expect(item.mods[1]!.tags).toEqual(["life"]);
    expect(item.mods[3]!.crafted).toBe(true);
  });
});
