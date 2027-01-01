import assert from "node:assert/strict";
import { test } from "node:test";
import type { PobCompare } from "./engine.js";
import { betterImpact, compact, headlineDps, impactFor, isTreeSocket, namedByBase, offHandNote, pickHands, pickSlot, rankSockets, ringSides } from "./impact.js";

const base = {
  FullDPS: 0, CombinedDPS: 1_420_000, TotalDPS: 212_000, TotalDot: 1_210_000,
  Life: 5120, LifeUnreserved: 5120, EnergyShield: 0, Mana: 800, ManaUnreserved: 120, TotalEHP: 38_200,
  FireResist: 76, ColdResist: 75, LightningResist: 75, ChaosResist: -8,
  FireResistOverCap: 12, ColdResistOverCap: 3, LightningResistOverCap: 0, ChaosResistOverCap: 0,
  EffectiveSpellSuppressionChance: 100, Armour: 1000, Evasion: 31_200, EffectiveMovementSpeedMod: 1.3,
};
const result = (stats: Record<string, number>, extra: Partial<PobCompare["results"][number]> = {}) => ({
  slot: "Helmet", replacing: "Old Helm", stats: { ...base, ...stats }, unmetRequirements: [], ...extra,
});

test("formats numbers compactly, with true minus signs", () => {
  assert.equal(compact(1_420_000), "1.42M");
  assert.equal(compact(38_200), "38.2k");
  assert.equal(compact(5120), "5,120");
  assert.equal(compact(-8), "−8");
});

test("leads with Combined DPS when Full DPS isn't used", () => {
  assert.deepEqual(headlineDps(base), { key: "CombinedDPS", label: "DPS", value: 1_420_000 });
  assert.equal(headlineDps({ ...base, FullDPS: 2_000_000 }).label, "Full DPS");
});

test("shows only what changes, and lists the rest as unchanged", () => {
  const imp = impactFor(base, result({ CombinedDPS: 1_710_000, TotalDot: 1_460_000, TotalDPS: 255_000, Life: 5151, TotalEHP: 39_200 }));
  assert.deepEqual(imp.rows.map((r) => [r.label, r.delta, r.dir]), [
    ["DPS", "+20%", 1],
    ["Life", "+31", 1],
    ["EHP", "+2.6%", 1],
  ]);
  assert.deepEqual(imp.unchanged, ["Resistances", "Suppression"]);
  assert.equal(imp.summary, "DPS +20%, Life +31");
  assert.equal(Math.round(imp.metrics.dpsPct!), 20);
  assert.deepEqual(imp.warnings, [{ text: "All requirements still met.", bad: false }]);
});

test("shows DoT / hit DPS only when they move differently from the headline", () => {
  const imp = impactFor(base, result({ CombinedDPS: 1_500_000, TotalDot: 1_210_000, TotalDPS: 290_000 }));
  assert.deepEqual(imp.rows.map((r) => r.label), ["DPS", "Hit DPS"]);
});

test("each resistance change has its own direction, and cap drops warn", () => {
  const imp = impactFor(base, result({ FireResist: 65, FireResistOverCap: 0, ChaosResist: 10 }));
  assert.deepEqual(imp.resistances, [
    { name: "Fire", before: 76, after: 65, dir: -1 },
    { name: "Chaos", before: -8, after: 10, dir: 1 },
  ]);
  assert.ok(imp.warnings.some((w) => w.bad && /Fire resistance drops below the cap: 76% → 65%/.test(w.text)));
});

test("a skill without damage: says so instead of \"DPS doesn't change\"", () => {
  const none = { ...base, CombinedDPS: 0, TotalDPS: 0, TotalDot: 0 };
  const imp = impactFor(none, { ...result({}), stats: none });
  assert.equal(imp.noDps, true);
  assert.ok(imp.warnings.some((w) => !w.bad && w.info && /no damage of its own/.test(w.text)));
  // An item that gives it damage, and a build that has some, are compared as usual.
  for (const i of [impactFor(none, result({})), impactFor(base, result({}))]) {
    assert.equal(i.noDps, undefined);
    assert.ok(!i.warnings.some((w) => /no damage of its own/.test(w.text)));
  }
});

