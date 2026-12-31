import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setGame } from "@poe-build-checker/importer";
import { readPriceItem as readAt, type PriceItem } from "./item.js";
import { priceQuery } from "./query.js";

/** With the minimums 10% below the item, unless a test says otherwise. */
const readPriceItem = (text: string, poe1: boolean, margin = 10) => readAt(text, poe1, margin);

const example = (path: string) => readFileSync(new URL(`../../../../importer/examples/${path}`, import.meta.url), "utf8");
const read = (game: "poe1" | "poe2", text: string) => {
  setGame(game);
  return readPriceItem(text, game === "poe1");
};
const ticks = (item: PriceItem) => item.rows.filter((r) => r.on).map((r) => `${r.name} ${r.min}`);

test("a rare's totals and best rolls are ticked, 10% below the item", () => {
  const ring = read("poe1", example("items/ring-ctrl-alt-c.txt"));
  assert.equal(ring.kind, "gear");
  assert.equal(ring.type, "ring");
  assert.deepEqual(ticks(ring), ["Total life 72", "Lightning Resistance 36"]);
  assert.deepEqual(ring.rows.filter((r) => !r.on).map((r) => r.name), ["Total resistance", "Chaos Resistance", "Fire and Cold Resistances", "Dexterity"]);
  // Low life alone doesn't count, nor do low resistances: only the one in its third tier.
  assert.deepEqual(ticks(read("poe2", example("items-poe2/ring-ctrl-c.txt"))), ["Cold Resistance 27"]);
});

test("a weapon is searched by the DPS its tooltip shows, in place of the damage lines", () => {
  const sword = read("poe1", example("items/sword-ctrl-c.txt"));
  assert.deepEqual(ticks(sword), ["DPS 247"]); // (160 + 298) / 2 x 1.2 = 274.8
  assert.ok(!sword.rows.some((r) => /Physical Damage/.test(r.name)));
  const bow = read("poe2", example("items-poe2/crossbow-ctrl-alt-c.txt"));
  assert.equal(ticks(bow)[0], "DPS 500");
  assert.equal(ticks(bow).length, 4);
  assert.equal(bow.corrupted, true);
});

test("a caster weapon has no DPS, and runes are never ticked", () => {
  const wand = read("poe2", "Item Class: Wands\nRarity: Rare\nDoom Song\nWithered Wand\n--------\nItem Level: 80\n--------\n30% increased Spell Damage (rune)\n--------\n12% increased Cast Speed");
  assert.equal(wand.kind, "gear");
  assert.ok(!wand.rows.some((r) => r.key === "dps"));
  assert.ok(wand.rows.some((r) => r.from.includes("rune")));
  assert.ok(wand.rows.every((r) => !r.on || !r.from.includes("rune")));
});

test("a unique's rolls are listed, none ticked", () => {
  const cap = read("poe1", example("items/goldrim-ctrl-c.txt"));
  assert.equal(cap.kind, "unique");
  assert.equal(cap.rows.length, 4);
  assert.deepEqual(ticks(cap), []);
});

test("exchange items, by name and by an uncut gem's level", () => {
  assert.deepEqual(read("poe1", "Item Class: Stackable Currency\nRarity: Currency\nChaos Orb\n--------\nStack Size: 3/20").ids, ["Metadata/Items/Currency/CurrencyRerollRare"]);
  const gem = read("poe2", "Item Class: Uncut Skill Gems\nRarity: Currency\nUncut Skill Gem\n--------\nLevel: 13\n--------\nCreates a gem");
  assert.deepEqual([gem.kind, gem.name, gem.ids], ["exchange", "Uncut Skill Gem (Level 13)", ["Metadata/Items/Gems/SkillGemUncut13"]]);
});

test("what can't be priced says why", () => {
  assert.equal(read("poe2", "Item Class: Rings\nRarity: Rare\nSapphire Ring\n--------\nItem Level: 5\n--------\nUnidentified").reason, "unidentified");
  assert.equal(read("poe2", "Item Class: Skill Gems\nRarity: Gem\nFireball\n--------\nLevel: 3").reason, "unsupported");
  assert.equal(read("poe1", "Item Class: Jewels\nRarity: Rare\nOnyx Eye\nLarge Cluster Jewel\n--------\nItem Level: 84\n--------\nAdds 8 Passive Skills (enchant)").reason, "unsupported");
  assert.throws(() => read("poe1", ""));
});

