import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkAgainstLoadout,
  checkAgainstTargets,
  checkItem,
  getLoadout,
  makeLoadout,
  normalizeItem,
  parseBuildXml,
  parseItemText,
  pseudoValue,
  resolveRanges,
  setsForLevel,
  targetFromGuideItem,
  targetSetFromLoadout,
  effectiveTargets,
  identifyAffix,
  summarizeAffixes,
} from "../src/index.js";
import { GOLDRIM, LEGION_SWORD, RARE_RING, makeBuildXml } from "./helpers/makeBuild.js";

const example = (f: string) => readFileSync(join(import.meta.dirname, "..", "examples", "items", f), "utf8");

describe("normalizing mods", () => {
  it("resolves PoB ranges and advanced-copy ranges", () => {
    expect(resolveRanges("+(30-40)% to all Elemental Resistances", 0.6)).toEqual({
      text: "+36% to all Elemental Resistances",
      ranges: [{ min: 30, max: 40 }],
    });
    expect(resolveRanges("Adds (16-22) to (40-45) Physical Damage").text).toBe("Adds 19 to 43 Physical Damage");
    expect(resolveRanges("+72(70-79) to maximum Life")).toEqual({ text: "+72 to maximum Life", ranges: [{ min: 70, max: 79 }] });
  });

  it("tells local stats from global ones by item class", () => {
    const helm = normalizeItem(parseItemText("Rarity: RARE\nA\nLion Pelt\nImplicits: 0\n+120 to Evasion Rating"));
    const belt = normalizeItem(parseItemText("Rarity: RARE\nB\nStygian Vise\nImplicits: 0\n+120 to Evasion Rating"));
    expect(helm.mods[0]!.local).toBe(true);
    expect(belt.mods[0]!.local).toBe(false);
    expect(helm.mods[0]!.key).not.toBe(belt.mods[0]!.key);
  });

  it("finds the base of magic items and the class of in-game copies", () => {
    const flask = normalizeItem(parseItemText("Rarity: MAGIC\nSeething Divine Life Flask of Staunching\nImplicits: 0\nInstant Recovery when on Low Life"));
    expect(flask.ctx).toMatchObject({ baseType: "Divine Life Flask", itemClass: "LifeFlask", category: "Flask" });
    const ring = normalizeItem(parseItemText(example("ring-ctrl-alt-c.txt")));
    expect(ring.ctx).toMatchObject({ baseType: "Two-Stone Ring", itemClass: "Ring" });
  });

  it("reads 'reduced' lines as negative values", () => {
    const n = normalizeItem(parseItemText("Rarity: RARE\nA\nLegion Sword\nImplicits: 0\n10% reduced Attack Speed"));
    expect(n.mods[0]!.value).toBe(-10);
  });

  it("keeps unknown lines comparable by their text", () => {
    const n = normalizeItem(parseItemText("Rarity: RARE\nA\nLeather Cap\nImplicits: 0\nThis line is not a real stat 5"));
    expect(n.mods[0]!.key).toMatch(/^text:/);
  });
});

describe("pseudo totals", () => {
  it("sums life (with Strength) and resistances across lines", () => {
    const n = normalizeItem(
      parseItemText(
        "Rarity: RARE\nDire Cord\nStygian Vise\nImplicits: 0\n+85 to maximum Life\n+40 to Strength\n+12% to all Elemental Resistances\n+32% to Fire and Cold Resistances\n+25% to Chaos Resistance",
      ),
    );
    expect(pseudoValue("pseudo.total_life", n.mods)).toBe(105);
    expect(pseudoValue("pseudo.total_elemental_resistance", n.mods)).toBe(100);
    expect(pseudoValue("pseudo.total_fire_resistance", n.mods)).toBe(44);
    expect(pseudoValue("pseudo.total_resistance", n.mods)).toBe(125);
    expect(pseudoValue("pseudo.total_strength", n.mods)).toBe(40);
    expect(pseudoValue("pseudo.total_mana", n.mods)).toBeUndefined();
  });
});

describe("affixes and tiers", () => {
  it("identifies prefixes, suffixes, tiers and crafted mods", () => {
    const n = normalizeItem(parseItemText(RARE_RING));
    const infos = n.mods.map((mod) => ({ mod, info: identifyAffix(mod, n.mods, n.ctx) }));
    const life = infos.find((x) => x.mod.text.includes("maximum Life"))!.info;
    expect(life).toMatchObject({ affix: "prefix", tier: 3 });
    expect(infos.find((x) => x.mod.text.includes("Intelligence"))!.info).toMatchObject({ affix: "suffix", crafted: true });
    expect(summarizeAffixes(infos, "RARE", n.ctx.category)).toMatchObject({ prefixes: 1, suffixes: 3, openPrefixes: 2, openSuffixes: 0, unknown: 0 });
  });

  it("uses the tiers from a Ctrl+Alt+C copy as given", () => {
    const n = normalizeItem(parseItemText(example("ring-ctrl-alt-c.txt")));
    const dex = n.mods.find((m) => m.text.includes("Dexterity"))!;
    expect(identifyAffix(dex, n.mods, n.ctx)).toEqual({ affix: "suffix", tier: 6 });
  });
});

describe("guide targets", () => {
  it("turns a guide rare into requirements, folding resistances into a total", () => {
    const t = targetFromGuideItem("Ring 1", parseItemText(RARE_RING));
    expect(t.baseTypes).toEqual(["Two-Stone Ring"]);
    expect(t.stats.map((s) => [s.label, s.min, s.priority])).toEqual([
      ["+# to maximum Life", 72, "must"],
      ["+#% to Chaos Resistance", 24, "must"],
      ["+# to Intelligence", 21, "nice"],
      ["+#% total Elemental Resistance", 66, "must"], // 14 x 2 (implicit) + 38
    ]);
  });

  it("turns a guide unique into a name and roll ranges", () => {
    const t = targetFromGuideItem("Helmet", parseItemText(GOLDRIM));
    expect(t.unique).toBe("Goldrim");
    expect(t.stats.map((s) => s.range)).toEqual([
      { min: 30, max: 50 },
      { min: 30, max: 40 },
    ]);
  });
});

