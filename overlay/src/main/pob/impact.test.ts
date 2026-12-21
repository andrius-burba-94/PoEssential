import assert from "node:assert/strict";
import { test } from "node:test";
import type { PobCompare } from "./engine.js";
import { betterImpact, compact, headlineDps, impactFor, isTreeSocket, pickSlot, rankSockets } from "./impact.js";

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
