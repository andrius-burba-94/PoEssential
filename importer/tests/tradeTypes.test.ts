import { afterAll, describe, expect, it } from "vitest";
import { setGame, tradeStatIds, tradeStatTypes } from "../src/index.js";

describe("trade stat types (data/generated*/trade-types.json)", () => {
  afterAll(() => setGame("poe1"));

  it("PoE1: a stat lists every kind of line the trade site has it as", () => {
    setGame("poe1");
    // +# to maximum Life: explicit, implicit, fractured, bench craft.
    expect(tradeStatTypes("stat_3299347043")).toEqual(["explicit", "implicit", "fractured", "crafted"]);
  });

  it("unknown and built-in names fall back to explicit", () => {
    setGame("poe1");
    expect(tradeStatTypes("stat_0")).toEqual(["explicit"]);
    expect(tradeStatTypes("constructor")).toEqual(["explicit"]);
    expect(tradeStatTypes("__proto__")).toEqual(["explicit"]);
  });

  it("PoE2: the site's own list, so a stat it doesn't have can't be searched", () => {
    setGame("poe2");
    expect(tradeStatTypes("stat_3299347043")).toEqual(expect.arrayContaining(["explicit", "implicit", "fractured", "rune", "desecrated"]));
    expect(tradeStatTypes("stat_0")).toEqual([]);
    expect(tradeStatIds("constructor")).toEqual([]);
  });

  it("PoE2: a stat with another key on armour or weapons is searched under both", () => {
    setGame("poe2");
    expect(tradeStatIds("stat_2144192055", ["explicit"])).toEqual(["explicit.stat_2144192055", "explicit.stat_53045048"]);
    // Wands, staves and foci: the same line, three stats.
    expect(tradeStatIds("stat_586295982", ["explicit"])).toHaveLength(3);
    // As few as will do, unless asked for more.
    expect(tradeStatIds("stat_3299347043")).toEqual(["explicit.stat_3299347043", "implicit.stat_3299347043"]);
    expect(tradeStatIds("stat_3299347043", ["rune"])).toEqual(["rune.stat_3299347043"]);
    // A rune's line only when asked for.
    expect(tradeStatIds("stat_3299347043").some((id) => id.startsWith("rune."))).toBe(false);
  });
});
