import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applyChoice, decideUpdate, readUpdatePrefs, REMIND_LATER_MS, writeUpdatePrefs } from "./updatePrefs.js";

const NOW = 1_800_000_000_000;

test("a new version is asked about", () => {
  assert.equal(decideUpdate("1.2.0", {}, NOW), "ask");
});

test("Skip this version: quiet for that version, asked again for the next", () => {
  const p = applyChoice({}, "1.2.0", "skip", NOW);
  assert.equal(decideUpdate("1.2.0", p, NOW), "quiet");
  assert.equal(decideUpdate("1.2.0", p, NOW + 10 * REMIND_LATER_MS), "quiet");
  assert.equal(decideUpdate("1.3.0", p, NOW), "ask");
});

test("Remind me later: quiet for a day, then asked again", () => {
  const p = applyChoice({}, "1.2.0", "remind", NOW);
  assert.equal(decideUpdate("1.2.0", p, NOW + 1000), "quiet");
  assert.equal(decideUpdate("1.3.0", p, NOW + 1000), "quiet");
  assert.equal(decideUpdate("1.2.0", p, NOW + REMIND_LATER_MS), "ask");
});

test("Not now: downloads quietly, even after a restart; a newer version asks again", () => {
  const p = applyChoice(applyChoice({}, "1.2.0", "skip", NOW), "1.2.0", "later", NOW);
  assert.equal(p.skipped, undefined);
  assert.equal(decideUpdate("1.2.0", p, NOW), "download");
  assert.equal(decideUpdate("1.3.0", p, NOW), "ask");
});

test("answering clears an earlier reminder", () => {
  const p = applyChoice(applyChoice({}, "1.2.0", "remind", NOW), "1.2.0", "install", NOW);
  assert.equal(p.remindAfter, undefined);
});

test("update.json: round trip, bad values dropped, missing file is empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "poess-update-"));
  const file = join(dir, "update.json");
  assert.deepEqual(readUpdatePrefs(file), {});
  writeUpdatePrefs(file, { skipped: "1.2.0", remindAfter: NOW });
  assert.deepEqual(readUpdatePrefs(file), { skipped: "1.2.0", remindAfter: NOW });
  writeFileSync(file, JSON.stringify({ skipped: "../evil", installLater: 3, remindAfter: "soon" }));
  assert.deepEqual(readUpdatePrefs(file), {});
  writeFileSync(file, "not json");
  assert.deepEqual(readUpdatePrefs(file), {});
});
