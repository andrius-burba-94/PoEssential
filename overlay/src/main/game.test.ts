import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { filterBaseList, gameData, setGame as setImporterGame } from "@poe-build-checker/importer";
import { gameAtLaunch, gameDataDir, GAMES, game, pobGameOf, readGameChoice, setGame, setTourHidden, tourHidden, writeGameChoice } from "./game.js";
import { baseCatalogue, planFilter, renderFilter } from "./lootFilter.js";
import { impactFor } from "./pob/impact.js";
import { isPoe } from "./platform/poe.js";

const folder = () => mkdtempSync(join(tmpdir(), "poessential-game-"));

test("the tour shows at start until it's hidden, whatever happens to the game choice", () => {
  const dir = folder();
  assert.equal(tourHidden(dir), false);
  setTourHidden(dir, true);
  assert.equal(tourHidden(dir), true);
  // Hiding the tour before any game was chosen doesn't make up a choice.
  assert.equal(readGameChoice(dir), undefined);
  // Picking or switching games keeps it hidden.
  writeGameChoice(dir, { last: "poe2", remember: true });
  assert.equal(tourHidden(dir), true);
  assert.deepEqual(readGameChoice(dir), { last: "poe2", remember: true });
  // Showing it again keeps the game choice.
  setTourHidden(dir, false);
  assert.equal(tourHidden(dir), false);
  assert.deepEqual(readGameChoice(dir), { last: "poe2", remember: true });
  writeFileSync(join(dir, "game.json"), "[1, 2]");
  assert.equal(tourHidden(dir), false);
});

test("the game at launch: --game, then the remembered choice, else the chooser", () => {
  const dir = folder();
  // Nothing chosen yet (also everyone from before PoE2 support): ask, PoE1 preselected.
  assert.deepEqual(gameAtLaunch(undefined, false, dir), { last: "poe1" });
  assert.deepEqual(gameAtLaunch("poe2", false, dir), { game: "poe2", last: "poe1" });
  assert.deepEqual(gameAtLaunch("bogus", false, dir), { last: "poe1" });
  // Started by Windows at sign-in: no chooser, the last game.
  assert.deepEqual(gameAtLaunch(undefined, true, dir), { game: "poe1", last: "poe1" });

  writeGameChoice(dir, { last: "poe2", remember: false });
  assert.deepEqual(gameAtLaunch(undefined, false, dir), { last: "poe2" });
  writeGameChoice(dir, { last: "poe2", remember: true });
  assert.deepEqual(gameAtLaunch(undefined, false, dir), { game: "poe2", last: "poe2" });
  assert.deepEqual(gameAtLaunch("poe1", false, dir), { game: "poe1", last: "poe2" });

  // A damaged file is ignored.
  writeFileSync(join(dir, "game.json"), "{ not json");
  assert.equal(readGameChoice(dir), undefined);
});

test("each game keeps its own settings folder; PoE1's stays where it always was", () => {
  assert.equal(gameDataDir("C:\\Users\\me\\AppData\\Roaming\\PoEssential", GAMES.poe1), "C:\\Users\\me\\AppData\\Roaming\\PoEssential");
  assert.equal(gameDataDir("C:\\Users\\me\\AppData\\Roaming\\PoEssential", GAMES.poe2), join("C:\\Users\\me\\AppData\\Roaming\\PoEssential", "poe2"));
});

test("the hotkey turns on only for the chosen game's window", () => {
  const poe1 = { exe: "C:\\Games\\Path of Exile\\PathOfExileSteam.exe", title: "Path of Exile", pid: 1 };
  const poe2 = { exe: "C:\\Games\\Path of Exile 2\\PathOfExileSteam.exe", title: "Path of Exile 2", pid: 2 };
  const other = { exe: "C:\\Windows\\notepad.exe", title: "Path of Exile 2", pid: 3 };
  setGame("poe1");
  assert.equal(isPoe(poe1), true);
  assert.equal(isPoe(poe2), false);
  setGame("poe2");
  assert.equal(isPoe(poe2), true);
  assert.equal(isPoe(poe1), false);
  assert.equal(isPoe(other), false);
  setGame("poe1");
});

test("a Path of Building folder is for one game", () => {
  assert.equal(pobGameOf('<Source part="default" url="https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/{branch}/" />'), "poe2");
  assert.equal(pobGameOf('<Source part="default" url="https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/{branch}/" />'), "poe1");
  assert.equal(pobGameOf(""), undefined);
});

