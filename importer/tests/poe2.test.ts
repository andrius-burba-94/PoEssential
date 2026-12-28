import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkAgainstTargets,
  classFromLine,
  classesForSlot,
  currentGame,
  editorSlots,
  equippedItems,
  gameData,
  getLoadout,
  identifyAffix,
  itemContext,
  normalizeItem,
  parseBuildXml,
  parseItemText,
  resolveBuildSite,
  setGame,
  slotCatalog,
  slotsForItemClass,
  statAffix,
  textAffix,
} from "../src/index.js";

const ROOT = join(import.meta.dirname, "..");
const item = (name: string) => readFileSync(join(ROOT, "examples", "items-poe2", `${name}.txt`), "utf8");
const build = () => readFileSync(join(ROOT, "tests", "fixtures", "pob-testbuilds-poe2", "Spark-Test.xml"), "utf8");

describe("Path of Exile 2", () => {
  beforeAll(() => setGame("poe2"));
  afterAll(() => setGame("poe1"));

  it("loads PoE2's own game data", () => {
    expect(currentGame()).toBe("poe2");
    const d = gameData();
    expect(d.bases["Soldier Cuirass"]?.c).toBe("Body Armour");
    expect(d.bases["Gemini Crossbow"]?.c).toBe("Crossbow");
    // PoE1-only bases aren't there.
    expect(d.bases["Astral Plate"]).toBeUndefined();
    // No crafting bench in PoE2.
    expect(d.mods.some((m) => m.bc?.length)).toBe(false);
  });

  it("knows a stat's affix without a rolled line, for ordering what a guide asks for", () => {
    const on = (base: string) => itemContext(parseItemText(`Rarity: RARE\nX\n${base}\nImplicits: 0`));
    expect(statAffix(["base_maximum_life"], on("Amethyst Ring"))).toBe("prefix");
    expect(statAffix(["base_fire_damage_resistance_%", "base_cold_damage_resistance_%"], on("Amethyst Ring"))).toBe("suffix");
    // Accuracy reads the same on a weapon (local) and on gloves (global).
    expect(textAffix("+227 to Accuracy Rating", on("Opulent Gloves"))).toBe("prefix");
    expect(textAffix("+# to Accuracy Rating (Local)", on("Phantom Kris"))).toBe("prefix");
    expect(textAffix("No such stat at all", on("Amethyst Ring"))).toBeUndefined();
    // A stat the item lacks is placed too.
    const ring = parseItemText("Rarity: RARE\nX\nAmethyst Ring\nImplicits: 0\n+22% to Fire Resistance");
    const target = { slot: "Ring 1", source: "guide" as const, niceAtLeast: 0, stats: [{ key: "pseudo.total_elemental_resistance", label: "+#% total Elemental Resistance", min: 40, priority: "must" as const }, { key: "stat_3299347043", label: "+# to maximum Life", min: 50, priority: "must" as const }] };
    expect(checkAgainstTargets(ring, { "Ring 1": target }).best!.rows.map((r) => [r.status, r.affix])).toEqual([["partial", "suffix"], ["missing", "prefix"]]);
  });

  it("reads the tier when two stats read the same, and leaves a jewel's unknown mods alone", () => {
    const read = (base: string, line: string) => {
      const { mods, ctx } = normalizeItem(parseItemText(`Rarity: RARE\nX\n${base}\nImplicits: 0\n${line}`));
      return identifyAffix(mods[0]!, mods, ctx);
    };
    expect(read("Opulent Gloves", "16% increased Attack Speed")).toMatchObject({ affix: "suffix", tier: 1, tierCount: 4 });
    // Ordinary jewel mods aren't in the data: a prefix, no tier.
    expect(read("Ruby", "15% increased Armour")).toEqual({ affix: "prefix" });
  });

  it("parses an advanced copy with rune sockets, runes and desecrated mods", () => {
    const p = parseItemText(item("body-armour-ctrl-alt-c"));
    expect(p.itemClass).toBe("Body Armours");
    expect(p.baseType).toBe("Soldier Cuirass");
    expect(p.requirements).toEqual({ level: 65, str: 121 });
    expect(p.sockets).toBe("S S S");
    expect(p.quality).toBe(20);
    const rune = p.mods.find((m) => m.section === "rune");
    expect(rune?.text).toBe("54% increased Armour, Evasion and Energy Shield");
    const desecrated = p.mods.find((m) => m.desecrated);
    expect(desecrated).toMatchObject({ text: "+256(226-256) to Armour", affix: "prefix", tier: 2 });
    // The note after the mods isn't a mod.
    expect(p.mods.some((m) => /b\/o/.test(m.text))).toBe(false);
  });

  it("matches PoE2 stats, and runes don't count as affixes", () => {
    const n = normalizeItem(parseItemText(item("body-armour-ctrl-alt-c")));
    expect(n.ctx.itemClass).toBe("Body Armour");
    expect(n.mods.every((m) => !m.key.startsWith("text:"))).toBe(true);
    const r = checkAgainstTargets(item("body-armour-ctrl-alt-c"), {
      "Body Armour": { slot: "Body Armour", source: "custom", stats: [], niceAtLeast: 0 },
    });
    expect(r.best?.affixes).toMatchObject({ prefixes: 3, suffixes: 3, openPrefixes: 0, openSuffixes: 0 });
  });

  it("reads weapons: implicits, enchants, granted skills, fractured and corrupted", () => {
    const p = parseItemText(item("crossbow-ctrl-alt-c"));
    expect(p.requirements).toEqual({ level: 78, str: 89, dex: 89 });
    expect(p.corrupted).toBe(true);
    expect(p.fractured).toBe(true);
    expect(p.mods.find((m) => m.section === "implicit")?.text).toBe("Loads an additional bolt");
    expect(p.mods.find((m) => m.section === "enchant")?.text).toBe("45% increased Elemental Damage with Attacks");
    expect(p.mods.filter((m) => m.section === "rune")).toHaveLength(2);
    expect(p.mods.some((m) => /Grants Skill/.test(m.text))).toBe(false);
    expect(p.mods.find((m) => m.text.startsWith("Adds 10(1-16)"))?.fractured).toBe(true);
    const n = normalizeItem(p);
    expect(n.ctx.itemClass).toBe("Crossbow");
    expect(slotsForItemClass(n.ctx.itemClass, ["Weapon 1", "Weapon 2"])).toEqual(["Weapon 1"]);
  });

  it("strips PoE2's Unscalable Value tag and reads Unmodifiable", () => {
    const p = parseItemText(
      [
        "Item Class: Gloves", "Rarity: Unique", "Test Grip", "Fists of Stone", "--------", "Item Level: 53", "--------",
        "{ Unique Modifier }", "Cannot Leech Mana — Unscalable Value", "--------", "Unmodifiable",
      ].join("\n"),
    );
    expect(p.mods.map((m) => m.text)).toEqual(["Cannot Leech Mana"]);
    expect(p.corrupted).toBe(true);
  });

  it("knows 1.0's split shields, and maps a shield class newer than the data to one", () => {
    const shield = (cls: string) => parseItemText(`Item Class: ${cls}\nRarity: Rare\nDoom Ward\nSome New Shield Base\n--------\nItem Level: 80\n--------\n+80 to maximum Life`);
    for (const [cls, id] of [["Tower Shields", "TowerShield"], ["Crest Shields", "CrestShield"], ["Targes", "Targe"], ["Shields", "TowerShield"]]) {
      const ctx = itemContext(shield(cls!));
      expect(ctx.itemClass, cls).toBe(id);
      expect(slotsForItemClass(ctx.itemClass, ["Weapon 1", "Weapon 2", "Weapon 2 Swap"]), cls).toEqual(["Weapon 2", "Weapon 2 Swap"]);
    }
    expect(classFromLine("Bucklers")).toBe("Buckler");
    expect(classFromLine("Something Else Entirely")).toBeUndefined();
  });

  it("reads the one-line requirements with an unmet attribute", () => {
    const p = parseItemText("Item Class: Wands\nRarity: Magic\nVolatile Wand\n--------\nRequires: 78 (unmet) Intelligence\n--------\nItem Level: 80\n--------\n+1 to Level of all Spell Skills");
    expect(p.requirements).toEqual({ int: 78 });
  });

  it("imports PoB (PoE2) builds and refuses PoE1 ones", () => {
    const b = parseBuildXml(build());
    const loadout = getLoadout(b);
    expect(equippedItems(b, loadout).map((e) => e.slot)).toEqual(["Body Armour", "Ring 1"]);
    expect(() => parseBuildXml('<?xml version="1.0"?><PathOfBuilding><Build level="1"/></PathOfBuilding>')).toThrowError(/Path of Exile 1 build/);
  });

  it("checks items against PoE2 targets", () => {
    const r = checkAgainstTargets(item("ring-ctrl-c"), {
      "Ring 1": {
        slot: "Ring 1",
        source: "custom",
        niceAtLeast: 0,
        baseTypes: ["Ruby Ring"],
        stats: [
          { key: "pseudo.total_life", label: "+# total maximum Life", min: 50, priority: "must" },
          { key: "pseudo.total_elemental_resistance", label: "+#% total Elemental Resistance", min: 60, priority: "must" },
        ],
      },
    });
    expect(r.best?.slot).toBe("Ring 1");
    expect(r.best?.base).toBe("match");
    expect(r.best?.rows.map((row) => row.status)).toEqual(["match", "match"]);
  });

  it("uses PoE2's build sites", () => {
    expect(resolveBuildSite("https://poe.ninja/poe2/pob/abc123")?.rawUrl).toBe("https://poe.ninja/poe2/pob/raw/abc123");
    expect(resolveBuildSite("https://maxroll.gg/poe2/pob/xyz9")?.rawUrl).toBe("https://maxroll.gg/poe2/api/pob/xyz9");
    expect(resolveBuildSite("https://poe2db.tw/pob/q1w2")?.rawUrl).toBe("https://poe2db.tw/pob/q1w2/raw");
    expect(resolveBuildSite("https://pobb.in/AbC-12")?.rawUrl).toBe("https://pobb.in/pob/AbC-12");
    // PoE1 paths aren't PoE2 builds.
    expect(resolveBuildSite("https://maxroll.gg/poe/pob/xyz9")).toBeNull();
  });

  it("has PoE2's slots: two flasks and three charms", () => {
    expect(editorSlots()).toContain("Charm 3");
    expect(editorSlots()).not.toContain("Flask 3");
    expect(classesForSlot("Flask 1")).toEqual(["LifeFlask", "ManaFlask"]);
    expect(classesForSlot("Charm 1")).toEqual(["UtilityFlask"]);
    expect(slotsForItemClass("UtilityFlask", ["Flask 1", "Flask 2", "Charm 1", "Charm 2"])).toEqual(["Charm 1", "Charm 2"]);
    const offHand = slotCatalog("Weapon 2").classes;
    expect(offHand).toEqual(expect.arrayContaining(["TowerShield", "Targe", "CrestShield", "Buckler", "Focus", "Quiver"]));
    // 1.0's traps are two-handed weapons.
    expect(slotsForItemClass("TrapTool", ["Weapon 1", "Weapon 2"])).toEqual(["Weapon 1"]);
    // No bench crafts to offer.
    expect(slotCatalog("Body Armour").stats.some((s) => s.craftedOnly)).toBe(false);
  });
});

