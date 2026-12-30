import assert from "node:assert/strict";
import { test } from "node:test";
import { filterBaseList, gameData, setGame } from "@poe-build-checker/importer";
import {
  baseCatalogue,
  baseLevel,
  BUNDLED_FILTERS,
  bundledFilterText,
  DEFAULT_HIGHLIGHT,
  FILTER_MARKER,
  FILTER_STYLES,
  filterStyle,
  gameBaseName,
  gameColourName,
  highlightColour,
  cleanLooks,
  fileState,
  filterFileName,
  DEFENCES,
  defenceOf,
  hiddenWhileLevelling,
  ladderKey,
  highlightRarities,
  levellingHide,
  mergeLook,
  plainMode,
  planFilter,
  renderFilter,
  resolveLooks,
  similarBases,
  strictnessLevel,
  versionsText,
  tiersText,
} from "./lootFilter.js";
import { restyleFilter } from "./filterStyles.js";

const bases = gameData().bases;

test("PoB base names map to the game's", () => {
  assert.equal(gameBaseName("Vaal Regalia", bases), "Vaal Regalia");
  assert.equal(gameBaseName("Two-Toned Boots (Armour/Evasion)", bases), "Two-Toned Boots");
  assert.equal(gameBaseName("Not A Base", bases), undefined);
});

test("similar bases: same class and defence type, by level", () => {
  const near = similarBases("Vaal Regalia", bases, 1);
  assert.equal(near.length, 2);
  for (const n of near) assert.equal(ladderKey(n, bases[n]!), "Body Armour|int_armour");
  // Two steps: up to four neighbours, all pure-ES body armours.
  assert.ok(similarBases("Vaal Regalia", bases, 2).length >= 3);
  // Rings have no ladder (their implicits differ), nor do special-implicit atlas bases.
  assert.deepEqual(similarBases("Amethyst Ring", bases, 2), []);
  assert.deepEqual(similarBases("Two-Toned Boots", bases, 2), []);
});

test("plan: exact bases, uniques by base, unknown names left out, no flasks/jewels as rares", () => {
  const plan = planFilter(
    {
      bases: ["Vaal Regalia", "Amethyst Ring", "Crimson Jewel", "Divine Life Flask", "Made Up Base"],
      uniques: [
        { name: "Goldrim", base: "Leather Cap" },
        { name: "Watcher's Eye", base: "Prismatic Jewel" },
      ],
    },
    bases,
    1,
  );
  assert.deepEqual(plan.exact, ["Amethyst Ring", "Vaal Regalia"]);
  assert.deepEqual(plan.uniques, [
    { name: "Goldrim", base: "Leather Cap" },
    { name: "Watcher's Eye", base: "Prismatic Jewel" },
  ]);
  assert.deepEqual(plan.unknown, ["Made Up Base"]);
  assert.equal(plan.similar.length, 2);
  assert.ok(!plan.similar.includes("Vaal Regalia"));
});

test("filter text: marker first, exact matches, our blocks before the import", () => {
  const plan = planFilter({ bases: ["Vaal Regalia"], uniques: [{ name: "Goldrim", base: "Leather Cap" }] }, bases, 1);
  const text = renderFilter(plan, { source: "Test", importFile: "MyFilter.filter", generatedAt: "now", tiers: 1 });
  const lines = text.split("\r\n");
  assert.equal(lines[0], FILTER_MARKER);
  assert.ok(text.includes('BaseType == "Leather Cap"'));
  assert.ok(text.includes('BaseType == "Vaal Regalia"'));
  assert.ok(!/BaseType (?!==)/.test(text), "every BaseType uses exact matching");
  const importAt = lines.findIndex((l) => l.startsWith("Import "));
  assert.equal(lines[importAt], 'Import "MyFilter.filter"');
  assert.ok(lines.findIndex((l) => l === "Show") < importAt);
  assert.ok(!text.includes("Continue"));
});

test("names with quotes or newlines can't break out of the filter syntax", () => {
  const plan = { uniques: [], exact: ['Bad" Show', "Ok Base"], similar: [], unknown: [], picked: [], charms: [], skipped: [] };
  const text = renderFilter(plan, { source: "x\r\nShow", generatedAt: "now", tiers: 0 });
  assert.ok(!text.includes('Bad"'));
  assert.ok(!/\r\nShow\r\n\tRarity Rare[\s\S]*Bad/.test(text));
  assert.ok(text.includes("# Build highlights for: x  Show"));
});

