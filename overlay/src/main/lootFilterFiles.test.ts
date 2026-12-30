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
const { LootFilters, writeAtomic } = await import("./lootFilterFiles.js");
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

test("rarities to highlight: saved, kept, and the file is out of date after a change", () => {
  const s = setup("poe2");
  assert.deepEqual(s.filters.options().rarities, ["Normal", "Magic", "Rare", "Unique"]);
  s.filters.write();
  s.filters.setOptions({ rarities: ["Rare", "Unique"] });
  assert.equal(s.file(), "changed");
  s.filters.write();
  assert.equal(s.file(), "current");
  // Our blocks come before the copy of the main filter.
  const ours = readFileSync(s.path, "utf8").split("# The rest of the filter")[0]!;
  assert.ok(/\tRarity Rare/.test(ours) && !/Normal|Magic/.test(ours));
  // Not a list: nothing changes. An empty list is none, and survives a restart.
  s.filters.setOptions({ rarities: "Rare" });
  assert.deepEqual(s.filters.options().rarities, ["Rare", "Unique"]);
  s.filters.setOptions({ rarities: [] });
  assert.deepEqual(s.filters.options().rarities, []);
  const kept = join(root, "rarities.json");
  new SettingsStore(kept).update({ lootFilter: s.settings() });
  assert.deepEqual(new SettingsStore(kept).get().lootFilter?.rarities, []);
});

