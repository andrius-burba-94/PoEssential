import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanLabel } from "./guide.js";
import { luaLiteral } from "./pob/luaHost.js";
import { hideoutHotkey, localFolder, picksKey, priceHotkey, sameHotkey, SettingsStore, validateSettings, validSelection } from "./store.js";

/** What a Lua long-bracket literal evaluates to (the leading newline is dropped by Lua). */
function luaValue(literal: string): string {
  const m = /^\[(=*)\[\n([\s\S]*)\]\1\]$/.exec(literal);
  assert.ok(m, `not a long-bracket literal: ${literal}`);
  const eq = m[1]!;
  // The literal must not close before its end.
  assert.equal(m[2]!.includes(`]${eq}]`), false, `closes early: ${literal}`);
  return m[2]!;
}

test("luaLiteral never closes early (values ending in ])", () => {
  for (const s of ["abc]", "x]=", "x]=]", "]]", "a]==", "plain", "", "]", "]=]=]==]"]) {
    assert.equal(luaValue(luaLiteral(s)), s);
  }
});

test("cleanLabel is fast on hostile titles and still strips link tags", () => {
  assert.equal(cleanLabel("Level 1-40 {1,2}  Leveling {3}"), "Level 1-40 Leveling");
  const t = performance.now();
  cleanLabel(`${" ".repeat(100_000)}x`);
  cleanLabel(`{${"a".repeat(100_000)}`);
  assert.ok(performance.now() - t < 200);
});

test("PoB folder must be a local drive path", () => {
  assert.equal(localFolder("C:\\Users\\me\\AppData\\Roaming\\Path of Building Community", "win32"), "C:\\Users\\me\\AppData\\Roaming\\Path of Building Community");
  assert.equal(localFolder("\\\\evil-server\\share\\pob", "win32"), undefined);
  assert.equal(localFolder("//evil-server/share/pob", "win32"), undefined);
  assert.equal(localFolder("\\\\?\\UNC\\server\\share", "win32"), undefined);
  assert.equal(localFolder("relative\\pob", "win32"), undefined);
  assert.equal(localFolder("/home/me/pob", "win32"), undefined);
  assert.equal(localFolder(42, "win32"), undefined);
});

test("PoB folder on Linux must be an absolute path", () => {
  const rusty = "/home/me/.var/app/community.pathofbuilding.PathOfBuilding/data/RustyPathOfBuilding2";
  assert.equal(localFolder(rusty, "linux"), rusty);
  assert.equal(localFolder("relative/pob", "linux"), undefined);
  assert.equal(localFolder("//evil-server/share/pob", "linux"), undefined);
  assert.equal(localFolder("\\\\evil-server\\share", "linux"), undefined);
  assert.equal(localFolder("C:\\Path of Building", "linux"), undefined);
  assert.equal(localFolder("/home/me/pob\u0000/etc", "linux"), undefined);
  assert.equal(localFolder(42, "linux"), undefined);
});

test("selections from the settings window are checked", () => {
  assert.deepEqual(validSelection({ kind: "loadout", key: "a" }), { kind: "loadout", key: "a" });
  assert.deepEqual(validSelection({ kind: "sets", choice: { itemSetId: 2, treeSpecIndex: "x" } }), { kind: "sets", choice: { itemSetId: 2 } });
  assert.equal(validSelection({ kind: "sets" }), undefined); // used to crash every launch
  assert.equal(validSelection({ kind: "loadout" }), undefined);
  assert.equal(validSelection("loadout"), undefined);
});

test("settings.json: bad values are dropped, good ones kept", () => {
  const s = validateSettings({
    hotkey: "Ctrl+D",
    selection: { kind: "sets" },
    level: 400,
    pobDir: "\\\\server\\share",
    characters: [{ id: "1", xml: "<x/>", hash: "h", input: "", sourceLabel: "A", importedAt: "t" }, { id: 5 }],
    targetMode: "nonsense",
    customTargets: { Helmet: { stats: [{ key: "k", label: "+# to maximum Life", min: 50 }] }, Bad: "x" },
    targetEdits: { "h:1": { Helmet: null, Ring: { stats: [] } } },
    setupDone: true,
  });
  assert.equal(s.selection, undefined);
  assert.equal(s.level, undefined);
  assert.equal(s.pobDir, undefined);
  assert.equal(s.characters?.length, 1);
  assert.equal(s.targetMode, undefined);
  assert.deepEqual(Object.keys(s.customTargets ?? {}), ["Helmet"]);
  assert.equal(s.customTargets?.Helmet?.stats[0]?.min, 50);
  assert.equal(s.targetEdits?.["h:1"]?.Helmet, null);
  assert.equal(s.targetEdits?.["h:1"]?.Ring?.slot, "Ring");
  assert.equal(s.setupDone, true);
  assert.deepEqual(validateSettings("nope"), { hotkey: "Ctrl+B" });
});