/** Reads files from a game's bundled filters folder (resources/<dir>/), like the app does. */
async function bundledReader(dir: "filters" | "filters-poe2") {
  const { existsSync, readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  // From dist/main/ (where the tests run) or src/main/: resources/ is two folders up.
  const root = fileURLToPath(new URL(`../../resources/${dir}/`, import.meta.url));
  return (file: string) => (existsSync(root + file) ? readFileSync(root + file, "utf8") : undefined);
}

test("filter styles: saved style if the game bundles it, every strictness and style is shipped", async () => {
  assert.equal(filterStyle("poe2", "sunprism"), "sunprism");
  assert.equal(filterStyle("poe2", "customsounds"), "default");
  assert.equal(filterStyle("poe2", undefined), "default");
  // PoE1 bundles only NeverSink's default colours: a style picked in PoE2 doesn't carry over.
  assert.equal(filterStyle("poe1", "sunprism"), "default");
  assert.deepEqual(BUNDLED_FILTERS.poe1.map((b) => b.id), ["neversink-1", "neversink-2", "neversink-3"]);
  assert.deepEqual(BUNDLED_FILTERS.poe2.map(strictnessLevel), [0, 1, 2, 3, 4, 5, 6]);
  const poe1 = await bundledReader("filters");
  for (const b of BUNDLED_FILTERS.poe1) assert.equal(bundledFilterText(b, "default", poe1), poe1(b.file), "PoE1: the file as it is");
  const poe2 = await bundledReader("filters-poe2");
  for (const s of FILTER_STYLES.poe2) {
    assert.ok(poe2(`styles/${s.id}.json`), `styles/${s.id}.json`);
    for (const b of BUNDLED_FILTERS.poe2) assert.match(bundledFilterText(b, s.id, poe2), /^# STYLE:/m, `${s.id} ${b.file}`);
  }
});

test("PoE2's bundled strictnesses hide what FilterBlade's do, in every style", async () => {
  const read = await bundledReader("filters-poe2");
  const text = (style: string, n: number) => bundledFilterText(BUNDLED_FILTERS.poe2[n]!, style, read);
  // Levelling hiders: from Semi-strict up, low normal gear; from Strict up, magic too. NeverSink's
  // GitHub files have them all switched off, which made every strictness act like Regular while levelling.
  const hiders = (t: string) => (t.match(/^Hide\b.*progressivehide/gm) ?? []).length;
  // The styles differ in look only: Show/Hide lines and conditions are the strictness file's.
  const rules = (t: string) => t.split(/\r?\n/).filter((l) => !/^#?\s*(Set|Play|Minimap|CustomAlert|# STYLE)/.test(l)).join("\n");
  const looks = new Set<string>();
  for (const s of FILTER_STYLES.poe2) {
    assert.equal(hiders(text(s.id, 1)), 0, `${s.id} Regular`);
    assert.equal(hiders(text(s.id, 2)), 6, `${s.id} Semi-strict`);
    assert.equal(hiders(text(s.id, 3)), 12, `${s.id} Strict`);
    for (const n of [0, 3, 6]) assert.equal(rules(text(s.id, n)), rules(read(BUNDLED_FILTERS.poe2[n]!.file)!), `${s.id} ${n}`);
    looks.add(text(s.id, 3));
  }
  assert.equal(looks.size, FILTER_STYLES.poe2.length, "every style looks different");
  // The strictness files are FilterBlade downloads in one style: that style leaves them as they are.
  for (const b of BUNDLED_FILTERS.poe2) {
    const file = read(b.file)!.split(/\r?\n/).join("\n");
    const own = /^# STYLE:\s*(\S+)/m.exec(file)![1]!.toLowerCase();
    assert.ok(FILTER_STYLES.poe2.some((s) => s.id === own), `${b.file}: ${own}`);
    assert.equal(bundledFilterText(b, own, read), file);
  }
});

test("a style table for other blocks is refused, not half applied", () => {
  const base = "# STYLE:    X\nShow # $type->a $tier->b\n\tRarity Rare\n\tSetFontSize 40\n";
  const table = { styleLine: "# STYLE:    Y", blocks: [{ tag: "$type->a $tier->b", kind: "Show", looks: ["SetFontSize 45", "PlayEffect Red"] }] };
  assert.equal(restyleFilter(base, table, 0), "# STYLE:    Y\nShow # $type->a $tier->b\n\tRarity Rare\n\tSetFontSize 45\n\tPlayEffect Red\n");
  assert.throws(() => restyleFilter(base, { ...table, blocks: [{ ...table.blocks[0]!, tag: "$type->other" }] }, 0));
  assert.throws(() => restyleFilter(base, { ...table, blocks: [] }, 0));
});

test("PoE2: Runeforged bases are a ladder of their own", () => {
  setGame("poe2");
  try {
    const b2 = gameData().bases;
    const valid = filterBaseList();
    assert.deepEqual(similarBases("Silk Robe", b2, 1, valid), ["Bone Raiment", "Keth Raiment"]);
    for (const n of similarBases("Runeforged Silk Robe", b2, 2, valid)) assert.match(n, /^Rune(forged|mastered) /);
    for (const n of similarBases("Hunting Spear", b2, 2, valid)) assert.doesNotMatch(n, /^Rune/);
  } finally {
    setGame("poe1");
  }
});

test("highlight colour: saved hex or cyan, beams and icons use the nearest game colour", () => {
  assert.equal(highlightColour(undefined), DEFAULT_HIGHLIGHT);
  assert.equal(highlightColour("#FF00AA"), "#ff00aa");
  assert.equal(highlightColour("red"), DEFAULT_HIGHLIGHT);
  assert.equal(gameColourName(DEFAULT_HIGHLIGHT), "Cyan");
  assert.equal(gameColourName("#ff2020"), "Red");
  assert.equal(gameColourName("#ff8800"), "Orange");
  assert.equal(gameColourName("#30d040"), "Green");
  assert.equal(gameColourName("#a040ff"), "Purple");
  assert.equal(gameColourName("#ffffff"), "White");
});

test("filter text: the chosen colour, and build bases at every rarity while levelling", () => {
  const plan = planFilter({ bases: ["Vaal Regalia"], uniques: [{ name: "Goldrim", base: "Leather Cap" }] }, bases, 1);
  const text = renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 1, colour: "#ff8800", endgameAreaLevel: 65 });
  assert.ok(text.includes("SetBorderColor 255 136 0 255"));
  assert.ok(text.includes("PlayEffect Orange"));
  assert.ok(text.includes("MinimapIcon 1 Orange Diamond"));
  assert.ok(!text.includes("Cyan"));
  const blocks = text.split("\r\n\r\n");
  const levelling = blocks.filter((b) => b.includes("\tRarity Normal Magic") && b.includes("\tAreaLevel < 65"));
  assert.equal(levelling.length, 2, "build bases and similar bases");
  assert.ok(levelling[0]!.includes('BaseType == "Vaal Regalia"'));
  assert.ok(levelling[1]!.includes(`BaseType == ${plan.similar.map((n) => `"${n}"`).join(" ")}`));
  assert.ok(blocks.some((b) => b.includes("\tRarity Normal Magic") && b.includes("ItemLevel >= 82") && b.includes('"Vaal Regalia"')));
  // Without options: cyan, PoE1's map level.
  const plain = renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 1 });
  assert.ok(plain.includes("PlayEffect Cyan") && plain.includes("AreaLevel < 68"));
});

