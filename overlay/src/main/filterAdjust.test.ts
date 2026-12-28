import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { adjustFilter, adjustText, cleanAdjust, DEFAULT_SIZE, isAdjusted, mergeAdjust, NO_ADJUST, type Adjust } from "./filterAdjust.js";
import { filterExamples } from "./filterExamples.js";
import { fateOf, parseFilter } from "./filterReader.js";
import { bundledFilterText, BUNDLED_FILTERS, FILTER_STYLES, type BaseInfo } from "./lootFilter.js";

const set = (patch: Partial<Adjust>): Adjust => ({ ...NO_ADJUST, ...patch });
const one = (line: string, patch: Partial<Adjust>) => adjustFilter(`Show\n\t${line}\n`, set(patch)).split("Show\n").at(-1)!.trimEnd().split("\n").map((l) => l.trim()).join("|");

test("map icons: a step smaller or bigger inside the game's three sizes, or none", () => {
  const sizes = (icons: Adjust["icons"]) => [0, 1, 2].map((n) => one(`MinimapIcon ${n} Red Star`, { icons }));
  assert.deepEqual(sizes("bigger"), ["MinimapIcon 0 Red Star", "MinimapIcon 0 Red Star", "MinimapIcon 1 Red Star"]);
  assert.deepEqual(sizes("smaller"), ["MinimapIcon 1 Red Star", "MinimapIcon 2 Red Star", "MinimapIcon 2 Red Star"]);
  assert.deepEqual(sizes("off"), ["", "", ""]);
  assert.equal(one("MinimapIcon -1", { icons: "bigger" }), "MinimapIcon -1", "the filter's own \"no icon\"");
});

test("labels shrink but stay readable, and never grow", () => {
  assert.equal(one("SetFontSize 45", { labels: 80 }), "SetFontSize 36");
  assert.equal(one("SetFontSize 20", { labels: 60 }), "SetFontSize 18");
  assert.equal(one("SetFontSize 12", { labels: 60 }), "SetFontSize 12", "smaller than the floor already");
});

test("a drop the filter gives no label size shrinks with the rest", () => {
  const out = adjustFilter('# head\r\nShow\r\n\tClass "Gold"\r\nShow\r\n\tSetFontSize 45\r\n', set({ labels: 60 }));
  assert.equal(out, '# head\r\n# PoEssential: label size of drops the filter gives none\r\nShow\r\n\tAreaLevel >= 0\r\n\tSetFontSize 19\r\n\tContinue\r\n\r\nShow\r\n\tClass "Gold"\r\nShow\r\n\tSetFontSize 27\r\n');
  const size = (cls: string) => fateOf(parseFilter(out), { base: "x", cls, rarity: "Normal", num: { AreaLevel: 0 } });
  assert.deepEqual([size("Gold"), size("Rings")].map((f) => f.result !== "unsure" && f.look.size), [19, 27]);
  assert.ok(!adjustFilter("Show\n", set({ sound: 50 })).includes("Continue"));
});

test("the examples keep their order of size at the smallest labels, in both games", () => {
  for (const [game, dir, data] of [["poe1", "filters", "generated"], ["poe2", "filters-poe2", "generated-poe2"]] as const) {
    const root = new URL(`../../resources/${dir}/`, import.meta.url);
    const read = (f: string) => (existsSync(new URL(f, root)) ? readFileSync(new URL(f, root), "utf8") : undefined);
    const { bases } = JSON.parse(readFileSync(new URL(`../../../importer/data/${data}/bases.json`, import.meta.url), "utf8")) as { bases: Record<string, BaseInfo> };
    for (const b of BUNDLED_FILTERS[game]) {
      const text = bundledFilterText(b, "default", read);
      const sizes = (t: string) => (["campaign", "maps"] as const).flatMap((area) => filterExamples(game, t, "", bases)![area].shows.map((d) => d.look.size ?? DEFAULT_SIZE));
      const before = sizes(text);
      const after = sizes(adjustFilter(text, set({ labels: 60 })));
      assert.deepEqual(after, before.map((n) => Math.min(n, Math.max(18, Math.round(n * 0.6)))), `${game} ${b.id}`);
    }
  }
});

test("beams: none, or only as the item drops", () => {
  assert.equal(one("PlayEffect Red", { beams: "temp" }), "PlayEffect Red Temp");
  assert.equal(one("PlayEffect Red Temp", { beams: "temp" }), "PlayEffect Red Temp");
  assert.equal(one("PlayEffect None", { beams: "temp" }), "PlayEffect None");
  assert.equal(one("PlayEffect Red", { beams: "off" }), "");
});

