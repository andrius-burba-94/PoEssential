import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { gameData, setGame } from "@poe-build-checker/importer";
import { filterExamples, type AreaExamples } from "./filterExamples.js";
import { catches, fateOf, filterVersion, parseFilter, type Drop } from "./filterReader.js";
import { BUNDLED_FILTERS, bundledFilterText, FILTER_STYLES, planFilter, renderFilter } from "./lootFilter.js";

const ring: Drop = { base: "Gold Ring", cls: "Rings", rarity: "Rare", num: { ItemLevel: 75, AreaLevel: 75, StackSize: 1 } };
const fate = (text: string, d: Drop = ring) => fateOf(parseFilter(text), d);

test("filter reader: the first matching block decides, switched-off blocks and comments don't count", () => {
  assert.equal(fate('Show\n\tClass "Belts"\nHide\n\tClass "Rings" # all rings\nShow\n\tRarity Rare').result, "hidden");
  assert.equal(fate('#Hide\n#\tClass "Rings"\nShow\n\tRarity Rare\n\tSetFontSize 40').result, "shown");
  // No block matches: the game shows it.
  assert.equal(fate('Hide\n\tClass "Belts"').result, "shown");
  // Windows line endings and a byte order mark read the same.
  assert.equal(fate('\uFEFFHide\r\n\tClass "Rings"\r\n').result, "hidden");
});

test("filter reader: names contain, == is exact, ! turns it round", () => {
  const hit = (line: string, d: Drop = ring) => fate(`Hide\n\t${line}`, d).result === "hidden";
  assert.ok(hit('BaseType "Gold"') && hit('BaseType == "Gold Ring"') && hit("BaseType Gold Amethyst"));
  assert.ok(!hit('BaseType == "Gold"') && !hit('BaseType ! "Gold"') && hit('BaseType ! "Iron" "Coral"'));
  assert.ok(hit('Class == "Rings"') && hit('Class == "Ring"') && !hit('Class == "Belts"'));
  assert.ok(hit("Rarity Rare") && hit("Rarity >= Magic") && hit("Rarity Normal Rare") && !hit("Rarity < Rare") && !hit("Rarity ! Rare"));
  assert.ok(hit("ItemLevel >= 75") && hit("ItemLevel 75") && !hit("ItemLevel > 75") && !hit("Quality > 0") && hit("Quality 0"));
  assert.ok(hit("Corrupted False") && !hit("Corrupted True") && !hit('HasExplicitMod "Tyrannical"') && !hit('HasExplicitMod >=2 "a" "b"'));
  assert.ok(hit("HasInfluence None") && !hit("HasInfluence Shaper Elder"));
});

test("filter reader: Continue adds its look and goes on, later lines win", () => {
  const f = fate("Show\n\tRarity Rare\n\tSetFontSize 30\n\tSetBorderColor 1 2 3\n\tPlayEffect Red Temp\n\tContinue\nShow\n\tClass \"Rings\"\n\tSetFontSize 45");
  assert.ok(f.result === "shown");
  assert.deepEqual(f.look, { name: "Gold Ring", size: 45, border: [1, 2, 3, 255], beam: "Red", shortBeam: true });
  const off = fate("Show\n\tPlayEffect Red Temp\n\tContinue\nShow\n\tPlayEffect None");
  assert.ok(off.result === "shown" && off.look.beam === undefined && off.look.shortBeam === undefined);
});

test("filter reader: says it can't tell instead of guessing", () => {
  assert.equal(fate("Hide\n\tSomethingNew 5\nShow").result, "unsure");
  // Only where it could decide: a block that can't match anyway doesn't matter.
  assert.equal(fate('Hide\n\tSomethingNew 5\n\tClass "Belts"\nShow\n\tClass "Rings"').result, "shown");
  assert.equal(fate('Import "other.filter"\nShow').result, "unsure");
  assert.equal(fate('hide\n\tClass "Rings"\nShow').result, "unsure", "small letters");
  assert.equal(filterExamples("poe1", "<html>not a filter</html>", "", {}), undefined);
  assert.equal(fate('Hide\n\tClass "Rings"\nImport "other.filter"').result, "hidden");
});