test("filter text: normal and magic build bases at any level when asked, similar bases as before", () => {
  const plan = planFilter({ bases: ["Vaal Regalia"], uniques: [] }, bases, 1);
  const render = (plain?: unknown) => renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 1, endgameAreaLevel: 65, plain: plainMode(plain) });
  const own = (text: string) => text.split("\r\n\r\n").filter((b) => b.includes("\tRarity Normal Magic") && b.includes('BaseType == "Vaal Regalia"'));
  const always = own(render("always"));
  assert.equal(always.length, 1, "one block, no area or item level limit");
  assert.ok(!/AreaLevel|ItemLevel/.test(always[0]!));
  assert.ok(always[0]!.includes("\tMirrored False") && always[0]!.includes("SetBorderColor"));
  // Similar bases keep the levelling and crafting rule.
  const similar = render("always").split("\r\n\r\n").filter((b) => b.includes("\tRarity Normal Magic") && !b.includes('"Vaal Regalia"'));
  assert.equal(similar.length, 2);
  assert.ok(similar[0]!.includes("AreaLevel < 65") && similar[1]!.includes("ItemLevel >= 82"));
  // Left out, or anything unknown: the rule as it was, and the same text as before the setting.
  assert.equal(own(render()).length, 2);
  assert.equal(render("nonsense"), renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 1, endgameAreaLevel: 65 }));
});

