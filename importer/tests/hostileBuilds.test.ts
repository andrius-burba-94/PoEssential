import { afterEach, describe, expect, it } from "vitest";
import {
  activeMods,
  checkAgainstTargets,
  equippedItems,
  gemArtPath,
  getLoadout,
  guideToPobXml,
  parseBuildXml,
  parseItemText,
  repairGuideXml,
  resolveRanges,
  setGame,
  targetSetFromLoadout,
  uniqueStatLines,
  type PobBuild,
} from "../src/index.js";
import { itemNote } from "../src/guides/buildFile.js";
import { findGem } from "../src/guides/data.js";
import { readNotes } from "../src/guides/notes.js";

/**
 * Builds written to freeze or break the app (security scan 2026-12-30). A guide is saved and read
 * again at every start, so one that hangs or throws used to come back until settings.json was
 * deleted. The numbers after "F" are the scan's findings.
 */
const timed = (fn: () => void) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};
/** Generous for a slow CI machine; the cases took from ten seconds to hours before. */
const SOON = 3000;

afterEach(() => setGame("poe1"));

const poe1 = (parts: { items?: string; tree?: string; skills?: string; config?: string }) =>
  `<PathOfBuilding><Build level="90" className="Ranger"/><Items>${parts.items ?? ""}</Items><Tree>${parts.tree ?? '<Spec title="Default"/>'}</Tree><Skills>${parts.skills ?? ""}</Skills><Config>${parts.config ?? ""}</Config></PathOfBuilding>`;
const targetsOf = (b: PobBuild) => targetSetFromLoadout(b, getLoadout(b)!).slots;
const repeat = (n: number, one: (i: number) => string) => Array.from({ length: n }, (_, i) => one(i)).join("");
/** Distinct short words: "aaa", "aab"… */
const word = (i: number) => [i / 676, i / 26, i].map((x) => String.fromCharCode(97 + (Math.floor(x) % 26))).join("");
/** One rare item with as many different mod lines as its 64 KB allow. */
const hugeItem = `<Item id="1">Rarity: RARE\nBig\nLeather Belt\nImplicits: 0\n${repeat(16_000, (i) => `${word(i)}\n`)}</Item>`;
const builtIns = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"];

describe("names that are built-in property names", () => {
  it("F1: a unique's stats and base", () => {
    setGame("poe2");
    for (const name of builtIns) expect(uniqueStatLines(name)).toBeUndefined();
    expect(uniqueStatLines("Blackheart")?.explicit.length).toBeGreaterThan(0);
    const variant = { title: "A", passives: [], skills: [], items: [{ slot: "Belt", rarity: "UNIQUE" as const, name: "constructor", explicits: [] }] };
    expect(guideToPobXml({ name: "G", source: "test", className: "Ranger", variants: [variant] })).toContain("Rarity: UNIQUE\nconstructor\nconstructor");
  });

  it("F6, F31: gear slots", () => {
    const b = parseBuildXml(poe1({ items: `<Item id="1">Rarity: RARE</Item><Item id="2">Rarity: RARE\nA\nRuby Ring\n+10 to Strength</Item><ItemSet id="1">${builtIns.map((n, i) => `<Slot name="${n}" itemId="${1 + (i % 2)}"/>`).join("")}<Slot name="Ring 1" itemId="2"/></ItemSet>` }));
    expect(Object.keys(b.itemSets[0]!.slots)).toEqual(["Ring 1"]);
    expect(Object.keys(targetsOf(b))).toEqual(["Ring 1"]);
  });

  it("still reads every kind of slot Path of Building writes", () => {
    const names = ["Weapon 1", "Weapon 2 Swap", "Weapon 1Swap Abyssal Socket 1", "Weapon 1 Set 3", "Body Armour", "Ring 3", "Charm 1", "Graft 2", "Flask 5", "Ring 1 Jewel Socket 1", "Belt Abyssal Socket 1"];
    const b = parseBuildXml(poe1({ items: `<Item id="1">Rarity: RARE\nA\nRuby Ring</Item><ItemSet id="1">${names.map((n) => `<Slot name="${n}" itemId="1"/>`).join("")}</ItemSet>` }));
    expect(Object.keys(b.itemSets[0]!.slots)).toEqual(names);
  });
});