test("the item check's default key is Ctrl+B, and a saved key (the earlier default too) stays", () => {
  const dir = mkdtempSync(join(tmpdir(), "settings-"));
  const first = new SettingsStore(dir).get();
  assert.deepEqual([first.hotkey, priceHotkey(first)], ["Ctrl+B", "Ctrl+G"]);
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ hotkey: "Ctrl+D" }));
  assert.equal(new SettingsStore(dir).get().hotkey, "Ctrl+D");
});

test("settings.json: loot filter picks are checked, and the shared ones of earlier versions move to the build in use", () => {
  const build = {
    guide: { xml: "<x/>", hash: "h", input: "https://example.com/guide" },
    characters: [{ id: "a", xml: "<x/>", hash: "h" }, { id: "b", xml: "<x/>", hash: "i" }],
    activeCharacterId: "b",
  };
  const old = validateSettings({ ...build, lootFilter: { extra: ["Winged Dagger", 7, 'Bad" Show'], skipped: [] } });
  assert.deepEqual(old.lootFilter?.picks, { [picksKey(old)]: { extra: ["Winged Dagger"], skipped: [] } });
  assert.match(picksKey(old), /^[0-9a-f]{64}\|b$/);
  // Saved and read again: the same, whatever build is in use by then.
  const again = validateSettings({ ...JSON.parse(JSON.stringify(old)), activeCharacterId: "a" });
  assert.deepEqual(again.lootFilter?.picks, old.lootFilter?.picks);
  assert.equal(validateSettings({ lootFilter: { picks: { x: { extra: "no" }, y: 5, ["z".repeat(500)]: { extra: ["A"] } } } }).lootFilter?.picks, undefined);
  // The oldest go first when there are too many.
  const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`g${i}|c`, { extra: ["A"], skipped: [] }]));
  const kept = Object.keys(validateSettings({ lootFilter: { picks: many } }).lootFilter?.picks ?? {});
  assert.deepEqual([kept.length, kept[0], kept.at(-1)], [200, "g1|c", "g200|c"]);
});

test("settings.json: the price check's key, live search and currency", () => {
  assert.equal(priceHotkey(validateSettings({})), "Ctrl+G");
  assert.equal(priceHotkey(validateSettings({ hotkey: "ctrl+g" })), ""); // the item check keeps its key
  assert.equal(priceHotkey(validateSettings({ priceHotkey: "" })), "");
  assert.equal(priceHotkey(validateSettings({ priceHotkey: "F7", hotkey: "Ctrl+G" })), "F7");
  assert.deepEqual([0, 10, 20, 15, "10", null].map((priceMargin) => validateSettings({ priceMargin }).priceMargin), [0, 10, 20, undefined, undefined, undefined]);
  const s = validateSettings({ priceHotkey: 5, priceSearch: "no", priceCurrency: "gold" });
  assert.deepEqual([s.priceHotkey, s.priceSearch, s.priceCurrency], [undefined, undefined, undefined]);
  assert.deepEqual([validateSettings({ priceSearch: false }).priceSearch, validateSettings({ priceCurrency: "divine" }).priceCurrency], [false, "divine"]);
});

test("settings.json from before the price check: its key is on, live search too, and nothing else changes", () => {
  const dir = mkdtempSync(join(tmpdir(), "settings-"));
  const old = { hotkey: "Alt+X", tradeLeague: "Standard", tradeStatus: "online", itemArt: false };
  writeFileSync(join(dir, "settings.json"), JSON.stringify(old));
  const s = new SettingsStore(dir).get();
  assert.deepEqual([s.hotkey, s.tradeLeague, s.tradeStatus, s.itemArt], ["Alt+X", "Standard", "online", false]);
  assert.deepEqual([priceHotkey(s), s.priceSearch !== false, s.priceCurrency ?? "any"], ["Ctrl+G", true, "any"]);
  // An item check that was already on Ctrl+G keeps it, however it's written.
  for (const hotkey of ["Ctrl+G", "ctrl+g", "Control+G", "G+Ctrl"]) assert.equal(priceHotkey(validateSettings({ hotkey })), "", hotkey);
  for (const hotkey of ["Ctrl+Shift+G", "Alt+G", "Ctrl+H"]) assert.equal(priceHotkey(validateSettings({ hotkey })), "Ctrl+G", hotkey);
});

