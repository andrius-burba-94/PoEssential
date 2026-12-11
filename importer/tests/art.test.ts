import { describe, expect, it } from "vitest";
import { gemArtPath, itemArtPath, knownArtPaths } from "../src/index.js";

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