test("PoE2: Spirit and Deflect show, Spell Suppression doesn't, and running out of Spirit is a problem", () => {
  setGame("poe2");
  try {
    const base = { CombinedDPS: 100_000, Life: 3000, TotalEHP: 20_000, Spirit: 100, SpiritUnreserved: 10, DeflectChance: 20, EffectiveSpellSuppressionChance: 100 };
    const imp = impactFor(base, {
      slot: "Amulet",
      stats: { ...base, Spirit: 70, SpiritUnreserved: -20, DeflectChance: 25, EffectiveSpellSuppressionChance: 0 },
      unmetRequirements: [],
    });
    assert.ok(imp.rows.some((r) => r.key === "Spirit" && r.dir === -1));
    assert.ok(imp.rows.some((r) => r.key === "Deflect" && r.dir === 1));
    assert.ok(!imp.rows.some((r) => r.key === "Suppression"));
    assert.ok(!imp.warnings.some((w) => /Suppression/.test(w.text)));
    assert.ok(imp.warnings.some((w) => w.bad && /Not enough Spirit/.test(w.text)));
  } finally {
    setGame("poe1");
  }
});

test("PoE2's loot filter holds a copy of the base filter instead of importing it", () => {
  setImporterGame("poe2");
  try {
    const bases = gameData().bases;
    const plan = planFilter({ bases: ["Soldier Cuirass"], uniques: [] }, bases, 1);
    assert.ok(plan.exact.includes("Soldier Cuirass"));
    const text = renderFilter(plan, { source: "Test", generatedAt: "now", tiers: 1, inline: { name: "NeverSink's filter for PoE2 1.0.0", text: "Show\r\n\tRarity Unique" } });
    assert.ok(!/^Import /m.test(text));
    assert.ok(text.indexOf('BaseType == "Soldier Cuirass"') < text.indexOf("\tRarity Unique"));
    assert.match(text, /a copy of "NeverSink's filter for PoE2 1\.0\.0"/);
  } finally {
    setImporterGame("poe1");
  }
});

test("PoE2's loot filter only names bases the game accepts", () => {
  setImporterGame("poe2");
  try {
    const bases = gameData().bases;
    const valid = filterBaseList();
    assert.ok(valid, "filter-bases.json ships with the PoE2 data");
    // The build that failed: "Steeltoe Boots" and "Fists of Stone" are gone from PoE2 1.0, though RePoE still has them.
    const build = ["Embossed Boots", "Face Mask", "Gauze Wraps", "Iron Ring", "Marabout Garb", "Stellar Amulet", "Wide Belt"];
    const plan = planFilter({ bases: [...build, "Steeltoe Boots"], uniques: [] }, bases, 2, valid);
    assert.deepEqual(plan.exact, [...build].sort((a, b) => a.localeCompare(b)));
    assert.deepEqual(plan.unknown, ["Steeltoe Boots"]);
    assert.ok(plan.similar.length > 5);
    for (const n of ["Steeltoe Boots", "Fists of Stone"]) assert.ok(!plan.similar.includes(n), n);
    // Every base in the data at once, every unique base too: nothing the game would refuse.
    const all = planFilter({ bases: Object.keys(bases), uniques: Object.keys(bases).map((b) => ({ name: "x", base: b })) }, bases, 2, valid);
    assert.ok(all.exact.length > 1000);
    for (const n of [...all.exact, ...all.similar, ...all.uniques.map((u) => u.base)]) assert.ok(valid.all.has(n), n);
    // 1.0 bases RePoE doesn't have yet still get highlighted, Runemastered ones included.
    const added = planFilter({ bases: ["Adorned Coat", "Runemastered Adorned Coat"], uniques: [] }, bases, 1, valid);
    assert.deepEqual(added.exact, ["Adorned Coat", "Runemastered Adorned Coat"]);
    // PoE2's own classes count as gear: spears, crossbows, foci...
    assert.ok(all.exact.some((n) => bases[n]?.c === "Spear") && all.exact.some((n) => bases[n]?.c === "Focus"));
  } finally {
    setImporterGame("poe1");
  }
});

