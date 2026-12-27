import assert from "node:assert/strict";
import { test } from "node:test";
import type { Impact } from "./pob/impact.js";
import { decideVerdict, statName, type GuideFacts } from "./verdict.js";

const impact = (dpsPct: number, ehpPct = 0, bad?: string): Impact => ({
  slot: "Ring 1",
  rows: [],
  unchanged: [],
  resistances: [],
  warnings: bad ? [{ text: bad, bad: true }] : [{ text: "All requirements still met.", bad: false }],
  summary: "",
  metrics: { dpsLabel: "DPS", dpsPct, ehpPct, lifeDelta: 0 },
});
const guide = (level: GuideFacts["level"], extra: Partial<GuideFacts> = {}): GuideFacts => ({ level, matched: 2, total: 4, craftable: [], ...extra });

test("stat names read naturally", () => {
  assert.equal(statName("+# to Intelligence"), "Intelligence");
  assert.equal(statName("#% increased Attack Speed"), "Attack Speed");
  assert.equal(statName("+# to maximum Life"), "Life");
});

test("guide unique: keep with roll quality", () => {
  assert.deepEqual(decideVerdict(guide("unique", { rollQuality: 0.83 }), undefined, false), { action: "keep", title: "Keep", reason: "Guide unique · rolls 83%", tone: "ok" });
});

test("strong match keeps, but a big DPS loss turns it into maybe", () => {
  assert.equal(decideVerdict(guide("strong"), impact(20), false).reason, "Matches the guide · +20% DPS");
  const v = decideVerdict(guide("strong"), impact(-43), false);
  assert.equal(v.action, "maybe");
  assert.equal(v.reason, "Matches the guide · but costs 43% DPS");
});

test("usable with a craftable missing stat says what to craft", () => {
  const v = decideVerdict(guide("usable", { craftable: ["+# to Intelligence"] }), impact(1), false);
  assert.deepEqual([v.action, v.reason], ["craft", "Craft Intelligence to match the guide"]);
});

test("the ring case from the critique no longer contradicts itself", () => {
  // Guide 2/4 'usable', PoB DPS -43% because the replaced ring held a gem.
  const v = decideVerdict(guide("usable"), impact(-43, 8.7, "This ring can't have sockets, and your Temporal Chains gems are in this slot."), false);
  assert.equal(v.action, "skip");
  assert.equal(v.reason, "2 of 4 guide stats · can't hold your gem links");
});

test("own-list wording doesn't mention a guide", () => {
  assert.equal(decideVerdict(guide("weak", { matched: 1, custom: true }), undefined, false).reason, "Only 1 of 4 of your stats");
  assert.equal(decideVerdict(guide("strong", { custom: true }), undefined, false).reason, "Matches your targets");
});

test("a fixable link shortfall is a note, not a skip", () => {
  const imp = impact(8);
  imp.warnings = [{ text: "Needs 6 linked sockets for your Cyclone; it has a 4-link. Fixable with Orbs of Fusing (or the bench).", bad: false, fix: true }];
  const v = decideVerdict(guide("strong"), imp, false);
  assert.equal(v.action, "keep");
  assert.match(v.reason, /needs a 6-link$/);
});

test("weak guide match can still be an upgrade for the character", () => {
  assert.equal(decideVerdict(guide("weak"), impact(12), false).action, "keep");
  assert.equal(decideVerdict(guide("weak", { matched: 0 }), impact(-12), false).reason, "None of the guide's stats · costs 12% DPS");
});

const resDrop = (dpsPct: number, ehpPct: number, name: string, before: number, after: number): Impact => {
  const imp = impact(dpsPct, ehpPct);
  imp.warnings = [{ text: `${name} resistance drops below the cap: ${before}% → ${after}%.`, bad: true, res: { name, before, after } }];
  return imp;
};

test("a big res drop below the cap is named in the verdict", () => {
  const v = decideVerdict(guide("strong"), resDrop(0, 2, "Cold", 76, 64), false);
  assert.equal(v.reason, "Matches the guide · but cold res drops to 64%");
  assert.equal(decideVerdict(guide("usable", { matched: 3, total: 5 }), resDrop(4.8, 1.1, "Lightning", 75, 61), false).action, "skip");
});