// ---- Done when 6: the agreed test rares. The numbers are worked out by hand from the rules in
// docs/spec-price-check.md and the games' tier tables, not from what the code answers. The items are made up.

const copy = (itemClass: string, base: string, mods: string[], shown: string[] = [], rarity = "Rare") =>
  [`Item Class: ${itemClass}`, `Rarity: ${rarity}`, "Doom Song", base, "--------", ...shown, "--------", "Item Level: 84", "--------", ...mods].join("\n");
const implicit = (line: string) => [`${line} (implicit)`, "--------"];

const RARES: [game: "poe1" | "poe2", what: string, text: string, ticked: string[]][] = [
  // (120 + 210) / 2 x 1.32 = 217.8 DPS. Critical damage is its best tier, projectile levels the second.
  ["poe2", "attack weapon", copy("Bows", "Gemini Bow", ["165% increased Physical Damage", "Adds 22 to 40 Physical Damage", "15% increased Attack Speed", "+3 to Level of all Projectile Skills", "+24% to Critical Damage Bonus"], ["Physical Damage: 120-210 (augmented)", "Attacks per Second: 1.32 (augmented)"]),
    ["DPS 196", "Critical Damage Bonus 21", "Level of all Projectile Skills 3"]],
  // Five qualify: the third-best tier that comes last (critical damage) is the one left out.
  ["poe2", "caster weapon", copy("Wands", "Withered Wand", ["+155 to maximum Mana", "+3 to Level of all Chaos Spell Skills", "23% increased Cast Speed", "65% increased Critical Hit Chance for Spells", "27% increased Critical Spell Damage Bonus"]),
    ["Maximum Mana 139", "Increased Critical Hit Chance for Spells 58", "Level of all Chaos Spell Skills 3", "Increased Cast Speed 20"]],
  // 24 strength is 12 life: 197 in all. Fire is a best tier, cold only a fourth.
  ["poe2", "body armour", copy("Body Armours", "Soldier Cuirass", ["+185 to maximum Life", "+24 to Strength", "+43% to Fire Resistance", "+28% to Cold Resistance", "+45% of Armour also applies to Elemental Damage"], ["Armour: 900 (augmented)"]),
    ["Total life 177", "Fire Resistance 38", "45% of Armour also applies to Elemental Damage 40"]],
  // Life is only a fourth tier. Cold resistance is a second.
  ["poe2", "boots", copy("Boots", "Secured Leggings", ["30% increased Movement Speed", "+85 to maximum Life", "+38% to Cold Resistance", "+25% to Chaos Resistance"]),
    ["Cold Resistance 34", "Chaos Resistance 22", "Increased Movement Speed 27"]],
  // An implicit has no tier, and 22 fire is a low one. Rarity has three tiers, so it never qualifies.
  ["poe2", "ring", copy("Rings", "Sapphire Ring", [...implicit("+25% to Cold Resistance"), "+125 to maximum Life", "+22% to Fire Resistance", "19% increased Cast Speed", "18% increased Rarity of Items found"]),
    ["Total life 112", "Increased Cast Speed 17"]],
  ["poe2", "jewel", copy("Jewels", "Ruby", ["15% increased Armour", "12% increased Fire Damage", "6% increased Attack Speed"]), []],
  ["poe2", "only low rolls", copy("Rings", "Gold Ring", ["+25 to maximum Life", "+12% to Fire Resistance", "+9 to Dexterity", "10% increased Cast Speed"]), []],

  // (150 + 30 + 52.5) x 1.5 = 348.75 DPS, elemental included.
  ["poe1", "attack weapon", copy("Bows", "Harbinger Bow", ["Adds 20 to 40 Fire Damage", "Adds 5 to 100 Lightning Damage", "38% increased Critical Strike Chance", "+36% to Global Critical Strike Multiplier"], ["Physical Damage: 100-200", "Elemental Damage: 20-40 (augmented), 5-100 (augmented)", "Attacks per Second: 1.50"]),
    ["DPS 313", "Increased Critical Strike Chance 34", "Global Critical Strike Multiplier 32"]],
  // It shows a physical damage, but nothing on it raises that: no DPS.
  ["poe1", "caster weapon", copy("Wands", "Prophecy Wand", [...implicit("38% increased Spell Damage"), "105% increased Spell Damage", "26% increased Cast Speed", "95% increased Spell Critical Strike Chance", "+1 to Level of all Spell Skill Gems"], ["Physical Damage: 26-48", "Attacks per Second: 1.50"]),
    ["Increased Spell Damage 94", "Increased Spell Critical Strike Chance 85", "Increased Cast Speed 23"]],
  ["poe1", "body armour", copy("Body Armours", "Vaal Regalia", ["+95 to maximum Energy Shield", "95% increased Energy Shield", "+102 to maximum Life", "+47% to Fire Resistance", "+33% to Chaos Resistance"], ["Energy Shield: 600 (augmented)"]),
    ["Fire Resistance 42", "Maximum Energy Shield 85", "Chaos Resistance 29", "Increased Energy Shield 85"]],
  ["poe1", "boots", copy("Boots", "Sorcerer Boots", ["30% increased Movement Speed", "+90 to maximum Life", "+28% to Fire Resistance", "+20% to Cold Resistance", "+20 to Dexterity"]),
    ["Total life 81", "Increased Movement Speed 27"]],
  ["poe1", "jewel", copy("Jewels", "Cobalt Jewel", ["7% increased maximum Life", "+15% to Fire Resistance", "+12% to Fire and Cold Resistances", "12% increased Spell Damage"]),
    []],
  ["poe1", "only low rolls", copy("Rings", "Gold Ring", ["+30 to maximum Life", "+8% to Fire Resistance", "+12 to Dexterity"]), []],
];
for (const [game, what, text, ticked] of RARES) {
  test(`agreed rare, ${game}, ${what}`, () => {
    const item = read(game, text);
    assert.equal(item.kind, "gear");
    assert.deepEqual(ticks(item).sort(), [...ticked].sort());
    // What's ticked comes first, and every line of the item is somewhere.
    assert.deepEqual(item.rows.map((r) => r.on), item.rows.map((_, i) => i < ticked.length));
  });
}

