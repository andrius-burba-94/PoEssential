import assert from "node:assert/strict";
import { test } from "node:test";
import type { PobCompare } from "./engine.js";
import { compact, headlineDps, impactFor, pickSlot } from "./impact.js";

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

test("formats numbers compactly", () => {
  assert.equal(compact(1_420_000), "1.42M");
  assert.equal(compact(38_200), "38.2k");
  assert.equal(compact(5120), "5,120");
  assert.equal(compact(-8), "-8");
});

test("leads with Combined DPS when Full DPS isn't used", () => {
  assert.deepEqual(headlineDps(base), { key: "CombinedDPS", label: "DPS", value: 1_420_000 });
  assert.equal(headlineDps({ ...base, FullDPS: 2_000_000 }).label, "Full DPS");
});

test("shows DPS, life, EHP and resistance changes with signs", () => {
  const imp = impactFor(base, result({ CombinedDPS: 1_710_000, TotalDot: 1_460_000, Life: 5151, TotalEHP: 39_200 }));
  const row = (l: string) => imp.rows.find((r) => r.label === l)!;
  assert.deepEqual([row("DPS").before, row("DPS").after, row("DPS").delta, row("DPS").dir], ["1.42M", "1.71M", "+20%", 1]);
  assert.equal(row("Life").delta, "+31");
  assert.equal(row("Effective Hit Pool").delta, "+2.6%");
  assert.equal(row("DoT DPS").delta, "+21%");
  assert.equal(row("Res F/C/L/Ch").delta, "0");
  assert.equal(imp.summary, "DPS +20%, Life +31");
  assert.deepEqual(imp.warnings, [{ text: "All requirements still met.", bad: false }]);
});

test("warns when a capped resistance drops below the cap", () => {
  const imp = impactFor(base, result({ FireResist: 65, FireResistOverCap: 0 }));
  assert.ok(imp.warnings.some((w) => w.bad && /Fire resistance drops below the cap: 76% → 65%/.test(w.text)));
  assert.equal(imp.rows.find((r) => r.label.startsWith("Res "))!.delta, "F −11");
});

test("warns about suppression, reservation and requirements", () => {
  const imp = impactFor(
    base,
    result({ EffectiveSpellSuppressionChance: 82, ManaUnreserved: -10 }, { unmetRequirements: [{ attr: "Dex", need: 155, have: 126, from: "Viper Fang" }] }),
  );
  const texts = imp.warnings.map((w) => w.text);
  assert.ok(texts.includes("Not enough Dexterity: 126 of 155 needed (for Viper Fang)."));
  assert.ok(texts.includes("Spell Suppression drops below 100%: 82%."));
  assert.ok(texts.includes("Your mana reservation would go over 100%."));
  assert.ok(!texts.includes("All requirements still met."));
});

test("checks sockets against the gems in that slot", () => {
  const groups = [{ gems: 4, label: "Viper Strike" }];
  const too = impactFor(base, result({}), { sockets: "G-G-R B", groups });
  assert.ok(too.warnings.some((w) => w.bad && /needs 4 linked sockets; this item's biggest link is 3/.test(w.text)));
  const fits = impactFor(base, result({}), { sockets: "G-G-G-R", groups });
  assert.ok(fits.warnings.some((w) => !w.bad && /Sockets fit/.test(w.text)));
  const none = impactFor(base, result({}), { sockets: undefined, groups });
  assert.ok(none.warnings.some((w) => /no sockets/.test(w.text)));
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