describe("item text", () => {
  it("F3: a roll range with hundreds of decimals", () => {
    const line = `(0.${"0".repeat(150)}-1)% increased Fire Damage`;
    expect(() => resolveRanges(line)).not.toThrow();
    const b = parseBuildXml(poe1({ items: `<Item id="1">Rarity: RARE\nA\nRuby Ring\nImplicits: 0\n${line}</Item><ItemSet id="1"><Slot name="Ring 1" itemId="1"/></ItemSet>` }));
    expect(targetsOf(b)["Ring 1"]!.stats).toHaveLength(1);
    expect(resolveRanges("(0.25-0.75)% of Damage Leeched").text).toBe("0.50% of Damage Leeched");
  });

  it("F2, F4, F11, F12, F14: one huge item in very many slots", () => {
    const xml = poe1({ items: `${hugeItem}<ItemSet id="1">${repeat(20_000, (i) => `<Slot name="A${i}" itemId="1"/>`)}</ItemSet>` });
    expect(timed(() => targetsOf(parseBuildXml(xml)))).toBeLessThan(SOON);
  });

  it("F22, F47: one item in very many jewel sockets, and an item checked against it", () => {
    const xml = poe1({ items: `<Item id="1">Rarity: RARE\nBig\nCobalt Jewel\nImplicits: 0\n${repeat(100, (i) => `${word(i)}\n`)}</Item>`, tree: `<Spec title="Default"><Sockets>${repeat(100_000, (i) => `<Socket nodeId="${i + 1}" itemId="1"/>`)}</Sockets></Spec>` });
    let b!: PobBuild;
    expect(timed(() => (b = parseBuildXml(xml)))).toBeLessThan(SOON);
    expect(equippedItems(b, getLoadout(b)!).length).toBeLessThanOrEqual(100);
    const targets = targetsOf(b);
    expect(timed(() => checkAgainstTargets("Item Class: Jewels\nRarity: Rare\nA\nCobalt Jewel\n--------\nItem Level: 84\n--------\n+10 to Strength", targets))).toBeLessThan(SOON);
  });

  it("F27: an influence is listed once", () => {
    const item = parseItemText(`Rarity: RARE\nA\nRuby Ring\n${"Elder Item\n".repeat(3000)}Shaper Item\nImplicits: 0\n+10 to Strength`);
    expect(item.influences).toEqual(["elder", "shaper"]);
  });

  it("F46: long group and variant lists on every line", () => {
    const list = (n: number) => repeat(n, (i) => `${i % 9},`);
    const text = `Rarity: UNIQUE\nA\nRuby Ring\n${"Variant: a\n".repeat(9)}Implicits: 0\n${`{group:${list(240)}}{variant:${list(240)}}x\n`.repeat(60)}`;
    expect(timed(() => { for (let i = 0; i < 100; i++) activeMods(parseItemText(text)); })).toBeLessThan(SOON);
  });

  it("a unique with a line per variant (Forbidden Shako, Megalomaniac) keeps the chosen one", () => {
    const n = 600;
    const text = `Rarity: UNIQUE\nForbidden Shako\nGreat Crown\n${repeat(n, (i) => `Variant: Gem ${i + 1}\n`)}Selected Variant: ${n}\nImplicits: 0\n${repeat(n, (i) => `{variant:${i + 1}}Socketed Gems are Supported by Level ${i + 1} Test\n`)}+(25-30) to all Attributes`;
    expect(activeMods(parseItemText(text)).map((m) => m.text)).toEqual([`Socketed Gems are Supported by Level ${n} Test`, "+(25-30) to all Attributes"]);
  });

  it("F48: thousands of the same line in a copied item", () => {
    const b = parseBuildXml(poe1({ items: `<Item id="1">Rarity: RARE\nA\nGlorious Plate\n+100 to Armour</Item><ItemSet id="1"><Slot name="Body Armour" itemId="1"/></ItemSet>` }));
    const copied = `Item Class: Body Armours\nRarity: Rare\nA\nFull Dragonscale\n--------\nItem Level: 84\n--------\n${"+1 to Armour\n".repeat(4900)}`;
    expect(timed(() => checkAgainstTargets(copied, targetsOf(b)))).toBeLessThan(SOON);
  });

  it("very many items, each with thousands of lines", () => {
    const body = `Rarity: RARE\nA\nB\n${repeat(2000, () => "x\n")}`;
    expect(timed(() => parseBuildXml(poe1({ items: repeat(1900, (i) => `<Item id="${i + 1}">${body}</Item>`) })))).toBeLessThan(SOON * 2);
    expect(timed(() => parseBuildXml(poe1({ items: repeat(300_000, () => `<Item id="1">Rarity:</Item>`) })))).toBeLessThan(SOON * 2);
  }, SOON * 5); // Longer than both together: vitest stops a test at 5 seconds by itself.
});