test("the best tier is ticked first, after DPS and the totals", () => {
  const wand = read("poe2", RARES[1]![2]);
  assert.deepEqual(ticks(wand).slice(2), ["Level of all Chaos Spell Skills 3", "Increased Cast Speed 20"]); // tiers 2 and 3, after the two best
  assert.equal(ticks(read("poe2", RARES[2]![2]))[0], "Total life 177");
});

test("totals: two low lines add up, strength alone isn't life, a rune's line doesn't count", () => {
  const ring = (...mods: string[]) => ticks(read("poe2", copy("Rings", "Gold Ring", mods)));
  assert.deepEqual(ring("+25 to maximum Life", "+8 to Strength"), ["Total life 26"]); // 25 + 4 = 29
  assert.deepEqual(ring("+8 to Strength", "+9 to Dexterity"), []);
  assert.deepEqual(ring("+12% to Fire Resistance", "+11% to Cold Resistance"), []);
  const boots = read("poe2", copy("Boots", "Secured Leggings", ["+14% to Fire Resistance (rune)", "--------", "+12% to Cold Resistance"]));
  assert.deepEqual(ticks(boots), []);
  assert.deepEqual(boots.rows.map((r) => [r.value, r.from]).sort(), [[12, []], [14, ["rune"]]].sort());
});

test("each resistance has its own row, and all of them together one the player can tick", () => {
  const rows = (game: "poe1" | "poe2", ...mods: string[]) => read(game, copy("Rings", "Sapphire Ring", mods)).rows.map((r) => [r.key, r.name, r.value, r.on]);
  // The implicit's 25 cold counts with the affix's 12.
  assert.deepEqual(rows("poe2", ...implicit("+25% to Cold Resistance"), "+12% to Cold Resistance", "+14% to Fire Resistance", "+13% to Lightning Resistance", "+6% to Chaos Resistance"), [
    ["pseudo.total_resistance", "Total resistance", 70, false],
    ["pseudo.total_fire_resistance", "Fire Resistance", 14, false],
    ["pseudo.total_cold_resistance", "Cold Resistance", 37, false],
    ["pseudo.total_lightning_resistance", "Lightning Resistance", 13, false],
    ["pseudo.total_chaos_resistance", "Chaos Resistance", 6, false],
  ]);
  // One resistance is its own total.
  assert.deepEqual(rows("poe2", "+14% to Fire Resistance").map((r) => r[1]), ["Fire Resistance"]);
  // A line that gives several stays whole, and counts once for each: 15 + 2 x 12. A high one is ticked, so it comes first.
  assert.deepEqual(rows("poe1", "+15% to Fire Resistance", "+12% to Fire and Cold Resistances").map((r) => [r[1], r[2]]), [["Total resistance", 39], ["Fire Resistance", 15], ["Fire and Cold Resistances", 12]]);
  assert.deepEqual(rows("poe2", "+10% to all Elemental Resistances").map((r) => [r[1], r[2]]), [["All Elemental Resistances", 10], ["Total resistance", 30]]);
});

