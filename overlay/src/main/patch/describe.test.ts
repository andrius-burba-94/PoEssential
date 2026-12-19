import assert from "node:assert/strict";
import { test } from "node:test";
import { camelWords, describeChange, statWords } from "./describe.js";

test("describe: unique mods with new numbers read as was → now, PoB's markers dropped", () => {
  const p = describeChange("unique", "Carnage Heart\n{variant:3}(25-50)% increased Damage while Leeching\nOld line", "Carnage Heart\n{variant:3}50% increased Damage while Leeching\nNew line here");
  assert.deepEqual(p, [
    { was: "(25-50)% increased Damage while Leeching", now: "50% increased Damage while Leeching" },
    { was: "Old line" },
    { now: "New line here" },
  ]);
});

test("describe: a skill's stats, gem levels, types and description as sentences", () => {
  const oldText = [
    'skills["X"] = {',
    'description = "Lunge at a target and skewers them.",',
    "skillTypes = { [SkillType.Attack] = true, [SkillType.Trappable] = true, },",
    "castTime = 1,",
    '{ "alchemists_boon_attack_speed_granted_+%_during_life_flask", 1, {  } },',
    '"quality_display_barrage_is_gem",',
    "[1] = { baseMultiplier = 0.5, levelRequirement = 0, cost = { Mana = 5, }, },",
    "[2] = { baseMultiplier = 0.55, levelRequirement = 3, cost = { Mana = 6, }, },",
  ].join("\n");
  const newText = [
    'skills["X"] = {',
    'description = "Lunge at a target and skewer them.",',
    "skillTypes = { [SkillType.Attack] = true, [SkillType.MeleeSingleTarget] = true, },",
    "castTime = 0.8,",
    '{ "alchemists_boon_attack_speed_granted_+%_during_life_flask", 0.6, {  } },',
    "[1] = { additionalAttackTime = 0.15, baseMultiplier = 0.5, levelRequirement = 0, cost = { Mana = 5, }, },",
    "[2] = { additionalAttackTime = 0.15, baseMultiplier = 0.6, levelRequirement = 3, cost = { Mana = 6, }, },",
  ].join("\n");
  assert.deepEqual(describeChange("skill", oldText, newText, 20).map((x) => x.note), [
    "alchemists boon attack speed granted % increased during life flask: 1 → 0.6",
    "No longer has quality display barrage is gem",
    "Numbers per gem level changed (levels 1–2): base multiplier; new: additional attack time",
    "Its description was reworded",
    "Skill types: added melee single target; removed trappable",
    "Cast time: 1 → 0.8",
  ]);
});

test("describe: a base's tags and variants; long lists are cut with a count", () => {
  const p = describeChange("base", 'tags = { axe = true, onehand = true, },\nvariantList = { "Blink", "Mirage Archer", },', 'tags = { axe = true, karui_basetype = true, onehand = true, },\nvariantList = { "Blink", "Projected Mirage", "Grim Bargain", },');
  assert.deepEqual(p.map((x) => x.note), ["Tags: added karui basetype", "Variants: added Projected Mirage, Grim Bargain; removed Mirage Archer"]);
  const many = describeChange("unique", Array.from({ length: 9 }, (_, i) => `Mod ${i}`).join("\n"), "", 4);
  assert.equal(many.length, 4);
  assert.deepEqual(many[3], { note: "and 6 more changes" });
});

test("words: stat ids and Lua names", () => {
  assert.equal(statWords("base_skill_effect_duration"), "skill effect duration");
  assert.equal(camelWords("MeleeSingleTarget"), "melee single target");
  assert.equal(camelWords("additionalAttackTime"), "additional attack time");
});
