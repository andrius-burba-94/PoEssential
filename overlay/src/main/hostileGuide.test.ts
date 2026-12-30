import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseBuildXml, setGame, type PobBuild } from "@poe-build-checker/importer";
import { GuideState, guideNotes, readByOlderVersion } from "./guide.js";
import { treesInBuild } from "./pob/managed.js";
import { SettingsStore } from "./store.js";

/**
 * Guides written to break the app (security scan 2026-12-30). A guide is saved and read again at
 * every start, before there is a window to replace it from.
 */
const fixture = readFileSync(fileURLToPath(new URL("../../../importer/tests/fixtures/pob-testbuilds/Generals-Perforate-Zerker.xml", import.meta.url)), "utf8");

async function inFolder(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "poess-hostile-"));
  const error = console.error;
  console.error = () => undefined; // these tests make it log
  try {
    await run(dir);
  } finally {
    console.error = error;
    setGame("poe1");
    rmSync(dir, { recursive: true, force: true });
  }
}
const shown = (g: GuideState) => g.settingsState("Ctrl+D", false);
const timed = (fn: () => void) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};
const SOON = 3000;
/** A build whose gear throws, whatever the reason: the known ways to write one are closed. */
const broken = (): PobBuild => Object.defineProperty({ ...parseBuildXml(fixture) }, "itemSets", { get: () => { throw new TypeError("boom"); } });

test("names of built-in properties in a guide: it's imported, shown and there again after a restart", async () => {
  for (const [game, root] of [["poe2", "PathOfBuilding2"], ["poe1", "PathOfBuilding"]] as const) {
    await inFolder(async (dir) => {
      setGame(game);
      const xml = `<${root}><Items><Item id="1">Rarity: UNIQUE\nconstructor\nLeather Belt\nImplicits: 0</Item><Item id="2">Rarity: RARE</Item>
        <Item id="3">Rarity: RARE\nA\nRuby Ring\nImplicits: 0\n(0.${"0".repeat(150)}-1)% increased Fire Damage</Item>
        <ItemSet id="1"><Slot name="Belt" itemId="1"/><Slot name="constructor" itemId="2"/><Slot name="toString" itemId="3"/><Slot name="Ring 1" itemId="3"/></ItemSet></Items></${root}>`;
      await new GuideState(new SettingsStore(dir)).importGuide(xml);
      const restarted = new GuideState(new SettingsStore(dir));
      assert.deepEqual(shown(restarted).guide?.slots.map((s) => s.slot), ["Ring 1", "Belt"]);
      // The windows get these over IPC, which can't send a function.
      assert.doesNotThrow(() => structuredClone([shown(restarted), restarted.editorState()]));
    });
  }
});