test("explains a drop to 0 DPS", () => {
  const imp = impactFor(base, result({ CombinedDPS: 0, TotalDot: 0, TotalDPS: 0 }));
  assert.ok(imp.warnings[0]!.bad && /drops to 0/.test(imp.warnings[0]!.text));
});

test("warns about suppression, reservation and requirements", () => {
  const imp = impactFor(
    base,
    result({ EffectiveSpellSuppressionChance: 82, ManaUnreserved: -10 }, { unmetRequirements: [{ attr: "Dex", need: 155, have: 126, from: "Viper Fang" }] }),
  );
  const texts = imp.warnings.map((w) => w.text);
  assert.ok(texts.includes("Not enough Dexterity: 126 of 155 (for Viper Fang)."));
  assert.ok(texts.includes("Spell Suppression drops below 100%: 82%."));
  assert.ok(texts.includes("Your mana reservation would go over 100%."));
  assert.ok(!texts.includes("All requirements still met."));
});

test("too few links is fixable unless the item is corrupted or can't have them", () => {
  const groups = [{ gems: 4, label: "Viper Strike" }];
  const helm = { itemClass: "Helmet", itemLevel: 84, groups };
  const fixable = impactFor(base, result({}), { ...helm, sockets: "G-G-R B" });
  const w = fixable.warnings.find((x) => /Needs 4 linked/.test(x.text))!;
  assert.ok(w && !w.bad && w.fix && /it has a 3-link\. Fixable with Orbs of Fusing/.test(w.text));
  assert.ok(fixable.warnings.some((x) => x.text === "All requirements still met."));
  const fits = impactFor(base, result({}), { ...helm, sockets: "G-G-G-R" });
  assert.ok(fits.warnings.some((x) => !x.bad && /Sockets fit/.test(x.text)));
  const corrupted = impactFor(base, result({}), { ...helm, sockets: "G-G-R", locked: true });
  assert.ok(corrupted.warnings.some((x) => x.bad && /^Corrupted: its sockets can't change/.test(x.text)));
  const ring = impactFor(base, result({}), { itemClass: "Ring", baseType: "Two-Stone Ring", groups });
  assert.ok(ring.warnings.some((x) => x.bad && /can't have sockets/.test(x.text)));
  const lowLevel = impactFor(base, result({}), { itemClass: "Body Armour", itemLevel: 30, sockets: "R-R-R", groups: [{ gems: 6, label: "Cyclone" }] });
  assert.ok(lowLevel.warnings.some((x) => x.bad && /at most 4 at item level 30\./.test(x.text)));
  const sword = impactFor(base, result({}), { itemClass: "One Hand Sword", itemLevel: 83, sockets: "G-G-R", groups: [{ gems: 6, label: "Toxic Rain" }] });
  assert.ok(sword.warnings.some((x) => x.bad && /can have at most 3\.$/.test(x.text)));
});

test("prefers the guide's slot, else the best DPS", () => {
  const cmp: PobCompare = {
    ok: true,
    base,
    results: [
      { slot: "Ring 1", stats: { ...base, CombinedDPS: 1_000_000 }, unmetRequirements: [] },
      { slot: "Ring 2", stats: { ...base, CombinedDPS: 1_500_000 }, unmetRequirements: [] },
    ],
  };
  assert.equal(pickSlot(cmp, "Ring 1")!.slot, "Ring 1");
  assert.equal(pickSlot(cmp)!.slot, "Ring 2");
  assert.equal(pickSlot(cmp, "Helmet")!.slot, "Ring 2");
});

test("a ring is compared in every ring slot the build has, and the best one leads", () => {
  // Real numbers: a Ritualist guide (Radiance) whose third ring slot is empty.
  const at = (slot: string, CombinedDPS: number, TotalEHP: number) => ({ slot, stats: { ...base, CombinedDPS, TotalEHP }, unmetRequirements: [] });
  const left = at("Ring 1", 412_000, 43_500);
  const right = at("Ring 2", 1_278_000, 43_900);
  const third = at("Ring 3", 1_420_000, 43_900);
  // PoB answers in no fixed order.
  assert.deepEqual(ringSides([third, right, left]).map((r) => r.slot), ["Ring 1", "Ring 2", "Ring 3"]);
  assert.equal(ringSides([left, right, third]).map((r) => impactFor(base, r)).reduce(betterImpact).slot, "Ring 3");
  // No third slot, and items that aren't rings.
  assert.deepEqual(ringSides([right, left]).map((r) => r.slot), ["Ring 1", "Ring 2"]);
  assert.deepEqual(ringSides([at("Helmet", 1, 1)]), []);
});

test("the better ring: no new problem first, then DPS, then EHP", () => {
  const at = (slot: string, stats: Record<string, number>) => impactFor(base, result(stats, { slot }));
  const left = at("Ring 1", { CombinedDPS: 1_100_000 });
  const right = at("Ring 2", { CombinedDPS: 1_200_000 });
  assert.equal(betterImpact(left, right).slot, "Ring 2");
  assert.equal(betterImpact(right, left).slot, "Ring 2");
  // More DPS, but the right ring's resistances drop below the cap.
  const capped = at("Ring 2", { CombinedDPS: 1_500_000, FireResist: 60 });
  assert.equal(betterImpact(left, capped).slot, "Ring 1");
  // Same DPS: more EHP wins; all the same: the left ring.
  assert.equal(betterImpact(at("Ring 1", {}), at("Ring 2", { TotalEHP: 42_000 })).slot, "Ring 2");
  assert.equal(betterImpact(at("Ring 1", {}), at("Ring 2", {})).slot, "Ring 1");
});

test("tree jewel sockets: named by node id, nothing else", () => {
  assert.ok(isTreeSocket("Jewel 61834"));
  assert.ok(!isTreeSocket("Ring 1 Jewel Socket 1"));
  assert.ok(!isTreeSocket("Jewel"));
});

test("ranks a jewel's sockets best first, each with the jewel it replaces", () => {
  const at = (slot: string, stats: Record<string, number>, replacing?: string) => impactFor(base, result(stats, { slot, replacing }));
  const ranked = rankSockets([
    at("Jewel 1", { CombinedDPS: 1_400_000 }, "Blight Joy, Sapphire"),
    at("Jewel 2", { CombinedDPS: 1_500_000, FireResist: 60 }, "Grim Eye, Emerald"),
    at("Jewel 3", { CombinedDPS: 1_460_000 }),
    at("Jewel 4", {}, "Rune Bite, Sapphire"),
  ])!;
  assert.equal(ranked.label, "DPS");
  // More DPS first; the socket that drops a resistance below the cap goes last, whatever its DPS.
  assert.deepEqual(ranked.choices.map((c) => c.slot), ["Jewel 3", "Jewel 4", "Jewel 1", "Jewel 2"]);
  assert.equal(ranked.best.slot, "Jewel 3");
  assert.deepEqual(ranked.choices[0], { slot: "Jewel 3", delta: "+2.8%", dir: 1, changes: [] });
  assert.deepEqual(ranked.choices[1], { slot: "Jewel 4", replacing: "Rune Bite, Sapphire", delta: "0%", dir: 0, changes: [] });
  assert.equal(ranked.choices[2]?.dir, -1);
  assert.match(ranked.choices[3]?.problem ?? "", /Fire resistance drops below the cap/);
  assert.equal(rankSockets([]), undefined);
});

test("a socket lists everything else it changes, however small", () => {
  const one = rankSockets([impactFor(base, result({ CombinedDPS: 1_419_000, Life: 5121, TotalEHP: 38_190, ColdResist: 70 }, { slot: "Jewel 7", replacing: "Behemoth Dream, Emerald" }))])!;
  const c = one.choices[0]!;
  assert.equal(c.replacing, "Behemoth Dream, Emerald");
  assert.equal(c.dir, -1);
  assert.deepEqual(c.changes, [
    { label: "Life", delta: "+1", dir: 1 },
    { label: "EHP", delta: c.changes[1]!.delta, dir: -1 },
    { label: "Cold res", delta: "−5%", dir: -1 },
  ]);
  assert.match(c.problem ?? "", /Cold resistance drops below the cap/);
});

test("a weapon: both hands for two weapons, only the main hand next to a shield, focus or quiver", () => {
  const hands = (main: string | undefined, off: string | undefined, itemType = "Dagger") => ({
    itemType,
    results: [
      { ...result({}, { slot: "Weapon 2" }), ...(off ? { replacingType: off } : {}) },
      { ...result({}, { slot: "Weapon 1" }), ...(main ? { replacingType: main } : {}) },
    ],
  });
  const both = { main: true, off: true };
  const mainOnly = { main: true, off: false };
  const slots = (...args: Parameters<typeof pickHands>) => {
    const h = pickHands(...args);
    return [h.pair, ...h.results.map((r) => r.slot)];
  };
  const PAIR = [true, "Weapon 1", "Weapon 2"];
  // The guide holds two weapons: both, whatever the character has in the off hand.
  for (const off of ["Dagger", "Shield", undefined]) assert.deepEqual(slots(hands("Dagger", off), both, true), PAIR);
  // The character holds two: both, whatever the guide has.
  for (const guide of [mainOnly, undefined]) assert.deepEqual(slots(hands("One Handed Sword", "Claw"), guide, false), PAIR);
  // A shield, focus or quiver stays where it is.
  for (const off of ["Shield", "Buckler", "Focus", "Quiver"]) for (const guide of [mainOnly, undefined]) assert.deepEqual(slots(hands("Dagger", off), guide, true), [false, "Weapon 1"]);
  // An empty off hand: tried when there's no guide to say otherwise.
  assert.deepEqual(slots(hands("Dagger", undefined), mainOnly, true), [false, "Weapon 1"]);
  assert.deepEqual(slots(hands("Dagger", undefined), undefined, true), PAIR);
  // PoE2's sceptre goes next to the wand; in PoE1 it's a weapon like any other.
  assert.deepEqual(slots(hands("Wand", "Sceptre", "Sceptre"), undefined, true), [false, "Weapon 2"]);
  assert.deepEqual(slots(hands("Wand", "Sceptre", "Sceptre"), { main: false, off: true }, true), [false, "Weapon 2"]);
  assert.deepEqual(slots(hands("Sceptre", "Sceptre", "Sceptre"), undefined, true), PAIR);
  assert.deepEqual(slots(hands("One Handed Mace", "Sceptre", "Sceptre"), undefined, false), PAIR);
});

test("swap weapon sets pair up too, and other items are left alone", () => {
  const at = (...slots: string[]) => ({ itemType: "Dagger", results: slots.map((slot) => ({ ...result({}, { slot }), replacingType: "Dagger" })) });
  assert.deepEqual(pickHands(at("Weapon 2 Swap", "Weapon 1 Swap"), undefined, true).results.map((r) => r.slot), ["Weapon 1 Swap", "Weapon 2 Swap"]);
  assert.equal(pickHands(at("Weapon 1 Set 3", "Weapon 2 Set 3"), undefined, true).pair, true);
  assert.deepEqual([pickHands(at("Ring 1", "Ring 2")).pair, pickHands(at("Ring 1", "Ring 2")).results.length], [false, 2]);
  assert.equal(pickHands(at("Weapon 1")).pair, false);
});

test("says why the off hand isn't compared when the main hand weapon doesn't allow it", () => {
  const bow = { results: [result({}, { slot: "Weapon 1", replacing: "Splinterheart, Recurve Bow" })] };
  assert.match(offHandNote(bow, { main: true, off: true })!.text, /main hand only: it can't go in the off hand next to Splinterheart, Recurve Bow\.$/);
  assert.equal(offHandNote(bow, { main: true, off: false }), undefined);
  assert.equal(offHandNote(bow), undefined);
  assert.equal(offHandNote({ results: [...bow.results, result({}, { slot: "Weapon 2" })] }, { main: true, off: true }), undefined);
});

test("a guide's rares are named by base, as on Home; uniques, tree jewels and empty slots as they are", () => {
  const at = (slot: string, replacing?: string, replacingRarity?: string, replacingBase?: string) => ({ slot, stats: base, unmetRequirements: [], ...(replacing ? { replacing, replacingRarity, replacingBase } : {}) });
  const names = namedByBase([
    at("Weapon 1", "Dusk Bane, Mail Breaker", "RARE", "Mail Breaker"),
    at("Weapon 2", "Winter's Bite, Glass Shank", "UNIQUE", "Glass Shank"),
    at("Jewel 61834", "Bramble Creed, Ruby", "RARE", "Ruby"),
    at("Ring 1"),
  ]).map((r) => r.replacing);
  assert.deepEqual(names, ["Mail Breaker", "Winter's Bite, Glass Shank", "Bramble Creed, Ruby", undefined]);
});
