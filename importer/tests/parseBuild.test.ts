import { describe, expect, it } from "vitest";
import { BuildImportError, equippedItems, getLoadout, parseBuildXml, skillsInSlot } from "../src/index.js";
import { GOLDRIM, LEGION_SWORD, RARE_RING, makeBuildXml } from "./helpers/makeBuild.js";

describe("parseBuildXml", () => {
  it("reads meta, PoB player stats, sets and items", () => {
    const build = parseBuildXml(
      makeBuildXml({
        items: { 1: LEGION_SWORD, 2: RARE_RING },
        itemSets: [{ title: "Endgame", slots: { "Weapon 1": 1, "Ring 1": 2, Helmet: 0 } }],
        playerStats: { Life: 5120, FullDPS: 1420000, FireResist: 76 },
      }),
    );
    expect(build.meta).toMatchObject({ level: 90, className: "Ranger", ascendClassName: "Pathfinder" });
    expect(build.playerStats).toEqual({ Life: 5120, FullDPS: 1420000, FireResist: 76 });
    expect(Object.keys(build.itemSets[0]!.slots)).toEqual(["Weapon 1", "Ring 1"]); // itemId 0 = empty
    expect(build.items[1]!.parsed).toMatchObject({ name: "Viper Fang", baseType: "Legion Sword", rarity: "RARE" });
    expect(build.warnings).toEqual([]);
  });

  it("supports legacy builds with <Slot> directly under <Items>", () => {
    const build = parseBuildXml(makeBuildXml({ items: { 1: LEGION_SWORD }, legacySlots: { "Weapon 1": 1, Gloves: 0 } }));
    expect(build.itemSets).toHaveLength(1);
    expect(build.itemSets[0]).toMatchObject({ id: 1, title: "Default" });
    expect(build.itemSets[0]!.slots["Weapon 1"]?.itemId).toBe(1);
  });

  it("only includes weapon swap slots when the item set uses them", () => {
    const xml = (swap: boolean) =>
      makeBuildXml({
        items: { 1: LEGION_SWORD, 2: LEGION_SWORD },
        itemSets: [{ slots: { "Weapon 1": 1, "Weapon 1 Swap": 2 }, useSecondWeaponSet: swap }],
      });
    const slotsFor = (swap: boolean) => {
      const b = parseBuildXml(xml(swap));
      return equippedItems(b, getLoadout(b)!).map((e) => e.slot);
    };
    expect(slotsFor(false)).toEqual(["Weapon 1"]);
    expect(slotsFor(true)).toEqual(["Weapon 1", "Weapon 1 Swap"]);
  });

  it("keeps importing when one item can't be read", () => {
    const build = parseBuildXml(
      makeBuildXml({ items: { 1: LEGION_SWORD, 2: "   " }, itemSets: [{ slots: { "Weapon 1": 1, Helmet: 2 } }] }),
    );
    expect(build.items[1]!.parsed).not.toBeNull();
    expect(build.items[2]!.parsed).toBeNull();
    expect(build.warnings.map((w) => w.code)).toEqual(["ITEM_PARSE_FAILED"]);
  });

  it("reads a tree's class in either of PoB's forms, and says so in plain words when it has neither", () => {
    const xml = makeBuildXml({ specs: [{ title: "Campaign", nodes: [1, 2] }] });
    // PoE2 PoB's newer form (what the Maxroll converter writes): no warning.
    const poe2 = parseBuildXml(xml.replace('classId="2" ascendClassId="3"', 'classInternalId="10" ascendancyInternalId="Monk3"'));
    expect(poe2.warnings).toEqual([]);
    expect(poe2.treeSpecs[0]).toMatchObject({ classInternalId: 10, ascendancyInternalId: "Monk3" });
    const none = parseBuildXml(xml.replace('classId="2" ascendClassId="3"', ""));
    expect(none.warnings.map((w) => w.message)).toEqual([
      "The \"Campaign\" passive tree doesn't say which class it's for, so Path of Building may not load it.",
    ]);
  });

  it("warns about slots pointing at missing items", () => {
    const build = parseBuildXml(makeBuildXml({ items: {}, itemSets: [{ title: "End", slots: { Belt: 9 } }] }));
    expect(build.warnings.map((w) => w.code)).toEqual(["ITEM_MISSING"]);
  });

  it("applies the <Item variant> attribute to uniques", () => {
    const build = parseBuildXml(makeBuildXml({ items: { 1: { raw: GOLDRIM, variant: 1 } } }));
    expect(build.items[1]!.variant).toBe(1);
    expect(build.items[1]!.parsed!.selectedVariant).toBe(1);
  });

  it("reads tree specs: nodes, masteries and jewel sockets", () => {
    const build = parseBuildXml(
      makeBuildXml({
        items: { 5: "Rarity: RARE\nGlyph Eye\nCobalt Jewel\nImplicits: 0\n+7% to all Elemental Resistances" },
        specs: [{ title: "Endgame", nodes: [100, 200], mastery: [[300, 4]], jewels: { 26725: 5, 33631: 0 } }],
      }),
    );
    const spec = build.treeSpecs[0]!;
    expect(spec).toMatchObject({ title: "Endgame", classId: 2, ascendClassId: 3, nodes: [100, 200], treeVersion: "3_25" });
    expect(spec.masteryEffects).toEqual([[300, 4]]);
    expect(spec.jewels).toEqual({ 26725: 5 });
    const slots = equippedItems(build, getLoadout(build)!).map((e) => e.slot);
    expect(slots).toEqual(["Jewel 26725"]);
  });

  it("reads config inputs with their types", () => {
    const build = parseBuildXml(
      makeBuildXml({ configSets: [{ title: "Mapping", inputs: { enemyIsBoss: "Pinnacle", usePowerCharges: true, multiplierPoisonOnEnemy: 25 } }] }),
    );
    expect(build.configSets[0]!.inputs).toEqual({ enemyIsBoss: "Pinnacle", usePowerCharges: true, multiplierPoisonOnEnemy: 25 });
  });

  it("finds the gem groups socketed in a slot", () => {
    const build = parseBuildXml(
      makeBuildXml({
        skillSets: [{ title: "Main", skills: [{ slot: "Weapon 1", gems: ["Viper Strike", "Added Chaos Damage"] }, { gems: ["Blood Rage"] }] }],
      }),
    );
    const groups = skillsInSlot(build, getLoadout(build)!, "Weapon 1");
    expect(groups.map((g) => g.gems.map((x) => x.nameSpec))).toEqual([["Viper Strike", "Added Chaos Damage"]]);
  });

  it("rejects PoE2 builds and other XML", () => {
    expect(() => parseBuildXml(makeBuildXml({ root: "PathOfBuilding2" }))).toThrowError(/Path of Exile 2/);
    try {
      parseBuildXml("<Something/>");
      expect.unreachable();
    } catch (e) {
      expect((e as BuildImportError).code).toBe("NOT_A_BUILD");
    }
  });

  it("rejects malformed XML with a clear error", () => {
    try {
      parseBuildXml("<PathOfBuilding><Build></PathOfBuilding>");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(BuildImportError);
      expect((e as BuildImportError).code).toBe("INVALID_XML");
    }
  });

  it("decodes XML entities in item text and titles", () => {
    const build = parseBuildXml(
      makeBuildXml({ itemSets: ["Mapping & Bossing"], items: { 1: "Rarity: UNIQUE\nAtziri's Promise\nAmethyst Flask\nImplicits: 0\nGains no Charges during Effect of any Soul Ripper Flask" } }),
    );
    expect(build.itemSets[0]!.title).toBe("Mapping & Bossing");
    expect(build.items[1]!.parsed!.name).toBe("Atziri's Promise");
  });
});