const text = (game: "poe1" | "poe2", level: number, style = "default") => {
  const dir = new URL(`../../resources/${game === "poe2" ? "filters-poe2" : "filters"}/`, import.meta.url);
  return bundledFilterText(BUNDLED_FILTERS[game].find((b) => b.id === `neversink-${level}`)!, style, (f) => (existsSync(new URL(f, dir)) ? readFileSync(new URL(f, dir), "utf8") : undefined));
};
const hidden = (a: AreaExamples) => a.hides.map((x) => `${x.name}, ${x.cap}`);

test("examples: what NeverSink's PoE2 filter really hides, by strictness", () => {
  setGame("poe2");
  try {
    const bases = gameData().bases;
    const at = (level: number) => filterExamples("poe2", text("poe2", level), "", bases)!;
    assert.deepEqual(hidden(at(0).maps), []);
    assert.deepEqual(hidden(at(1).maps), ["Crude Bow, White bow", "Ultimate Life Flask, White flask"]);
    assert.deepEqual(hidden(at(2).maps), ["Scroll of Wisdom, Currency", "Full Plate, Rare body armour", "Crude Bow, White bow", "Ultimate Life Flask, White flask"]);
    // In the campaign a white Full Plate shows up to Strict: its own levelling rule names armour bases.
    assert.deepEqual(hidden(at(3).campaign), ["Lesser Life Flask, White flask"]);
    assert.ok(hidden(at(4).campaign).includes("Full Plate, White body armour"));
    // Stricter never shows more, everything is answered, and valuable currency always shows.
    for (const area of ["campaign", "maps"] as const) {
      let before = new Set<string>();
      for (let level = 0; level <= 6; level++) {
        const e = at(level)[area];
        assert.equal(e.unsure, 0);
        const now = new Set(hidden(e));
        for (const n of before) assert.ok(now.has(n), `${n} at ${level}`);
        for (const n of ["Divine Orb", "Chaos Orb"]) assert.ok(e.shows.some((s) => s.name === n), n);
        // NeverSink tiers currency by price: since 1.0.3b Uber Plus Strict hides Exalted Orbs too.
        assert.equal(now.has("Exalted Orb, Currency"), level === 6, `Exalted Orb at ${level}`);
        before = now;
      }
    }
    // A style changes the looks, not what shows.
    const cobalt = filterExamples("poe2", text("poe2", 2, "cobalt"), "", bases)!.maps;
    assert.deepEqual(hidden(cobalt), hidden(at(2).maps));
    assert.notDeepEqual(cobalt.shows.map((s) => s.look.bg), at(2).maps.shows.map((s) => s.look.bg));
    assert.ok(FILTER_STYLES.poe2.length > 1);
  } finally {
    setGame("poe1");
  }
});

test("examples: PoE1's filters are read in full too", () => {
  for (const level of [1, 2, 3]) {
    const e = filterExamples("poe1", text("poe1", level), "", gameData().bases)!;
    assert.deepEqual([e.campaign.unsure, e.maps.unsure], [0, 0]);
    assert.ok(e.maps.shows.some((s) => s.name === "Divine Orb") && hidden(e.maps).includes("Driftwood Wand, White wand"));
  }
});

test("examples: a drop the build's own rules catch makes way for another", () => {
  const bases = gameData().bases;
  const plan = planFilter({ bases: ["Amethyst Ring"], uniques: [] }, bases, 0);
  const ours = renderFilter(plan, { source: "", generatedAt: "", tiers: 0, endgameAreaLevel: 68 });
  assert.ok(catches(parseFilter(ours), { base: "Amethyst Ring", cls: "Rings", rarity: "Rare" }));
  const e = filterExamples("poe1", text("poe1", 2), ours, bases)!;
  assert.ok(!e.maps.shows.some((s) => s.name === "Amethyst Ring"));
  assert.ok([...e.maps.shows, ...e.maps.hides].some((s) => s.cap === "Rare ring"));
});

test("the version comes from the filter's own header", () => {
  assert.match(filterVersion(text("poe2", 2))!, /^\d+\.\d+\.\d+/);
  assert.match(filterVersion(text("poe1", 2))!, /^\d+\.\d+\.\d+/);
  assert.equal(filterVersion("Show\n"), undefined);
});
