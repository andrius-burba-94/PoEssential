import assert from "node:assert/strict";
import { test } from "node:test";
import { gameData } from "@poe-build-checker/importer";
import { bundledFilterPath, FILTER_MARKER, FILTER_STYLES, filterStyle, gameBaseName, ladderKey, planFilter, renderFilter, similarBases } from "./lootFilter.js";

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

test("filter styles: saved style if the game bundles it, every style's files are shipped", async () => {
  const { existsSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  assert.equal(filterStyle("poe2", "sunprism"), "sunprism");
  assert.equal(filterStyle("poe2", "customsounds"), "default");
  assert.equal(filterStyle("poe2", undefined), "default");
  // PoE1 bundles only NeverSink's default colours: a style picked in PoE2 doesn't carry over.
  assert.equal(filterStyle("poe1", "sunprism"), "default");
  assert.equal(bundledFilterPath("default", "NeverSink-2-SEMI-STRICT.filter"), "NeverSink-2-SEMI-STRICT.filter");
  assert.equal(bundledFilterPath("zen", "NeverSink-2-SEMI-STRICT.filter"), "zen/NeverSink-2-SEMI-STRICT.filter");
  // From dist/main/ (where the tests run) or src/main/: resources/ is two folders up.
  const resources = fileURLToPath(new URL("../../resources/", import.meta.url));
  for (const [gameId, dir] of [["poe1", "filters"], ["poe2", "filters-poe2"]] as const) {
    for (const s of FILTER_STYLES[gameId]) {
      for (const file of ["NeverSink-1-REGULAR.filter", "NeverSink-2-SEMI-STRICT.filter", "NeverSink-3-STRICT.filter"]) {
        assert.ok(existsSync(`${resources}${dir}/${bundledFilterPath(s.id, file)}`), `${dir}/${bundledFilterPath(s.id, file)}`);
      }
    }
  }
});
