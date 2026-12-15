import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gemArtPath, itemArtPath, knownArtPaths, setGame } from "../src/index.js";

describe("item and gem pictures (data/generated/art.json)", () => {
  it("uses a unique's own art, and the base's art for rares", () => {
    expect(itemArtPath({ name: "Paradoxica", baseType: "Vaal Rapier", rarity: "UNIQUE" })).toBe("Weapons/OneHandWeapons/Rapiers/AssassinationUnique2");
    expect(itemArtPath({ name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE" })).toBe(itemArtPath({ name: "Sapphire Ring", rarity: "NORMAL" }));
  });

  it("drops Path of Building's suffix on bases like Two-Toned Boots", () => {
    expect(itemArtPath({ name: "Dusk Tread", baseType: "Two-Toned Boots (Armour/Evasion)", rarity: "RARE" })).toBe(itemArtPath({ name: "Two-Toned Boots", rarity: "NORMAL" }));
    expect(itemArtPath({ name: "Two-Toned Boots", rarity: "NORMAL" })).toBeDefined();
  });

  it("finds the base inside a magic item's name", () => {
    expect(itemArtPath({ name: "Seething Divine Life Flask of Staunching", rarity: "MAGIC" })).toBe(itemArtPath({ name: "Divine Life Flask", rarity: "NORMAL" }));
  });

  it("finds gems by Path of Building's names, supports without the word", () => {
    expect(gemArtPath("Added Fire Damage")).toMatch(/^Gems\/Support\//);
    expect(gemArtPath("Tornado Shot")).toMatch(/^Gems\//);
    expect(gemArtPath("Not A Gem")).toBeUndefined();
  });

  it("gives a transfigured gem its base gem's picture", () => {
    expect(gemArtPath("Fireball of Radiation")).toBe(gemArtPath("Fireball"));
    expect(gemArtPath("Summon Skeletons of Archers")).toBe(gemArtPath("Summon Skeletons"));
    expect(gemArtPath("Herald of Ash")).not.toBe(gemArtPath("Herald"));
    expect(gemArtPath("Nothing of Note")).toBeUndefined();
  });

  it("knows gems RePoE lists as legacy or unreleased that Path of Building still has", () => {
    expect(gemArtPath("Item Quantity")).toMatch(/^Gems\//);
    expect(gemArtPath("Blade Trap of Greatswords")).toMatch(/^Gems\//);
  });

  describe("PoE2", () => {
    beforeAll(() => setGame("poe2"));
    afterAll(() => setGame("poe1"));

    it("knows the 1.0 gems", () => {
      for (const n of ["Charged Slash", "Bloodied Blade", "Defensive Stance", "Ancestral Advantage", "Cyclone", "Freezing Trap"]) expect(gemArtPath(n), n).toMatch(/^Gems\//);
    });

    it("shows a gem's skill icon where its item has only the game's placeholder picture", () => {
      for (const n of ["Molten Crash", "Purity of Fire", "Shield Throw", "Consecrate", "Minion Pact I"]) expect(gemArtPath(n), n).toMatch(/^Art\/2DArt\/(SkillIcons|BuffIcons)\//);
      expect(gemArtPath("Ball Lightning")).toMatch(/^Gems\//);
    });

    it("finds gems older Path of Building versions named differently", () => {
      // PoB 0.26 renamed it "Living Lightning I"; the skill it grants kept its id.
      expect(gemArtPath("Living Lightning", "SupportLivingLightningPlayer")).toBe(gemArtPath("Living Lightning I"));
      expect(gemArtPath("Living Lightning I")).toMatch(/^Gems\//);
      expect(gemArtPath("Living Lightning")).toBe(gemArtPath("Living Lightning I")); // as guide sites name it, with no skill id
      expect(gemArtPath("Living Lightning II")).toMatch(/^Gems\//);
      // 1.0 merged the penetration supports and swapped two ammo gems' names.
      expect(gemArtPath("Cold Penetration")).toBe(gemArtPath("Elemental Penetration"));
      expect(gemArtPath("Shockburst Rounds")).toBe(gemArtPath("Galvanic Rounds"));
    });

    it("finds names Path of Building spells without accents", () => {
      expect(gemArtPath("Oisin's Oath")).toMatch(/^Gems\//);
      expect(gemArtPath("Morrigan's Insight")).toMatch(/^Gems\//);
    });
  });

  it("only holds safe relative paths", () => {
    const paths = knownArtPaths();
    expect(paths.size).toBeGreaterThan(1000);
    for (const p of paths) expect(p).toMatch(/^[A-Za-z0-9_\-/ ']+$/);
    for (const p of paths) expect(p).not.toMatch(/\.\.|^\//);
  });

  it("knows nothing for unknown items", () => {
    expect(itemArtPath({ name: "Nothing", baseType: "No Such Base", rarity: "RARE" })).toBeUndefined();
  });
});