describe("tier allowance (PoE2)", () => {
  beforeAll(() => setGame("poe2"));
  afterAll(() => setGame("poe1"));
  const ring = [
    "Item Class: Rings", "Rarity: Rare", "Test Loop", "Prismatic Ring", "--------", "Item Level: 73", "--------",
    "+7% to all Elemental Resistances (implicit)", "--------",
    "+92 to maximum Life", "+31% to Cold Resistance", "+27% to Lightning Resistance",
  ].join("\n");
  const target = {
    "Ring 1": {
      slot: "Ring 1", source: "custom" as const, niceAtLeast: 0,
      stats: [
        { key: "stat_3299347043", label: "+# to maximum Life", min: 120, guideValue: 120, priority: "must" as const },
        { key: "pseudo.total_elemental_resistance", label: "+#% total Elemental Resistance", min: 100, guideValue: 100, priority: "must" as const },
      ],
    },
  };
  it("exact by default: a lower roll is a low roll", () => {
    const r = checkAgainstTargets(ring, target).best!;
    expect(r.rows.map((x) => x.status)).toEqual(["partial", "partial"]);
  });
  it("a tier or two below the guide's roll counts as a match, and says so", () => {
    const r = checkAgainstTargets(ring, target, undefined, { tierSlack: 2 }).best!;
    expect(r.rows.map((x) => x.status)).toEqual(["match", "match"]);
    expect(r.rows[0]!.near).toMatchObject({ tiers: 2, guideTier: 1 });
    // Totals: about 12% per tier (100 -> 76 with two tiers); 85 counts.
    expect(r.rows[1]!.near?.min).toBeCloseTo(76);
    expect(r.verdict.level).toBe("strong");
    expect(r.verdict.detail).toMatch(/All match \(2 within 2 tiers of the guide\)/);
  });
  it("too far below still doesn't count", () => {
    const low = ring.replace("+92 to maximum Life", "+12 to maximum Life");
    const r = checkAgainstTargets(low, target, undefined, { tierSlack: 2 }).best!;
    expect(r.rows[0]!.status).toBe("partial");
  });
});
