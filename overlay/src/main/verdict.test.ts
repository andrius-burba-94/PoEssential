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

test("res cap warnings are named in the verdict", () => {
  const v = decideVerdict(guide("strong"), impact(0, 2, "Cold resistance drops below the cap: 76% → 67%."), false);
  assert.equal(v.reason, "Matches the guide · but cold res below cap");
});

test("no guide: PoB alone decides; pending shows checking", () => {
  assert.equal(decideVerdict(undefined, undefined, true).action, "pending");
  assert.equal(decideVerdict(undefined, impact(15), false).reason, "Upgrade for your character · +15% DPS");
  assert.equal(decideVerdict(undefined, impact(-1, 0.5), false).action, "maybe");
  assert.equal(decideVerdict(undefined, impact(0, 0, "Your DPS drops to 0: your main skill can't be used with this item."), false).reason, "Worse for your character · your skill can't use it");
});
