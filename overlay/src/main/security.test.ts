import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanLabel } from "./guide.js";
import { luaLiteral } from "./pob/luaHost.js";
import { localFolder, picksKey, validateSettings, validSelection } from "./store.js";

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
  assert.deepEqual(validateSettings("nope"), { hotkey: "Ctrl+D" });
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

test("settings.json: the DPS choice", () => {
  assert.deepEqual(validateSettings({ pobDps: { mode: "skill", skill: "Cyclone" } }).pobDps, { mode: "skill", skill: "Cyclone" });
  assert.deepEqual(validateSettings({ pobDps: { mode: "full", skill: 5 } }).pobDps, { mode: "full" });
  assert.equal(validateSettings({ pobDps: { mode: "all" } }).pobDps, undefined);
  assert.deepEqual(validateSettings({ pobDps: { mode: "skill", skill: "x".repeat(500) } }).pobDps, { mode: "skill" });
});
