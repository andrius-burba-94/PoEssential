import { describe, expect, it } from "vitest";
import { checkAgainstTargets, identifyAffix, tierLadder } from "../src/index.js";
import { gameData } from "../src/stats/data.js";
import { normalizeItem } from "../src/stats/normalize.js";
import { parseItemText } from "../src/item.js";

// PoE1 (the default game): the same tier rule on PoE1's mod data.
const ring = (life: number) =>
  ["Item Class: Rings", "Rarity: Rare", "Test Loop", "Ruby Ring", "--------", "Item Level: 84", "--------", "+25% to Fire Resistance (implicit)", "--------", `+${life} to maximum Life`].join("\n");
const target = {
  "Ring 1": { slot: "Ring 1", source: "custom" as const, niceAtLeast: 0, stats: [{ key: "stat_3299347043", label: "+# to maximum Life", min: 78, guideValue: 78, priority: "must" as const }] },
};

describe("tier allowance (PoE1)", () => {
  it("knows the life tiers a ring can roll, best first", () => {
    const ladder = tierLadder("stat_3299347043", normalizeItem(parseItemText(ring(70))).ctx)!;
    expect(ladder.length).toBeGreaterThan(5);
    expect(ladder[0]!.min).toBeGreaterThan(ladder[1]!.min);
  });
  it("says what a line's own tier can roll, in the line's numbers", () => {
    const n = normalizeItem(parseItemText(ring(70)));
    const life = n.mods.find((m) => m.source.section === "explicit")!;
    const { tier, range } = identifyAffix(life, n.mods, n.ctx);
    const own = tierLadder("stat_3299347043", n.ctx)![tier! - 1]!;
    expect(range).toEqual(own);
    expect(range!.min).toBeLessThanOrEqual(70);
    expect(range!.max).toBeGreaterThanOrEqual(70);
  });
  it("counts one or two tiers below the guide's roll only when allowed", () => {
    const one = checkAgainstTargets(ring(66), target, undefined, { tierSlack: 1 }).best!.rows[0]!;
    const none = checkAgainstTargets(ring(66), target, undefined, { tierSlack: 0 }).best!.rows[0]!;
    const far = checkAgainstTargets(ring(30), target, undefined, { tierSlack: 2 }).best!.rows[0]!;
    expect(none.status).toBe("partial");
    expect(one.status).toBe("match");
    expect(one.near?.tiers).toBe(1);
    expect(far.status).toBe("partial");
  });
});

/** The tier read for one explicit line of a rare item that doesn't state it. */
const tierOf = (itemClass: string, base: string, line: string) => {
  const { mods, ctx } = normalizeItem(parseItemText([`Item Class: ${itemClass}`, "Rarity: Rare", "Test Loop", base, "--------", "Item Level: 84", "--------", line].join("\n")));
  const info = identifyAffix(mods[0]!, mods, ctx);
  return info.tier && `${info.affix} ${info.tier}/${info.tierCount}`;
};

describe("tiers the item text doesn't state (PoE1)", () => {
  it("leaves out the mods of the removed Royale mode", () => {
    expect(gameData().mods.filter((m) => /Royale/.test(m.id))).toEqual([]);
    expect([16, 13, 10, 7].map((n) => tierOf("Gloves", "Slink Gloves", `${n}% increased Attack Speed`))).toEqual(["suffix 1/4", "suffix 2/4", "suffix 3/4", "suffix 4/4"]);
    expect(tierOf("Quivers", "Broadhead Arrow Quiver", "14% increased Attack Speed")).toBe("suffix 1/4");
    expect(tierOf("Amulets", "Onyx Amulet", "10% increased Cast Speed")).toBe("suffix 3/4");
    expect(tierOf("Boots", "Slink Boots", "25% increased Movement Speed")).toBe("prefix 3/6");
  });
  it("reads an abyss jewel's life from the jewel's own four tiers", () => {
    expect([38, 33, 28, 23].map((n) => tierOf("Abyss Jewels", "Searching Eye Jewel", `+${n} to maximum Life`))).toEqual(["prefix 1/4", "prefix 2/4", "prefix 3/4", "prefix 4/4"]);
    const jewel = normalizeItem(parseItemText("Item Class: Abyss Jewels\nRarity: Rare\nTest Eye\nSearching Eye Jewel\n--------\n+38 to maximum Life")).ctx;
    expect(tierLadder("stat_3299347043", jewel)!.map((t) => t.min)).toEqual([36, 31, 26, 21]);
  });
  it("picks the stat the item can roll when two read the same", () => {
    expect(tierOf("Gloves", "Slink Gloves", "+361 to Accuracy Rating")).toBe("suffix 2/6");
    expect(tierOf("Abyss Jewels", "Searching Eye Jewel", "+36 to Armour")).toBe("prefix 4/4");
    expect(tierOf("Claws", "Imperial Claw", "27% increased Attack Speed")).toBe("suffix 1/8");
  });
  it("doesn't count jewel mods as tiers of other items", () => {
    expect(tierOf("Rings", "Ruby Ring", "+30 to maximum Energy Shield")).toMatch(/^prefix \d+\/11$/);
    expect(tierOf("Rings", "Ruby Ring", "5% increased maximum Life")).toBeUndefined();
  });
});
