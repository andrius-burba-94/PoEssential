import { describe, expect, it } from "vitest";
import { loadoutForLevel, parseBuildXml, parseLevelRange, splitLinkTitle } from "../src/index.js";
import { makeBuildXml } from "./helpers/makeBuild.js";

const summary = (xml: string) =>
  parseBuildXml(xml).loadouts.map((l) => ({
    label: l.label,
    kind: l.kind,
    tree: l.treeSpecIndex,
    items: l.itemSetId,
    skills: l.skillSetId,
    config: l.configSetId,
  }));

describe("splitLinkTitle", () => {
  it("reads single and comma-separated tags", () => {
    expect(splitLinkTitle("Endgame {3}")).toEqual({ name: "Endgame", ids: ["3"] });
    expect(splitLinkTitle("Mapping {2,3,4}")).toEqual({ name: "Mapping", ids: ["2", "3", "4"] });
    expect(splitLinkTitle("{7}")).toEqual({ name: "Default", ids: ["7"] });
    expect(splitLinkTitle("Endgame")).toBeNull();
    // Only letters, digits and commas are allowed inside braces (PoB: %{([%w,]+)%}).
    expect(splitLinkTitle("Endgame {3 a}")).toBeNull();
  });
});

describe("loadouts (PoB SyncLoadouts port)", () => {
  it("a build with only default sets has one Default loadout", () => {
    expect(summary(makeBuildXml())).toEqual([
      { label: "Default", kind: "title", tree: 1, items: 1, skills: 1, config: 1 },
    ]);
  });

  it("links untagged sets by identical title", () => {
    const xml = makeBuildXml({
      specs: ["Leveling", "Endgame"],
      itemSets: ["Endgame", "Leveling"],
      skillSets: ["Leveling", "Endgame"],
      configSets: ["Endgame", "Leveling"],
    });
    expect(summary(xml)).toEqual([
      { label: "Leveling", kind: "title", tree: 1, items: 2, skills: 1, config: 2 },
      { label: "Endgame", kind: "title", tree: 2, items: 1, skills: 2, config: 1 },
    ]);
  });

  it("links sets by {id} tags, with a shared {2,3,4} config", () => {
    const xml = makeBuildXml({
      specs: ["Leveling {1}", "Acts 6-10 {2}", "Endgame {3}", "Endgame budget {4}"],
      itemSets: ["Lvl items {1}", "Mid {2}", "End {3}", "Budget {4}"],
      skillSets: ["Gems {1}", "Gems {2}", "Gems {3}", "Gems {4}"],
      configSets: ["Leveling {1}", "Mapping {2,3,4}"],
    });
    expect(summary(xml)).toEqual([
      { label: "Leveling {1}", kind: "tag", tree: 1, items: 1, skills: 1, config: 1 },
      { label: "Acts 6-10 {2}", kind: "tag", tree: 2, items: 2, skills: 2, config: 2 },
      { label: "Endgame {3}", kind: "tag", tree: 3, items: 3, skills: 3, config: 2 },
      { label: "Endgame budget {4}", kind: "tag", tree: 4, items: 4, skills: 4, config: 2 },
    ]);
  });

  it("a kind with a single set joins every loadout", () => {
    const xml = makeBuildXml({
      specs: ["Early {1}", "Late {2}"],
      itemSets: ["Early {1}", "Late {2}"],
      skillSets: ["Main"],
      configSets: ["Bossing"],
    });
    expect(summary(xml)).toEqual([
      { label: "Early {1}", kind: "tag", tree: 1, items: 1, skills: 1, config: 1 },
      { label: "Late {2}", kind: "tag", tree: 2, items: 2, skills: 1, config: 1 },
    ]);
  });

  it("drops a tag that isn't present in every kind", () => {
    const xml = makeBuildXml({
      specs: ["A {1}", "B {5}"],
      itemSets: ["A {1}", "x"],
      skillSets: ["A {1}", "y"],
      configSets: ["A {1}", "z"],
    });
    expect(summary(xml).map((l) => l.label)).toEqual(["A {1}"]);
  });

  it("lists title loadouts before tagged ones and keeps them separate", () => {
    const xml = makeBuildXml({
      specs: ["Endgame {3}", "Endgame"],
      itemSets: ["Endgame {3}", "Endgame"],
      skillSets: ["Endgame {3}", "Endgame"],
      configSets: ["Endgame"],
    });
    expect(summary(xml)).toEqual([
      { label: "Endgame", kind: "title", tree: 2, items: 2, skills: 2, config: 1 },
      { label: "Endgame {3}", kind: "tag", tree: 1, items: 1, skills: 1, config: 1 },
    ]);
  });

  it("gives trees that share a title their own loadout, with one active", () => {
    const build = parseBuildXml(makeBuildXml({ specs: [{}, {}, {}], active: { spec: 2 } }));
    expect(build.loadouts.map((l) => [l.key, l.label, l.treeSpecIndex])).toEqual([
      ["title:Default", "Default", 1],
      ["title:Default#2", "Default (tree 2)", 2],
      ["title:Default#3", "Default (tree 3)", 3],
    ]);
    expect(build.activeLoadoutKey).toBe("title:Default#2");
  });

  it("falls back to one loadout per item set when nothing links", () => {
    const build = parseBuildXml(
      makeBuildXml({ specs: ["Main tree"], itemSets: ["Leveling", "Endgame"], active: { itemSet: 2 } }),
    );
    expect(build.loadouts.map((l) => [l.label, l.kind, l.itemSetId, l.treeSpecIndex])).toEqual([
      ["Leveling", "fallback", 1, 1],
      ["Endgame", "fallback", 2, 1],
    ]);
    expect(build.activeLoadoutKey).toBe("itemset:2");
    expect(build.warnings.map((w) => w.code)).toContain("LOADOUT_FALLBACK");
  });

  it("picks the loadout matching the active sets", () => {
    const build = parseBuildXml(
      makeBuildXml({
        specs: ["A {1}", "B {2}"],
        itemSets: ["A {1}", "B {2}"],
        skillSets: ["A {1}", "B {2}"],
        configSets: ["A {1}", "B {2}"],
        active: { spec: 2, itemSet: 2, skillSet: 2, configSet: 2 },
      }),
    );
    expect(build.activeLoadoutKey).toBe("tag:2");
  });

  it("warns when two trees use the same link id and uses the later one", () => {
    const build = parseBuildXml(
      makeBuildXml({ specs: ["Old {1}", "New {1}"], itemSets: ["I {1}"], skillSets: ["S {1}"], configSets: ["C {1}"] }),
    );
    expect(build.loadouts).toHaveLength(1);
    expect(build.loadouts[0]!.treeSpecIndex).toBe(2);
    expect(build.warnings.map((w) => w.code)).toContain("DUPLICATE_LINK_ID");
  });
});

describe("level ranges", () => {
  it("parses common level notations", () => {
    expect(parseLevelRange("Leveling Lv 1-40")).toEqual({ min: 1, max: 40 });
    expect(parseLevelRange("Acts lvl 40–68")).toEqual({ min: 40, max: 68 });
    expect(parseLevelRange("Endgame Level 85+")).toEqual({ min: 85 });
    expect(parseLevelRange("Endgame")).toBeUndefined();
  });

  it("chooses the loadout for a character level", () => {
    const build = parseBuildXml(
      makeBuildXml({
        specs: ["Leveling Lv 1-40 {1}", "Mid Lv 40-70 {2}", "End Lv 70+ {3}"],
        itemSets: ["a {1}", "b {2}", "c {3}"],
        skillSets: ["a {1}", "b {2}", "c {3}"],
        configSets: ["shared {1,2,3}"],
      }),
    );
    expect(loadoutForLevel(build.loadouts, 12)?.linkId).toBe("1");
    expect(loadoutForLevel(build.loadouts, 40)?.linkId).toBe("2");
    expect(loadoutForLevel(build.loadouts, 94)?.linkId).toBe("3");
  });
});