test("the total resistance is searched as the trade site's own total, once ticked", () => {
  const ring = read("poe2", copy("Rings", "Gold Ring", ["+14% to Fire Resistance", "+6% to Chaos Resistance"]));
  const filters = () => (priceQuery(ring, { rows: ring.rows, onlyBase: false, status: "securable", currency: "any" }, false).query as unknown as { stats: { filters: unknown[] }[] }).stats.flatMap((g) => g.filters);
  assert.deepEqual(filters(), []);
  for (const r of ring.rows) r.on = r.name !== "Fire Resistance";
  assert.deepEqual(filters(), [{ id: "pseudo.pseudo_total_resistance", value: { min: 18 } }, { id: "pseudo.pseudo_total_chaos_resistance", value: { min: 6 } }]);
});

test("tiers: as the game's own text gives them, with what they roll", () => {
  const tiers = (item: PriceItem) => item.rows.map((r) => [r.name, r.tiers, r.range && [r.range.min, r.range.max]]);
  // Two armour lines add up, so there is no one range for them; a rune has no tier.
  assert.deepEqual(tiers(read("poe2", example("items-poe2/body-armour-ctrl-alt-c.txt"))).slice(0, 6), [
    ["Increased Armour", [1, 1], undefined],
    ["Armour", [1], [70, 86]],
    ["Strength", [1], [31, 33]],
    ["Armour", [2], [226, 256]],
    ["Reduced Duration of Bleeding on You", [3], [46, 50]],
    ["Increased Armour, Evasion and Energy Shield", undefined, undefined],
  ]);
});

test("tiers: worked out from the roll when the text has none, low ones too", () => {
  const rows = (...mods: string[]) => Object.fromEntries(read("poe2", copy("Rings", "Sapphire Ring", mods)).rows.map((r) => [r.name, [r.tiers, r.range]]));
  const ring = rows(...implicit("+25% to Cold Resistance"), "+38% to Fire Resistance", "+8% to Lightning Resistance", "+12% to Cold Resistance", "+125 to maximum Life", "+20 to Strength");
  assert.deepEqual(ring["Fire Resistance"], [[2], { min: 36, max: 40 }]);
  assert.deepEqual(ring["Lightning Resistance"], [[8], { min: 6, max: 10 }]);
  // Added up with something else: the tier, but not a range the value isn't in.
  assert.deepEqual(ring["Cold Resistance"], [[7], undefined]);
  assert.deepEqual(ring["Total life"], [[1], undefined]);
  assert.deepEqual(ring["Total resistance"], [undefined, undefined]);
  // A unique's lines and a bench craft have none.
  assert.ok(read("poe1", example("items/goldrim-ctrl-c.txt")).rows.every((r) => !r.tiers));
  assert.deepEqual(read("poe1", copy("Rings", "Gold Ring", ["+38% to Fire Resistance (crafted)"])).rows.map((r) => r.tiers), [undefined]);
});

test("minimums: 10% less and rounded down, but values under 10 stay", () => {
  const min = (line: string) => read("poe2", copy("Rings", "Gold Ring", [line])).rows[0]!.min;
  assert.deepEqual([min("+9 to Dexterity"), min("+10 to Dexterity"), min("+11 to Dexterity"), min("+20 to Dexterity"), min("+33 to Dexterity")], [9, 9, 9, 18, 29]);
});

test("PoE1: an abyss jewel's best life roll is ticked", () => {
  // 36 to 40 is the best of an abyss jewel's four life tiers.
  assert.deepEqual(ticks(read("poe1", copy("Abyss Jewels", "Murderous Eye Jewel", ["+38 to maximum Life"]))), ["Total life 34"]);
});

