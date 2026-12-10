import assert from "node:assert/strict";
import { test } from "node:test";
import type { SlotTarget } from "@poe-build-checker/importer";
import { gearName, targetSummary } from "./guide.js";

test("guide gear names: bases for rares, names for uniques, no PoB placeholder", () => {
  assert.equal(gearName({ name: "New Item", baseType: "Amethyst Ring", rarity: "RARE" }), "Amethyst Ring");
  assert.equal(gearName({ name: "Dusk Coil", baseType: "Amethyst Ring", rarity: "RARE" }), "Amethyst Ring");
  assert.equal(gearName({ name: "Goldrim", baseType: "Leather Cap", rarity: "UNIQUE" }), "Goldrim, Leather Cap");
  assert.equal(gearName({ name: "Iron Ring", rarity: "NORMAL" }), "Iron Ring");
  assert.equal(gearName({ name: "New Item", rarity: "RARE" }), "Item");
});

test("hover card summary of a slot's targets", () => {
  const t: SlotTarget = {
    slot: "Ring 1",
    source: "guide",
    baseTypes: ["Amethyst Ring"],
    stats: [
      { key: "a", label: "+# to maximum Life", name: "Life", unit: "", min: 70, priority: "must" },
      { key: "b", label: "+#% to Cold Resistance", name: "Cold Resistance", unit: "%", min: 30, priority: "nice" },
      { key: "c", label: "+#% to Fire Resistance", name: "Fire Resistance", unit: "%", min: 20, max: 40, priority: "nice" },
    ],
    niceAtLeast: 1,
  };
  assert.deepEqual(targetSummary(t, false), {
    bases: ["Amethyst Ring"],
    must: ["Life 70+"],
    nice: ["Cold Resistance 30%+", "Fire Resistance 20–40%"],
    niceAtLeast: 1,
    edited: false,
  });
});

test("own-list mode still shows the guide's targets on the gear view, marked as reference", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { SettingsStore } = await import("./store.js");
  const { GuideState } = await import("./guide.js");
  const dir = mkdtempSync(join(tmpdir(), "poess-guide-"));
  try {
    const guide = new GuideState(new SettingsStore(dir));
    const fixture = fileURLToPath(new URL("../../../importer/tests/fixtures/pob-testbuilds/Generals-Perforate-Zerker.xml", import.meta.url));
    await guide.importGuide(readFileSync(fixture, "utf8"));
    const withTargets = (s: ReturnType<typeof guide.settingsState>) => (s.guide?.slots ?? []).filter((x) => x.target);
    const inGuideMode = withTargets(guide.settingsState("Ctrl+D", false));
    assert.ok(inGuideMode.length > 0);
    assert.ok(inGuideMode.every((x) => !x.target!.reference));
    guide.setMode("custom");
    const inOwnMode = withTargets(guide.settingsState("Ctrl+D", false));
    assert.equal(inOwnMode.length, inGuideMode.length);
    assert.ok(inOwnMode.every((x) => x.target!.reference === true));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