test("filter text: crafting only leaves normal and magic bases to the base filter while levelling", () => {
  const plan = planFilter({ bases: ["Vaal Regalia"], uniques: [] }, bases, 1);
  const text = renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 1, endgameAreaLevel: 65, plain: plainMode("crafting") });
  const plainBlocks = text.split("\r\n\r\n").filter((b) => b.includes("\tRarity Normal Magic"));
  // Build bases and similar bases: one block each, in maps from item level 82; nothing by area level.
  assert.equal(plainBlocks.length, 2);
  for (const b of plainBlocks) assert.ok(b.includes("ItemLevel >= 82") && !b.includes("AreaLevel"), b);
  assert.ok(plainBlocks.some((b) => b.includes('"Vaal Regalia"')));
  // Rares are untouched.
  assert.ok(text.split("\r\n\r\n").some((b) => b.includes("\tRarity Rare") && b.includes('"Vaal Regalia"')));
});

test("filter text: only the rarities picked get blocks of ours", () => {
  const plan = planFilter({ bases: ["Vaal Regalia"], uniques: [{ name: "Goldrim", base: "Leather Cap" }] }, bases, 1);
  const render = (rarities?: unknown, plain?: unknown, hide?: unknown) =>
    renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 1, endgameAreaLevel: 65, plain: plainMode(plain), levellingHide: levellingHide(hide), ...(rarities ? { rarities: highlightRarities(rarities) } : {}) });
  /** The Rarity condition of every Show block, in order. */
  const shown = (text: string) => text.split("\r\n\r\n").filter((b) => /^Show/m.test(b)).map((b) => b.match(/^\tRarity (.*)$/m)![1]);
  // Every rarity is what the filter did before there was a choice.
  assert.equal(render(["Normal", "Magic", "Rare", "Unique"]), render());
  assert.deepEqual(shown(render()), ["Unique", "Rare", "Normal Magic", "Normal Magic", "Rare", "Normal Magic", "Normal Magic"]);
  assert.deepEqual(shown(render(["Rare"])), ["Rare", "Rare"]);
  assert.deepEqual(shown(render(["Unique"])), ["Unique"]);
  for (const one of ["Normal", "Magic"]) {
    assert.deepEqual(shown(render([one])), [one, one, one, one]);
    assert.deepEqual(shown(render([one], "crafting")), [one, one]);
    assert.deepEqual(shown(render([one], "always")), [one, one, one]);
  }
  // None: no blocks of ours, the main filter still follows, and nothing is hidden for it.
  const none = render([]);
  assert.deepEqual(shown(none), []);
  assert.ok(none.includes('Import "Base.filter"') && !/^Hide/m.test(none));
  // Hiding while levelling is a choice of its own: it stays, for white and blue both.
  assert.match(render(["Rare"], "crafting", { by: "names", names: ["Vaal Regalia"] }), /Hide\r\n\tRarity Normal Magic\r\n\tAreaLevel < 65/);
});

test("rarities to highlight: every one when left out, only known ones, none is a choice", () => {
  const all = ["Normal", "Magic", "Rare", "Unique"];
  for (const raw of [undefined, null, "Rare", {}]) assert.deepEqual(highlightRarities(raw), all);
  assert.deepEqual(highlightRarities(["Unique", "Magic", "Magic", "Gem", 7]), ["Magic", "Unique"]);
  assert.deepEqual(highlightRarities([]), []);
});

test("defence types: seven, armour only", () => {
  assert.equal(DEFENCES.length, 7);
  assert.equal(defenceOf(bases["Vaal Regalia"]), "int_armour");
  assert.equal(defenceOf(bases["Full Wyrmscale"]), "str_dex_armour");
  assert.equal(defenceOf(bases["Sacrificial Garb"]), "str_dex_int_armour");
  // Weapons and jewellery have none.
  assert.equal(defenceOf(bases["Driftwood Wand"]), undefined);
  assert.equal(defenceOf(bases["Gold Ring"]), undefined);
});

test("hide while levelling: none, by name, or by armour type; saved rules are cleaned", () => {
  const names = ["Vaal Regalia", "Full Wyrmscale", "Driftwood Wand"];
  assert.deepEqual(hiddenWhileLevelling(names, bases, levellingHide(undefined)), []);
  assert.deepEqual(hiddenWhileLevelling(names, bases, levellingHide({ by: "names", names: ["Driftwood Wand", "Not Here"] })), ["Driftwood Wand"]);
  // By armour type: only armour has one; the wand never matches.
  assert.deepEqual(hiddenWhileLevelling(names, bases, levellingHide({ by: "defence", defences: ["int_armour", "str_dex_armour"] })), ["Vaal Regalia", "Full Wyrmscale"]);
  assert.deepEqual(levellingHide({ by: "nonsense", names: ['bad"name', 7, "Gold Ring", "Gold Ring"], defences: ["int_armour", "bogus"] }), { by: "none", names: ["Gold Ring"], defences: ["int_armour"] });
  // 0.9.21 saved "all", which meant what "none" means now.
  assert.equal(levellingHide({ by: "all" }).by, "none");
});