test("PoE1: gloves' best attack speed is ticked", () => {
  assert.deepEqual(ticks(read("poe1", copy("Gloves", "Sorcerer Gloves", ["16% increased Attack Speed"]))), ["Increased Attack Speed 14"]);
});

// ---- Other items

test("unidentified, corrupted, mirrored and sanctified items", () => {
  const ring = copy("Rings", "Gold Ring", ["+25 to maximum Life"]);
  const state = (text: string, game: "poe1" | "poe2" = "poe2") => ((i) => [i.kind, i.corrupted, i.mirrored])(read(game, text));
  assert.deepEqual(state(ring), ["gear", false, false]);
  assert.deepEqual(state(`${ring}\n--------\nCorrupted`), ["gear", true, false]);
  assert.deepEqual(state(`${ring}\n--------\nMirrored`), ["gear", false, true]);
  assert.deepEqual(state(`${ring}\n--------\nCorrupted\n--------\nMirrored`, "poe1"), ["gear", true, true]);
  assert.deepEqual(state(`${ring}\n--------\nSanctified`), ["gear", undefined, false]); // the search doesn't ask
  for (const [rarity, name] of [["Unique", "Leather Cap"], ["Magic", "Gold Ring"], ["Rare", "Gold Ring"]]) {
    const item = read("poe1", `Item Class: Rings\nRarity: ${rarity}\n${name}\n--------\nItem Level: 5\n--------\nUnidentified`);
    assert.deepEqual([item.kind, item.reason, item.rows], ["none", "unidentified", []]);
  }
});

test("currency in a big stack, a waystone, a map, gems and normal items", () => {
  const stack = (game: "poe1" | "poe2") => read(game, "Item Class: Stackable Currency\nRarity: Currency\nExalted Orb\n--------\nStack Size: 1,234/20\n--------\nEnchants a rare item with a new random modifier");
  for (const game of ["poe1", "poe2"] as const) assert.deepEqual([stack(game).kind, stack(game).ids], ["exchange", ["Metadata/Items/Currency/CurrencyAddModToRare"]]);
  const kind = (game: "poe1" | "poe2", text: string) => ((i) => [i.kind, i.reason])(read(game, text));
  const no = ["none", "unsupported"];
  assert.deepEqual(kind("poe2", "Item Class: Waystones\nRarity: Rare\nHidden Path\nWaystone (Tier 15)\n--------\nWaystone Tier: 15\n--------\nItem Level: 80\n--------\n30% increased Pack Size"), no);
  assert.deepEqual(kind("poe1", "Item Class: Maps\nRarity: Rare\nHidden Path\nStrand Map\n--------\nMap Tier: 15\n--------\nItem Level: 80\n--------\n30% increased Pack Size"), no);
  assert.deepEqual(kind("poe1", "Item Class: Skill Gems\nRarity: Gem\nFireball\n--------\nLevel: 20 (Max)\nQuality: +20% (augmented)\n--------\nCorrupted"), no);
  assert.deepEqual(kind("poe1", "Item Class: Body Armours\nRarity: Normal\nSuperior Vaal Regalia\n--------\nItem Level: 86"), ["gear", undefined]);
  for (const size of ["Small", "Medium", "Large"]) assert.deepEqual(kind("poe1", `Item Class: Jewels\nRarity: Magic\nChilling ${size} Cluster Jewel of the Fox\n--------\nItem Level: 84\n--------\nAdds 8 Passive Skills (enchant)`), no);
  assert.deepEqual(kind("poe2", "Item Class: Stackable Currency\nRarity: Currency\n__proto__"), no);
  assert.equal(read("poe1", "Item Class: Body Armours\nRarity: Normal\nSuperior Vaal Regalia\n--------\nItem Level: 86").name, "Vaal Regalia");
});

test("a magic item's base comes out of its name", () => {
  const ring = read("poe2", "Item Class: Rings\nRarity: Magic\nVirile Sapphire Ring of the Fox\n--------\nItem Level: 80\n--------\n+125 to maximum Life");
  assert.deepEqual([ring.kind, ring.baseType, ticks(ring)], ["gear", "Sapphire Ring", ["Total life 112"]]);
});