describe("checkItem", () => {
  const ringTarget = targetFromGuideItem("Ring 1", parseItemText(RARE_RING));

  it("rates the guide's own item as a strong match", () => {
    const r = checkItem(RARE_RING, ringTarget);
    expect(r.verdict.level).toBe("strong");
    expect(r.rows.every((x) => x.status === "match")).toBe(true);
    expect(r.extras).toEqual([]);
  });

  it("reports matches, low rolls, missing stats and craftable ones", () => {
    const r = checkItem(example("ring-ctrl-alt-c.txt"), ringTarget);
    const byLabel = Object.fromEntries(r.rows.map((x) => [x.requirement.label, x]));
    expect(byLabel["+# to maximum Life"]).toMatchObject({ status: "match", value: 81, tier: 3, affix: "prefix" });
    expect(byLabel["+#% to Chaos Resistance"]).toMatchObject({ status: "partial", value: 19 });
    expect(byLabel["+# to Intelligence"]).toMatchObject({ status: "missing", craftable: "suffix" });
    expect(byLabel["+#% total Elemental Resistance"]).toMatchObject({ status: "match", value: 70 });
    expect(r.extras.map((e) => e.text)).toEqual(["+22 to Dexterity"]);
    expect(r.base).toBe("match");
    expect(r.verdict.level).toBe("usable");
    expect(r.affixes).toMatchObject({ openPrefixes: 2, openSuffixes: 0 });
  });

  it("checks uniques by name and roll quality", () => {
    const target = targetFromGuideItem("Helmet", parseItemText(GOLDRIM));
    const r = checkItem(example("goldrim-ctrl-c.txt"), target);
    expect(r.uniqueMatch).toBe(true);
    expect(r.verdict.level).toBe("unique");
    expect(r.rows.map((x) => Math.round(x.rollQuality! * 100))).toEqual([85, 80]);
    expect(r.extras).toEqual([]); // flavour text isn't read as mods

    const other = checkItem(example("ring-ctrl-alt-c.txt"), target);
    expect(other.verdict.level).toBe("other-item");
  });

  it("flags a different base", () => {
    const r = checkItem("Rarity: RARE\nX\nAmethyst Ring\nImplicits: 0\n+72 to maximum Life", ringTarget);
    expect(r.base).toBe("different");
    expect(r.verdict.detail).toMatch(/Different base/);
  });
});

describe("checking against a loadout", () => {
  const build = parseBuildXml(
    makeBuildXml({
      items: {
        1: LEGION_SWORD,
        2: RARE_RING,
        3: RARE_RING.replace("Storm Loop", "Second Loop").replace("+72 to maximum Life", "+40 to maximum Life"),
        4: "Rarity: RARE\nBulwark\nPinnacle Tower Shield\nImplicits: 0\n+90 to maximum Life",
      },
      itemSets: [{ title: "End", slots: { "Weapon 1": 1, "Weapon 2": 4, "Ring 1": 2, "Ring 2": 3 } }],
    }),
  );
  const loadout = getLoadout(build)!;

  it("checks a ring against both ring slots, best first", () => {
    const res = checkAgainstLoadout(build, loadout, example("ring-ctrl-alt-c.txt"));
    expect(res.itemClass).toBe("Ring");
    expect(res.results.map((r) => r.slot).sort()).toEqual(["Ring 1", "Ring 2"]);
    expect(res.best!.score).toBeGreaterThanOrEqual(res.results[1]!.score);
  });

  it("doesn't compare a sword with the guide's shield", () => {
    const res = checkAgainstLoadout(build, loadout, example("sword-ctrl-c.txt"));
    expect(res.results.map((r) => r.slot)).toEqual(["Weapon 1"]);
  });

  it("finds no slot for an item class the guide doesn't use", () => {
    const res = checkAgainstTargets(example("goldrim-ctrl-c.txt"), effectiveTargets(targetSetFromLoadout(build, loadout)));
    expect(res.results).toEqual([]);
    expect(res.itemClass).toBe("Helmet");
  });
});

describe("picking sets for guides that don't link them", () => {
  const build = parseBuildXml(
    makeBuildXml({
      specs: ["Level 1-12", "Level 12-40", "Level 40-70", "Level 70+"],
      itemSets: ["Starting maps", "Endgame uniques"],
      skillSets: ["Lvl 1-30 Pyroclast", "Lvl 30+ Main"],
    }),
  );

  it("builds a loadout from sets picked one by one", () => {
    const l = makeLoadout(build, { treeSpecIndex: 3, itemSetId: 2, skillSetId: 2 });
    expect(l).toMatchObject({ kind: "custom", treeSpecIndex: 3, itemSetId: 2, skillSetId: 2, configSetId: 1, key: "custom:3:2:2:1" });
    expect(l.label).toBe("Level 40-70 + Endgame uniques");
  });

  it("picks sets by character level from their names", () => {
    expect(setsForLevel(build, 8)).toEqual({ treeSpecIndex: 1, itemSetId: undefined, skillSetId: 1, configSetId: undefined });
    expect(setsForLevel(build, 55)).toMatchObject({ treeSpecIndex: 3, skillSetId: 2 });
    expect(setsForLevel(build, 92)).toMatchObject({ treeSpecIndex: 4 });
  });
});
