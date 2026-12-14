import { afterAll, describe, expect, it } from "vitest";
import { baseDefences, itemBaseDefences, setGame, slotCatalog } from "../src/index.js";

describe("a base's own defences (bases.json)", () => {
  afterAll(() => setGame("poe1"));

  it("gives PoE1 bases their rolled range, hybrids both kinds", () => {
    setGame("poe1");
    expect(baseDefences("Vaal Regalia")).toEqual({ es: [171, 197] });
    expect(baseDefences("Iron Greaves")).toEqual({ ar: [6, 9] });
    expect(Object.keys(baseDefences("Two-Toned Boots") ?? {}).sort()).toEqual(["es", "ev"]);
  });

  it("has none for bases without defences, or names it doesn't know", () => {
    setGame("poe1");
    expect(baseDefences("Sapphire Ring")).toBeUndefined();
    expect(baseDefences("Not A Base")).toBeUndefined();
    expect(baseDefences(undefined)).toBeUndefined();
  });

  it("drops Path of Building's suffix and finds the base inside a magic name", () => {
    setGame("poe1");
    expect(itemBaseDefences({ name: "Dusk Tread", baseType: "Two-Toned Boots (Armour/Evasion)", rarity: "RARE" })).toEqual(baseDefences("Two-Toned Boots"));
    expect(itemBaseDefences({ name: "Sturdy Vaal Regalia of the Whelpling", rarity: "MAGIC" })).toEqual({ es: [171, 197] });
    expect(itemBaseDefences({ name: "Leather Cap", rarity: "NORMAL" })).toEqual(baseDefences("Leather Cap"));
  });

  it("gives PoE2 bases their one value, and the editor's base list carries it", () => {
    setGame("poe2");
    expect(baseDefences("Silk Robe")).toEqual({ es: [64, 64] });
    expect(slotCatalog("Body Armour").bases.find((b) => b.name === "Silk Robe")?.def).toEqual({ es: [64, 64] });
  });
});
