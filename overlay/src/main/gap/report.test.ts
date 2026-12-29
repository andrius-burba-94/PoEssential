import assert from "node:assert/strict";
import { test } from "node:test";
import type { GapNodeGroups, GapSnapshot, WhatIfResult } from "../pob/engine.js";
import { FAIR_ID, assembleGap, closedGaps, explicitMods, missingMods, planGap, planSettings, planWhatIfs, withMod } from "./report.js";

const rare = (name: string, base: string, mods: string[], implicits: string[] = []) =>
  ["Rarity: RARE", name, base, "Item Level: 84", `Implicits: ${implicits.length}`, ...implicits, ...mods].join("\n");

const snap = (o: Partial<GapSnapshot>): GapSnapshot => ({ ok: true, items: [], groups: [], nodes: [], config: {}, ...o });
const noNodes: GapNodeGroups = { ok: true, groups: [], rest: [], masteries: [], extra: [] };

test("item text: explicit mods come after the implicits", () => {
  const raw = rare("Doom Grip", "Titan Gauntlets", ["+80 to maximum Life", "{crafted}+30% to Fire Resistance", "Corrupted"], ["+1 to Level of Socketed Gems"]);
  assert.deepEqual(explicitMods(raw), ["+80 to maximum Life", "{crafted}+30% to Fire Resistance"]);
});

test("missing mods: a lower roll of the same mod counts as missing; adding it replaces the roll", () => {
  const guide = rare("G", "Titan Gauntlets", ["+90 to maximum Life", "+1 to Maximum Frenzy Charges"]);
  const mine = rare("M", "Titan Gauntlets", ["+70 to maximum Life", "+40% to Cold Resistance"]);
  assert.deepEqual(missingMods(guide, mine), ["+90 to maximum Life", "+1 to Maximum Frenzy Charges"]);
  const upgraded = withMod(mine, "+90 to maximum Life");
  assert.deepEqual(explicitMods(upgraded), ["+90 to maximum Life", "+40% to Cold Resistance"]);
  const added = withMod(mine, "{crafted}+1 to Maximum Frenzy Charges");
  assert.deepEqual(explicitMods(added), ["+70 to maximum Life", "+40% to Cold Resistance", "+1 to Maximum Frenzy Charges"]);
});

test("plan: changed slots, skill setups and passive groups become what-ifs; same items don't", () => {
  const gloves = rare("G", "Titan Gauntlets", ["+90 to maximum Life", "+1 to Maximum Frenzy Charges"]);
  const myGloves = rare("M", "Titan Gauntlets", ["+70 to maximum Life"]);
  const belt = "Rarity: UNIQUE\nHeadhunter\nLeather Belt\nImplicits: 0\n+40 to maximum Life";
  const c = snap({
    ascendancy: "Berserker", mainSkill: "Cyclone", mainGroup: 1,
    items: [{ slot: "Gloves", rarity: "RARE", raw: myGloves }, { slot: "Belt", rarity: "UNIQUE", name: "Headhunter", raw: belt }],
    groups: [{ index: 1, enabled: true, actives: ["Cyclone"], gems: [{ name: "Cyclone", level: 18, quality: 0, enabled: true, support: false }, { name: "Brutality", level: 20, enabled: true, support: true }] }],
    nodes: [{ id: 1 }],
  });
  const g = snap({
    ascendancy: "Berserker", mainSkill: "Cyclone", mainGroup: 1,
    items: [{ slot: "Gloves", rarity: "RARE", raw: gloves }, { slot: "Belt", rarity: "UNIQUE", name: "Headhunter", raw: belt + "\n{range:1}" }],
    groups: [
      { index: 1, enabled: true, actives: ["Cyclone"], gems: [{ name: "Cyclone", level: 20, quality: 20, enabled: true, support: false }, { name: "Brutality", level: 20, enabled: true, support: true }, { name: "Impale", level: 20, enabled: true, support: true }] },
      { index: 2, enabled: true, actives: ["Pride"], gems: [{ name: "Pride", level: 20, enabled: true, support: false }] },
    ],
    nodes: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 9 }],
  });
  const ng: GapNodeGroups = {
    ok: true, extra: [],
    groups: [
      { head: 3, name: "Ancestral Might", type: "N", nodes: [3, 2], reached: true },
      { head: 50, name: "Pain Reaver", type: "N", ascendancy: "Chieftain", nodes: [50], reached: false },
    ],
    rest: [9], masteries: [{ id: 7 }],
  };
  const plan = planGap(c, g, ng);
  assert.deepEqual(plan.lines.map((l) => l.id), ["gear:Gloves", "skill:Cyclone", "newSkill:Pride", "passives:3", "smallPassives"]);
  const glovesLine = plan.lines[0]!;
  assert.deepEqual(glovesLine.missingMods, ["+90 to maximum Life", "+1 to Maximum Frenzy Charges"]);
  assert.equal(glovesLine.parts.length, 2);
  const cyclone = plan.lines[1]!;
  assert.deepEqual(cyclone.parts.map((p) => p.label), ["Cyclone, level 18 → 20, quality 0 → 20", "Add Impale (level 20)"]);
  // Each named gem, at the guide's level, for its hover card.
  assert.deepEqual(cyclone.gems?.map((x) => [x.name, x.level, x.support]), [["Cyclone", 20, false], ["Brutality", 20, true], ["Impale", 20, true]]);
  assert.equal(glovesLine.gems, undefined);
  assert.equal(plan.lines[3]!.title, "Ancestral Might + 1 on the way");
  assert.ok(plan.notes.some((n) => n.includes("master")));
  // Lines first, then each line's parts.
  assert.deepEqual(planWhatIfs(plan).map((w) => w.id).slice(0, 5), plan.lines.map((l) => l.id));
});

