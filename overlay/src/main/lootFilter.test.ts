import assert from "node:assert/strict";
import { test } from "node:test";
import { filterBaseList, gameData, setGame } from "@poe-build-checker/importer";
import {
  BUNDLED_FILTERS,
  bundledFilterText,
  DEFAULT_HIGHLIGHT,
  FILTER_MARKER,
  FILTER_STYLES,
  filterStyle,
  gameBaseName,
  gameColourName,
  highlightColour,
  ladderKey,
  planFilter,
  renderFilter,
  similarBases,
  strictnessLevel,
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
  const plan = { uniques: [], exact: ['Bad" Show', "Ok Base"], similar: [], unknown: [] };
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
  // The strictness files are FilterBlade's Sunprism downloads: that style leaves them as they are.
  for (const b of BUNDLED_FILTERS.poe2) assert.equal(bundledFilterText(b, "sunprism", read), read(b.file)!.split(/\r?\n/).join("\n"));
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
