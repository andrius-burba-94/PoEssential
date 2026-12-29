import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkItem, encodeBuildCode, equippedItems, getLoadout, importBuild, importBuildFiles, parseBuildFile, setGame, guideFromBuildFiles, guideToPobXml, parseBuildXml, repairGuideXml, targetSetFromLoadout } from "../src/index.js";
import { attributePicks, formatMod, maxrollFromPlannerHtml, nodeList, optionPicks, rankedStats, stageLevels } from "../src/guides/maxroll.js";
import { noteBlocks, readNotes } from "../src/guides/notes.js";
import { runeEffects } from "../src/guides/runes.js";
import { itemText, resolveAttributes } from "../src/guides/toPob.js";
import { mobalyticsFromHtml } from "../src/guides/mobalytics.js";
import { splitWeaponSets } from "../src/guides/model.js";
import { embeddedJson } from "../src/guides/pageData.js";
import { gemSlug, guideData, nameFromSlug } from "../src/guides/data.js";

/** A small Build Planner file in the official format (two variants of one guide). */
const buildFile = (variant: string, extra: { passives?: unknown[]; mods?: string[] } = {}) =>
  JSON.stringify({
    author: "Tester",
    link: "https://example.com/poe-2/builds/test-deadeye",
    ascendancy: "Ranger1",
    name: `${variant} - Test Deadeye`,
    inventory_slots: [
      { inventory_id: "Weapon1", additional_text: "Warmonger Bow\n1. Adds 20 to 40 Physical Damage", level_interval: [77, 100], slot_x: 0, slot_y: 0 },
      { inventory_id: "Helm1", additional_text: ["Ancestral Tiara", ...(extra.mods ?? ["1. +42 to maximum Life", "2. +41% to Fire Resistance"])].join("\n"), level_interval: [80, 100], slot_x: 0, slot_y: 0 },
      { inventory_id: "Belt1", unique_name: "Headhunter", slot_x: 0, slot_y: 0 },
      { inventory_id: "Ring1", additional_text: "Gold Ring\n1. +20% to Chaos Resistance", slot_x: 0, slot_y: 0 },
      { inventory_id: "Flask1", additional_text: "Ultimate Life Flask\n1. 20% reduced Charges per use", slot_x: 0, slot_y: 0 },
      { inventory_id: "Flask1", additional_text: "Ultimate Mana Flask\n1. 20% reduced Charges per use", slot_x: 0, slot_y: 0 },
      { inventory_id: "Charm1", additional_text: "Thawing Charm\n1. 26% increased Duration", slot_x: 0, slot_y: 0 },
      { inventory_id: "Charm1", unique_name: "Nascent Hope", slot_x: 0, slot_y: 0 },
    ],
    passives: extra.passives ?? [{ id: "evasion11" }, { id: "evasion12" }, { id: "daze_7", weapon_set: 1 }, { id: "daze_7", weapon_set: 2 }, { id: "criticals13", weapon_set: 2 }],
    skills: [
      { id: "Metadata/Items/Gem/SkillGemIceShot", level_interval: [31, 100], support_skills: [{ id: "Metadata/Items/Gems/SupportGemFork" }] },
    ],
  });

