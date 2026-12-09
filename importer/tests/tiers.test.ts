import { describe, expect, it } from "vitest";
import { checkAgainstTargets, tierLadder } from "../src/index.js";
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