test("sounds: the volume follows, with the game's own when the filter gives none; muted is volume 0, not no line", () => {
  assert.equal(one("PlayAlertSound 3 300", { sound: 50 }), "PlayAlertSound 3 150");
  assert.equal(one("PlayAlertSound 3 300", { sound: 0 }), "PlayAlertSound 3 0");
  assert.equal(one("PlayAlertSoundPositional 12", { sound: 50 }), "PlayAlertSoundPositional 12 25");
  assert.equal(one('CustomAlertSound "my sounds/drop 3.mp3" 300', { sound: 10 }), 'CustomAlertSound "my sounds/drop 3.mp3" 30');
  assert.equal(one('CustomAlertSoundOptional "a.mp3"', { sound: 50 }), 'CustomAlertSoundOptional "a.mp3" 50');
  assert.equal(one("PlayAlertSound None", { sound: 50 }), "PlayAlertSound None");
  assert.equal(one('CustomAlertSound "None"', { sound: 50 }), 'CustomAlertSound "None"');
});

test("only blocks that show change: hidden ones, comments and conditions stay, Windows line ends too", () => {
  const text = 'Hide # %D2 $type->x\r\n\tBaseType "SetFontSize 45"\r\n\tSetFontSize 40\r\n\r\nShow\r\n\tBaseType == "Gold Ring"\r\n#\tMinimapIcon 1 Red Star\r\n\tSetFontSize 40 # big\r\n\tMinimapIcon 1 Red Star\r\n\tPlayAlertSound 1 300\r\n';
  const want = 'Hide # %D2 $type->x\r\n\tBaseType "SetFontSize 45"\r\n\tSetFontSize 40\r\n\r\nShow\r\n\tBaseType == "Gold Ring"\r\n#\tMinimapIcon 1 Red Star\r\n\tSetFontSize 32 # big\r\n\tMinimapIcon 0 Red Star\r\n\tPlayAlertSound 1 150\r\n';
  const got = adjustFilter(text, set({ icons: "bigger", labels: 80, sound: 50 }));
  assert.equal(got.slice(got.indexOf("Hide")), want);
  assert.equal(adjustFilter(text, NO_ADJUST), text);
});

test("the included filters: the same drops show and hide whatever is set, in both games", () => {
  for (const [game, dir] of [["poe1", "filters"], ["poe2", "filters-poe2"]] as const) {
    const root = new URL(`../../resources/${dir}/`, import.meta.url);
    const read = (f: string) => (existsSync(new URL(f, root)) ? readFileSync(new URL(f, root), "utf8") : undefined);
    for (const b of BUNDLED_FILTERS[game]) {
      const text = bundledFilterText(b, FILTER_STYLES[game].at(-1)!.id, read);
      const rules = (t: string) => JSON.stringify(parseFilter(t).map(({ kind, conditions, continues }) => [kind, conditions, continues]));
      const after = (t: string) => JSON.stringify(JSON.parse(rules(t)).slice(1)); // our label size block comes first
      const small = adjustFilter(text, { icons: "smaller", beams: "temp", labels: 60, sound: 0 });
      const bare = adjustFilter(text, { icons: "off", beams: "off", labels: 60, sound: 0 });
      assert.equal(after(small), rules(text), `${game} ${b.id}`);
      assert.equal(after(bare), rules(text), `${game} ${b.id}`);
      assert.doesNotMatch(small, /^\s*MinimapIcon 0/m);
      assert.doesNotMatch(bare, /^\s*(MinimapIcon [0-2]|PlayEffect (?!None))/m);
      assert.doesNotMatch(bare, /^\s*PlayAlertSound(Positional)? \S+ [1-9]/m);
    }
  }
});

test("saved settings: only what the page offers gets in", () => {
  assert.deepEqual(cleanAdjust({ icons: "huge", beams: 1, labels: 59, sound: 101 }), NO_ADJUST);
  assert.deepEqual(cleanAdjust("x"), NO_ADJUST);
  assert.deepEqual(mergeAdjust(set({ icons: "bigger" }), { sound: 0, labels: 72.5 }), set({ icons: "bigger", sound: 0 }));
  assert.equal(isAdjusted(NO_ADJUST), false);
  assert.equal(isAdjusted(set({ sound: 95 })), true);
  assert.equal(adjustText(set({ icons: "bigger", labels: 80, beams: "temp", sound: 0 })), "map icons one size bigger, labels at 80%, beams only on drop, sounds muted");
});