test("a jewel in a socket the character hasn't taken goes with that socket's passive group", () => {
  const jewel = rare("J", "Cobalt Jewel", ["+7% increased maximum Life"]);
  const c = snap({ nodes: [{ id: 1 }] });
  const g = snap({ items: [{ slot: "Jewel 26725", nodeId: 26725, rarity: "RARE", name: "Gloom Eye", raw: jewel }], nodes: [{ id: 1 }, { id: 26725 }] });
  const plan = planGap(c, g, { ...noNodes, groups: [{ head: 26725, type: "J", nodes: [26725], reached: true }] });
  assert.equal(plan.lines.length, 1);
  assert.equal(plan.lines[0]!.title, "Jewel socket + Gloom Eye");
  assert.deepEqual(plan.lines[0]!.whatIf.item, { slot: "Jewel 26725", raw: jewel });
});

test("a passive that offers several options is tried with the one the guide picked", () => {
  const g = snap({ nodes: [{ id: 1 }, { id: 42416, option: 41875 }] });
  const plan = planGap(snap({ nodes: [{ id: 1 }] }), g, { ...noNodes, groups: [{ head: 42416, type: "N", nodes: [42416], reached: true }] });
  assert.deepEqual(plan.lines[0]!.whatIf.nodes, { ids: [42416], options: { "42416": 41875 } });
});

test("passive groups: each missing passive counts once, in the shortest group that takes it", () => {
  const c = snap({ nodes: [{ id: 1 }] });
  const g = snap({ nodes: [1, 2, 3, 4, 5, 6].map((id) => ({ id })) });
  const plan = planGap(c, g, {
    ...noNodes,
    groups: [
      { head: 3, name: "Near", type: "N", nodes: [3, 2], reached: true },
      { head: 5, name: "Far", type: "N", nodes: [5, 4, 3, 2], reached: true },
      { head: 2, name: "On the way", type: "N", nodes: [2], reached: true },
    ],
    rest: [2, 6],
  });
  assert.deepEqual(plan.lines.map((l) => [l.title, l.whatIf.nodes?.ids]), [
    ["Near + 1 on the way", [3, 2]],
    ["Far + 1 on the way", [5, 4]],
    ["1 other small passive", [6]],
  ]);
  assert.ok(plan.lines[0]!.notes.some((n) => n === "On the way: On the way."));
  assert.ok(plan.lines[1]!.notes.some((n) => n.includes("2 passives counted on another line")));
});

