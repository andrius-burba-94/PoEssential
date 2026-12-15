import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  classesForSlot,
  equippedItems,
  getLoadout,
  isItemSocketSlot,
  isSwapSlot,
  mainWeaponSlot,
  parentSlot,
  parseBuildFile,
  parseBuildXml,
  setGame,
  slotsForItemClass,
  weaponSetOf,
} from "../src/index.js";
import { guideData } from "../src/guides/data.js";
import { LEGION_SWORD, RARE_RING, makeBuildXml } from "./helpers/makeBuild.js";

// PoE2 1.0 added a third weapon set. Path of Building (PoE2) 0.25 names its slots
// "Weapon 1 Set 3" / "Weapon 2 Set 3" and saves the shown set as <ItemSet weaponSet="1|2|3">
// instead of useSecondWeaponSet="true|false".

describe("weapon sets", () => {
  const build = (weaponSet?: number, useSecondWeaponSet?: boolean) =>
    parseBuildXml(
      makeBuildXml({
        items: { 1: LEGION_SWORD, 2: LEGION_SWORD, 3: LEGION_SWORD, 4: RARE_RING },
        itemSets: [
          {
            slots: { "Weapon 1": 1, "Weapon 1 Swap": 2, "Weapon 1 Set 3": 3, "Ring 1": 4 },
            ...(weaponSet ? { weaponSet } : {}),
            ...(useSecondWeaponSet !== undefined ? { useSecondWeaponSet } : {}),
          },
        ],
      }),
    );
  const slots = (b: ReturnType<typeof build>, includeSwap?: boolean) =>
    equippedItems(b, getLoadout(b)!, includeSwap === undefined ? {} : { includeSwap }).map((e) => e.slot);

  it("reads PoB-PoE2 0.25's weaponSet attribute", () => {
    expect(build(3).itemSets[0]).toMatchObject({ weaponSet: 3, useSecondWeaponSet: false });
    expect(build(2).itemSets[0]).toMatchObject({ weaponSet: 2, useSecondWeaponSet: true });
    expect(build(1).itemSets[0]).toMatchObject({ weaponSet: 1, useSecondWeaponSet: false });
  });

  it("still reads older builds' useSecondWeaponSet", () => {
    expect(build(undefined, true).itemSets[0]).toMatchObject({ weaponSet: 2, useSecondWeaponSet: true });
    expect(build(undefined, false).itemSets[0]).toMatchObject({ weaponSet: 1, useSecondWeaponSet: false });
  });

  it("equips the first weapon set plus the one the item set shows", () => {
    expect(slots(build(1))).toEqual(["Weapon 1", "Ring 1"]);
    expect(slots(build(2))).toEqual(["Weapon 1", "Weapon 1 Swap", "Ring 1"]);
    expect(slots(build(3))).toEqual(["Weapon 1", "Weapon 1 Set 3", "Ring 1"]);
    expect(slots(build(1), true)).toEqual(["Weapon 1", "Weapon 1 Swap", "Weapon 1 Set 3", "Ring 1"]);
  });

  it("knows each slot's weapon set and main slot", () => {
    expect(weaponSetOf("Weapon 1")).toBe(1);
    expect(weaponSetOf("Weapon 2 Swap")).toBe(2);
    expect(weaponSetOf("Weapon 1Swap Abyssal Socket 1")).toBe(2);
    expect(weaponSetOf("Weapon 2 Set 3")).toBe(3);
    expect(weaponSetOf("Weapon 1 Set 3 Jewel Socket 2")).toBe(3);
    expect(weaponSetOf("Ring 1")).toBeUndefined();
    expect(isSwapSlot("Weapon 1 Set 3")).toBe(true);
    expect(isSwapSlot("Weapon 1")).toBe(false);
    expect(mainWeaponSlot("Weapon 2 Set 3")).toBe("Weapon 2");
    expect(mainWeaponSlot("Weapon 1 Swap")).toBe("Weapon 1");
    expect(mainWeaponSlot("Helmet")).toBe("Helmet");
  });

  it("offers the third set's slots to weapons that fit them", () => {
    const all = ["Weapon 1", "Weapon 2", "Weapon 1 Swap", "Weapon 2 Swap", "Weapon 1 Set 3", "Weapon 2 Set 3"];
    expect(slotsForItemClass("Bow", all)).toEqual(["Weapon 1", "Weapon 1 Swap", "Weapon 1 Set 3"]);
    expect(slotsForItemClass("Focus", all)).toEqual(["Weapon 2", "Weapon 2 Swap", "Weapon 2 Set 3"]);
    expect(slotsForItemClass("Wand", all)).toEqual(all);
  });
});

describe("item jewel sockets (PoE2)", () => {
  beforeAll(() => setGame("poe2"));
  afterAll(() => setGame("poe1"));

  it("treats PoB-PoE2's '<slot> Jewel Socket N' like a socket in that item", () => {
    expect(isItemSocketSlot("Ring 1 Jewel Socket 1")).toBe(true);
    expect(isItemSocketSlot("Weapon 1Swap Abyssal Socket 1")).toBe(true);
    expect(isItemSocketSlot("Jewel 26725")).toBe(false);
    expect(parentSlot("Ring 1 Jewel Socket 1")).toBe("Ring 1");
    expect(parentSlot("Weapon 1 Set 3 Jewel Socket 2")).toBe("Weapon 1 Set 3");
    expect(classesForSlot("Ring 1 Jewel Socket 1")).toEqual(["Jewel"]);
    expect(classesForSlot("Weapon 2 Set 3")).toEqual(classesForSlot("Weapon 2"));
  });

  it("maps the Build Planner's third weapon set inventories", () => {
    const file = JSON.stringify({
      name: "Three sets",
      inventory_slots: [
        { inventory_id: "Weapon1", additional_text: "Warmonger Bow" },
        { inventory_id: "Weapon3", additional_text: "Warmonger Bow" },
        { inventory_id: "Offhand3", additional_text: "Sacral Quiver" },
      ],
    });
    expect(parseBuildFile(file, "x.build").variant.items.map((i) => i.slot)).toEqual(["Weapon 1", "Weapon 1 Set 3", "Weapon 2 Set 3"]);
  });

  it("keeps the Build Planner's third weapon set passives", () => {
    const file = JSON.stringify({
      name: "Three sets",
      passives: [{ id: "evasion11" }, { id: "evasion12", weapon_set: 1 }, { id: "daze_7", weapon_set: 2 }, { id: "criticals13", weapon_set: 3 }, { id: "evasion11", weapon_set: 3 }],
    });
    const ids = guideData().passiveIds;
    const v = parseBuildFile(file, "x.build").variant;
    expect(v.passives).toEqual([ids.evasion11, ids.evasion12, ids.daze_7, ids.criticals13]);
    // evasion11 is in the main tree too: a normal passive.
    expect(v).toMatchObject({ weaponSet1: [ids.evasion12], weaponSet2: [ids.daze_7], weaponSet3: [ids.criticals13] });
  });
});
