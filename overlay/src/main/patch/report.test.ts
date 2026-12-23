import assert from "node:assert/strict";
import { test } from "node:test";
import type { DataChange } from "./data.js";
import { assemblePatch, changedCodeFiles, lineId, passiveChanges, type PatchInput } from "./report.js";

const def = (text: string, file = "Data/Skills/act_int.lua") => ({ id: "x", file, text });
const change = (kind: DataChange["kind"], id: string, name: string): DataChange => ({ kind, id, name, old: def("a"), new: def("b"), lines: [{ old: "damage 10", new: "damage 8" }] });

const base: Omit<PatchInput, "putBack"> = {
  game: "poe1", oldVersion: "2.69.0", newVersion: "2.70.0", source: "character", label: "Me",
  oldStats: { CombinedDPS: 1000, Life: 5000, TotalEHP: 20000 },
  newStats: { CombinedDPS: 800, Life: 5000, TotalEHP: 19000 },
  dataChanges: [change("skill", "Fireball", "Fireball"), change("skill", "Spark", "Spark"), change("unique", "Headhunter", "Headhunter")],
  passiveChanges: [{ node: 7, name: "Heart of Flame", oldSd: ["20% increased Fire Damage"], newSd: ["15% increased Fire Damage"] }],
  miscChanged: true,
  codeFiles: ["CalcOffence"],
};

test("report: each change's own number, no-effect changes set apart, the rest is Other", () => {
  const fireball = { name: "Fireball", skillId: "Fireball", level: 20, key: "k", support: false, enabled: true };
  const r = assemblePatch({
    ...base,
    gems: new Map([["Fireball", fireball], ["Headhunter", { ...fireball, name: "Headhunter" }]]),
    putBack: new Map([
      // With the old Fireball the build had 940: the Fireball nerf costs 800/940.
      [lineId.data(base.dataChanges[0]!), { ok: true, stats: { CombinedDPS: 940, Life: 5000, TotalEHP: 19000 } }],
      [lineId.data(base.dataChanges[1]!), { ok: true, stats: { CombinedDPS: 800, Life: 5000, TotalEHP: 19000 } }],
      [lineId.data(base.dataChanges[2]!), { ok: false, error: "boom" }],
      [lineId.passive(7), { ok: true, stats: { CombinedDPS: 820, Life: 5000, TotalEHP: 19000 } }],
      [lineId.misc, { ok: true, stats: { CombinedDPS: 800, Life: 5000, TotalEHP: 19500 } }],
    ]),
  });
  assert.equal(r.dpsLabel, "DPS");
  assert.equal(Math.round(r.total.dpsPct), -20);
  assert.deepEqual(r.lines.map((l) => [l.name, Math.round(l.delta.dpsPct * 10) / 10]), [
    ["Fireball", -14.9],
    ["The game's numbers (life per level, monster stats, constants)", 0],
    ["Heart of Flame", -2.4],
  ]);
  assert.deepEqual(r.lines[2]!.changes, [{ old: "20% increased Fire Damage", new: "15% increased Fire Damage" }]);
  assert.deepEqual(r.lines[2]!.points, [{ was: "20% increased Fire Damage", now: "15% increased Fire Damage" }]);
  assert.deepEqual(r.noEffect.map((n) => [n.kind, n.name, n.changes]), [["skill", "Spark", [{ old: "damage 10", new: "damage 8" }]]]);
  assert.equal(r.noEffect[0]!.points.length, 1);
  // Only a skill has a gem to show, and only when the build says which.
  assert.deepEqual(r.lines.map((l) => l.gem?.name), ["Fireball", undefined, undefined]);
  assert.equal(r.noEffect[0]!.gem, undefined);
  assert.deepEqual(r.errors, ["Headhunter: boom"]);
  assert.equal(Math.round(r.other.dpsPct * 10) / 10, Math.round((-20 + 14.9 + 2.4) * 10) / 10);
});

test("report: passives the new tree dropped get their own line, from the old engine", () => {
  const r = assemblePatch({
    ...base, dataChanges: [], passiveChanges: [], miscChanged: false,
    putBack: new Map(),
    removed: { names: ["Ancestral Might", "Life node"], without: { CombinedDPS: 900, Life: 4800, TotalEHP: 19000 } },
  });
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0]!.name, "2 passives no longer exist: refund and reallocate");
  assert.equal(Math.round(r.lines[0]!.delta.dpsPct), -10);
  assert.equal(r.lines[0]!.delta.life, -200);
});

test("passive changes: changed stat lines, and passives the new tree doesn't have", () => {
  const { changed, removed } = passiveChanges(
    { "1": { name: "A", sd: ["+10 to Strength"] }, "2": { name: "B", sd: ["x"] }, "3": { name: "C", sd: ["y"] } },
    { "1": { name: "A", sd: ["+12 to Strength"] }, "2": { name: "B", sd: ["x"] } },
  );
  assert.deepEqual(changed.map((c) => c.name), ["A"]);
  assert.deepEqual(removed, [{ node: 3, name: "C" }]);
});

test("code files: PoB's Modules and Classes that changed", () => {
  const m = (sha: string) => `<File name="Modules/CalcOffence.lua" sha1="${sha}" /><File name="Classes/Item.lua" sha1="aa" /><File name="Data/Misc.lua" sha1="${sha}" />`;
  assert.deepEqual(changedCodeFiles(m("11"), m("22")), ["CalcOffence"]);
});