test("a small build full of slots, gems, sets and notes is imported and shown in moments, and again at the start", async () => {
  await inFolder(async (dir) => {
    setGame("poe2");
    const many = (n: number, one: (i: number) => string) => Array.from({ length: n }, (_, i) => one(i)).join("");
    const notes = JSON.stringify([{ id: "stage", blocks: Array.from({ length: 150 }, (_, b) => ({ kind: "p", text: Array.from({ length: 200 }, (_, i) => ({ name: `n${b}-${i}` })) })) }]).replace(/"/g, "&quot;");
    const lines = many(16_000, (i) => `${String.fromCharCode(0x4e00 + i)}\n`);
    const xml = `<PathOfBuilding2><Items><Item id="1">Rarity: RARE\nA\nRuby Ring\nImplicits: 0\n${lines}</Item><ItemSet id="1" title="${"T".repeat(100_000)}">${many(20_000, (i) => `<Slot name="S${i}" itemId="${1 + (i % 2)}"/>`)}</ItemSet></Items>
      <Skills><SkillSet id="1">${many(30, () => `<Skill enabled="true">${'<Gem nameSpec="a"/>'.repeat(3000)}</Skill>`)}</SkillSet></Skills>
      <Tree><Spec title="x{${many(50_000, (i) => `${i.toString(36)},`)}}"/></Tree><PoEssentialNotes><Stage trees="1">${notes}</Stage></PoEssentialNotes></PathOfBuilding2>`;
    const guide = new GuideState(new SettingsStore(dir));
    const t = performance.now();
    await guide.importGuide(xml);
    const state = shown(guide);
    assert.ok(performance.now() - t < SOON, `import took ${Math.round(performance.now() - t)} ms`);
    assert.ok(timed(() => shown(new GuideState(new SettingsStore(dir)))) < SOON);
    assert.ok(JSON.stringify(state).length < 5_000_000);
    assert.equal(state.guide!.loadouts.length <= 200, true);
  });
});

test("a guide that can't be used isn't saved: the one before it stays, also after a restart", async () => {
  await inFolder(async (dir) => {
    const guide = new GuideState(new SettingsStore(dir));
    await guide.importGuide(fixture);
    const before = shown(guide).guide!;
    const adopt = (guide as unknown as { adopt(res: unknown, input: string): void }).adopt.bind(guide);
    assert.throws(() => adopt({ build: broken(), xml: "<broken/>", hash: "broken", source: { kind: "xml" } }, ""), /your guide wasn't changed/);
    assert.deepEqual(shown(guide).guide, before);
    assert.deepEqual(shown(new GuideState(new SettingsStore(dir))).guide, before);
  });
});

test("an update of a followed guide that can't be used leaves the guide as it is", async () => {
  await inFolder(async (dir) => {
    const guide = new GuideState(new SettingsStore(dir));
    await guide.importGuide(fixture);
    const cur = new SettingsStore(dir).get().guide!;
    const takeUpdate = (guide as unknown as { takeUpdate(cur: unknown, res: unknown, at: string): void }).takeUpdate.bind(guide);
    assert.throws(() => takeUpdate(cur, { build: broken(), xml: "<broken/>", hash: "broken" }, new Date().toISOString()));
    assert.equal(new SettingsStore(dir).get().guide!.hash, cur.hash);
    assert.ok(shown(guide).guide!.slots.length > 0);
  });
});

test("a saved guide that can't be used doesn't stop the app: it starts, says so and takes another guide", async () => {
  await inFolder(async (dir) => {
    await new GuideState(new SettingsStore(dir)).importGuide(fixture);
    // At the start, working out the loadout fails.
    const { refresh } = GuideState.prototype;
    GuideState.prototype.refresh = function (this: GuideState) {
      if (this.build) throw new TypeError("boom");
      refresh.call(this);
    };
    let started: GuideState;
    try {
      started = new GuideState(new SettingsStore(dir));
    } finally {
      GuideState.prototype.refresh = refresh;
    }
    assert.equal(shown(started).guide, undefined);
    await started.importGuide(fixture);
    assert.ok(shown(started).guide);
    // Later, drawing it does.
    started.build = broken();
    assert.equal(shown(started).guide, undefined);
    assert.match(shown(started).lastError!, /can't show your guide/);
  });
});

test("text that looks like very many unfinished tags is read in moments", () => {
  const xml = `<PathOfBuilding><!--${"<Spec".repeat(1_500_000)}--><Tree><Spec treeVersion="3_29" nodes=""/></Tree></PathOfBuilding>`;
  assert.ok(timed(() => assert.deepEqual(treesInBuild(xml, ["3_28", "3_29"]), ["3_29"])) < SOON);
  const guide = { input: "https://mobalytics.gg/poe-2/builds/x", sourceLabel: "", hash: "h", importedAt: "", xml: `<PathOfBuilding2><Notes><![CDATA[${"<Build ".repeat(300_000)}]]></Notes></PathOfBuilding2>` };
  assert.ok(timed(() => readByOlderVersion(guide)) < SOON);
});

test("an author's note finds each of the slots that hold the item it names", () => {
  const notes = [{ id: "gear" as const, title: "Gear", blocks: [{ kind: "p" as const, text: [{ name: "goldrim" }, " and ", { name: "Ruby Ring" }] }] }];
  const build = { ...parseBuildXml(fixture), treeSpecs: [{ index: 1, title: "A", nodes: [], masteryEffects: [], jewels: {}, guideNotes: notes }] } as PobBuild;
  const slots = [["Helmet", "Goldrim, Leather Cap", "UNIQUE"], ["Ring 1", "Ruby Ring", "RARE"], ["Ring 2", "Ruby Ring", "RARE"]].map(([slot, item, rarity]) => ({ slot: slot!, item: item!, rarity: rarity! }));
  const said = guideNotes(build, { ...build.loadouts[0]!, treeSpecIndex: 1 }, slots, [])!.sections[0]!.blocks[0]!.text;
  assert.deepEqual(said.map((r) => (typeof r === "string" ? r : r.slots)), [["Helmet"], " and ", ["Ring 1", "Ring 2"]]);
});