describe("guide imports (PoE2)", () => {
  beforeAll(() => setGame("poe2"));
  afterAll(() => setGame("poe1"));

  it("reads a Build Planner file: slots, mods, uniques, passives, gems", () => {
    const f = parseBuildFile(buildFile("Endgame"), "a.build");
    expect(f.ascendancy).toBe("Ranger1");
    expect(f.unknownPassives).toBe(0);
    const v = f.variant;
    expect(v.items.map((i) => i.slot)).toEqual(["Weapon 1", "Helmet", "Belt", "Ring 1", "Flask 1", "Flask 2", "Charm 1", "Charm 2"]);
    expect(v.items[1]).toMatchObject({ rarity: "RARE", base: "Ancestral Tiara", explicits: ["+42 to maximum Life", "+41% to Fire Resistance"], levelRange: { min: 80, max: 100 } });
    expect(v.items[2]).toMatchObject({ rarity: "UNIQUE", name: "Headhunter" });
    const ids = guideData().passiveIds;
    // daze_7 is in both weapon sets: a normal passive. criticals13 is weapon set 2 only.
    expect(v.passives).toContain(ids.daze_7);
    expect(v.weaponSet1).toBeUndefined();
    expect(v.weaponSet2).toEqual([ids.criticals13]);
    expect(v.skills[0]!.gems.map((g) => g.ref)).toEqual(["Metadata/Items/Gem/SkillGemIceShot", "Metadata/Items/Gems/SupportGemFork"]);
  });

  it("reads a Build Planner stat priority note: markup, headings, base hints, stats without values", () => {
    const note = "Ascetic Garb (Dex/Int Base)\r\n\r\n<b>{<m>{Stat Priority}}\r\n-------------------\r\n<s>{1. # to Evasion Rating (local)\r\n2. #% to Fire Resistance\r\n3. Instant Recovery (local)}";
    const runeforged = "<rgb(162, 207, 251)>{<b>{<m>{Runeforged Feathered Sandals (Int Base)}}}\r\n<s>{1. #% increased Movement Speed}";
    const f = parseBuildFile(
      JSON.stringify({ name: "Campaign - Test", ascendancy: "Ranger1", inventory_slots: [{ inventory_id: "BodyArmour1", additional_text: note }, { inventory_id: "Boots1", additional_text: runeforged }] }),
      "c.build",
    );
    expect(f.variant.items[0]).toMatchObject({ base: "Ascetic Garb", explicits: ["# to Evasion Rating", "#% to Fire Resistance", "Instant Recovery"] });
    expect(f.variant.items[1]).toMatchObject({ base: "Runeforged Feathered Sandals", explicits: ["#% increased Movement Speed"] });
    // Path of Building stops loading a build at a "#" it has no number for: "any value" is 1.
    const xml = guideToPobXml(guideFromBuildFiles([f]));
    expect(xml).not.toContain("#");
    expect(xml).toContain("+1 to Evasion Rating\n+1% to Fire Resistance\nInstant Recovery");
    expect(xml).toContain("1% increased Movement Speed");
  });

  it("repairs Build Planner items imported before 0.9.4", () => {
    const old = guideToPobXml(guideFromBuildFiles([parseBuildFile(buildFile("Endgame"), "g.build")])).replace(
      /<Item id="2">[\s\S]*?<\/Item>/,
      `<Item id="2">\nRarity: RARE\n&lt;b&gt;{Ancestral Tiara (Int Base)}\n&lt;b&gt;{Ancestral Tiara (Int Base)}\nItem Level: 82\nImplicits: 0\n&lt;b&gt;{&lt;m&gt;{Stat Priority}}\n-------------------\n&lt;s&gt;{1. # to maximum Life\n#% to Fire Resistance}\n</Item>`,
    );
    const xml = repairGuideXml(old);
    expect(xml).toContain(`<Item id="2">\nRarity: RARE\nAncestral Tiara\nAncestral Tiara\nImplicits: 0\n+1 to maximum Life\n+1% to Fire Resistance\n</Item>`);
    expect(repairGuideXml(xml)).toBe(xml);
  });

  it("refuses files that aren't Build Planner files", () => {
    expect(() => parseBuildFile("not json", "x.build")).toThrowError(/isn't a Build Planner file/);
    expect(() => parseBuildFile('{"hello":1}', "x.build")).toThrowError(/no gear, passives or skills/);
  });

  it("turns a guide into a PoB (PoE2) build with one loadout per file", () => {
    const guide = guideFromBuildFiles([parseBuildFile(buildFile("Early"), "e.build"), parseBuildFile(buildFile("Endgame"), "g.build")]);
    expect(guide.name).toBe("Test Deadeye");
    const xml = guideToPobXml(guide);
    expect(xml).toMatch(/^<\?xml[^]*<PathOfBuilding2>/);
    expect(xml).toContain('ascendancyInternalId="Ranger1"');
    expect(xml).toContain('<Item id="3" poessentialUnique="1">');
    expect(xml).toContain('gemId="Metadata/Items/Gem/SkillGemIceShot" skillId="IceShotPlayer" nameSpec="Ice Shot"');
    // Ring implicits come from the base.
    expect(xml).toMatch(/Gold Ring\nImplicits: 1\n\(6-15\)% increased Rarity of Items found/);
  });

  it("imports Build Planner files as a guide whose loadouts are the files", async () => {
    const res = await importBuildFiles([
      { name: "e.build", text: buildFile("Early") },
      { name: "g.build", text: buildFile("Endgame", { mods: ["1. +90 to maximum Life"] }) },
    ]);
    expect(res.source).toEqual({ kind: "buildFile", files: ["e.build", "g.build"] });
    expect(res.build.loadouts.map((l) => l.name)).toEqual(["Early", "Endgame"]);
    const end = getLoadout(res.build, res.build.loadouts[1]!.key);
    const helmet = equippedItems(res.build, end).find((e) => e.slot === "Helmet");
    expect(helmet?.item.raw).toContain("+90 to maximum Life");
    const belt = equippedItems(res.build, end).find((e) => e.slot === "Belt");
    expect(belt?.item.raw).toMatch(/Rarity: UNIQUE\nHeadhunter\nHeavy Belt/);
  });

  it("finds embedded page JSON, braces inside strings included", () => {
    const html = '<script>window.__X__ = {"a":"}{","b":{"c":[1,2]}};</script>';
    expect(embeddedJson(html, "window.__X__")).toEqual({ a: "}{", b: { c: [1, 2] } });
    expect(embeddedJson("<p>nothing</p>", "window.__X__")).toBeUndefined();
  });

  it("reads a Mobalytics guide page", () => {
    const state = {
      x: {
        userGeneratedDocumentBySlug: {
          data: {
            data: {
              name: "Sample Deadeye",
              author: { name: "Someone" },
              buildVariants: {
                values: [
                  {
                    id: "v1",
                    equipment: {
                      mainHand: { set1: { commonItem: { name: "Warmonger Bow", isUnique: false, explicitDescriptions: [{ description: "Adds 20 to 40 Physical Damage" }] } } },
                      belt: { uniqueItem: { name: "Headhunter", isUnique: true } },
                    },
                    skillGems: { gems: [{ activeSkill: { gemSlug: "iceshotplayer", name: "Ice Shot" }, subSkills: [{ gemSlug: "supportforkplayer" }] }] },
                    passiveTree: {
                      mainTree: { selectedSlugs: [`node-${guideData().passiveIds.evasion11}`] },
                      ascendancyTree: { selectedSlugs: Object.entries(guideData().ascendancyNodes).filter(([, a]) => a === "Ranger1").slice(0, 2).map(([n]) => `node-${n}`) },
                    },
                  },
                ],
              },
            },
          },
        },
      },
    };
    const html = `<button data-key="v1" role="tab"><div>Endgame</div></button><script>window.__PRELOADED_STATE__=${JSON.stringify(state)};</script>`;
    const res = mobalyticsFromHtml(html, "https://mobalytics.gg/poe-2/builds/sample");
    expect(res.kind).toBe("guide");
    if (res.kind !== "guide") return;
    expect(res.guide).toMatchObject({ name: "Sample Deadeye", author: "Someone", ascendancy: "Ranger1", source: "Mobalytics" });
    const v = res.guide.variants[0]!;
    expect(v.title).toBe("Endgame");
    expect(v.items).toEqual([
      expect.objectContaining({ slot: "Weapon 1", rarity: "RARE", base: "Warmonger Bow", explicits: ["Adds 20 to 40 Physical Damage"] }),
      expect.objectContaining({ slot: "Belt", rarity: "UNIQUE", name: "Headhunter" }),
    ]);
    expect(guideToPobXml(res.guide)).toContain('nameSpec="Fork"');
  });

  it("reads the third ring slot (the Ritualist's Unfurled Finger) from every source", () => {
    // Mobalytics: "extraRing".
    const ring = (name: string) => ({ commonItem: { name, isUnique: false } });
    const state = { userGeneratedDocumentBySlug: { data: { data: { name: "Ritualist", buildVariants: { values: [{ id: "v1", equipment: { leftRing: ring("Ruby Ring"), rightRing: ring("Topaz Ring"), extraRing: ring("Sapphire Ring") } }] } } } } };
    const mob = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify(state)};</script>`, "https://mobalytics.gg/poe-2/builds/x");
    if (mob.kind !== "guide") throw new Error("expected a guide");
    expect(mob.guide.variants[0]!.items.map((i) => [i.slot, i.base])).toEqual([["Ring 1", "Ruby Ring"], ["Ring 2", "Topaz Ring"], ["Ring 3", "Sapphire Ring"]]);
    // As far as the build the app shows.
    const build = parseBuildXml(guideToPobXml({ ...mob.guide, className: "Huntress" }));
    expect(Object.keys(build.itemSets[0]!.slots)).toEqual(["Ring 1", "Ring 2", "Ring 3"]);

    // Maxroll: "Ring3", the game's own name.
    const path = Object.entries(guideData().baseIds).find(([, n]) => n === "Gold Ring")![0];
    const planner = { planner: { equipment: { variants: [{ name: "A", items: { Ring: 1, Ring2: 1, Ring3: 1 } }] } }, items: { "1": { rarity: "rare", base: path } } };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { data: JSON.stringify(planner) } } } } };
    const max = maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc");
    expect(max.variants[0]!.items.map((i) => i.slot)).toEqual(["Ring 1", "Ring 2", "Ring 3"]);

    // Build Planner files.
    const file = JSON.stringify({ name: "A", inventory_slots: ["Ring1", "Ring2", "Ring3"].map((inventory_id) => ({ inventory_id, additional_text: "Gold Ring" })) });
    expect(parseBuildFile(file, "a.build").variant.items.map((i) => i.slot)).toEqual(["Ring 1", "Ring 2", "Ring 3"]);
  });

  it("reads Mobalytics' weapon sets, the third included", () => {
    const { evasion11, evasion12, criticals13, daze_7 } = guideData().passiveIds;
    const bow = (n: number) => ({ commonItem: { name: `Warmonger Bow`, isUnique: false, explicitDescriptions: [{ description: `+${n}% to Critical Hit Chance` }] } });
    const state = {
      userGeneratedDocumentBySlug: {
        data: {
          data: {
            name: "Three sets",
            buildVariants: {
              values: [
                {
                  id: "v1",
                  equipment: {
                    mainHand: { set1: bow(1), set2: bow(2), set3: bow(3) },
                    offHand: { set3: { commonItem: { name: "Sacral Quiver", isUnique: false } } },
                  },
                  passiveTree: {
                    mainTree: { selectedSlugs: [`node-${evasion11}`] },
                    set1Tree: { selectedSlugs: [`node-${evasion12}`] },
                    set2Tree: { selectedSlugs: [`node-${daze_7}`] },
                    set3Tree: { selectedSlugs: [`node-${criticals13}`] },
                  },
                },
              ],
            },
          },
        },
      },
    };
    const html = `<script>window.__PRELOADED_STATE__=${JSON.stringify(state)};</script>`;
    const res = mobalyticsFromHtml(html, "https://mobalytics.gg/poe-2/builds/three-sets");
    if (res.kind !== "guide") throw new Error("not a guide");
    const v = res.guide.variants[0]!;
    expect(v.items.map((i) => i.slot)).toEqual(["Weapon 1", "Weapon 1 Swap", "Weapon 1 Set 3", "Weapon 2 Set 3"]);
    expect(v.passives).toEqual([evasion11, evasion12, daze_7, criticals13]);
    expect(v).toMatchObject({ weaponSet1: [evasion12], weaponSet2: [daze_7], weaponSet3: [criticals13] });
  });

  it("reads Mobalytics' name slugs (PoE2 1.0) and names gems PoB doesn't know yet", () => {
    const state = {
      userGeneratedDocumentBySlug: {
        data: {
          data: {
            name: "Shadow starter",
            buildVariants: {
              values: [
                {
                  id: "v1",
                  skillGems: {
                    gems: [
                      { activeSkill: { gemSlug: "herald-of-ice", name: "Herald of Ice" }, subSkills: [{ gemSlug: "magnified-area-i" }, { gemSlug: "elemental-armament-ii" }, { gemSlug: "brutality-i" }] },
                      { activeSkill: { gemSlug: "freezing-trap" }, subSkills: [{ gemSlug: "rearm-i" }, { gemSlug: "ruzhans-trap", name: "Ruzhan's Trap" }] },
                    ],
                  },
                  passiveTree: { mainTree: { selectedSlugs: [] } },
                },
              ],
            },
          },
        },
      },
    };
    const res = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify(state)}</script>`, "https://mobalytics.gg/poe-2/builds/shadow");
    expect(res.kind).toBe("guide");
    if (res.kind !== "guide") return;
    const xml = guideToPobXml({ ...res.guide, className: "Shadow", ascendancy: "Shadow2" });
    // Known to PoB: matched by name slug, written with PoB's ids.
    for (const name of ["Herald of Ice", "Magnified Area I", "Elemental Armament II", "Brutality I", "Rearm I"]) {
      expect(xml).toMatch(new RegExp(`gemId="[^"]+" skillId="[^"]+" nameSpec="${name}"`));
    }
    // New in 1.0 (not in PoB yet): the page's name, or the slug made readable; never the raw slug.
    expect(xml).toContain(`nameSpec="Ruzhan's Trap"`);
    expect(xml).toContain('nameSpec="Freezing Trap"');
    expect(xml).toContain('label="Freezing Trap"');
    expect(xml).not.toMatch(/nameSpec="[a-z]+(-[a-z]+)+"/);
  });

  it("repairs guides saved before 0.6.2, when gem slugs went in as names", () => {
    const old = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<PathOfBuilding2>",
      '<Skills activeSkillSet="1">',
      '<SkillSet id="1" title="lvl 52+">',
      '<Skill enabled="true" label="conceal" mainActiveSkill="1" mainActiveSkillCalcs="1">',
      '<Gem nameSpec="ruzhans-trap" level="20" quality="0" enabled="true"/>',
      '<Gem nameSpec="brutality-ii" level="20" quality="0" enabled="true"/>',
      '<Gem nameSpec="shroud" level="20" quality="0" enabled="true"/>',
      '<Gem gemId="Metadata/Items/Gem/SupportGemDeliberation" skillId="SupportDeliberationPlayer" nameSpec="Deliberation" level="20" quality="0" enabled="true"/>',
      "</Skill>",
      '<Skill enabled="true" label="Ruzhan\'s Trap" mainActiveSkill="1" mainActiveSkillCalcs="1">',
      '<Gem nameSpec="conceal" level="20" quality="0" enabled="true"/>',
      // Readable names our data didn't know when the guide was imported (PoB-PoE2 0.25's data).
      '<Gem nameSpec="Living Lightning" level="20" quality="0" enabled="true"/>',
      '<Gem nameSpec="Sword Slash" level="20" quality="0" enabled="true"/>',
      "</Skill>",
      "</SkillSet>",
      "</Skills>",
      "<Notes>Shadow starter\nImported by PoEssential from Mobalytics.</Notes>",
      "</PathOfBuilding2>",
    ].join("\n");
    const xml = repairGuideXml(old);
    expect(xml).toMatch(/<Gem gemId="[^"]+" skillId="[^"]+" nameSpec="Brutality II" level="20" quality="0" enabled="true"\/>/);
    expect(xml).toContain(`<Gem nameSpec="Ruzhan's Trap" level="20"`);
    // Gems Path of Building knows get its ids too (Shroud and Conceal since PoB-PoE2 0.26.0).
    expect(xml).toMatch(/<Gem gemId="[^"]+" skillId="[^"]+" nameSpec="Shroud" level="20"/);
    expect(xml).toContain('label="Conceal"');
    expect(xml).toMatch(/<Gem gemId="[^"]+" skillId="[^"]+" nameSpec="Conceal" level="20"/);
    expect(xml).toContain('nameSpec="Deliberation"');
    expect(xml).toMatch(/<Gem gemId="[^"]+" skillId="SupportLivingLightningPlayer" nameSpec="Living Lightning I" level="20"/);
    expect(xml).toMatch(/<Gem gemId="[^"]+" skillId="[^"]+" nameSpec="Sword Slash" level="20"/);
    expect(repairGuideXml(xml)).toBe(xml);
    // A Path of Building file, or a guide that needs nothing, comes back as it was.
    const pob = old.replace("Imported by PoEssential from Mobalytics.", "");
    expect(repairGuideXml(pob)).toBe(pob);
    expect(parseBuildXml(xml).skillSets[0]!.skills[0]!.gems.map((g) => g.nameSpec)).toEqual(["Ruzhan's Trap", "Brutality II", "Shroud", "Deliberation"]);
  });

  it("turns gem slugs into names", () => {
    expect(gemSlug("Ruzhan's Trap")).toBe("ruzhans-trap");
    expect(gemSlug("Brutality I")).toBe("brutality-i");
    expect(nameFromSlug("freezing-trap")).toBe("Freezing Trap");
    expect(nameFromSlug("rearm-ii")).toBe("Rearm II");
    expect(nameFromSlug("herald-of-ice")).toBe("Herald of Ice");
    expect(nameFromSlug("shroud")).toBe("Shroud");
    expect(nameFromSlug("Metadata/Items/Gems/SkillGemIceShot")).toBe("Metadata/Items/Gems/SkillGemIceShot");
  });

  it("reads what Mobalytics says about an item: anoint, runes, level, quality, marks, and the base's own stats", () => {
    const item = (name: string, more: object = {}, isUnique = false) => ({ name, isUnique, modifiers: null, explicitDescriptions: [], stats: [], ...more });
    const mod = (description: string, ...modifiers: string[]) => ({ description, modifiers });
    const equipment = {
      amulet: { commonItem: item("Fireflower", { stats: [{ name: "Item Level", value: "80" }] }, true), anointment: { slug: "anointment-DeliriumAnoint_MagnumOpus" }, runes: null },
      leftRing: { commonItem: item("Ruby Ring", { explicitDescriptions: [mod("+39% to Cold Resistance")], stats: null }) },
      body: {
        commonItem: item("Warlord Cuirass", {
          modifiers: ["Corrupted"],
          explicitDescriptions: [mod("+213 to Stun Threshold", "fractured"), mod("+153 to maximum Life"), mod("+14% to Cold and Chaos Resistances", "desecrated")],
          stats: [{ name: "Armour", value: "2220" }, { name: "Item Level", value: "82" }, { name: "Quality", value: "20" }],
        }),
        runes: [{ slug: "greater-iron-rune" }, { slug: "farruls-rune-of-the-chase" }, null],
      },
      boots: { commonItem: item("Sekhema Sandals", { stats: [{ name: "Item Level", value: "n/a" }, { name: "Quality", value: "-5" }] }), anointment: { slug: "anointment-constructor" } },
    };
    const data = { name: "Items", buildVariants: { values: [{ id: "v1", equipment, passiveTree: { mainTree: { selectedSlugs: [`node-${guideData().passiveIds.evasion11}`] } } }] } };
    const res = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify({ userGeneratedDocumentBySlug: { data: { data } } })}</script>`, "https://mobalytics.gg/poe-2/builds/items");
    if (res.kind !== "guide") throw new Error("not a guide");
    const text = (slot: string) => itemText(res.guide.variants[0]!.items.find((i) => i.slot === slot)!).split("\n");
    expect(text("Amulet")).toEqual(expect.arrayContaining(["Item Level: 80", "{enchant}Allocates Magnum Opus"]));
    expect(text("Ring 1")).toEqual(["Rarity: RARE", "Ruby Ring", "Ruby Ring", "Implicits: 1", "+(20-30)% to Fire Resistance", "+39% to Cold Resistance"]);
    // What the runes give in body armour (one stat from two runes would be one line).
    const { runeMods } = guideData();
    const runes = [...runeMods!["Greater Iron Rune"]!.armour!, ...runeMods!["Farrul's Rune of the Chase"]!["body armour"] ?? []].map((m) => `{enchant}{rune}${m}`);
    expect(text("Body Armour")).toEqual([
      "Rarity: RARE", "Warlord Cuirass", "Warlord Cuirass", "Item Level: 82", "Quality: 20", "Sockets: S S S", "Rune: Greater Iron Rune", "Rune: Farrul's Rune of the Chase",
      `Implicits: ${runes.length + 1}`, ...runes, "+(15-25)% of Armour also applies to Elemental Damage", "{fractured}+213 to Stun Threshold", "+153 to maximum Life", "{desecrated}+14% to Cold and Chaos Resistances", "Corrupted",
    ]);
    expect(text("Boots").join("\n")).not.toMatch(/Item Level|Quality|enchant/);
    // Zarokh's Gift is a jewel socket, not a notable.
    expect(guideData().anoints![String(guideData().passiveIds["DeliriumAnoint_ZarokhsGift_"])]).toBe("Zarokh's Gift");

    // A real level 82 stays: only guides from before 0.9.27 have a made-up one, on every item.
    const xml = guideToPobXml({ ...res.guide, className: "Huntress" });
    expect(repairGuideXml(xml)).toBe(xml);
    // The base's resistance has no roll in the guide: the total asks for its lowest.
    const build = parseBuildXml(xml);
    const total = targetSetFromLoadout(build, build.loadouts[0]!).slots["Ring 1"]!.stats.find((s) => s.key === "pseudo.total_elemental_resistance");
    expect(total?.min).toBe(59);
    // Path of Building's tags for the marks are read back.
    const marked = Object.values(parseBuildXml(xml).items).find((i) => i.raw.includes("Warlord Cuirass"))!.parsed!.mods;
    expect(marked.filter((m) => m.fractured || m.desecrated).map((m) => [m.text, !!m.desecrated])).toEqual([["+213 to Stun Threshold", false], ["+14% to Cold and Chaos Resistances", true]]);
  });

  it("asks for the stats Maxroll's author ranks; the item's others are nice to have", () => {
    const one = (id: string) => rankedStats({ required: [], optional: [{ id }] })!;
    expect(one("attack_minimum_added_cold_damage")("attack_maximum_added_cold_damage")).toBe(true);
    expect(one("attack_minimum_added_cold_damage")("local_maximum_added_cold_damage")).toBe(false);
    expect(one("pseudo.pseudo_total_life")("base_maximum_life")).toBe(true);
    expect(one("pseudo.pseudo_total_resistance")("base_fire_damage_resistance_%")).toBe(true);
    // "Required" stats, when the author sets any, are the ones that matter.
    const both = rankedStats({ required: [{ id: "base_maximum_life" }], optional: [{ id: "additional_dexterity" }] })!;
    expect([both("base_maximum_life"), both("additional_dexterity")]).toEqual([true, false]);
    for (const none of [undefined, {}, { required: [], optional: [] }, { optional: "x" }]) expect(rankedStats(none)).toBeUndefined();

    const { baseIds, modTexts, passiveIds } = guideData();
    const mod = (re: RegExp) => Object.entries(modTexts).find(([, t]) => re.test(t))![0];
    const life = mod(/^\+\(\d+-\d+\) to maximum Life$/);
    const dex = mod(/^\+\(\d+-\d+\) to Dexterity$/);
    const ring = Object.entries(baseIds).find(([, n]) => n === "Iron Ring")![0];
    const item = { base: ring, rarity: "rare", mods: { explicit: { [dex]: { additional_dexterity: 20 }, [life]: { base_maximum_life: 55 } } } };
    const planner = {
      class: "DexFour",
      equipment: { variants: [{ name: "Maps", items: { Ring: "1", Ring2: "1", Ring3: "1" }, priority: { Ring: { required: [], optional: [{ id: "base_maximum_life" }] }, Ring2: { optional: [{ id: "additional_intelligence" }] } } }] },
      passives: { variants: [{ history: [passiveIds.evasion11] }] },
      skills: { steps: [{ name: "Early", buildMetadata: { minLevel: 1 }, skills: [] }, { name: "Later", buildMetadata: { minLevel: 31 }, skills: [] }] },
    };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "x", data: JSON.stringify({ planner, items: { 1: item } }) } } } } };
    const xml = guideToPobXml(maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc"));
    expect(xml).toContain('poessentialNice="1"');
    const build = parseBuildXml(xml);
    const want = (slot: string) => targetSetFromLoadout(build, build.loadouts[0]!).slots[slot]!.stats.map((s) => [s.name, s.priority]);
    expect(want("Ring 1")).toEqual([["Dexterity", "nice"], ["Maximum Life", "must"]]);
    // A ranking that names nothing the item has, or none at all, leaves every stat required.
    for (const slot of ["Ring 2", "Ring 3"]) expect(want(slot).map(([, p]) => p)).toEqual(["must", "must"]);

    // Stages without levels in their name take the planner's.
    expect(build.loadouts.map((l) => [l.name, l.levelRange])).toEqual([["Early", { min: 1, max: 30 }], ["Later", { min: 31 }]]);
    expect(stageLevels([{ buildMetadata: { minLevel: 0 } }, { buildMetadata: { minLevel: 5 } }, {}, { buildMetadata: { minLevel: 5 } }], 1)).toEqual({ min: 5 });
    expect(stageLevels([{ buildMetadata: { minLevel: 0 } }], 0)).toBeUndefined();
  });

  it("reads Mobalytics' must-have stats, gem levels and each skill's weapon set", () => {
    const mod = (description: string, mustHave: boolean) => ({ description, mustHave });
    const variant = {
      id: "v1",
      equipment: {
        leftRing: { commonItem: { name: "Iron Ring", isUnique: false, explicitDescriptions: [mod("+55 to maximum Life", true), mod("+20 to Dexterity", false)] } },
        rightRing: { commonItem: { name: "Iron Ring", isUnique: false, explicitDescriptions: [mod("+55 to maximum Life", false), mod("+20 to Dexterity", false)] } },
      },
      skillGems: { gems: [{ activeSkill: { gemSlug: "ice-shot", name: "Ice Shot", level: 17 }, weaponSet: "set2", subSkills: [{ gemSlug: "fork" }] }, { activeSkill: { gemSlug: "snipe", name: "Snipe", level: null }, weaponSet: null, subSkills: [] }] },
      passiveTree: { mainTree: { selectedSlugs: [`node-${guideData().passiveIds.evasion11}`] } },
    };
    const res = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify({ userGeneratedDocumentBySlug: { data: { data: { name: "x", buildVariants: { values: [variant] } } } } })}</script>`, "https://mobalytics.gg/poe-2/builds/x");
    if (res.kind !== "guide") throw new Error("not a guide");
    const build = parseBuildXml(guideToPobXml({ ...res.guide, className: "Ranger" }));
    const slots = targetSetFromLoadout(build, build.loadouts[0]!).slots;
    expect(slots["Ring 1"]!.stats.map((s) => s.priority)).toEqual(["must", "nice"]);
    // Nothing marked: all of them count, as before.
    expect(slots["Ring 2"]!.stats.map((s) => s.priority)).toEqual(["must", "must"]);
    expect(build.skillSets[0]!.skills.map((s) => [s.gems[0]!.level, s.weaponSet])).toEqual([[17, 2], [20, undefined]]);
  });

  /** Rich text as both sites save it (Lexical). */
  const T = (text: string) => ({ type: "text", text });
  const node = (type: string, children: unknown[], more: object = {}) => ({ type, children, ...more });
  const doc = (...children: unknown[]) => ({ root: node("root", children) });

  it("reads an author's rich text: paragraphs, headings, lists, linked names and rotations", () => {
    const embed = (text: string) => ({ type: "embed", text, embedType: "poe2-item" });
    const skill = (name: string, descriptionId: string) => ({ entity: { name }, descriptionId });
    expect(
      noteBlocks(
        doc(
          node("heading", [T("Main  skill")]),
          node("paragraph", [T("Use "), embed("Ice Shot"), T(" on\npacks."), node("link", [T(" See more")])]),
          node("list", [node("listitem", [T("One"), node("list", [node("listitem", [T("Under one")])], { listType: "bullet" })]), node("listitem", [node("list", [node("listitem", [T("Two")])], { listType: "bullet" })])], { listType: "bullet" }),
          node("list", [node("listitem", [T("First")])], { listType: "number" }),
          node("rotation-container", [
            node("rotation-title", [T("Bosses")]),
            { type: "rotation", data: { opener: [skill("Snipe", "a"), skill("Barrage", "none")], loop: [skill("Ice Shot", "b")] } },
            node("rotation-description", [node("paragraph", [T("when frozen")])], { id: "a" }),
            node("rotation-description", [], { id: "b" }),
          ]),
          node("paragraph", []),
          node("heading", [T("Nothing under this")]),
        ),
      ),
    ).toEqual([
      { kind: "h", text: ["Main skill"] },
      { kind: "p", text: ["Use ", { name: "Ice Shot" }, " on packs. See more"] },
      { kind: "li", text: ["One"] },
      { kind: "li", sub: true, text: ["Under one"] },
      { kind: "li", text: ["Two"] },
      { kind: "step", text: ["First"] },
      { kind: "h", text: ["Bosses"] },
      { kind: "step", text: [{ name: "Snipe" }, ": ", "when frozen"] },
      { kind: "step", text: [{ name: "Barrage" }] },
      { kind: "h", text: ["Then repeat"] },
      { kind: "step", text: [{ name: "Ice Shot" }] },
    ]);
    for (const none of [undefined, null, "x", {}, { root: null }, doc()]) expect(noteBlocks(none)).toEqual([]);
    // Page text is anyone's: bounded in length and depth.
    expect(noteBlocks(doc(...Array.from({ length: 5000 }, () => node("paragraph", [T("word ".repeat(50))])))).length).toBeLessThan(60);
    let deep: unknown = T("deep");
    for (let i = 0; i < 5000; i++) deep = node("paragraph", [deep]);
    expect(noteBlocks(doc(deep))).toEqual([]);
  });

  it("keeps the author's notes with the stage they're about", () => {
    const tree = { mainTree: { selectedSlugs: [`node-${guideData().passiveIds.evasion11}`] } };
    const tab = (id: string, value: unknown) => ({ id, title: id, description: { value } });
    const widget = { label: "Radiant <Grief>", type: "static-data-widget" };
    const page = {
      author: { name: 'Po"hx' },
      content: [
        { data: { childrenVariants: [tab("other", doc(node("paragraph", [T("Not the build's tabs")])))] } },
        { data: { childrenVariants: [tab("v1", doc(node("paragraph", [T("Start with "), widget]))), tab("v2", null)] } },
      ],
      data: { name: "Noted", buildVariants: { values: [{ id: "v1", passiveTree: tree }, { id: "v2", passiveTree: tree }] } },
    };
    const res = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify({ userGeneratedDocumentBySlug: { data: page } })}</script>`, "https://mobalytics.gg/poe-2/builds/noted");
    if (res.kind !== "guide") throw new Error("not a guide");
    expect(res.guide.author).toBe('Po"hx');
    const xml = guideToPobXml({ ...res.guide, className: "Huntress" });
    expect(repairGuideXml(xml)).toBe(xml);
    const build = parseBuildXml(xml);
    expect(build.guideAuthor).toBe('Po"hx');
    expect(build.treeSpecs.map((t) => t.guideNotes)).toEqual([[{ id: "stage", title: "This stage", blocks: [{ kind: "p", text: ["Start with ", { name: "Radiant <Grief>" }] }] }], undefined]);

    // Maxroll: a profile's notes are for all its stages, and saved once; a slot's note goes under Gear.
    const planner = {
      class: "DexFour",
      equipment: { variants: [{ name: "Set", items: {}, slotMetadata: { BodyArmour: { notes: doc(node("paragraph", [T("Any with life")])) }, Helm: { notes: doc(node("paragraph", [])) } } }] },
      passives: { variants: [{ history: [guideData().passiveIds.evasion11] }] },
      skills: { steps: [{ name: "Early", skills: [] }, { name: "Later", skills: [] }] },
      widgetNotes: { skills: doc(node("paragraph", [T("Shoot")])), equipment: doc(node("paragraph", [T("Bow first")])), passives: doc() },
    };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "x", data: JSON.stringify({ planner, items: {} }) } } } } };
    const max = guideToPobXml(maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc"));
    expect(max.match(/<Stage /g)).toHaveLength(1);
    expect(max).toContain('<Stage trees="1,2">');
    for (const t of parseBuildXml(max).treeSpecs)
      expect(t.guideNotes!.map((s) => [s.title, s.blocks.map((b) => b.text.join(""))])).toEqual([["Skills", ["Shoot"]], ["Gear", ["Bow first", "Body Armour", "Any with life"]]]);

    // A saved file someone edited: what isn't a note is dropped.
    for (const bad of ["", "{", "null", "[]", '[{"id":"constructor","blocks":[{"kind":"p","text":["x"]}]}]', '[{"id":"stage","blocks":[{"kind":"script","text":["x"]},{"kind":"p","text":[5]}]}]']) expect(readNotes(bad)).toBeUndefined();
  });

  it("reads a renamed unique by the name it has now", () => {
    const renamed = guideData().renamedUniques!;
    expect(renamed.Infernoclasp).toBe("Molten Tenet");
    const item = (id: number, body: string) => `<Item id="${id}">\n${body}\n</Item>`;
    for (const [old, now] of Object.entries(renamed)) {
      const base = guideData().uniqueBases[now]!;
      const xml = `<PathOfBuilding2><Build level="90"/><Items activeItemSet="1">${item(1, `Rarity: UNIQUE\n${old}\n${base}\nImplicits: 0`)}${item(2, `Rarity: RARE\n${old}\n${base}\nImplicits: 0`)}<ItemSet id="1"><Slot name="Belt" itemId="1"/></ItemSet></Items></PathOfBuilding2>`;
      const build = parseBuildXml(xml);
      // A rare can have any name.
      expect([build.items[1]!.parsed!.name, build.items[2]!.parsed!.name]).toEqual([now, old]);
      const drop = `Item Class: Belts\nRarity: Unique\n${now}\n${base}\n--------\nItem Level: 80`;
      const target = targetSetFromLoadout(build, build.loadouts[0]!).slots.Belt!;
      expect(checkItem(drop, target).uniqueMatch).toBe(true);
      // A slot rule the player saved with the old name still works.
      expect(checkItem(drop, { ...target, unique: old }).uniqueMatch).toBe(true);
      expect(checkItem(drop, { ...target, unique: "Headhunter" }).uniqueMatch).toBe(false);
    }
  });

  it("says what named runes give, by the kind of item they're in", () => {
    expect(runeEffects(["Greater Iron Rune", "Greater Iron Rune"], "Warmonger Bow")).toEqual(["36% increased Physical Damage"]);
    expect(runeEffects(["Greater Iron Rune"], "Searing Wand")).toEqual(["50% increased Spell Damage"]);
    expect(runeEffects(["Greater Iron Rune"], "Warlord Cuirass")[0]).toMatch(/increased Armour, Evasion and Energy Shield$/);
    for (const [runes, base] of [[["Greater Iron Rune"], "Ruby Ring"], [["No Such Rune", "constructor"], "Warmonger Bow"], [["Greater Iron Rune"], "No Such Base"]] as const) expect(runeEffects([...runes], base)).toEqual([]);
  });

  it("reads Mobalytics' jewels: their base, stats and unique names", () => {
    const jewel = (jewelSlug: string, nodeSlug: string, prefixSlugs: unknown[] | null, suffixSlugs: unknown[] | null, isUnique = false) => ({ jewelSlug, nodeSlug, prefixSlugs, suffixSlugs, isUnique });
    const jewels = [
      jewel("ruby", "node-34483", ["FireDamagePercent1", "JewelShieldDefences"], ["JewelIgniteChance"]),
      jewel("time-lost-ruby", "node-16878", ["JewelRadiusFireDamage", "JewelRadiusIgniteEffect"], [""]),
      jewel("the-adorned", "node-7960", null, null, true),
      // The game's own ids, as pages before 2026 had them; a mod nobody knows is left out.
      jewel("jewel-jewelint", "node-24912", ["NoSuchMod", "constructor"], null),
      // A base newer than the app: its name, never another jewel's.
      jewel("prismatic-gem", "node-15438", null, null),
    ];
    const data = { name: "Jewels", buildVariants: { values: [{ id: "v1", passiveTree: { mainTree: { selectedSlugs: [`node-${guideData().passiveIds.evasion11}`] }, jewels } }] } };
    const res = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify({ userGeneratedDocumentBySlug: { data: { data } } })}</script>`, "https://mobalytics.gg/poe-2/builds/jewels");
    if (res.kind !== "guide") throw new Error("not a guide");
    expect(res.guide.variants[0]!.jewels!.map((j) => [j.node, j.item.rarity, j.item.base ?? j.item.name, j.item.explicits])).toEqual([
      [34483, "RARE", "Ruby", ["(8-12)% increased Fire Damage", "(20-30)% increased Armour, Evasion and Energy Shield from Equipped Shield", "(12-18)% increased Flammability Magnitude"]],
      [16878, "RARE", "Time-Lost Ruby", ["Small Passive Skills in Radius also grant (1-2)% increased Fire Damage", "Notable Passive Skills in Radius also grant (4-6)% increased Ignite Magnitude"]],
      [7960, "UNIQUE", "The Adorned", []],
      [24912, "RARE", "Sapphire", []],
      [15438, "RARE", "Prismatic Gem", []],
    ]);
    const xml = guideToPobXml({ ...res.guide, className: "Huntress" });
    // PoB fills in a unique jewel's mods, and needs a Time-Lost jewel's radius to use its mods.
    expect(xml).toMatch(/<Item id="\d+" poessentialUnique="1">\nRarity: UNIQUE\nThe Adorned\nDiamond\n/);
    expect(xml).toContain("Time-Lost Ruby\nRadius: Small\nImplicits: 0\nSmall Passive Skills in Radius");
    expect(xml.match(/Radius: Small/g)).toHaveLength(1);

    // The guide names the mods, not their rolls: any roll of each counts.
    const build = parseBuildXml(xml);
    const stats = targetSetFromLoadout(build, build.loadouts[0]!).slots["Jewel 34483"]!.stats;
    expect(stats.map((s) => [s.min, s.priority])).toEqual([[8, "must"], [20, "must"], [12, "must"]]);
    expect(stats.every((s) => !s.key.startsWith("text:"))).toBe(true);
  });

  it("reads the option picked on a passive that offers several (Deadeye's Far Shot or Point Blank)", () => {
    const [proximity, farShot, pointBlank] = [42416, 59542, 41875];
    expect(guideData().passiveOptions?.[proximity]).toEqual([farShot, pointBlank]);
    // Path Seeker's options are passives of their own in Path of Building: they stay in the list.
    const [pathSeeker, sorceress] = [16433, 12795];
    // Mobalytics lists the option next to its passive.
    const page = (slugs: number[]) => {
      const variant = { id: "v1", passiveTree: { mainTree: { selectedSlugs: [`node-${guideData().passiveIds.evasion11}`] }, ascendancyTree: { selectedSlugs: slugs.map((n) => `node-${n}`) } } };
      const res = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify({ userGeneratedDocumentBySlug: { data: { data: { name: "x", buildVariants: { values: [variant] } } } } })}</script>`, "https://mobalytics.gg/poe-2/builds/x");
      if (res.kind !== "guide") throw new Error("expected a guide");
      return res.guide;
    };
    const guide = page([61461, proximity, pointBlank]);
    expect(guide.variants[0]).toMatchObject({ options: { [proximity]: pointBlank } });
    expect(guide.variants[0]!.passives).toEqual([guideData().passiveIds.evasion11, 61461, proximity]);
    const xml = guideToPobXml(guide);
    expect(xml).toContain(`<Overrides><VariantOverride nodeId="${proximity}" effectId="${pointBlank}"/><AttributeOverride `);
    expect(guideToPobXml(page([61461, proximity]))).not.toContain("VariantOverride");
    const paths = page([pathSeeker, sorceress]).variants[0]!;
    expect(paths.options).toBeUndefined();
    expect(paths.passives).toContain(sorceress);

    // Maxroll keeps its position with the attribute picks: { passive: position }.
    const picks = { [proximity]: 1, 60505: 1, 57141: 4, 60287: 9 };
    expect(attributePicks(picks, [proximity, 60505, 57141])).toEqual({ str: [], dex: [60505], int: [] });
    expect(optionPicks(picks, [proximity, 60505, 57141, 60287])).toEqual({ [proximity]: pointBlank, 57141: 9710 });
    expect(optionPicks(picks, [60505])).toBeUndefined();

    // Guides saved before: Mobalytics' option was one more passive, Maxroll's an attribute.
    const [override] = /<VariantOverride [^>]*>/.exec(xml)!;
    const nodes = / nodes="([^"]*)"/.exec(xml)![1]!;
    const mobalyticsOld = xml.replace(override, "").replace(nodes, `${nodes},${pointBlank}`);
    expect(repairGuideXml(mobalyticsOld)).toBe(xml);
    const maxrollOld = xml.replace(override, "").replace('dexNodes=""', `dexNodes="${proximity}"`);
    expect(maxrollOld).not.toBe(xml);
    expect(repairGuideXml(maxrollOld)).toBe(xml);
    expect(repairGuideXml(xml)).toBe(xml);
  });

  it("uses a Mobalytics guide's own PoB code when it has one", () => {
    const state = { userGeneratedDocumentBySlug: { data: { data: { name: "Has PoB", pobCode: "eNqrVg", buildVariants: { values: [] } } } } };
    const res = mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__=${JSON.stringify(state)}</script>`, "https://mobalytics.gg/poe-2/builds/x");
    expect(res).toEqual({ kind: "code", code: "eNqrVg", name: "Has PoB" });
  });

  it("formats Maxroll mod ids with their values", () => {
    expect(formatMod("+(10-19) to maximum Life", [15])).toBe("+15 to maximum Life");
    expect(formatMod("Adds (1-2) to (3-4) Fire Damage", [2, 4])).toBe("Adds 2 to 4 Fire Damage");
    // The game's raw values: negative for "reduced", hundredths of a percent for leech.
    expect(formatMod("(30-20)% reduced Slowing Potency of Debuffs on You", [-30])).toBe("30% reduced Slowing Potency of Debuffs on You");
    expect(formatMod("Leeches (7-7.9)% of Physical Damage as Life", [765])).toBe("Leeches 7.65% of Physical Damage as Life");
    expect(formatMod("(-17--13)% to Fire Resistance", [-15])).toBe("-15% to Fire Resistance");
  });

  it("reads a Maxroll planner page", () => {
    const life = Object.entries(guideData().modTexts).find(([, t]) => /^\+\(\d+-\d+\) to maximum Life$/.test(t))![0];
    const ringPath = Object.entries(guideData().baseIds).find(([, n]) => n === "Gold Ring")![0];
    const planner = {
      planner: {
        ascendancy: "Ranger1",
        passives: { variants: [{ name: "Endgame", history: [guideData().passiveIds.evasion11, { id: guideData().passiveIds.criticals13, set: 2 }] }] },
        equipment: { variants: [{ name: "Endgame", items: { Ring: 1, Belt: 2 } }] },
        skills: { steps: [{ name: "Endgame", skills: [{ gems: [{ id: "Metadata/Items/Gems/SkillGemIceShot", level: 19 }] }] }] },
      },
      items: {
        "1": { name: "Doom Loop", rarity: "rare", base: ringPath, ilvl: 81, mods: { implicit: {}, explicit: { [life]: { base_maximum_life: 55 } }, enchant: {} } },
        "2": { name: "Headhunter", rarity: "unique", base: "Metadata/Items/Belts/Whatever" },
      },
    };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "Maxroll Deadeye", data: JSON.stringify(planner) } } } } };
    const g = maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc");
    expect(g).toMatchObject({ name: "Maxroll Deadeye", ascendancy: "Ranger1", source: "Maxroll" });
    const v = g.variants[0]!;
    expect(v.weaponSet2).toEqual([guideData().passiveIds.criticals13]);
    expect(v.items[0]).toMatchObject({ slot: "Ring 1", base: "Gold Ring", name: "Doom Loop", explicits: ["+55 to maximum Life"], itemLevel: 81 });
    expect(v.items[1]).toMatchObject({ slot: "Belt", rarity: "UNIQUE", name: "Headhunter" });
    expect(v.skills[0]!.gems[0]).toEqual({ ref: "Metadata/Items/Gems/SkillGemIceShot", level: 19 });
  });

  it("keeps what Maxroll says about an item: level, quality, runes, crafted mods, anoint, corruption", () => {
    const { baseIds, modTexts, anoints } = guideData();
    const path = (name: string) => Object.entries(baseIds).find(([, n]) => n === name)![0];
    const mod = (re: RegExp) => Object.entries(modTexts).find(([, t]) => re.test(t))![0];
    const evasion = mod(/^\(\d+-\d+\)% increased Evasion Rating$/);
    const life = mod(/^\+\(\d+-\d+\) to maximum Life$/);
    const [hash, notable] = Object.entries(anoints!)[0]!;
    const none = { implicit: {}, enchant: {}, crafted: {}, fractured: {} };
    const planner = {
      class: "DexFour",
      equipment: { variants: [{ name: "Maps", items: { BodyArmour: "1", Amulet: "2", Belt: "3", Ring: "4" } }] },
      passives: { variants: [{ history: [guideData().passiveIds.evasion11] }] },
      skills: { steps: [] },
    };
    const items = {
      1: { base: path("Corsair Vest"), rarity: "rare", name: "Hate Shroud", ilvl: 47, quality: 10, flags: 1, sockets: [path("Lesser Body Rune"), path("Lesser Body Rune")], stats: { rune: { base_maximum_life: 60 } }, mods: { ...none, explicit: { [evasion]: { x: 51 } }, crafted: { [life]: { x: 26 } } } },
      2: { base: path("Lapis Amulet"), rarity: "rare", name: "Dragon Torc", ilvl: 100, quality: 20, flags: 0, sockets: [], mods: { ...none, explicit: {}, enchant: { GrantedPassive: { mod_granted_passive_hash: Number(hash) } } } },
      3: { base: path("Heavy Belt"), rarity: "unique", name: "Headhunter", ilvl: 80, flags: 0, sockets: [], mods: { ...none, explicit: { [life]: { x: 50 } } } },
      4: { base: path("Iron Ring"), rarity: "unique", name: "Not In Any List", ilvl: 60, flags: 0, sockets: [], mods: { ...none, explicit: { [life]: { x: 50 } } } },
    };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "x", data: JSON.stringify({ planner, items }) } } } } };
    const g = maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc");
    const text = (slot: string) => itemText(g.variants[0]!.items.find((i) => i.slot === slot)!);
    expect(text("Body Armour").split("\n")).toEqual([
      "Rarity: RARE", "Hate Shroud", "Corsair Vest", "Item Level: 47", "Quality: 10", "Sockets: S S", "Rune: Lesser Body Rune", "Rune: Lesser Body Rune",
      "Implicits: 1", "{enchant}{rune}+60 to maximum Life", "51% increased Evasion Rating", "{crafted}+26 to maximum Life", "Corrupted",
    ]);
    // 100 is the planner's unset level, and jewellery has no quality of its own.
    expect(text("Amulet")).not.toMatch(/Item Level|Quality/);
    expect(text("Amulet")).toContain(`{enchant}Allocates ${notable}`);
    // Path of Building's list has Headhunter's mods; a unique it doesn't have keeps the planner's.
    expect(text("Belt")).not.toContain("maximum Life");
    expect(text("Ring 1")).toContain("+50 to maximum Life");
  });

  it("repairs saved Maxroll and Mobalytics items: reversed signs, made-up item levels", () => {
    const saved = (site: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<PathOfBuilding2>\n<Items>\n<Item id="1">\n${body}\n</Item>\n</Items>\n<Notes>x\nImported by PoEssential from ${site}.</Notes>\n</PathOfBuilding2>`;
    const coat = "Rarity: RARE\nDusk Shelter\nSwiftstalker Coat\nItem Level: 82\nImplicits: 1\n-30% reduced Slowing Potency of Debuffs on You\n-15% to Fire Resistance";
    expect(repairGuideXml(saved("Maxroll", coat))).toBe(saved("Maxroll", coat.replace("-30%", "30%")));
    expect(repairGuideXml(saved("Mobalytics", coat))).toBe(saved("Mobalytics", coat.replace("Item Level: 82\n", "")));
  });

  it("names a Maxroll unique stored only by its game id (Blackheart)", () => {
    const planner = {
      planner: { ascendancy: "Monk2", equipment: { variants: [{ name: "Campaign", items: { Ring2: 1, Gloves: 2 } }] } },
      items: {
        "1": { rarity: "unique", unique: "FourUniqueRing1", base: Object.entries(guideData().baseIds).find(([, n]) => n === "Iron Ring")![0] },
        "2": { rarity: "unique", unique: "FourUniqueGlovesDexInt1" },
      },
    };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "Poisonburst", data: JSON.stringify(planner) } } } } };
    const g = maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc");
    const items = g.variants[0]!.items;
    expect(items.find((i) => i.slot === "Ring 2")).toMatchObject({ rarity: "UNIQUE", name: "Blackheart", base: "Iron Ring" });
    expect(items.find((i) => i.slot === "Gloves")).toMatchObject({ rarity: "UNIQUE", name: "Plaguefinger" });
  });

  it("imports every profile of a 2026 Maxroll planner, named by profile and step", () => {
    const { evasion11, criticals13 } = guideData().passiveIds;
    const profile = (name: string, steps: string[], history: unknown[]) => ({
      name,
      class: "DexIntFourb",
      passives: { variants: [{ name: "Tree", history }] },
      equipment: { variants: [{ name: "Gear", items: {} }] },
      skills: { steps: steps.map((s) => ({ name: s, skills: [{ gems: [{ id: "Metadata/Items/Gems/SkillGemIceShot" }] }] })) },
    });
    const data = { activeProfile: 1, items: {}, profiles: [profile("Campaign", ["Act 1", "Act 2"], [evasion11]), profile("Endgame", ["Endgame"], [{ add: [evasion11, criticals13] }])] };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "Monk", data: JSON.stringify(data) } } } } };
    const g = maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc");
    expect(g.variants.map((v) => v.title)).toEqual(["Campaign · Act 1", "Campaign · Act 2", "Endgame"]);
    expect(g.variants[2]!.passives).toEqual([evasion11, criticals13]);
    // No ascendancy: the class comes from the game's class code.
    expect(g.className).toBe("Monk");
    expect(parseBuildXml(guideToPobXml(g)).meta.className).toBe("Monk");
  });

  it("keeps a Maxroll planner's passive order as the loadout's levelling order", () => {
    const { evasion11, evasion12, criticals13 } = guideData().passiveIds;
    // Taken out of id order, with a respec: evasion12 comes off, then back on last.
    const history = [criticals13, evasion12, evasion11, { remove: [evasion12] }, { add: [evasion12] }];
    const data = { planner: { ascendancy: "Ranger1", passives: { variants: [{ name: "Campaign", history }, { name: "Start", history: [evasion11] }] } }, items: {} };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "Deadeye", data: JSON.stringify(data) } } } } };
    const g = maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc");
    expect(g.variants[0]!.levelingOrder).toEqual([criticals13, evasion11, evasion12]);
    // One passive is no path.
    expect(g.variants[1]!.levelingOrder).toBeUndefined();
    const xml = guideToPobXml(g);
    expect(xml).toContain(`poessentialOrder="${[criticals13, evasion11, evasion12].join(",")}"`);
    const specs = parseBuildXml(xml).treeSpecs;
    expect(specs[0]!.levelingOrder).toEqual([criticals13, evasion11, evasion12]);
    expect(specs[1]!.levelingOrder).toBeUndefined();
  });

  it("reads a levelling order of the spec's own passives only, and none from other builds", () => {
    const { evasion11, criticals13 } = guideData().passiveIds;
    const g = guideFromBuildFiles([parseBuildFile(buildFile("Early"), "e.build")]);
    expect(guideToPobXml(g)).not.toContain("poessentialOrder");
    const xml = guideToPobXml(g).replace(/<Spec ([^>]*)nodes="([^"]*)"/, (_, a: string, n: string) => `<Spec ${a}nodes="${n}" poessentialOrder="999999,${criticals13},${evasion11},${evasion11}"`);
    expect(parseBuildXml(xml).treeSpecs[0]!.levelingOrder).toEqual([criticals13, evasion11]);
  });

  it("follows a Maxroll passive history, removals included", () => {
    expect(splitWeaponSets(nodeList([1, 2, { id: 3, set: 2 }, { remove: [2, 3] }, 4, 2]))).toEqual({ passives: [1, 4, 2] });
    // 2026 planners: steps of { add, remove }.
    expect(splitWeaponSets(nodeList([{ add: [1, 2, { id: 3, set: 2 }] }, { remove: [2] }, { add: [{ id: 5, set: 2 }], remove: [3] }]))).toEqual({ passives: [1, 5], weaponSet2: [5] });
  });

  it("reads Maxroll's three weapon sets: set 1, 2 and 3 passives, and Weapon3 gear", () => {
    // PoE2 1.0 planners mark each weapon set's passives { id, set: 1 | 2 | 3 }; a passive taken in
    // the main tree, or in two sets, is a normal one.
    const history = [10, { id: 11, set: 1 }, { id: 12, set: 2 }, { id: 13, set: 3 }, { id: 14, set: 3 }, { id: 15, set: 1 }, { id: 15, set: 2 }, 16, { id: 16, set: 3 }];
    expect(splitWeaponSets(nodeList(history))).toEqual({ passives: [10, 11, 12, 13, 14, 15, 16], weaponSet1: [11], weaponSet2: [12], weaponSet3: [13, 14] });

    const { evasion11, criticals13 } = guideData().passiveIds;
    const swordPath = Object.entries(guideData().baseIds).find(([, n]) => n === "Shortsword")![0];
    const planner = {
      planner: {
        ascendancy: "Duelist1",
        passives: { variants: [{ name: "Endgame", history: [evasion11, { id: criticals13, set: 3 }] }] },
        equipment: { variants: [{ name: "Endgame", items: { Weapon: 1, Weapon2: 2, Weapon3: 3, Offhand3: 4 } }] },
        skills: { steps: [] },
      },
      items: Object.fromEntries([1, 2, 3, 4].map((i) => [String(i), { name: `Blade ${i}`, rarity: "rare", base: swordPath, mods: {} }])),
    };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "Three sets", data: JSON.stringify(planner) } } } } };
    const g = maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`, "https://maxroll.gg/poe2/planner/abc");
    const v = g.variants[0]!;
    expect(v.items.map((i) => i.slot)).toEqual(["Weapon 1", "Weapon 1 Swap", "Weapon 1 Set 3", "Weapon 2 Set 3"]);
    expect(v.weaponSet3).toEqual([criticals13]);
    expect(v.weaponSet1).toBeUndefined();
    // PoB gets the third set's passives as <WeaponSet3> and its weapons in the Set 3 slots.
    const xml = guideToPobXml(g);
    expect(xml).toContain(`<WeaponSet3 nodes="${criticals13}"/>`);
    const b = parseBuildXml(xml);
    const all = equippedItems(b, getLoadout(b)!, { includeSwap: true }).map((e) => e.slot);
    expect(all).toEqual(["Weapon 1", "Weapon 1 Swap", "Weapon 1 Set 3", "Weapon 2 Set 3"]);
  });

  it("reads Maxroll's attribute picks (0 Str, 1 Dex, 2 Int) for allocated passives", () => {
    expect(attributePicks({ "10": 0, "11": 1, "12": 2, "13": 1, "99": 0 }, [10, 11, 12, 13])).toEqual({ str: [10], dex: [11, 13], int: [12] });
    expect(attributePicks({ "99": 0 }, [10])).toBeUndefined();
    expect(attributePicks(undefined, [10])).toBeUndefined();
  });

  it("fills attribute passives a variant leaves open from the nearest variant, then the class's attribute", () => {
    const attr = new Set([1, 2, 3, 4]);
    const res = resolveAttributes(
      [
        { nodes: [1, 2, 3, 50] }, // no picks: takes them from the next variant
        { nodes: [1, 2, 3, 4], attributes: { str: [1, 2], dex: [], int: [3, 99] } }, // 99 isn't allocated, 4 is open
      ],
      attr,
      "dex",
    );
    expect(res[0]).toEqual({ str: [1, 2], dex: [], int: [3] });
    // 4 is picked nowhere: the class's main attribute.
    expect(res[1]).toEqual({ str: [1, 2], dex: [4], int: [3] });
    // No picks anywhere: the class's main attribute.
    expect(resolveAttributes([{ nodes: [1, 2] }], attr, "dex")[0]).toEqual({ str: [], dex: [1, 2], int: [] });
  });

  it("imports a Maxroll guide link through its planner", async () => {
    const planner = {
      planner: {
        ascendancy: "Ranger1",
        passives: { variants: [{ name: "Endgame", history: [guideData().passiveIds.evasion11] }] },
        equipment: { variants: [{ name: "Endgame", items: { Belt: 2 } }] },
        skills: { steps: [] },
      },
      items: { "2": { name: "Headhunter", rarity: "unique" } },
    };
    const ctx = { state: { loaderData: { "poe2-planner-by-id": { profile: { name: "Planner", data: JSON.stringify(planner) } } } } };
    const pages: Record<string, string> = {
      "https://maxroll.gg/poe2/build-guides/test-guide": '<a href="https://maxroll.gg/poe2/planner/xy12">Planner</a>',
      "https://maxroll.gg/poe2/planner/xy12": `<script>window.__remixContext = ${JSON.stringify(ctx)};</script>`,
    };
    const fetched: string[] = [];
    const fakeFetch = (async (url: string) => {
      fetched.push(url);
      const body = pages[url];
      return new Response(body ?? "", { status: body ? 200 : 404 });
    }) as typeof fetch;
    const res = await importBuild("https://maxroll.gg/poe2/build-guides/test-guide", { fetch: fakeFetch });
    expect(fetched).toEqual(["https://maxroll.gg/poe2/build-guides/test-guide", "https://maxroll.gg/poe2/planner/xy12"]);
    expect(res.source).toEqual({ kind: "guide", site: "Maxroll", url: "https://maxroll.gg/poe2/build-guides/test-guide" });
    expect(res.build.meta.ascendClassName).toBe("Deadeye");
  });

  it("reads a Mobalytics guide's variants when its PoB code holds only one of them", async () => {
    const onePob = (title: string) =>
      encodeBuildCode(
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<PathOfBuilding2><Build level="90" className="Duelist" ascendClassName="Master at Arms"/>',
          `<Tree activeSpec="1"><Spec title="${title}" treeVersion="1_0" classId="3" ascendClassId="1" nodes=""/></Tree>`,
          '<Items activeItemSet="1"><ItemSet id="1"/></Items><Skills activeSkillSet="1"><SkillSet id="1"/></Skills></PathOfBuilding2>',
        ].join(""),
      );
    const variant = (id: string) => ({ id, skillGems: { gems: [{ activeSkill: { gemSlug: "cyclone", name: "Cyclone" } }] }, passiveTree: { mainTree: { selectedSlugs: [] } } });
    const page = (values: unknown[]) => {
      const state = { userGeneratedDocumentBySlug: { data: { data: { name: "Cyclone", pobCode: onePob("From PoB"), buildVariants: { values } } } } };
      const tabs = '<button data-key="a"><div>Act 1</div></button><button data-key="b"><div>Act 4</div></button><button data-key="c"><div>Endgame</div></button>';
      return `${tabs}<script>window.__PRELOADED_STATE__=${JSON.stringify(state)}</script>`;
    };
    const importPage = (html: string) => importBuild("https://mobalytics.gg/poe-2/builds/cyclone?ws-x=activeVariantId%2Cdefault-variant", { fetch: (async () => new Response(html)) as typeof fetch });

    const three = await importPage(page([variant("a"), variant("b"), variant("c")]));
    expect(three.build.skillSets.map((s) => s.title)).toEqual(["Act 1", "Act 4", "Endgame"]);
    expect(three.source).toEqual({ kind: "guide", site: "Mobalytics", url: "https://mobalytics.gg/poe-2/builds/cyclone" });

    // One variant: the guide's own PoB export, as before.
    const one = await importPage(page([variant("a")]));
    expect(one.build.treeSpecs.map((s) => s.title)).toEqual(["From PoB"]);
  });

  it("guide links are PoE2 only", async () => {
    setGame("poe1");
    try {
      await expect(importBuild("https://mobalytics.gg/poe-2/builds/x", { fetch: (async () => new Response("")) as typeof fetch })).rejects.toThrowError(/Path of Exile 2/);
    } finally {
      setGame("poe2");
    }
  });
});