test("six links, PoE1 only", () => {
  const bow = (game: "poe1" | "poe2", sockets: string) => read(game, copy("Bows", game === "poe1" ? "Harbinger Bow" : "Gemini Bow", ["+30 to Accuracy Rating"], [`Sockets: ${sockets}`])).sixLink;
  assert.deepEqual([bow("poe1", "G-G-R-B-G-G"), bow("poe1", "G-G-R-B-G G"), bow("poe1", "G-G-R"), bow("poe2", "S-S-S-S-S-S")], [true, false, false, false]);
});

test("Windows line endings read the same", () => {
  for (const [game, file] of [["poe1", "items/ring-ctrl-alt-c.txt"], ["poe1", "items/sword-ctrl-c.txt"], ["poe1", "items/goldrim-ctrl-c.txt"], ["poe2", "items-poe2/crossbow-ctrl-alt-c.txt"], ["poe2", "items-poe2/body-armour-ctrl-alt-c.txt"]] as const) {
    const text = example(file).replace(/\r\n/g, "\n");
    assert.deepEqual(read(game, text.replace(/\n/g, "\r\n")), read(game, text), file);
  }
});

test("very long texts: refused, or cut short", () => {
  assert.throws(() => read("poe2", copy("Rings", "Gold Ring", ["x".repeat(70_000)])));
  const many = read("poe2", copy("Rings", "Gold Ring", Array.from({ length: 400 }, (_, i) => `Made up line ${"abcdefghij"[i % 10]}${"klmnopqrst"[Math.floor(i / 10) % 10]}${"uvwx"[Math.floor(i / 100)]} ${"y".repeat(100)}`)));
  assert.ok(many.rows.length > 0 && many.rows.length <= 20);
  assert.ok(many.rows.every((r) => r.name.length <= 120 && !r.searchable && !r.on));
  const named = read("poe2", `Item Class: Rings\nRarity: Unique\n${"N".repeat(900)}\nGold Ring\n--------\nItem Level: 1`);
  assert.deepEqual([named.name.length, named.kind], [100, "none"]); // no such name goes into a search
});

test("not an item", () => {
  for (const text of ["", "\n\n", "--------"]) assert.throws(() => read("poe1", text));
});

test("PoE2: every line of the example items is searched under ids the trade site has", () => {
  setGame("poe2");
  const list = JSON.parse(readFileSync(new URL("../../../../importer/data/generated-poe2/trade-types.json", import.meta.url), "utf8")) as { t: Record<string, string> };
  const letter = { explicit: "e", implicit: "i", fractured: "f", crafted: "c", enchant: "n", rune: "r", desecrated: "d" } as Record<string, string>;
  let ids = 0;
  for (const name of ["body-armour-ctrl-alt-c.txt", "crossbow-ctrl-alt-c.txt", "ring-ctrl-c.txt"]) {
    const item = readPriceItem(readFileSync(new URL(`../../../../importer/examples/items-poe2/${name}`, import.meta.url), "utf8"), false);
    for (const r of item.rows) r.on = r.searchable;
    const q = priceQuery(item, { rows: item.rows, onlyBase: false, status: "securable", currency: "any" }, false).query as unknown as { stats: { filters: { id: string }[] }[] };
    for (const { id } of q.stats.flatMap((g) => g.filters)) {
      const [kind, key] = id.split(".") as [string, string];
      if (kind === "pseudo") continue;
      ids++;
      assert.ok(list.t[key]?.includes(letter[kind]!), `${name}: ${id}`);
    }
  }
  assert.ok(ids > 10);
});

test("PoE2: a wand's spell damage is searched, and a line keeps the number it needs to make sense", () => {
  setGame("poe2");
  const wand = readPriceItem("Item Class: Wands\nRarity: Rare\nDoom Song\nAttuned Wand\n--------\nItem Level: 80\n--------\n{ Prefix Modifier \"Runic\" (Tier: 1) — Damage, Caster }\n48(45-50)% more Spell Damage", false);
  assert.deepEqual(wand.rows.map((r) => [r.name, r.min, r.on, r.searchable]), [["More Spell Damage", 43, true, true]]);
  const regen = readPriceItem("Item Class: Shields\nRarity: Unique\nRise of the Phoenix\nOmen Crest Shield\n--------\nItem Level: 60\n--------\nRegenerate 4% of maximum Life per second", false);
  assert.equal(regen.rows[0]!.name, "Regenerate 4% of maximum Life per second");
});

