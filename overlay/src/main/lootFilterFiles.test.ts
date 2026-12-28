import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { setGame as setImporterGame } from "@poe-build-checker/importer";

// The service finds the app's folders through Electron: a stand-in that points at the source tree.
// Its code is fixed text; the folder reaches it as data, never as part of the code.
process.env.POESS_TEST_APP_DIR = fileURLToPath(new URL("../../", import.meta.url));
const ELECTRON_STUB = 'export const app = { isPackaged: false, getAppPath: () => process.env.POESS_TEST_APP_DIR, getPath: () => "." };';
registerHooks({
  resolve: (s, c, next) => (s === "electron" ? { url: "stub:electron", shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u === "stub:electron" ? { format: "module", shortCircuit: true, source: ELECTRON_STUB } : next(u, c)),
});
const { setGame } = await import("./game.js");
const { LootFilters } = await import("./lootFilterFiles.js");
const { SettingsStore } = await import("./store.js");

const root = mkdtempSync(join(tmpdir(), "poess-filter-"));
after(() => {
  rmSync(root, { recursive: true, force: true });
  setGame("poe1");
  setImporterGame("poe1");
});

const BUILD = { poe1: ["Vaal Regalia", "Amethyst Ring", "Hubris Circlet"], poe2: ["Gauze Wraps", "Gold Ring", "Crone Knife"] } as const;
/** The service over a game folder of its own, with a guide that can change stage. */
function setup(game: "poe1" | "poe2") {
  setGame(game);
  setImporterGame(game);
  const dir = join(root, `${game}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir);
  writeFileSync(join(dir, game === "poe2" ? "poe2_production_Config.ini" : "production_Config.ini"), "");
  writeFileSync(join(dir, "Mine.filter"), 'Hide\n\tBaseType "Scroll"\nShow\n');
  let settings: { lootFilter?: Record<string, unknown> } = { lootFilter: { folder: dir } };
  const store = { get: () => settings, update: (p: object) => void (settings = { ...settings, ...p }) } as unknown as InstanceType<typeof SettingsStore>;
  const stage = { bases: BUILD[game].slice(0, 2) as string[] };
  const filters = new LootFilters(store, () => ({ guide: { bases: stage.bases, uniques: [{ name: "Broken", base: "Greater" }] }, guideLabel: "a guide" }));
  return { dir, store, filters, stage, settings: () => settings.lootFilter!, file: () => filters.state().file, path: join(dir, "PoEssential.filter") };
}

for (const game of ["poe1", "poe2"] as const) {
  test(`filter file, ${game}: says when it is out of date, whatever changed`, () => {
    const s = setup(game);
    assert.equal(s.file(), "none");
    s.filters.write();
    assert.deepEqual([s.file(), s.filters.state().message], ["current", { text: "The filter is saved.", tone: "ok" }]);
    // Another strictness and back.
    s.filters.setOptions({ base: "neversink-3" });
    assert.equal(s.file(), "changed");
    s.filters.setOptions({ base: "neversink-2" });
    assert.equal(s.file(), "current");
    // Another guide stage, without touching this page: the saved message must not hide it.
    s.filters.write();
    s.stage.bases = [...BUILD[game]];
    assert.equal(s.file(), "changed");
    s.filters.write();
    assert.equal(s.filters.state().message?.text, "The filter is updated.");
    s.filters.setOptions({ look: { kind: "base", set: { size: 30 } } });
    assert.equal(s.file(), "changed");
    s.filters.setOptions({ look: { kind: "base", reset: true } });
    assert.equal(s.file(), "current");
    s.filters.setOptions({ fileName: "Other" });
    assert.equal(s.file(), "changed");
    s.filters.setOptions({ fileName: "" });
    delete s.settings().lastPrint;
    assert.equal(s.file(), "unknown", "made by an older version");
    rmSync(s.path);
    assert.equal(s.file(), "none");
  });

  test(`filter file, ${game}: the player's own filter underneath`, () => {
    const s = setup(game);
    const mine = join(s.dir, "Mine.filter");
    s.filters.setOptions({ base: "Mine.filter" });
    s.filters.write();
    assert.equal(s.file(), "current");
    assert.deepEqual(s.filters.state().examples?.maps.hides.map((x) => x.name), ["Scroll of Wisdom"]);
    const before = readFileSync(mine, "utf8");
    s.filters.setOptions({ fileName: "Mine" });
    s.filters.write();
    assert.equal(s.filters.state().message?.tone, "bad");
    assert.equal(readFileSync(mine, "utf8"), before, "never written over");
    s.filters.setOptions({ fileName: "" });
    // PoE2 copies it, so an edit there needs an update here; PoE1 imports it, so it doesn't.
    writeFileSync(mine, 'Hide\n\tClass "Rings"\nShow\n');
    assert.equal(s.file(), game === "poe2" ? "changed" : "current");
    rmSync(mine);
    assert.equal(s.file(), "changed", "gone: our file can't be up to date");
    assert.equal(s.filters.state().examples, undefined);
  });

  test(`filter file, ${game}: how everything else looks is written, previewed and kept after a restart`, () => {
    const s = setup(game);
    // Our own part has icons too: only the main filter's text counts here.
    const main = () => {
      const copy = readdirSync(s.dir).find((f) => f.startsWith("PoEssential base"));
      const text = readFileSync(copy ? join(s.dir, copy) : s.path, "utf8");
      return text.slice(text.indexOf("NeverSink's Indepth"));
    };
    const icons = (text: string) => [0, 1, 2].map((n) => (text.match(new RegExp(`^\\s*MinimapIcon ${n} `, "gm")) ?? []).length);
    s.filters.write();
    const [large, medium, small] = icons(main()) as [number, number, number];
    const orb = (e = s.filters.state().examples) => e!.maps.shows.find((d) => d.name === "Divine Orb")!.look;
    const size = orb().size!;
    // A slider being dragged: drawn, but nothing saved.
    assert.equal(orb(s.filters.previewAdjust({ labels: 80 })).size, Math.round(size * 0.8));
    assert.equal(s.file(), "current");
    s.filters.setOptions({ adjust: { icons: "bigger", labels: 80 } });
    assert.equal(s.file(), "changed");
    assert.equal(orb().size, Math.round(size * 0.8));
    s.filters.write();
    assert.equal(s.file(), "current");
    assert.deepEqual(icons(main()), [large + medium, small, 0]);
    // Another strictness keeps the settings; settings.json gives them back.
    s.filters.setOptions({ base: "neversink-3" });
    assert.deepEqual(s.filters.options().adjust, { icons: "bigger", beams: "same", labels: 80, sound: 100 });
    const kept = mkdtempSync(join(root, "store-"));
    new SettingsStore(kept).update({ lootFilter: s.settings() });
    assert.deepEqual(new SettingsStore(kept).get().lootFilter?.adjust, s.filters.options().adjust);
    s.filters.setOptions({ base: "neversink-2", adjust: null });
    s.filters.write();
    assert.deepEqual(icons(main()), [large, medium, small]);
    // The player's own filter: PoE2 copies it, PoE1 loads the file itself, which is never changed.
    writeFileSync(join(s.dir, "Mine.filter"), "Show\n\tSetFontSize 40\n");
    s.filters.setOptions({ base: "Mine.filter", adjust: { labels: 50, sound: 50 } });
    assert.equal(s.filters.options().adjust.labels, 100, "not a size the page offers");
    s.filters.setOptions({ adjust: { labels: 75 } });
    assert.equal(s.filters.state().adjustable, game === "poe2");
    assert.equal(orb().size, game === "poe2" ? 30 : 40);
    s.filters.write();
    assert.equal(readFileSync(s.path, "utf8").includes("SetFontSize 30"), game === "poe2");
    assert.equal(readFileSync(join(s.dir, "Mine.filter"), "utf8"), "Show\n\tSetFontSize 40\n");
  });

  test(`filter file, ${game}: names NeverSink's real version, leaves out names that aren't items`, () => {
    const s = setup(game);
    s.filters.write();
    const text = readFileSync(s.path, "utf8");
    const copy = game === "poe1" ? readFileSync(join(s.dir, readdirSync(s.dir).find((f) => f.startsWith("PoEssential base"))!), "utf8") : text;
    const said = /NeverSink's filter(?: for PoE2)? (\S+) \(Semi-strict/.exec(copy)?.[1];
    assert.equal(said, /^#\s*VERSION:\s*(\S+)/m.exec(copy)?.[1]);
    assert.ok(!text.includes('"Greater"') || text.indexOf('"Greater"') > text.indexOf("NeverSink's Indepth"));
    assert.deepEqual(s.filters.state().plan.unknown, ["Greater"]);
    if (game === "poe1") {
      rmSync(join(s.dir, readdirSync(s.dir).find((f) => f.startsWith("PoEssential base"))!));
      assert.equal(s.file(), "changed", "the file it imports is gone");
    }
    assert.ok(existsSync(s.path));
  });
}

test("a main filter saved as UTF-16 is read and copied as text", () => {
  const s = setup("poe2");
  writeFileSync(join(s.dir, "Mine.filter"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Hide\r\n\tClass "Rings"\r\n', "utf16le")]));
  s.filters.setOptions({ base: "Mine.filter" });
  assert.ok(s.filters.state().examples?.maps.hides.some((x) => x.cap === "Blue ring"));
  s.filters.write();
  assert.ok(readFileSync(s.path, "utf8").includes('Class "Rings"'));
});

test("bases picked by hand belong to the guide and character they were picked for", () => {
  const s = setup("poe2");
  const use = (p: object) => s.store.update(p);
  const picks = () => [s.filters.options().extra, s.filters.options().skipped];
  const link = { input: "https://example.com/guide", hash: "v1" };
  const chars = { characters: [{ id: "a" }, { id: "b" }], activeCharacterId: "a" };
  use({ guide: link, ...chars });
  s.filters.setBase("Winged Dagger", true);
  s.filters.setBase("Gauze Wraps", false);
  assert.deepEqual(picks(), [["Winged Dagger"], ["Gauze Wraps"]]);
  assert.deepEqual(s.filters.state().plan.picked, ["Winged Dagger"]);
  s.filters.write();
  // Another character, then another guide: neither has picks, and the file is out of date.
  const first = s.filters.state().picksFor;
  use({ activeCharacterId: "b" });
  assert.deepEqual(picks(), [[], []]);
  assert.notEqual(s.filters.state().picksFor, first);
  assert.equal(s.file(), "changed");
  s.filters.setBase("Hexed Blade", true);
  use({ guide: { input: "", hash: "code" }, activeCharacterId: "a" });
  assert.deepEqual(picks(), [[], []]);
  // Back again, with a newer version of the guide: the link is the same, so the picks are too.
  use({ guide: { ...link, hash: "v2" } });
  assert.deepEqual(picks(), [["Winged Dagger"], ["Gauze Wraps"]]);
  assert.equal(s.file(), "current");
  // Clearing only touches the pair in use.
  s.filters.clearPicks();
  assert.deepEqual(picks(), [[], []]);
  use({ activeCharacterId: "b" });
  assert.deepEqual(picks(), [["Hexed Blade"], []]);
  // A character that is gone: the app uses the first one, and so do the picks.
  use({ activeCharacterId: "gone" });
  assert.equal(s.filters.state().picksFor, first);
});
