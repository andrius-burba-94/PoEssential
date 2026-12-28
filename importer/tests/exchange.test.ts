import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { exchangeIds, gameData, isExchangeId, itemArtPath, setGame } from "../src/index.js";

afterEach(() => setGame("poe1"));

describe("Currency Exchange ids (data/generated*/exchange-ids.json)", () => {
  it.each(["poe1", "poe2"] as const)("%s: knows the orbs prices are shown in, with a picture, and no gear", (game) => {
    setGame(game);
    expect(exchangeIds("Exalted Orb")).toEqual(["Metadata/Items/Currency/CurrencyAddModToRare"]);
    expect(exchangeIds("Chaos Orb")).toEqual(["Metadata/Items/Currency/CurrencyRerollRare"]);
    expect(exchangeIds("Divine Orb")).toEqual(["Metadata/Items/Currency/CurrencyModValues"]);
    for (const n of ["Exalted Orb", "Chaos Orb", "Divine Orb"]) expect(itemArtPath({ name: n })).toMatch(/^Currency\//);
    expect(Object.keys(gameData().bases).filter((n) => exchangeIds(n).length)).toEqual([]);
    expect(exchangeIds("constructor")).toEqual([]);
  });

  it("PoE2: uncut gems by level, lineage supports, and names with several ids", () => {
    setGame("poe2");
    expect(exchangeIds("Uncut Skill Gem (Level 13)")).toEqual(["Metadata/Items/Gems/SkillGemUncut13"]);
    expect(exchangeIds("Doedre's Undoing")).toHaveLength(1);
    expect(exchangeIds("Invocation")).toEqual([]);
    expect(exchangeIds("Faded Crisis Fragment").length).toBeGreaterThan(1);
    expect(isExchangeId(exchangeIds("Legacy of Mjölner")[0]!)).toBe(true);
    expect(isExchangeId("Legacy of Mjölner")).toBe(false);
  });

  it.each(["poe1", "poe2"] as const)("%s: every id looks like one of the feed's, and no name is empty", (game) => {
    const folder = game === "poe1" ? "generated" : "generated-poe2";
    const { ids } = JSON.parse(readFileSync(new URL(`../data/${folder}/exchange-ids.json`, import.meta.url), "utf8")) as { ids: Record<string, string[]> };
    expect(Object.keys(ids).length).toBeGreaterThan(500);
    const odd = Object.entries(ids).filter(([name, list]) => !name.trim() || !list.length || new Set(list).size !== list.length || !list.every((id) => /^Metadata\/Items\/[\p{L}\p{N}_/-]{1,150}$/u.test(id)));
    expect(odd).toEqual([]);
  });

  it("names are matched whole, and each game has its own list", () => {
    setGame("poe1");
    expect(exchangeIds("chaos orb")).toEqual([]);
    expect(exchangeIds("Chaos Orb ")).toEqual([]);
    expect(exchangeIds("")).toEqual([]);
    expect(exchangeIds("__proto__")).toEqual([]);
    expect(exchangeIds("Uncut Skill Gem (Level 13)")).toEqual([]);
    setGame("poe2");
    expect(exchangeIds("Uncut Skill Gem (Level 13)")).toHaveLength(1);
  });
});