describe("sets, titles and loadouts", () => {
  it("F7: very many trees whose title is the last item set's", () => {
    const xml = poe1({ tree: '<Spec title="z"/>'.repeat(60_000), items: `${"<ItemSet/>".repeat(120_000)}<ItemSet title="z"/>` });
    expect(timed(() => parseBuildXml(xml))).toBeLessThan(SOON);
  });

  it("F8: a title of megabytes with a thousand link ids", () => {
    const b = parseBuildXml(poe1({ tree: `<Spec title="${"A".repeat(6_000_000)}{${repeat(1000, (i) => `${i},`)}}"/>` }));
    expect(JSON.stringify(b.loadouts).length + JSON.stringify(b.warnings).length).toBeLessThan(1_000_000);
    const tagged = parseBuildXml(poe1({ tree: `<Spec title="{${repeat(1000, (i) => `${i},`)}}${"A".repeat(6_000_000)}"/>` }));
    expect(JSON.stringify(tagged.loadouts).length + JSON.stringify(tagged.warnings).length).toBeLessThan(1_000_000);
  });

  it("F9, F35, F73: warnings stay few and short, and say how many more there are", () => {
    const b = parseBuildXml(poe1({ items: `<ItemSet id="1" title="${"T".repeat(200_000)}">${repeat(90, (i) => `<Slot name="S${i}" itemId="7"/>`)}</ItemSet>` }));
    expect(b.warnings.length).toBeLessThanOrEqual(51);
    expect(b.warnings.at(-1)).toMatchObject({ code: "MORE_WARNINGS", message: expect.stringContaining("40 more") });
    expect(JSON.stringify(b.warnings).length).toBeLessThan(100_000);
    expect(parseBuildXml(poe1({ tree: `<Spec title="A {${"1,".repeat(100)}}"/>` })).warnings).toEqual([]);
  });

  it("F23: one title with hundreds of thousands of link ids", () => {
    const b = parseBuildXml(poe1({ tree: `<Spec title="x{${repeat(200_000, (i) => `${i.toString(36)},`)}}"/>` }));
    expect(b.loadouts.length).toBeLessThanOrEqual(200);
    const many = parseBuildXml(poe1({ tree: repeat(150, (t) => `<Spec title="x{${repeat(40, (i) => `${(t * 40 + i).toString(36)},`)}}"/>`) }));
    expect(many.loadouts).toHaveLength(200);
    expect(many.warnings.map((w) => w.code)).toEqual(["BUILD_TRIMMED"]);
    expect(many.loadouts.some((l) => l.key === many.activeLoadoutKey)).toBe(true);
  });

  it("F33: hundreds of thousands of sets of each kind", () => {
    const b = parseBuildXml(poe1({ skills: "<SkillSet/>".repeat(100_000), config: "<ConfigSet/>".repeat(100_000), items: "<ItemSet/>".repeat(100_000) }));
    for (const sets of [b.skillSets, b.configSets, b.itemSets]) expect(sets.length).toBeLessThanOrEqual(200);
    expect(b.warnings.filter((w) => w.code === "BUILD_TRIMMED")).toHaveLength(1);
  });

  it("F16: a gem group with hundreds of thousands of gems", () => {
    const b = parseBuildXml(poe1({ skills: `<SkillSet id="1"><Skill enabled="true">${'<Gem nameSpec="a"/>'.repeat(300_000)}</Skill></SkillSet>` }));
    expect(b.skillSets[0]!.skills[0]!.gems.length).toBeLessThanOrEqual(50);
  });
});