test("the price check's choices are still there after a restart, a removed key too", () => {
  const dir = mkdtempSync(join(tmpdir(), "settings-"));
  new SettingsStore(dir).update({ priceHotkey: "", priceSearch: false, priceCurrency: "divine", tradeLeague: "Hardcore" });
  const s = new SettingsStore(dir).get();
  assert.deepEqual([priceHotkey(s), s.priceSearch, s.priceCurrency, s.tradeLeague], ["", false, "divine", "Hardcore"]);
  new SettingsStore(dir).update({ priceSearch: true, priceHotkey: "Ctrl+Alt+P" });
  const again = new SettingsStore(dir).get();
  assert.deepEqual([priceHotkey(again), again.priceSearch !== false], ["Ctrl+Alt+P", true]);
  assert.ok(!readFileSync(join(dir, "settings.json"), "utf8").includes("\r"));
});

test("both keys saved as the same: the item check has it, the price check none", () => {
  for (const [a, b] of [["F7", "f7"], ["Ctrl+Shift+D", "Shift+Ctrl+D"], ["Control+D", "Ctrl+D"]] as const) {
    assert.equal(sameHotkey(a, b), true, `${a} ${b}`);
    assert.equal(priceHotkey(validateSettings({ hotkey: a, priceHotkey: b })), "");
  }
  assert.equal(sameHotkey("Ctrl+D", "Ctrl+Shift+D"), false);
  assert.equal(sameHotkey("", "Ctrl+D"), false);
});

test("the hideout key is F5 until it's changed or removed, and gives way to the item and price checks", () => {
  assert.equal(hideoutHotkey(validateSettings({})), "F5");
  // Settings from before there was one, and values that aren't a key.
  for (const v of [undefined, null, 5, {}, [], "x".repeat(61)]) assert.equal(hideoutHotkey(validateSettings({ hotkey: "Ctrl+D", hideoutHotkey: v })), "F5", JSON.stringify(v));
  assert.equal(hideoutHotkey(validateSettings({ hotkey: "f5" })), "");
  assert.equal(hideoutHotkey(validateSettings({ priceHotkey: "F5" })), "");
  assert.equal(hideoutHotkey(validateSettings({ hotkey: "F5", hideoutHotkey: "Ctrl+H" })), "Ctrl+H");
  // A removed price key frees nothing up by accident, and a removed hideout key stays removed after a restart.
  assert.equal(hideoutHotkey(validateSettings({ priceHotkey: "" })), "F5");
  const dir = mkdtempSync(join(tmpdir(), "poe-hideout-"));
  new SettingsStore(dir).update({ hideoutHotkey: "" });
  assert.equal(hideoutHotkey(new SettingsStore(dir).get()), "");
});

test("settings.json: bad price check values fall back, one by one", () => {
  const bad: unknown[] = [null, 5, [], {}, true, "x".repeat(61), NaN];
  for (const v of bad) assert.equal(priceHotkey(validateSettings({ priceHotkey: v })), "Ctrl+G", JSON.stringify(v));
  for (const v of [null, 0, "false", [], {}]) assert.equal(validateSettings({ priceSearch: v }).priceSearch, undefined);
  for (const v of ["Exalted", "gold", "__proto__", "constructor", 1, ["divine"], null]) assert.equal(validateSettings({ priceCurrency: v }).priceCurrency, undefined, JSON.stringify(v));
  const s = validateSettings({ priceHotkey: {}, priceSearch: false, priceCurrency: "chaos", tradeLeague: "a/b" });
  assert.deepEqual([s.priceHotkey, s.priceSearch, s.priceCurrency, s.tradeLeague], [undefined, false, "chaos", undefined]);
});

test("settings.json: the DPS choice", () => {
  assert.deepEqual(validateSettings({ pobDps: { mode: "skill", skill: "Cyclone" } }).pobDps, { mode: "skill", skill: "Cyclone" });
  assert.deepEqual(validateSettings({ pobDps: { mode: "full", skill: 5 } }).pobDps, { mode: "full" });
  assert.equal(validateSettings({ pobDps: { mode: "all" } }).pobDps, undefined);
  assert.deepEqual(validateSettings({ pobDps: { mode: "skill", skill: "x".repeat(500) } }).pobDps, { mode: "skill" });
});

test("settings.json: the price check counts its own openings, for the first-use key hints", () => {
  assert.deepEqual([validateSettings({ overlayShows: 40 }).priceShows, validateSettings({ overlayShows: 40, priceShows: 3 }).priceShows], [undefined, 3]);
  for (const v of [-1, "3", NaN, null]) assert.equal(validateSettings({ priceShows: v }).priceShows, undefined);
});
