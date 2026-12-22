import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fitsOffHand, weaponHands } from "../src/check/hands.js";
import { checkAgainstTargets, setGame, type SlotTarget } from "../src/index.js";

const both = { main: true, off: true };
const mainOnly = { main: true, off: false };
const offOnly = { main: false, off: true };

describe("which hands a weapon is checked for", () => {
  it("PoE2: claws, daggers, flails and one-hand axes, maces and swords pair up in any mix", () => {
    const pairs = ["Claw", "Dagger", "Flail", "One Hand Axe", "One Hand Mace", "One Hand Sword"];
    for (const main of pairs) for (const off of pairs) for (const c of pairs) expect(weaponHands(c, { main, off }, "poe2"), `${c}: ${main} + ${off}`).toEqual(both);
  });

  it("PoE2: wands and spears are main hand only; a sceptre goes in the guide's sceptre hand", () => {
    expect(weaponHands("Spear", { main: "Spear", off: "Dagger" }, "poe2")).toEqual(mainOnly);
    expect(weaponHands("Wand", { main: "Wand", off: "Sceptre" }, "poe2")).toEqual(mainOnly);
    expect(weaponHands("Sceptre", { main: "Wand", off: "Sceptre" }, "poe2")).toEqual(offOnly);
    expect(weaponHands("Sceptre", { main: "Sceptre", off: "Sceptre" }, "poe2")).toEqual(both);
    expect(weaponHands("Dagger", { main: "Wand", off: "Sceptre" }, "poe2")).toEqual(mainOnly);
    // Arcane Archery holds a wand next to a bow.
    expect(weaponHands("Wand", { main: "Bow", off: "Wand" }, "poe2")).toEqual(offOnly);
  });

  it("PoE2: Giant's Blood puts two-handed axes, maces and swords in both hands", () => {
    expect(weaponHands("Two Hand Mace", { main: "Two Hand Mace", off: "Two Hand Axe" }, "poe2")).toEqual(both);
    expect(weaponHands("One Hand Mace", { main: "Two Hand Mace", off: "Two Hand Mace" }, "poe2")).toEqual(both);
    expect(weaponHands("Two Hand Mace", { main: "Two Hand Mace", off: "TowerShield" }, "poe2")).toEqual(mainOnly);
    expect(weaponHands("Warstaff", { main: "Two Hand Mace", off: "Two Hand Mace" }, "poe2")).toEqual(mainOnly);
    expect(weaponHands("Two Hand Mace", { main: "Two Hand Mace" }, "poe2").main).toBe(true);
  });

  it("PoE1: any two one-handers, but a wand only with a wand", () => {
    expect(weaponHands("Claw", { main: "One Hand Sword", off: "Rune Dagger" }, "poe1")).toEqual(both);
    expect(weaponHands("Sceptre", { main: "One Hand Mace", off: "Sceptre" }, "poe1")).toEqual(both);
    expect(weaponHands("Wand", { main: "Wand", off: "Wand" }, "poe1")).toEqual(both);
    expect(weaponHands("Wand", { main: "Claw", off: "Claw" }, "poe1")).toEqual(mainOnly);
    expect(fitsOffHand("Claw", { main: "Wand", off: "Wand" }, "poe1")).toBe(false);
  });

  it("a shield, focus or quiver in the off hand leaves only the main hand", () => {
    for (const off of ["TowerShield", "Buckler", "Focus", "Quiver"]) expect(weaponHands("Dagger", { main: "Dagger", off }, "poe2"), off).toEqual(mainOnly);
    expect(weaponHands("Bow", { main: "Bow", off: "Quiver" }, "poe2")).toEqual(mainOnly);
  });
});

describe("checking a dagger against a guide", () => {
  beforeEach(() => setGame("poe2"));
  afterEach(() => setGame("poe1"));

  const DAGGER = "Item Class: Daggers\nRarity: Rare\nDusk Impaler\nCinquedea\n--------\nItem Level: 70\n--------\nAdds 30 to 49 Fire Damage\n+33 to Accuracy Rating";
  const target = (slot: string, extra: Partial<SlotTarget>): SlotTarget => ({ slot, source: "guide", stats: [], niceAtLeast: 0, ...extra });
  const winters = (slot = "Weapon 1") => target(slot, { unique: "Winter's Bite", guideItem: { name: "Winter's Bite", baseType: "Glass Shank", rarity: "UNIQUE" } });
  const kris = (slot = "Weapon 2") =>
    target(slot, { baseTypes: ["Phantom Kris"], guideItem: { name: "Phantom Kris", baseType: "Phantom Kris", rarity: "RARE" }, stats: [{ key: "nothing", label: "#% increased Attack Speed", min: 10, priority: "must" }] });
  const slots = (...list: SlotTarget[]) => checkAgainstTargets(DAGGER, Object.fromEntries(list.map((t) => [t.slot, t]))).results.map((r) => r.slot);

  it("checks both hands, and leads with the hand whose stats it was compared with", () => {
    expect(slots(winters(), kris())).toEqual(["Weapon 2", "Weapon 1"]);
  });

  it("checks only the main hand next to a shield, or with nothing in the off hand", () => {
    const shield = target("Weapon 2", { baseTypes: ["Splintered Tower Shield"] });
    expect(slots(winters(), shield)).toEqual(["Weapon 1"]);
    expect(slots(winters())).toEqual(["Weapon 1"]);
  });

  it("decides each weapon set on its own", () => {
    const bow = target("Weapon 1 Swap", { baseTypes: ["Crude Bow"] });
    const quiver = target("Weapon 2 Swap", { baseTypes: ["Broadhead Quiver"] });
    expect(slots(winters(), kris(), bow, quiver).sort()).toEqual(["Weapon 1", "Weapon 2"]);
    expect(slots(bow, quiver, winters("Weapon 1 Set 3"), kris("Weapon 2 Set 3")).sort()).toEqual(["Weapon 1 Set 3", "Weapon 2 Set 3"]);
  });

  it("your own list: any weapon base, or bases of both kinds, still takes it", () => {
    expect(slots(target("Weapon 1", {}), target("Weapon 2", {})).sort()).toEqual(["Weapon 1", "Weapon 2"]);
    expect(slots(target("Weapon 1", { baseTypes: ["Crude Bow", "Glass Shank"] }))).toEqual(["Weapon 1"]);
    // Whatever order the bases are listed in.
    for (const main of [["Withered Wand", "Glass Shank"], ["Glass Shank", "Withered Wand"]])
      expect(slots(target("Weapon 1", { baseTypes: main }), target("Weapon 2", { baseTypes: ["Crude Claw", "Glass Shank"] })).sort()).toEqual(["Weapon 1", "Weapon 2"]);
  });
});