test("settings: the guide's assumptions, worth over 1%, ranked; same or both-off options skipped", () => {
  const c = snap({ stats: { CombinedDPS: 100, Life: 1000, TotalEHP: 5000 }, config: { useFrenzyCharges: true, enemyIsBoss: "Pinnacle", conditionEnemyChilled: false } });
  const g = snap({
    stats: { CombinedDPS: 400, Life: 1000, TotalEHP: 5000 },
    config: { useFrenzyCharges: true, conditionEnemyShocked: true, enemyIsBoss: "None", buffOnslaught: true },
    configMeta: { conditionEnemyShocked: { label: "Is the enemy Shocked?", type: "check" }, enemyIsBoss: { label: "Is the enemy a Boss?", type: "list", value: "No" }, buffOnslaught: { label: "Do you have Onslaught?", type: "check" } },
  });
  const { whatIfs, settings } = planSettings(c, g);
  assert.deepEqual(settings.map((s) => s.key), ["buffOnslaught", "conditionEnemyShocked", "enemyIsBoss"]);
  assert.equal(whatIfs[0]!.id, FAIR_ID);
  assert.deepEqual(settings[1]!.whatIf.config, { unset: ["conditionEnemyShocked"] });
  assert.equal(settings[1]!.label, "Is the enemy Shocked?");
  assert.equal(settings[1]!.yours, "Off");

  const res = (stats: WhatIfResult["stats"]): WhatIfResult => ({ ok: true, stats });
  const report = assembleGap({
    character: c, guide: g, labels: { character: "Me", guide: "Guide" },
    plan: { lines: [], notes: [], extraPassives: 0 }, settings,
    charResults: new Map(),
    guideResults: new Map([
      [FAIR_ID, res({ CombinedDPS: 200, Life: 1000, TotalEHP: 5000 })],
      ["setting:buffOnslaught", res({ CombinedDPS: 398, Life: 1000, TotalEHP: 5000 })],
      ["setting:conditionEnemyShocked", res({ CombinedDPS: 320, Life: 1000, TotalEHP: 5000 })],
      ["setting:enemyIsBoss", res({ CombinedDPS: 500, Life: 1000, TotalEHP: 5000 })],
    ]),
  });
  assert.deepEqual(report.settings.map((s) => [s.key, Math.round(s.dpsPct)]), [["conditionEnemyShocked", 25], ["enemyIsBoss", -20]]);
  assert.equal(report.smallSettings, 1);
  assert.equal(Math.round(report.total.dpsPct), 100);
});

test("report: lines ranked per tab, under 1% left out, the rest is 'Other'", () => {
  const c = snap({ stats: { CombinedDPS: 100, Life: 1000, TotalEHP: 5000 } });
  const g = snap({ stats: { CombinedDPS: 300, Life: 1500, TotalEHP: 8000 } });
  const line = (id: string) => ({ id, kind: "gear" as const, title: id, whatIf: { id }, parts: [], notes: [] });
  const report = assembleGap({
    character: c, guide: g, labels: { character: "Me", guide: "Guide" },
    plan: { lines: [line("a"), line("b"), line("c"), line("d")], notes: [], extraPassives: 3 }, settings: [],
    charResults: new Map<string, WhatIfResult>([
      ["a", { ok: true, stats: { CombinedDPS: 150, Life: 1000, TotalEHP: 5000 } }],
      ["b", { ok: true, stats: { CombinedDPS: 120, Life: 1300, TotalEHP: 6000 } }],
      ["c", { ok: true, stats: { CombinedDPS: 100.5, Life: 1000, TotalEHP: 5010 } }],
      ["d", { ok: false, error: "boom" }],
    ]),
    guideResults: new Map([[FAIR_ID, { ok: true, stats: { CombinedDPS: 300, Life: 1500, TotalEHP: 8000 } }]]),
  });
  assert.deepEqual(report.damage.map((l) => l.id), ["a", "b"]);
  assert.deepEqual(report.defence.map((l) => l.id), ["b"]);
  assert.equal(Math.round(report.other.dpsPct), 200 - 50 - 20);
  assert.equal(report.extraPassives, 3);
  assert.deepEqual(report.errors, ["d: boom"]);
});

test("closed gaps: lines from the last report that aren't gaps any more", () => {
  const l = (id: string, dpsPct: number) => ({ id, title: id, delta: { dpsPct, lifePct: 0, life: 0, ehpPct: 0 } }) as never;
  const closed = closedGaps({ damage: [l("gear:Gloves", 31), l("skill:Cyclone", 12)], defence: [] }, { damage: [l("skill:Cyclone", 5)], defence: [] }, "2026-12-19");
  assert.deepEqual(closed.map((x) => [x.id, x.dpsPct]), [["gear:Gloves", 31]]);
  assert.deepEqual(closedGaps(undefined, { damage: [], defence: [] }, "x"), []);
});