test("a small res drop holds an upgrade at maybe and says which res", () => {
  const v = decideVerdict(guide("usable", { matched: 3, total: 5 }), resDrop(4.8, 1.1, "Lightning", 75, 71), false);
  assert.deepEqual([v.action, v.reason], ["maybe", "3 of 5 guide stats · +4.8% DPS, but lightning res drops to 71%"]);
  assert.deepEqual(
    [decideVerdict(guide("strong"), resDrop(0, 2, "Cold", 76, 67), false).action, decideVerdict(guide("strong"), resDrop(0, 2, "Cold", 76, 67), false).reason],
    ["maybe", "Matches the guide · cold res drops to 67%"],
  );
  assert.equal(decideVerdict(undefined, resDrop(12, 0, "Fire", 75, 70), false).reason, "Upgrade for your character · +12% DPS, but fire res drops to 70%");
  // The numbers still decide a clear loss.
  assert.equal(decideVerdict(guide("usable"), resDrop(-15, 0, "Fire", 75, 70), false).action, "skip");
});

test("no guide: PoB alone decides; pending shows checking", () => {
  assert.equal(decideVerdict(undefined, undefined, true).action, "pending");
  assert.equal(decideVerdict(undefined, impact(15), false).reason, "Upgrade for your character · +15% DPS");
  assert.equal(decideVerdict(undefined, impact(-1, 0.5), false).action, "maybe");
  assert.equal(decideVerdict(undefined, impact(0, 0, "Your DPS drops to 0: your main skill can't be used with this item."), false).reason, "Worse for your character · your skill can't use it");
});

test("a skipped ring says why for each hand", () => {
  const left = impact(5.8, -12, "Not enough Strength: 43 of 46 (for War Banner).");
  const right = impact(-29, -5.1);
  const skip = decideVerdict(guide("weak", { matched: 0 }), right, false, [left, right]);
  assert.deepEqual([skip.action, skip.reason], ["skip", "Left: not enough Strength · Right: costs 29% DPS"]);
  assert.equal(decideVerdict(guide("weak", { matched: 0 }), right, false, [right, right]).reason, "Either hand: costs 29% DPS");
  // One hand is fine: the guide's reason stands, and a ring worth keeping isn't touched.
  assert.equal(decideVerdict(guide("weak"), impact(1.7, 2.8), false, [impact(-20, 0), impact(1.7, 2.8)]).reason, decideVerdict(guide("weak"), impact(1.7, 2.8), false).reason);
  assert.equal(decideVerdict(guide("strong"), impact(12), false, [impact(-20), impact(12)]).action, "keep");
});

test("a build with a third ring slot: every slot counts", () => {
  const weak = guide("weak", { matched: 0 });
  const [a, b, c] = [impact(-71), impact(-10), impact(-25)];
  const reason = (...pair: Impact[]) => decideVerdict(weak, b, false, pair).reason;
  assert.equal(reason(a, b, c), "Left: costs 71% DPS · Right: costs 10% DPS · Third: costs 25% DPS");
  assert.equal(reason(b, a, b), "Left and third: costs 10% DPS · Right: costs 71% DPS");
  assert.equal(reason(b, b, b), "Any ring slot: costs 10% DPS");
  // Free in the third slot: not a Skip, though it costs DPS in the other two.
  const third = impact(0, 15);
  const v = decideVerdict(weak, third, false, [a, b, third]);
  assert.notEqual(v.action, "skip");
  assert.match(v.reason, /\+15% EHP/);
});

test("a skipped weapon names the main hand and the off hand", () => {
  const at = (slot: string, dps: number) => ({ ...impact(dps), slot });
  const main = at("Weapon 1", -40);
  const off = at("Weapon 2", -12);
  assert.equal(decideVerdict(guide("weak", { matched: 0 }), off, false, [main, off]).reason, "Main hand: costs 40% DPS · Off hand: costs 12% DPS");
});
