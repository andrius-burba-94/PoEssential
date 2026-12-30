import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Character } from "../character.js";
import type { GapSnapshot, WhatIf } from "../pob/engine.js";
import type { GapLine } from "./report.js";
import { GapStore, GuideGapService, slim } from "./service.js";

test("guide-gap.json stays small, whatever a guide names its items, and a huge one isn't loaded", () => {
  const dir = mkdtempSync(join(tmpdir(), "poessential-gap-"));
  try {
    const line = (id: string) => ({ id, kind: "item", title: "T".repeat(3_000_000), subtitle: "S".repeat(3_000_000), delta: {}, before: {}, after: {}, parts: [], notes: [] }) as unknown as GapLine;
    const file = join(dir, "gap.json");
    const store = new GapStore(file);
    store.set("a", { last: slim({ damage: [line("item:Ring 1"), line("x".repeat(5000))], defence: Array.from({ length: 1000 }, (_, i) => line(`item:${i}`)) }), skipped: [], closed: [], hunted: [] });
    assert.ok(statSync(file).size < 200_000, `${statSync(file).size} bytes`);
    assert.deepEqual(new GapStore(file).get("a").last!.damage.map((l) => l.id), ["item:Ring 1"]);
    writeFileSync(file, `{"a":{"skipped":["${"x".repeat(9_000_000)}"]}}`);
    assert.deepEqual(new GapStore(file).get("a").skipped, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the report's gems have their cards, also when the report opens again from the cache", async () => {
  const dir = mkdtempSync(join(tmpdir(), "poessential-gap-"));
  const gem = (level: number) => ({ name: "Ice Shot", effectId: "IceShotPlayer", level, quality: 0, enabled: true, support: false });
  const snap = (level: number): GapSnapshot => ({
    ok: true, items: [], nodes: [], config: {}, mainSkill: "Ice Shot", mainGroup: 1, stats: { CombinedDPS: level * 10, Life: 1000, TotalEHP: 2000 },
    groups: [{ index: 1, enabled: true, actives: ["Ice Shot"], gems: [gem(level)] }],
  });
  let loaded = "";
  const engine = {
    loadCharacter: async (xml: string) => ((loaded = xml), { ok: true }),
    applyDps: async () => ({ ok: true }),
    gapSnapshot: async () => snap(loaded === "guide" ? 20 : 12),
    gapNodeGroups: async () => ({ ok: true, groups: [], rest: [], masteries: [], extra: [] }),
    whatIfBatch: async (list: WhatIf[]) => ({ ok: true, results: list.map((w) => ({ id: w.id, ok: true, stats: { CombinedDPS: 200, Life: 1000, TotalEHP: 2000 } })) }),
    stop: () => undefined,
  };
  const target = (id: string) => ({ kind: id, label: id, xml: id, hash: id });
  const character = {
    treeTargets: () => ({ guide: target("guide"), character: target("character") }),
    pobDir: () => "pob", active: () => ({ id: "c" }), dpsFocus: () => ({ mode: "full" }), newEngine: () => engine,
  } as unknown as Character;
  const service = new GuideGapService(character, new GapStore(join(dir, "gap.json")), () => undefined, () => undefined);
  try {
    assert.deepEqual(service.gems(), []);
    const first = await service.run();
    assert.equal(first.error, undefined);
    const names = () => service.gems().map((g) => `${g.name} ${g.level}`);
    assert.ok(names().includes("Ice Shot 20"));
    await service.run(); // the window opens again: the cached report
    assert.ok(names().includes("Ice Shot 20"));
  } finally {
    service.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