test("PoE2: a fractured line counts apart from a plain one of the same stat, as on the trade site", () => {
  setGame("poe2");
  const boots = readPriceItem("Item Class: Boots\nRarity: Rare\nGolem Track\nStone Greaves\n--------\nArmour: 370 (augmented)\n--------\nItem Level: 51\n--------\n50% increased Armour (fractured)\n+86 to Armour\n19% increased Armour\n+17 to Stun Threshold", false);
  assert.deepEqual(boots.rows.filter((r) => r.name === "Increased Armour").map((r) => [r.value, r.min, r.from.join()]), [[50, 45, "fractured"], [19, 17, ""]]);
});

test("the minimums start as far below the item as the player chose; small numbers stay as they are", () => {
  setGame("poe2");
  const ring = "Item Class: Rings\nRarity: Unique\nBlackheart\nIron Ring\n--------\nItem Level: 20\n--------\n+44% to Fire Resistance\n+3 to Level of all Spell Skills";
  const mins = (margin?: number) => readPriceItem(ring, false, margin).rows.map((r) => r.min);
  assert.deepEqual([mins(0), mins(10), mins(20), mins()], [[44, 3], [39, 3], [35, 3], [39, 3]]);
});

test("PoE2: a unique's own line is found by its text, and a belt's charm slot as the implicit it is", () => {
  setGame("poe2");
  const belt = readPriceItem("Item Class: Belts\nRarity: Unique\nSolerai's Radiance\nPlate Belt\n--------\nItem Level: 79\n--------\nHas 1 Charm Slot (implicit)\n--------\n+44(30-50)% to Fire Resistance\nIgnites you inflict on Blinded targets deal Damage 84(80-100)% faster", false);
  assert.deepEqual(belt.rows.map((r) => r.searchable), [true, true, true]);
});

const copied = (lines: string) => lines.trim().split("\n").map((l) => l.trim()).join("\n");
const GREAVES = copied(`Item Class: Boots
  Rarity: Normal
  Exceptional Stone Greaves
  --------
  Quality: +25% (augmented)
  Armour: 112 (augmented)
  --------
  Sockets: S S
  --------
  Item Level: 84`);

test("PoE2: a normal item is priced as a base: its level, quality above 20% and extra rune sockets", () => {
  setGame("poe2");
  const boots = readPriceItem(GREAVES, false);
  assert.deepEqual([boots.kind, boots.name, boots.baseType, boots.rows], ["gear", "Stone Greaves", "Stone Greaves", []]);
  assert.deepEqual(boots.base!.map((r) => [r.key, r.value, r.min, r.on]), [["ilvl", 84, 82, true], ["quality", 25, 25, true], ["sockets", 2, 2, true]]);
  const q = priceQuery(boots, { rows: boots.base!, onlyBase: false, asBase: true, status: "securable", currency: "any" }, false).query as Record<string, any>;
  assert.equal(q.type, "Stone Greaves");
  assert.deepEqual(q.filters.type_filters.filters, { rarity: { option: "normal" }, ilvl: { min: 82 }, quality: { min: 25 } });
  assert.deepEqual(q.filters.equipment_filters.filters, { rune_sockets: { min: 2 } });
  // What any player can add makes a base no rarer.
  const plain = readPriceItem(GREAVES.replace("+25%", "+20%").replace("S S", "S").replace("Level: 84", "Level: 40"), false);
  assert.deepEqual(plain.base!.map((r) => [r.key, r.min, r.on]), [["ilvl", 40, true], ["quality", 20, false], ["sockets", 1, false]]);
});

test("a rare as a base keeps its fractured line and leaves its other stats out; PoE1 has its filters elsewhere", () => {
  setGame("poe2");
  const rare = readPriceItem("Item Class: Boots\nRarity: Rare\nGolem Track\nStone Greaves\n--------\nItem Level: 51\n--------\n50% increased Armour (fractured)\n+86 to Armour", false);
  assert.deepEqual(rare.base!.map((r) => [r.name, r.min, r.on]), [["Item level", 51, true], ["Increased Armour", 45, true]]);
  setGame("poe1");
  const old = readPriceItem("Item Class: Boots\nRarity: Normal\nTitan Greaves\n--------\nItem Level: 86", true);
  const q = priceQuery(old, { rows: old.base!, onlyBase: false, asBase: true, status: "securable", currency: "any" }, true).query as Record<string, any>;
  assert.deepEqual([q.type, q.filters.type_filters.filters.ilvl, q.filters.misc_filters.filters.ilvl], ["Titan Greaves", undefined, { min: 86 }]);
});