test("a look for blue items alone: saved, kept, reset, and in the file", () => {
  const s = setup("poe2");
  s.filters.write();
  s.filters.setOptions({ look: { kind: "baseMagic", set: { border: "#5577ff" } } });
  assert.equal(s.file(), "changed");
  s.filters.write();
  const ours = readFileSync(s.path, "utf8").split("# The rest of the filter")[0]!;
  assert.match(ours, /\tRarity Magic\r\n[^#]*SetBorderColor 85 119 255 255/);
  assert.doesNotMatch(ours, /\tRarity Normal\r\n[^#]*SetBorderColor 85 119 255/);
  const kept = join(root, "looks.json");
  new SettingsStore(kept).update({ lootFilter: s.settings() });
  assert.deepEqual(new SettingsStore(kept).get().lootFilter?.looks, { baseMagic: { border: "#5577ff" } });
  s.filters.setOptions({ look: { kind: "baseMagic", reset: true } });
  assert.deepEqual(s.filters.options().looks, {});
});

test("reset all: takes back what was changed by hand, keeps what was chosen, and can be undone", () => {
  const s = setup("poe2");
  const use = (p: object) => s.store.update(p);
  const byHand = () => (({ colour, looks, adjust, extra, skipped }) => ({ colour, looks, adjust, extra, skipped }))(s.filters.options());
  const reset = () => s.filters.state().reset;
  use({ characters: [{ id: "a" }, { id: "b" }], activeCharacterId: "b" });
  s.filters.setBase("Hexed Blade", true);
  use({ activeCharacterId: "a" });
  const fresh = byHand();
  // Choices on the page aren't changes by hand.
  s.filters.setOptions({ base: "neversink-3", rarities: ["Rare"], tiersBelow: 1, tiersAbove: 0, plain: "crafting", levellingHide: { by: "names", names: ["Gold Ring"] }, fileName: "Bow", fromCharacter: true });
  assert.equal(reset(), "none");
  s.filters.write();
  const plain = readFileSync(s.path.replace("PoEssential", "Bow"), "utf8");
  const { colour: _c, looks: _l, adjust: _a, extra: _e, skipped: _s, ...chosen } = s.filters.options();

  s.filters.setOptions({ colour: "#ff0000", look: { kind: "baseMagic", set: { border: "#5577ff" } } });
  s.filters.setOptions({ adjust: { sound: 50 } });
  s.filters.setBase("Winged Dagger", true);
  s.filters.setBase("Gauze Wraps", false);
  const mine = byHand();
  assert.equal(reset(), "ready");
  s.filters.resetAll();
  assert.deepEqual(byHand(), fresh);
  assert.partialDeepStrictEqual(s.filters.options(), chosen);
  // The file is the one from before the changes again.
  assert.deepEqual([reset(), s.file()], ["undo", "current"]);
  s.filters.write();
  const undated = (text: string) => text.replace(/^#.*$/gm, "");
  assert.equal(undated(readFileSync(s.path.replace("PoEssential", "Bow"), "utf8")), undated(plain));

  // Undo after other choices: only what was reset comes back.
  s.filters.setOptions({ rarities: ["Rare", "Unique"] });
  s.filters.undoReset();
  assert.deepEqual(byHand(), mine);
  assert.deepEqual([reset(), s.filters.options().rarities, s.filters.options().base], ["ready", ["Rare", "Unique"], "neversink-3"]);

  // Undone while another character is open: the picks go back to theirs, and the other's stay.
  s.filters.resetAll();
  use({ activeCharacterId: "b" });
  assert.deepEqual(s.filters.options().extra, ["Hexed Blade"]);
  s.filters.undoReset();
  assert.deepEqual(s.filters.options().extra, ["Hexed Blade"]);
  use({ activeCharacterId: "a" });
  assert.deepEqual(byHand(), mine);

  // A new change by hand ends the undo, and it can't bring anything back over it.
  s.filters.resetAll();
  s.filters.setOptions({ colour: "#00ff00" });
  s.filters.undoReset();
  assert.deepEqual(byHand(), { ...fresh, colour: "#00ff00" });
});

test("reset bases: takes back only the bases picked by hand, and can be undone", () => {
  const s = setup("poe2");
  const use = (p: object) => s.store.update(p);
  const reset = () => [s.filters.state().picksReset, s.filters.state().reset];
  const picks = () => [s.filters.options().extra, s.filters.options().skipped];
  use({ characters: [{ id: "a" }, { id: "b" }], activeCharacterId: "a" });
  assert.deepEqual(reset(), ["none", "none"]);
  s.filters.setOptions({ colour: "#ff0000", look: { kind: "baseMagic", set: { border: "#5577ff" } }, adjust: { sound: 50 }, rarities: ["Rare"] });
  const { extra: _e, skipped: _s, ...others } = s.filters.options();
  s.filters.write();
  assert.deepEqual(reset(), ["none", "ready"]);
  s.filters.setBase("Winged Dagger", true);
  s.filters.setBase("Gauze Wraps", false);

  s.filters.resetPicks();
  assert.deepEqual(picks(), [[], []]);
  assert.partialDeepStrictEqual(s.filters.options(), others);
  // The highlights are as they were: the file is the one from before the picks.
  assert.deepEqual([reset(), s.file()], [["undo", "ready"], "current"]);
  // Pressed again with nothing to reset, the undo stays.
  s.filters.resetPicks();
  // Another character has nothing to undo, and can't get these bases.
  use({ activeCharacterId: "b" });
  assert.equal(reset()[0], "none");
  s.filters.undoPicks();
  assert.deepEqual(picks(), [[], []]);
  use({ activeCharacterId: "a" });
  s.filters.undoPicks();
  assert.deepEqual([picks(), reset()], [[["Winged Dagger"], ["Gauze Wraps"]], ["ready", "ready"]]);

  // A base picked after the reset ends the undo.
  s.filters.resetPicks();
  s.filters.setBase("Hexed Blade", true);
  s.filters.undoPicks();
  assert.deepEqual(picks(), [["Hexed Blade"], []]);
});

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

for (const game of ["poe1", "poe2"] as const) {
  test(`filter file, ${game}: a filter followed online underneath`, () => {
    const s = setup(game);
    assert.deepEqual(s.filters.state().followed, [], "no OnlineFilters folder yet");
    const online = join(s.dir, "OnlineFilters");
    mkdirSync(online);
    const text = (name: string, date: string, body = 'Hide\n\tBaseType "Scroll"\nShow\n\tSetFontSize 40\n') =>
      `#Online Item Filter\n#name:${name}\n#version:1.0.0c\n#realm:poe2\n#errors:\n#lastUpdate:${date}\n#====\n# My notes\n${body}`;
    const file = join(online, "PjKz_Bt-");
    const id = "followed~PjKz_Bt-";
    writeFileSync(file, text("Semi: \"Strict\"", "2026-12-21"));
    writeFileSync(join(online, "AAAA1111"), "Show\n"); // Not one the game downloaded.
    writeFileSync(join(online, "BBBB2222"), "#Online Item Filter\r\n#realm:pc\r\nShow\r\n");
    writeFileSync(join(online, "notes.txt"), "#Online Item Filter\n#name:No\n");
    assert.deepEqual(s.filters.state().followed, [{ id: "followed~BBBB2222", name: "BBBB2222" }, { id, name: 'Semi: "Strict"', version: "1.0.0c" }]);
    s.filters.setOptions({ base: id });
    assert.equal(s.filters.options().base, id);
    assert.deepEqual(s.filters.state().examples?.maps.hides.map((x) => x.name), ["Scroll of Wisdom"]);
    s.filters.write();
    assert.deepEqual([s.file(), s.filters.state().message?.tone], ["current", "ok"]);
    // What the game loads: PoE2's one file, or PoE1's with the copy it imports. Neither has the online header.
    const copy = join(s.dir, "PoEssential base - Followed PjKz_Bt-.filter");
    const main = () => readFileSync(game === "poe1" ? copy : s.path, "utf8");
    assert.ok(main().includes("# My notes") && main().includes('BaseType "Scroll"') && !main().includes("#Online Item Filter"));
    assert.equal(existsSync(copy), game === "poe1");
    if (game === "poe1") assert.ok(readFileSync(s.path, "utf8").includes('Import "PoEssential base - Followed PjKz_Bt-.filter"'));
    assert.deepEqual(s.filters.state().files, ["Mine.filter"], "our copy isn't one of the player's");
    // Its look can be changed in both games: the copy is ours.
    s.filters.setOptions({ adjust: { labels: 75 } });
    assert.equal(s.filters.state().adjustable, true);
    s.filters.write();
    assert.ok(main().includes("SetFontSize 30"));
    s.filters.setOptions({ adjust: null });
    s.filters.write();
    // Only a real change makes our file out of date, not a new date or name.
    writeFileSync(file, text("Renamed", "2026-12-28"));
    assert.equal(s.file(), "current");
    const newer = text("Renamed", "2026-12-28", 'Hide\n\tClass "Rings"\nShow\n');
    writeFileSync(file, newer);
    assert.equal(s.file(), "changed");
    s.filters.write();
    assert.equal(s.file(), "current");
    assert.ok(main().includes('Class "Rings"'));
    assert.equal(readFileSync(file, "utf8"), newer, "the game's file is never changed");
    // Kept after a restart, and said when it is gone.
    const kept = mkdtempSync(join(root, "store-"));
    new SettingsStore(kept).update({ lootFilter: s.settings() });
    assert.equal(new SettingsStore(kept).get().lootFilter?.base, id);
    rmSync(file);
    assert.equal(s.file(), "changed");
    s.filters.write();
    assert.match(s.filters.state().message!.text, /isn't in the game's folder any more/);
    // An id can't reach another folder.
    s.filters.setOptions({ base: "followed~../Mine" });
    assert.equal(s.filters.options().base, id);
  });
}

for (const game of ["poe1", "poe2"] as const) {
  test(`filter file, ${game}: a crafted main filter doesn't hang or break the page, and can be swapped for another`, () => {
    const s = setup(game);
    const online = join(s.dir, "OnlineFilters");
    mkdirSync(online);
    // A condition with a long run of spaces, a very long word, and very many look lines; "\r" alone ends none of them.
    writeFileSync(join(online, "BadBad11"), `#Online Item Filter\n#name:Bad\nShow\nA${" ".repeat(20_000)}1\rx\n${"y".repeat(500_000)}\rx\n${"PlayEffect Red\n".repeat(300_000)}`);
    writeFileSync(join(s.dir, "Bad.filter"), `Show\nA${" ".repeat(20_000)}1\rx\n${"y".repeat(500_000)}\rx\n${"PlayEffect Red\n".repeat(300_000)}`);
    assert.equal(s.filters.state().followed.length, 1);
    for (const base of ["Bad.filter", "followed~BadBad11"]) {
      const t = performance.now();
      s.filters.setOptions({ base, adjust: { sound: 50, labels: 80, icons: "smaller", beams: "temp" } });
      assert.equal(s.filters.state().options.base, base);
      s.filters.write();
      assert.equal(s.filters.state().message?.tone, "ok");
      assert.ok(performance.now() - t < 5000, `${base} took ${Math.round(performance.now() - t)} ms`);
    }
    s.filters.setOptions({ base: "Mine.filter" });
    assert.ok(s.filters.state().examples);
  });
}

test("a main filter far larger than any filter is refused when saving too", () => {
  const s = setup("poe2");
  writeFileSync(join(s.dir, "Huge.filter"), "#\n".repeat(5_000_000));
  s.filters.setOptions({ base: "Huge.filter" });
  s.filters.write();
  assert.match(s.filters.state().message!.text, /far too large to be a loot filter/);
  assert.ok(!existsSync(s.path));
});

test("the file is written next to it under a new name: nothing waiting there is written to, and nothing is left", () => {
  const dir = mkdtempSync(join(root, "atomic-"));
  const target = join(dir, "PoEssential.filter");
  writeFileSync(`${target}.tmp`, "someone else's");
  writeAtomic(target, "one");
  writeAtomic(target, "two");
  assert.equal(readFileSync(target, "utf8"), "two");
  assert.equal(readFileSync(`${target}.tmp`, "utf8"), "someone else's");
  assert.deepEqual(readdirSync(dir).sort(), ["PoEssential.filter", "PoEssential.filter.tmp"]);
  mkdirSync(join(dir, "folder.filter"));
  assert.throws(() => writeAtomic(join(dir, "folder.filter"), "x"));
  assert.equal(readdirSync(dir).length, 3);
});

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
  s.filters.resetPicks();
  assert.deepEqual(picks(), [[], []]);
  use({ activeCharacterId: "b" });
  assert.deepEqual(picks(), [["Hexed Blade"], []]);
  // A character that is gone: the app uses the first one, and so do the picks.
  use({ activeCharacterId: "gone" });
  assert.equal(s.filters.state().picksFor, first);
});