test("PoE2's charms: the build's and picked ones light up at any level, in a rule of their own", () => {
  setImporterGame("poe2");
  try {
    const bases = gameData().bases;
    const valid = filterBaseList()!;
    const src = { bases: ["Thawing Charm", "Gold Ring", "Ruby Charm"], uniques: [] };
    const plan = planFilter(src, bases, 2, valid, { extra: ["Silver Charm"], skipped: ["Ruby Charm"] });
    assert.deepEqual([plan.exact, plan.charms, plan.picked, plan.skipped, plan.similar], [["Gold Ring", "Silver Charm", "Thawing Charm"], ["Silver Charm", "Thawing Charm"], ["Silver Charm"], ["Ruby Charm"], []]);
    for (const plain of ["levelling", "crafting", "always"] as const) {
      const blocks = renderFilter(plan, { source: "Test", generatedAt: "now", tiers: 2, plain }).split("\r\n\r\n").filter((b) => b.includes("Charm"));
      assert.equal(blocks.length, 1, plain);
      assert.ok(blocks[0]!.includes('BaseType == "Silver Charm" "Thawing Charm"') && blocks[0]!.includes("Rarity Normal Magic"));
      assert.ok(!/AreaLevel|ItemLevel|Rare\b|PlayEffect|PlayAlertSound/.test(blocks[0]!));
    }
    // They are only ever white or blue: with neither picked they get no rule, with one picked only that one.
    const charmRarity = (rarities: ("Normal" | "Magic" | "Rare")[]) => renderFilter(plan, { source: "Test", generatedAt: "now", tiers: 2, rarities }).split("\r\n\r\n").filter((b) => b.includes("Charm")).map((b) => b.match(/Rarity .*/)?.[0].trim());
    assert.deepEqual([charmRarity(["Rare"]), charmRarity(["Magic", "Rare"])], [[], ["Rarity Magic"]]);
    // Charms alone: no empty rule for other bases.
    const only = renderFilter(planFilter({ bases: ["Stone Charm"], uniques: [] }, bases, 2, valid), { source: "Test", generatedAt: "now", tiers: 2 });
    assert.equal(only.match(/^Show/gm)?.length, 1);
    // In the picker: a type of its own, only names the game accepts, and no flasks.
    const cat = baseCatalogue(bases, (id) => gameData().classes[id]?.n ?? id, valid);
    assert.deepEqual(cat.classes.at(-1), { id: "UtilityFlask", name: "Charms", group: "Other" });
    assert.deepEqual(cat.classes.filter((c) => c.group === "Off-hand").map((c) => c.name), ["Tower Shields", "Targes", "Crest Shields", "Bucklers", "Foci", "Quivers"]);
    const rows = cat.rows.filter((b) => b.gear && b.c === "UtilityFlask");
    assert.equal(rows.length, 12);
    assert.ok(rows.every((b) => b.i?.length && valid.all.has(b.n)));
  } finally {
    setImporterGame("poe1");
  }
});

test("PoE1's utility flasks aren't offered as charms", () => {
  const cat = baseCatalogue(gameData().bases, (id) => id, filterBaseList());
  assert.ok(!cat.classes.some((c) => c.group === "Other"));
  assert.ok(!cat.rows.some((b) => b.gear && b.c === "UtilityFlask"));
  assert.deepEqual(planFilter({ bases: ["Granite Flask"], uniques: [] }, gameData().bases, 1).exact, []);
});

test("PoE1's loot filter only names bases the game accepts", () => {
  const bases = gameData().bases;
  const valid = filterBaseList();
  assert.ok(valid, "filter-bases.json ships with the PoE1 data");
  const all = planFilter({ bases: Object.keys(bases), uniques: [{ name: "Watcher's Eye", base: "Prismatic Jewel" }] }, bases, 2, valid);
  assert.ok(all.exact.length > 500);
  assert.deepEqual(all.uniques, [{ name: "Watcher's Eye", base: "Prismatic Jewel" }]);
  for (const n of [...all.exact, ...all.similar]) assert.ok(valid.all.has(n), n);
});

test("game profiles point at each game's own Path of Building and folders", () => {
  assert.equal(game().id, "poe1");
  assert.equal(GAMES.poe2.pobRepo, "PathOfBuildingCommunity/PathOfBuilding-PoE2");
  assert.equal(GAMES.poe2.filterFolderName, "Path of Exile 2");
  assert.equal(GAMES.poe2.pobUserFolder, "Path of Building (PoE2)");
  assert.equal(GAMES.poe1.poe1Mechanics, true);
  assert.equal(GAMES.poe2.poe1Mechanics, false);
});