test("a unique's rolls are ticked when three or fewer can differ, and never what every copy has", () => {
  setGame("poe2");
  const belt = (more = "") => readPriceItem(`Item Class: Belts\nRarity: Unique\nSolerai's Radiance\nPlate Belt\n--------\nItem Level: 79\n--------\n+44(30-50)% to Fire Resistance\n20% increased Light Radius\nIgnites you inflict on Blinded targets deal Damage 84(80-100)% faster${more}`, false).rows.map((r) => r.on);
  assert.deepEqual(belt(), [true, false, true]);
  assert.deepEqual(belt("\n+16(10-20)% to Cold Resistance\n+19(13-19)% to Chaos Resistance"), [false, false, false, false, false]);
});

const ICEFANG = copied(`Item Class: Rings
  Rarity: Unique
  Icefang Orbit
  Iron Ring
  --------
  Requires: Level 36
  --------
  Item Level: 53
  --------
  Adds 1 to 4 Physical Damage to Attacks (implicit)
  --------
  Adds 7(5-7) to 10(9-13) Physical Damage to Attacks
  +26(20-30) to Dexterity
  All Damage taken from Hits while Poisoned Contributes to Magnitude of Chill on you
  28(25-35)% increased Magnitude of Poison you inflict`);

test("added damage is named with its two numbers and searched by their average, as the trade site compares it", () => {
  setGame("poe2");
  const ring = readPriceItem(ICEFANG, false, 0);
  assert.deepEqual(ring.rows.map((r) => [r.name, r.min, r.average, r.on]), [
    ["Adds 7 to 10 Physical Damage to Attacks", 8.5, true, true],
    ["Dexterity", 26, undefined, true],
    ["Increased Magnitude of Poison you inflict", 28, undefined, true],
  ]);
  const q = priceQuery(ring, { rows: ring.rows, onlyBase: false, status: "securable", currency: "any" }, false).query as unknown as { stats: { filters: { value?: { min?: number } }[] }[] };
  assert.deepEqual(q.stats.flatMap((g) => g.filters).map((f) => f.value?.min), [8.5, 26, 28]);
  // On a rare too, and two lines of the same kind are added up number by number.
  const rare = readPriceItem("Item Class: Rings\nRarity: Rare\nDoom Loop\nIron Ring\n--------\nItem Level: 80\n--------\nAdds 1 to 4 Physical Damage to Attacks (implicit)\n--------\nAdds 5 to 9 Physical Damage to Attacks\nAdds 2 to 3 Physical Damage to Attacks", false, 0);
  assert.deepEqual(rare.rows.map((r) => [r.name, r.value, r.from.join()]).sort(), [["Adds 1 to 4 Physical Damage to Attacks", 2.5, "implicit"], ["Adds 7 to 12 Physical Damage to Attacks", 9.5, ""]]);
});

test("PoE2: a unique's fixed numbers are left out, unless this copy has others", () => {
  setGame("poe2");
  const names = (text: string) => readPriceItem(text, false).rows.map((r) => r.name);
  assert.ok(!names(ICEFANG).some((n) => n.startsWith("Adds 1 to 4")));
  // An older copy, or one that was changed, is worth another price for it.
  assert.ok(names(ICEFANG.replace("Adds 1 to 4", "Adds 2 to 5")).includes("Adds 2 to 5 Physical Damage to Attacks"));
  // The game's own range wins over the data.
  assert.ok(names(ICEFANG.replace("Adds 1 to 4", "Adds 1(1-2) to 4(3-5)")).includes("Adds 1 to 4 Physical Damage to Attacks"));
  // A rune's line and a unique the data doesn't know keep every number.
  assert.ok(names(`${ICEFANG}\nAdds 1 to 4 Physical Damage to Attacks (rune)`).includes("Adds 1 to 4 Physical Damage to Attacks"));
  assert.ok(names(ICEFANG.replace("Icefang Orbit", "Unheard Of")).includes("Adds 1 to 4 Physical Damage to Attacks"));
});
