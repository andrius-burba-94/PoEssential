import { describe, expect, it } from "vitest";
import { itemArtPath, resolveBuildSite, resolveRanges, statName } from "../src/index.js";

/**
 * The four text matchers CodeQL flagged (polynomial regular expressions): same results as
 * before, and linear on the inputs that made the old patterns backtrack.
 */
const fast = (fn: () => unknown) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};
const LONG = 50_000;

describe("stat names", () => {
  it("reads templates as before", () => {
    expect(statName("+#% to Cold Resistance")).toEqual({ name: "Cold Resistance", unit: "%" });
    expect(statName("+# to maximum Life")).toEqual({ name: "Maximum Life", unit: "" });
    expect(statName("#% increased Attack Speed")).toEqual({ name: "Increased Attack Speed", unit: "%" });
    expect(statName("+#% to total to all Elemental Resistances")).toEqual({ name: "Total all Elemental Resistances", unit: "%" });
    expect(statName("Adds # to # Physical Damage")).toEqual({ name: "Added Physical Damage", unit: "" });
    expect(statName("+# to")).toEqual({ name: "To", unit: "" });
  });
  it("stays fast on long runs of spaces", () => {
    expect(fast(() => statName(`+#${" ".repeat(LONG)}x`))).toBeLessThan(250);
    expect(fast(() => statName(`+#${" to".repeat(LONG / 3)}`))).toBeLessThan(250);
  });
});

describe("roll ranges", () => {
  it("resolves ranges as before", () => {
    expect(resolveRanges("+72(70-79) to maximum Life")).toEqual({ text: "+72 to maximum Life", ranges: [{ min: 70, max: 79 }] });
    expect(resolveRanges("+(40-50)% to Cold Resistance").text).toBe("+45% to Cold Resistance");
    expect(resolveRanges("1.5(1.2-1.8)% of Damage").text).toBe("1.5% of Damage");
  });
  it("stays fast on long digit runs", () => {
    expect(fast(() => resolveRanges(`${"1".repeat(LONG)}x`))).toBeLessThan(250);
    expect(fast(() => resolveRanges(`${"1.".repeat(LONG / 2)}(`))).toBeLessThan(250);
  });
});

describe("guide links", () => {
  it("ignores query strings and fragments as before", () => {
    const a = resolveBuildSite("https://pobb.in/abc123?x=1#frag");
    const b = resolveBuildSite("https://pobb.in/abc123");
    expect(a?.id).toBe(b?.id);
    expect(a?.id).toBeTruthy();
  });
  it("stays fast on many ? or # characters", () => {
    expect(fast(() => resolveBuildSite(`https://pobb.in/${"?".repeat(LONG)}`))).toBeLessThan(250);
    expect(fast(() => resolveBuildSite(`https://pobb.in/${"#?".repeat(LONG / 2)}`))).toBeLessThan(250);
  });
});

describe("item picture base names", () => {
  it("drops PoB's suffix as before", () => {
    const plain = itemArtPath({ name: "Two-Toned Boots", rarity: "NORMAL" });
    expect(itemArtPath({ name: "x", baseType: "Two-Toned Boots (Armour/Evasion)", rarity: "RARE" })).toBe(plain);
    expect(itemArtPath({ name: "x", baseType: "Two-Toned Boots (A) (B)", rarity: "RARE" })).toBeUndefined();
  });
  it("stays fast on many brackets", () => {
    expect(fast(() => itemArtPath({ name: "x", baseType: `${" (".repeat(LONG)})`, rarity: "RARE" }))).toBeLessThan(250);
  });
});
