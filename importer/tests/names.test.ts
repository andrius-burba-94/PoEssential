import { describe, expect, it } from "vitest";
import { parseItemText } from "../src/item.js";
import { slotCatalog } from "../src/check/catalog.js";
import { targetFromGuideItem } from "../src/check/targets.js";
import { baseRolls } from "../src/stats/baseRoll.js";
import { statName } from "../src/stats/names.js";
import { normalizeItem } from "../src/stats/normalize.js";

describe("stat names", () => {
  it("drops the leading number placeholder and keeps the unit", () => {
    expect(statName("+#% to Chaos Resistance")).toEqual({ name: "Chaos Resistance", unit: "%" });
    expect(statName("+# to maximum Life")).toEqual({ name: "Maximum Life", unit: "" });
    expect(statName("#% increased Evasion Rating (Local)")).toEqual({ name: "Increased Evasion Rating", unit: "%" });
    expect(statName("Adds # to # Physical Damage")).toEqual({ name: "Added Physical Damage", unit: "" });
    expect(statName("Regenerate # Life per second")).toEqual({ name: "Regenerate # Life per second", unit: "" });
  });
});

const POB_HELMET = `Rarity: RARE
Doom Visor
Lion Pelt
EvasionBasePercentile: 0.941
Item Level: 84
Quality: 20
Sockets: G-G-G-B
LevelReq: 70
Implicits: 0
+85 to maximum Life
+40% to Cold Resistance`;

describe("PoB base percentile", () => {
  it("is an item property, not a stat to match", () => {
    const item = parseItemText(POB_HELMET);
    expect(item.basePercentile).toEqual({ evasion: 0.941 });
    expect(item.mods.map((m) => m.text)).not.toContain("EvasionBasePercentile: 0.941");
    const t = targetFromGuideItem("Helmet", item);
    expect(t.stats.map((s) => s.name)).toEqual(["Maximum Life", "Total Elemental Resistance"]);
    expect(t.guideItem?.baseRolls?.[0]).toMatchObject({ label: "Evasion", pct: 0.941 });
  });
});

describe("base roll from an in-game copy", () => {
  it("works back from the shown evasion", () => {
    // Lion Pelt evasion 380-437. 20% quality, no local mods: base 420 -> 420 * 1.2 = 504.
    const text = `Item Class: Helmets
Rarity: Rare
Doom Visor
Lion Pelt
--------
Quality: +20% (augmented)
Evasion Rating: 504 (augmented)
--------
Requirements:
Level: 70
Dex: 150
--------
Sockets: G-G
--------
Item Level: 84
--------
+85 to maximum Life`;
    const rolls = baseRolls(normalizeItem(parseItemText(text)));
    expect(rolls).toHaveLength(1);
    expect(rolls[0]!.label).toBe("Evasion");
    expect(Math.round(rolls[0]!.pct * 100)).toBe(71); // (420 - 380) / 57
  });
});

describe("slot catalogue", () => {
  it("lists bases and rollable stats for a slot", () => {
    const c = slotCatalog("Helmet");
    expect(c.bases.some((b) => b.name === "Lion Pelt")).toBe(true);
    const life = c.stats.find((s) => s.label === "+# to maximum Life");
    expect(life?.name).toBe("Maximum Life");
    expect(life?.affix).toBe("prefix");
    expect(c.stats[0]!.pseudo).toBe(true);
    // Movement speed rolls on boots, not helmets.
    expect(c.stats.some((s) => s.label === "#% increased Movement Speed" && !s.craftedOnly && !s.influenceOnly)).toBe(false);
    expect(slotCatalog("Boots").stats.some((s) => s.label === "#% increased Movement Speed")).toBe(true);
    // Normal rolls aren't flagged as influence-only because an influenced version also exists.
    const phys = slotCatalog("Weapon 1").stats.find((s) => s.label === "#% increased Physical Damage");
    expect(phys?.influenceOnly).toBeUndefined();
    expect(phys?.tiers).toBeGreaterThan(5);
  });
});

describe("catalog best roll", () => {
  it("is the value the game shows, not the raw mod value", async () => {
    const { setGame } = await import("../src/index.js");
    setGame("poe2");
    try {
      // PoE2 weapon leech is stored as 990 (per ten thousand) and shown as 9.9%.
      const leech = slotCatalog("Weapon 1").stats.find((s) => s.label.startsWith("Leeches #% of Physical Damage as Life"));
      expect(leech?.best).toBeGreaterThan(1);
      expect(leech!.best!).toBeLessThan(20);
    } finally {
      setGame("poe1");
    }
  });
});