test("filter text: crafting only hides the picked white and blue items while levelling, after our blocks", () => {
  const plan = planFilter({ bases: ["Vaal Regalia", "Driftwood Wand"], uniques: [] }, bases, 0);
  const render = (hide?: unknown, plain = "crafting") =>
    renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 0, endgameAreaLevel: 65, plain: plainMode(plain), ...(hide ? { levellingHide: levellingHide(hide) } : {}) });
  const blocksOf = (text: string) => text.split("\r\n\r\n");
  const hides = (text: string) => blocksOf(text).filter((b) => b.includes("\nHide"));
  // Crafting only: no levelling highlight for any build base, and nothing hidden by default.
  assert.ok(!render().includes("AreaLevel < 65"));
  assert.equal(hides(render({ by: "none" })).length, 0);
  // By armour type: one Hide per type, matched by base defences (any base), normal and magic, levelling only.
  const typed = render({ by: "defence", defences: ["str_int_armour", "dex_armour"] });
  const typeHides = hides(typed);
  assert.equal(typeHides.length, 2);
  const arEs = typeHides.find((b) => b.includes("defences Armour + Energy Shield"))!;
  for (const line of ["Rarity Normal Magic", "AreaLevel < 65", "BaseArmour > 0", "BaseEvasion 0", "BaseEnergyShield > 0"]) assert.ok(arEs.includes(`\t${line}`), line);
  assert.ok(!/Rare|Unique/.test(arEs.split("\n").filter((l) => l.startsWith("\t")).join("\n")));
  // After every Show of ours, before the base filter.
  const lastShow = typed.lastIndexOf("\nShow");
  assert.ok(typed.indexOf("\nHide") > lastShow && typed.indexOf("\nHide") < typed.indexOf("Import"));
  // By base: one Hide with the names.
  const named = hides(render({ by: "names", names: ["Driftwood Wand"] }));
  assert.equal(named.length, 1);
  assert.ok(named[0]!.includes('BaseType == "Driftwood Wand"') && named[0]!.includes("AreaLevel < 65"));
  // Only with Crafting only: the other modes highlight build bases while levelling, so nothing is hidden.
  assert.equal(hides(render({ by: "defence", defences: ["dex_armour"] }, "levelling")).length, 0);
});

test("similar bases: lower and higher tiers are picked apart", () => {
  const both = similarBases("Vaal Regalia", bases, 2);
  const below = similarBases("Vaal Regalia", bases, { below: 2, above: 0 });
  const above = similarBases("Vaal Regalia", bases, { below: 0, above: 2 });
  const level = baseLevel(bases["Vaal Regalia"]);
  assert.ok(below.length > 0);
  for (const n of below) assert.ok(baseLevel(bases[n]) <= level, n);
  for (const n of above) assert.ok(baseLevel(bases[n]) >= level, n);
  assert.deepEqual([...below, ...above], both);
  assert.deepEqual(similarBases("Vaal Regalia", bases, { below: 0, above: 0 }), []);
  assert.equal(tiersText(2), "2 tiers above and below");
  assert.equal(tiersText({ below: 1, above: 3 }), "1 tier below, 3 above");
  assert.equal(tiersText({ below: 0, above: 1 }), "1 tier above");
  assert.equal(tiersText({ below: 2, above: 0 }), "2 tiers below");
});

