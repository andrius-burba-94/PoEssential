import { afterAll, describe, expect, it } from "vitest";
import { setGame, tradeStatTypes } from "../src/index.js";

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

  it("PoE2: explicit, plus implicit where base or corruption implicits use the stat", () => {
    setGame("poe2");
    expect(tradeStatTypes("stat_3299347043")).toEqual(["explicit", "implicit"]);
  });
});