describe("the XML itself", () => {
  it("F20: an element name of megabytes with very many children", () => {
    const name = "A".repeat(1_000_000);
    expect(timed(() => parseBuildXml(`<PathOfBuilding><${name}>${"<a/>".repeat(200_000)}</${name}></PathOfBuilding>`))).toBeLessThan(SOON);
  });
});

describe("the repair of saved PoE2 guides, at every start", () => {
  const ours = (body: string, from = "Build Planner file") => `<?xml version="1.0"?>\n<PathOfBuilding2>\n${body}\n<Notes>Imported by PoEssential from ${from}.</Notes>\n</PathOfBuilding2>`;

  it("F10: long runs of spaces in an item", () => {
    const spaces = " ".repeat(200_000);
    expect(timed(() => itemNote(`A${spaces}B\n+1${spaces}x`))).toBeLessThan(SOON);
    expect(timed(() => repairGuideXml(ours(`<Items><Item id="1">\nRarity: RARE\nN\nA${" ".repeat(2_000_000)}B\nImplicits: 0\n#\n</Item></Items>`)))).toBeLessThan(SOON);
    expect(itemNote("Ascetic Garb (Dex/Int Base)\n1. #% to Fire Resistance (local)\n2) Skill (local)  ")).toEqual({ base: "Ascetic Garb", explicits: ["#% to Fire Resistance", "Skill"] });
  });

  it("F13: a skill label full of replacement patterns", () => {
    setGame("poe2");
    const xml = ours(`<Skills><Skill label="zzz${"$'".repeat(48)}"></Skill>${`<Skill label="zzz" a="${"\\".repeat(20_000)}">`.repeat(70)}</Skills>`);
    const fixed = repairGuideXml(xml);
    expect(fixed.length).toBeLessThan(xml.length * 1.1);
  });

  it("F17: a huge skill label copied into every gem", () => {
    setGame("poe2");
    const xml = ours(`<Skills><Skill label="${"'".repeat(300_000)}ab"></Skill>${'<Gem nameSpec="ab"/>'.repeat(300)}</Skills>`);
    expect(repairGuideXml(xml).length).toBeLessThan(xml.length * 1.1);
  });

  it("F15: hundreds of thousands of unknown gems", () => {
    setGame("poe2");
    findGem("Ice Shot");
    const xml = ours(`<Skills>${'<Gem nameSpec="Zz"/>'.repeat(300_000)}</Skills>`);
    expect(timed(() => repairGuideXml(xml))).toBeLessThan(SOON);
    expect(findGem("iceshot")?.name).toBe("Ice Shot");
    expect(findGem("iceshotplayer")?.name).toBe("Ice Shot");
  });
});

describe("other lookups", () => {
  it("F21: a note can name only so many items", () => {
    const names = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `n${i}` }));
    const notes = readNotes(JSON.stringify(Array.from({ length: 8 }, () => ({ id: "stage", blocks: Array.from({ length: 150 }, () => ({ kind: "p", text: names(200) })) }))))!;
    expect(notes.flatMap((s) => s.blocks).flatMap((x) => x.text).length).toBeLessThanOrEqual(5000);
  });

  it("F34: a gem name of megabytes", () => {
    expect(timed(() => gemArtPath(`x${" of".repeat(1_000_000)} y`))).toBeLessThan(SOON);
    expect(gemArtPath("Fireball of Radiation")).toBe("Gems/Fireball");
  });
});