test("picked bases: added by hand as they are, switched off with the similar bases they brought", () => {
  const src = { bases: ["Vaal Regalia"], uniques: [] };
  const auto = planFilter(src, bases, 1);
  const near = auto.similar[0]!;
  // Added by hand: highlighted like a build base, no similar bases around it; flasks and made-up names aren't.
  const added = planFilter(src, bases, 1, undefined, { extra: ["Hubris Circlet", "Divine Life Flask", "Made Up Base", near] });
  assert.deepEqual(added.exact, ["Hubris Circlet", "Vaal Regalia", near].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(added.picked, ["Hubris Circlet", near].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(added.similar, auto.similar.filter((n) => n !== near));
  // Switched off: a similar base on its own, or a build base with everything it brought.
  const oneOff = planFilter(src, bases, 1, undefined, { skipped: [near] });
  assert.deepEqual(oneOff.similar, auto.similar.filter((n) => n !== near));
  assert.deepEqual(oneOff.skipped, [near]);
  const off = planFilter(src, bases, 1, undefined, { skipped: ["Vaal Regalia"] });
  assert.deepEqual([off.exact, off.similar, off.skipped], [[], [], ["Vaal Regalia"]]);
  // Switched off wins over added by hand.
  assert.deepEqual(planFilter(src, bases, 1, undefined, { extra: ["Hubris Circlet"], skipped: ["Hubris Circlet"] }).exact, ["Vaal Regalia"]);
});

test("base catalogue: gear by item level, with what the tooltips show", () => {
  const cat = baseCatalogue(bases, (id) => `${id}s`);
  for (let i = 1; i < cat.rows.length; i++) assert.ok(cat.rows[i - 1]!.lv <= cat.rows[i]!.lv, "ordered by item level");
  const robe = cat.rows.find((b) => b.n === "Vaal Regalia")!;
  assert.deepEqual([robe.c, robe.lv, robe.gear, robe.def], ["Body Armour", 68, 1, "int_armour"]);
  assert.ok(robe.p?.es);
  const bow = cat.rows.find((b) => b.n === "Crude Bow")!;
  assert.equal(bow.w?.length, 4);
  // Rings have no requirements, but they do have a drop level.
  assert.ok(cat.rows.find((b) => b.n === "Amethyst Ring")!.lv > 1);
  assert.equal(cat.rows.find((b) => b.n === "Divine Life Flask")?.gear, undefined);
  assert.deepEqual(cat.classes.find((c) => c.id === "Ring"), { id: "Ring", name: "Rings", group: "Jewellery" });
  const inGroup = (g: string) => cat.classes.filter((c) => c.group === g).map((c) => c.id);
  assert.deepEqual(inGroup("Armour"), ["Helmet", "Body Armour", "Gloves", "Boots"]);
  assert.deepEqual(inGroup("Off-hand"), ["Shield", "Quiver"]);
  assert.deepEqual(inGroup("Jewellery"), ["Ring", "Amulet", "Belt"]);
  assert.equal(cat.names["Body Armour"], "Body Armours");
  // With the game's list, only names a filter accepts.
  const few = baseCatalogue(bases, (id) => id, { gear: new Set(["Vaal Regalia"]), all: new Set(["Vaal Regalia"]) });
  assert.deepEqual(few.rows.map((b) => b.n), ["Vaal Regalia"]);
});

test("bases that share a name: one row that says every version", () => {
  const cat = baseCatalogue(bases, (id) => id);
  const ring = cat.rows.find((b) => b.n === "Two-Stone Ring")!;
  assert.equal(cat.rows.filter((b) => b.n === "Two-Stone Ring").length, 1);
  assert.equal(ring.o?.length, 3);
  assert.equal(ring.say, "+(12-16)% to Fire and Lightning, Cold and Lightning or Fire and Cold Resistances");
  assert.equal(cat.rows.find((b) => b.n === "Amethyst Ring")!.say, undefined);
  // A quiver the game no longer drops gives way to the current one of that name.
  const quiver = cat.rows.find((b) => b.n === "Broadhead Arrow Quiver")!;
  assert.deepEqual([quiver.lv, quiver.i], [49, ["(8-10)% increased Attack Speed"]]);
  // Nothing in common: each in full. Lines all versions have come first; one with none says "sometimes".
  assert.equal(versionsText(["Stun"], [["A b"], ["C d"], ["E f"]]), "Stun, A b, C d or E f");
  assert.equal(versionsText(undefined, [["Has 1 Socket"], []]), "sometimes Has 1 Socket");
  assert.equal(versionsText([], [["10% a Power Charge"], ["10% a Frenzy Charge"]]), "10% a Power or Frenzy Charge");
});

test("looks: automatic unless picked, and only values a filter accepts", () => {
  const auto = resolveLooks(undefined);
  assert.deepEqual(
    [auto.unique.text, auto.unique.border, auto.unique.size, auto.unique.beam, auto.unique.icon, auto.unique.iconSize, auto.unique.sound, auto.unique.hue],
    ["#af6025", DEFAULT_HIGHLIGHT, 45, "on", "Star", 0, 6, "Cyan"],
  );
  assert.deepEqual([auto.base.size, auto.base.beam, auto.base.icon, auto.baseMagic.size, auto.similar.borderAlpha, auto.similarNormal.bg], [42, "temp", "Diamond", 38, 170, undefined]);
  const own = resolveLooks("#ff8800", { base: { text: "#ffffff", border: "#00ff00", bg: "#101010", bgAlpha: 128, size: 30, beam: "on", hue: "Pink", icon: "Moon", iconSize: 0, sound: 9, volume: 300 } });
  assert.deepEqual([own.base.text, own.base.border, own.base.bg, own.base.bgAlpha, own.base.hue, own.base.icon, own.base.sound], ["#ffffff", "#00ff00", "#101010", 128, "Pink", "Moon", 9]);
  assert.deepEqual([own.baseNormal.text, own.baseNormal.bg, own.baseNormal.size, own.baseNormal.icon], ["#ffffff", "#101010", 26, "Moon"]);
  // The other kinds still follow the highlight colour.
  assert.deepEqual([own.unique.border, own.unique.hue], ["#ff8800", "Orange"]);
  // White and blue items: a rare's look on a smaller label, without a beam or sound, until theirs is changed.
  assert.deepEqual(own.baseMagic, own.baseNormal);
  assert.deepEqual([own.baseMagic.hue, own.baseMagic.beam, own.baseMagic.sound, own.baseMagic.iconSize], ["Pink", "off", 0, 2]);
  const blue = resolveLooks(undefined, { baseMagic: { border: "#0000ff", beam: "temp", sound: 3 }, similarNormal: { bgAlpha: 100 } });
  assert.deepEqual([blue.baseMagic.border, blue.baseMagic.bg, blue.baseMagic.hue, blue.baseMagic.beam, blue.baseMagic.sound, blue.baseMagic.size], ["#0000ff", "#000021", "Blue", "temp", 3, 38]);
  assert.deepEqual([blue.base, blue.baseNormal, blue.similar, blue.similarMagic], [auto.base, auto.baseNormal, auto.similar, auto.similarMagic]);
  assert.deepEqual([blue.similarNormal.bg, blue.similarNormal.bgAlpha], ["#001616", 100]);
  // A patch: bad values and null take a choice back to automatic, unknown keys are dropped.
  const merged = mergeLook({ text: "#ffffff", size: 30, icon: "Moon" }, { text: null, size: 99, icon: "Banana", beam: "off", sound: 0, hue: "Teal", junk: 1 });
  assert.deepEqual(merged, { beam: "off", sound: 0 });
  assert.deepEqual(mergeLook({ size: 30 }, { size: 18, bgAlpha: 0, iconSize: 2, volume: 0, icon: "none" }), { size: 18, bgAlpha: 0, iconSize: 2, volume: 0, icon: "none" });
  assert.deepEqual(cleanLooks({ base: { text: "#FFAA00", size: 3 }, similar: {}, similarMagic: { size: 20 }, boss: { text: "#ffffff" } }), { base: { text: "#ffaa00" }, similarMagic: { size: 20 } });
});

test("filter text: white and blue with a look each", () => {
  const plan = planFilter({ bases: ["Vaal Regalia"], uniques: [] }, bases, 1);
  const blocks = (looks: Parameters<typeof resolveLooks>[1], more: object = {}) =>
    renderFilter(plan, { source: "Test", importFile: "Base.filter", generatedAt: "now", tiers: 1, looks, ...more })
      .split("\r\n\r\n")
      .filter((b) => b.includes("\nShow"));
  const of = (all: string[], rarity: string) => all.filter((b) => b.includes(`\tRarity ${rarity}\r`));
  // The same look: one rule for both.
  assert.equal(of(blocks({}), "Normal Magic").length, 4);
  // Blue changed: the build's bases get a rule for each, similar ones keep one for both.
  const apart = blocks({ baseMagic: { border: "#0000ff", sound: 3 } });
  assert.deepEqual(["Normal", "Magic", "Normal Magic", "Rare"].map((r) => of(apart, r).length), [2, 2, 2, 2]);
  for (const b of of(apart, "Magic")) {
    assert.match(b, /SetBorderColor 0 0 255 255/);
    assert.match(b, /PlayAlertSound 3 150/);
  }
  for (const b of [...of(apart, "Normal"), ...of(apart, "Rare")]) assert.doesNotMatch(b, /SetBorderColor 0 0 255/);
  // Only one of the two highlighted: just its rule.
  const white = blocks({ baseMagic: { border: "#0000ff" } }, { rarities: ["Normal"] });
  assert.equal(of(white, "Magic").length, 0);
  assert.equal(of(white, "Normal").length, 4);
});

test("filter text: each kind's own look", () => {
  const plan = planFilter({ bases: ["Vaal Regalia"], uniques: [{ name: "Goldrim", base: "Leather Cap" }] }, bases, 1);
  const text = renderFilter(plan, {
    source: "Test",
    importFile: "Base.filter",
    generatedAt: "now",
    tiers: { below: 1, above: 0 },
    looks: {
      unique: { beam: "off", icon: "none", sound: 0 },
      base: { text: "#ffffff", bg: "#200040", bgAlpha: 200, size: 45, beam: "on", hue: "Purple", icon: "Kite", iconSize: 0, sound: 12, volume: 300 },
      similar: { border: "#ff0000", beam: "temp" },
    },
  });
  const blocks = text.split("\r\n\r\n");
  const unique = blocks.find((b) => b.includes("\tRarity Unique"))!;
  assert.ok(!/PlayEffect|MinimapIcon|PlayAlertSound/.test(unique));
  assert.ok(unique.includes("SetTextColor 175 96 37 255") && unique.includes("SetBorderColor 0 220 220 255"));
  const rare = blocks.find((b) => b.includes("\tRarity Rare") && b.includes('"Vaal Regalia"'))!;
  for (const line of ["SetFontSize 45", "SetTextColor 255 255 255 255", "SetBackgroundColor 32 0 64 200", "PlayEffect Purple", "MinimapIcon 0 Purple Kite", "PlayAlertSound 12 300"]) assert.ok(rare.includes(`\t${line}`), line);
  assert.ok(!rare.includes("PlayEffect Purple Temp"));
  // Normal and magic build bases: the same colours on a smaller label, a small icon, no beam or sound.
  const plain = blocks.find((b) => b.includes("\tRarity Normal Magic") && b.includes('"Vaal Regalia"'))!;
  for (const line of ["SetFontSize 41", "SetTextColor 255 255 255 255", "SetBackgroundColor 32 0 64 200", "MinimapIcon 2 Purple Kite"]) assert.ok(plain.includes(`\t${line}`), line);
  assert.ok(!/PlayEffect|PlayAlertSound/.test(plain));
  const similar = blocks.find((b) => b.includes("Similar bases (1 tier below): rares"))!;
  assert.ok(similar.includes("SetBorderColor 255 0 0 255") && similar.includes("PlayEffect Red Temp") && similar.includes("MinimapIcon 2 Red Triangle"));
  // Every line is one the game's filters know.
  for (const line of text.split("\r\n").filter((l) => l.startsWith("\t"))) assert.match(line, /^\t(Rarity|BaseType|AreaLevel|ItemLevel|Corrupted|Mirrored|SetFontSize|SetTextColor|SetBorderColor|SetBackgroundColor|PlayEffect|MinimapIcon|PlayAlertSound) /);
});

test("filter file: out of date as soon as something that goes in it changes", () => {
  const now = { file: "C:/f/PoEssential.filter", print: "a" };
  assert.equal(fileState({ exists: false }, now), "none");
  assert.equal(fileState({ file: now.file, exists: false, print: "a" }, now), "none", "deleted in the folder");
  assert.equal(fileState({ file: now.file, exists: true, print: "a" }, now), "current");
  assert.equal(fileState({ file: now.file, exists: true, print: "b" }, now), "changed");
  assert.equal(fileState({ file: "C:/f/Other.filter", exists: true, print: "a" }, now), "changed", "another name or folder");
  assert.equal(fileState({ file: now.file, exists: true }, now), "unknown", "made before the fingerprint");
});

test("a damaged base name never reaches the filter, not even through a unique", () => {
  const list = filterBaseList()!;
  for (const base of ["Greater", "Rune", "10021", "AbyssalPlain"]) {
    const plan = planFilter({ bases: [], uniques: [{ name: "Headhunter", base }] }, bases, 1, list);
    assert.deepEqual([plan.uniques, plan.unknown], [[], [base]]);
  }
});

test("filter file names: what Windows and the game can take", () => {
  assert.equal(filterFileName("My build"), "My build");
  assert.equal(filterFileName("  Deadeye.filter "), "Deadeye");
  assert.equal(filterFileName("Ice Shot (maps) v2"), "Ice Shot (maps) v2");
  for (const bad of ["", "   ", "a/b", "a\\b", "what?", 'say "hi"', "con", "NUL.txt", "ends with dot.", "x".repeat(61), "PoEssential base - NeverSink Strict", "line\nbreak", 5, undefined])
    assert.equal(filterFileName(bad), undefined, String(bad));
});
