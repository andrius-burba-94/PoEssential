import assert from "node:assert/strict";
import { test } from "node:test";
import { parseItemText, type SlotTarget } from "@poe-build-checker/importer";
import { checkedHands, gearName, itemCard, itemStats, readByOlderVersion, readerFor, targetSummary } from "./guide.js";

test("guide gear names: bases for rares, names for uniques, no PoB placeholder", () => {
  assert.equal(gearName({ name: "New Item", baseType: "Amethyst Ring", rarity: "RARE" }), "Amethyst Ring");
  assert.equal(gearName({ name: "Dusk Coil", baseType: "Amethyst Ring", rarity: "RARE" }), "Amethyst Ring");
  assert.equal(gearName({ name: "Goldrim", baseType: "Leather Cap", rarity: "UNIQUE" }), "Goldrim, Leather Cap");
  assert.equal(gearName({ name: "Iron Ring", rarity: "NORMAL" }), "Iron Ring");
  assert.equal(gearName({ name: "New Item", rarity: "RARE" }), "Item");
});

test("which hands a weapon was checked for: the set it fits best", () => {
  const at = (...slots: string[]) => checkedHands(slots.map((slot) => ({ slot })));
  assert.deepEqual(at("Weapon 2", "Weapon 1"), { main: true, off: true });
  assert.deepEqual(at("Weapon 1", "Weapon 1 Swap", "Weapon 2 Swap"), { main: true, off: false });
  assert.deepEqual(at("Weapon 2 Set 3", "Weapon 1 Set 3", "Weapon 1"), { main: true, off: true });
  assert.deepEqual([at("Ring 1", "Ring 2"), at()], [undefined, undefined]);
});

test("hover card: a unique's own stats with their ranges, for the guide's variant, without added lines", () => {
  const coil = parseItemText(
    [
      "Rarity: UNIQUE",
      "Ryslatha's Coil",
      "Ornate Belt",
      "Variant: Pre 0.2",
      "Variant: Current",
      "Selected Variant: 2",
      "Implicits: 1",
      "Has (1-3) Charm Slot",
      "+(60-80) to maximum Life",
      "{variant:1}(20-30)% more Maximum Physical Attack Damage",
      "{variant:2}(30-50)% more Maximum Physical Attack Damage",
      "(-40--30)% less Minimum Physical Attack Damage",
      "{crafted}+20% to Fire Resistance",
    ].join("\n"),
  );
  assert.deepEqual(itemStats(coil), {
    implicit: ["Has (1–3) Charm Slot"],
    explicit: ["+(60–80) to maximum Life", "(30–50)% more Maximum Physical Attack Damage", "(-40–-30)% less Minimum Physical Attack Damage"],
  });
});

test("hover card: a rare whose guide gives mods without rolls shows their ranges, checked from the lowest", async () => {
  const { setGame, targetFromGuideItem } = await import("@poe-build-checker/importer");
  setGame("poe2");
  try {
    const mods = ["(8-12)% increased Fire Damage", "(12-18)% increased Flammability Magnitude"];
    const ruby = parseItemText(["Rarity: RARE", "Ruby", "Ruby", "Implicits: 0", ...mods].join("\n"));
    assert.deepEqual(itemStats(ruby)!.explicit, ["(8–12)% increased Fire Damage", "(12–18)% increased Flammability Magnitude"]);
    const target = targetFromGuideItem("Jewel 1", ruby);
    assert.deepEqual(target.stats.map((s) => s.min), [8, 12]);
    const card = itemCard(ruby, target);
    assert.deepEqual(card.mods.map((m) => [m.text, m.want, m.need]), [
      ["(8–12)% increased Fire Damage", "must", undefined],
      ["(12–18)% increased Flammability Magnitude", "must", undefined],
    ]);
    assert.deepEqual(card.rest, []);
    // A roll Path of Building knows stays that roll.
    const rolled = parseItemText("Rarity: RARE\nRuby\nRuby\nImplicits: 0\n{range:1}(8-12)% increased Fire Damage");
    assert.deepEqual(itemStats(rolled)!.explicit, ["12% increased Fire Damage"]);
    assert.equal(targetFromGuideItem("Jewel 1", rolled).stats[0]!.min, 12);
  } finally {
    setGame("poe1");
  }
});

test("hover card: a PoE2 unique named without its mods (Mobalytics, Maxroll) takes them from PoB's unique list", async () => {
  const { setGame } = await import("@poe-build-checker/importer");
  const coil = parseItemText("Rarity: UNIQUE\nRyslatha's Coil\nOrnate Belt\nItem Level: 82\nImplicits: 0");
  assert.equal(itemStats(coil), undefined, "PoE1 has no such list");
  setGame("poe2");
  try {
    const stats = itemStats(coil)!;
    assert.deepEqual(stats.implicit, ["Has (1–2) Charm Slot", "(10–15)% reduced Charm Charges used"]);
    assert.ok(stats.explicit.includes("+(80–100) to maximum Life"));
    assert.equal(itemStats(parseItemText("Rarity: UNIQUE\nNo Such Unique\nOrnate Belt\nImplicits: 0")), undefined);
  } finally {
    setGame("poe1");
  }
});

test("hover card: a rare's own stats with the guide's rolls, crafted mods included", () => {
  const belt = parseItemText(
    ["Rarity: RARE", "Dire Cord", "Heavy Belt", "Implicits: 1", "+(25-35) to Strength", "{range:0.5}+(70-79) to maximum Life", "{crafted}{range:1}+(20-25)% to Fire Resistance"].join("\n"),
  );
  // The base's own stat, which this text gives no roll for, keeps its range.
  assert.deepEqual(itemStats(belt), { implicit: ["+(25–35) to Strength"], explicit: ["+75 to maximum Life", "+25% to Fire Resistance"] });
  assert.equal(itemStats(parseItemText("Rarity: NORMAL\nIron Ring\nImplicits: 0")), undefined);
});

test("hover card: the item's own numbers, its mods with what's checked, and what isn't one line of it", async () => {
  const { setGame, targetFromGuideItem } = await import("@poe-build-checker/importer");
  setGame("poe2");
  try {
    const coat = parseItemText(
      [
        "Rarity: RARE", "Dusk Shelter", "Swiftstalker Coat", "Item Level: 80", "Quality: 20", "Sockets: S S", "Rune: Greater Iron Rune", "Rune: Greater Iron Rune", "Implicits: 2",
        "{enchant}{rune}36% increased Armour, Evasion and Energy Shield", "30% reduced Slowing Potency of Debuffs on You",
        "+28% to Cold Resistance", "+17% to Lightning Resistance", "+129 to maximum Life", "60% increased Evasion Rating", "46% increased Evasion Rating", "{crafted}+20 to Dexterity",
      ].join("\n"),
    );
    const target = targetFromGuideItem("Body Armour", coat);
    const card = itemCard(coat, target);
    assert.equal(card.facts.itemLevel, 80);
    assert.deepEqual(card.facts.defences, [{ kind: "evasion", label: "Evasion", value: [1310, 1310], base: [451, 451] }]);
    assert.deepEqual(card.implicit, [{ text: "30% reduced Slowing Potency of Debuffs on You" }]);
    assert.deepEqual(card.rune, [{ text: "36% increased Armour, Evasion and Energy Shield" }]);
    // Prefixes, then suffixes, each in the guide's order.
    assert.deepEqual(card.mods, [
      { text: "+129 to maximum Life", want: "must", affix: "prefix" },
      // Two affixes, one line, as in the game; the check asks for the first one's roll.
      { text: "106% increased Evasion Rating", want: "must", need: "60%+", affix: "prefix" },
      { text: "+28% to Cold Resistance", affix: "suffix" },
      { text: "+17% to Lightning Resistance", affix: "suffix" },
      { text: "+20 to Dexterity", mark: "crafted", want: "nice", affix: "suffix" },
    ]);
    assert.deepEqual(card.rest, [{ text: "Total Elemental Resistance", need: "45%+", want: "must" }]);
    // The player's own numbers show next to the roll.
    const edited = { ...target, stats: target.stats.map((s) => (s.name === "Maximum Life" ? { ...s, min: 90 } : s)) };
    assert.equal(itemCard(coat, edited).mods[0]!.need, "90+");
    // A unique isn't checked mod by mod.
    const u = itemCard(parseItemText("Rarity: UNIQUE\nHeadhunter\nHeavy Belt\nImplicits: 0"), { slot: "Belt", source: "guide", unique: "Headhunter", stats: [], niceAtLeast: 0 });
    assert.ok(u.mods.length > 2 && u.mods.every((m) => !m.want) && !u.rest.length);
  } finally {
    setGame("poe1");
  }
});

test("hover card summary of a slot's targets", () => {
  const t: SlotTarget = {
    slot: "Ring 1",
    source: "guide",
    baseTypes: ["Amethyst Ring"],
    stats: [
      { key: "a", label: "+# to maximum Life", name: "Life", unit: "", min: 70, priority: "must" },
      { key: "b", label: "+#% to Cold Resistance", name: "Cold Resistance", unit: "%", min: 30, priority: "nice" },
      { key: "c", label: "+#% to Fire Resistance", name: "Fire Resistance", unit: "%", min: 20, max: 40, priority: "nice" },
    ],
    niceAtLeast: 1,
  };
  assert.deepEqual(targetSummary(t, false), {
    bases: ["Amethyst Ring"],
    must: ["Life 70+"],
    nice: ["Cold Resistance 30%+", "Fire Resistance 20–40%"],
    niceAtLeast: 1,
    edited: false,
  });
});

test("own-list mode still shows the guide's targets on the gear view, marked as reference", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { SettingsStore } = await import("./store.js");
  const { GuideState } = await import("./guide.js");
  const dir = mkdtempSync(join(tmpdir(), "poess-guide-"));
  try {
    const guide = new GuideState(new SettingsStore(dir));
    const fixture = fileURLToPath(new URL("../../../importer/tests/fixtures/pob-testbuilds/Generals-Perforate-Zerker.xml", import.meta.url));
    await guide.importGuide(readFileSync(fixture, "utf8"));
    const withTargets = (s: ReturnType<typeof guide.settingsState>) => (s.guide?.slots ?? []).filter((x) => x.target);
    const inGuideMode = withTargets(guide.settingsState("Ctrl+D", false));
    assert.ok(inGuideMode.length > 0);
    assert.ok(inGuideMode.every((x) => !x.target!.reference));
    guide.setMode("custom");
    const inOwnMode = withTargets(guide.settingsState("Ctrl+D", false));
    assert.equal(inOwnMode.length, inGuideMode.length);
    assert.ok(inOwnMode.every((x) => x.target!.reference === true));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a guide saved before 0.6.2 gets its gem names and pictures at start, keeping its identity", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { guideToPobXml, setGame } = await import("@poe-build-checker/importer");
  const { SettingsStore } = await import("./store.js");
  const { GuideState } = await import("./guide.js");
  setGame("poe2");
  const dir = mkdtempSync(join(tmpdir(), "poess-guide-"));
  try {
    const fresh = guideToPobXml({
      name: "Shadow starter",
      source: "Mobalytics",
      className: "Shadow",
      ascendancy: "Shadow2",
      variants: [{ title: "lvl 52+", passives: [], items: [], skills: [{ label: "Freezing Trap", gems: [{ ref: "freezing-trap" }, { ref: "brutality-ii" }, { ref: "conceal" }] }] }],
    });
    // What 0.6.1 saved: the slugs as names, no gem ids.
    const old = fresh
      .replace(/<Gem [^>]*nameSpec="Brutality II"/, '<Gem nameSpec="brutality-ii"')
      .replace(/<Gem [^>]*nameSpec="Freezing Trap"/, '<Gem nameSpec="freezing-trap"')
      .replace(/<Gem [^>]*nameSpec="Conceal"/, '<Gem nameSpec="conceal"');
    assert.notEqual(old, fresh);
    const store = new SettingsStore(dir);
    store.update({ guide: { input: "https://mobalytics.gg/poe-2/builds/x", sourceLabel: "Mobalytics guide", xml: old, hash: "saved-hash", importedAt: "2026-12-11T14:20:04.339Z" } });

    const guide = new GuideState(store);
    const saved = store.get().guide!;
    assert.equal(saved.hash, "saved-hash"); // gear edits are kept under it
    assert.match(saved.xml, /gemId="[^"]+" skillId="[^"]+" nameSpec="Brutality II"/);
    const gems = guide.settingsState("Ctrl+D", false).guide!.skills[0]!.gems;
    assert.deepEqual(gems.map((g) => g.name), ["Freezing Trap", "Brutality II", "Conceal"]);
    assert.ok(gems.every((g) => g.art), "every gem has a picture");
  } finally {
    setGame("poe1");
    rmSync(dir, { recursive: true, force: true });
  }
});

test("weapon sets 2 and 3 are part of the guide: shown on Home, checked and in the loot filter", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { filterBaseList, gameData, guideToPobXml, setGame } = await import("@poe-build-checker/importer");
  const { SettingsStore } = await import("./store.js");
  const { GuideState } = await import("./guide.js");
  const { planFilter } = await import("./lootFilter.js");
  setGame("poe2");
  const dir = mkdtempSync(join(tmpdir(), "poess-guide-"));
  try {
    // Like Mobalytics' Shadow starter: a trap in set 1, a dagger in each hand in set 2; plus
    // PoE2 1.0's third set: a bow and quiver.
    const rare = (slot: string, base: string) => ({ slot, rarity: "RARE" as const, base, implicits: [], explicits: ["+20% to Critical Hit Chance"] });
    const items = [rare("Weapon 1", "Clay Trap"), rare("Weapon 1 Swap", "Crone Knife"), rare("Weapon 2 Swap", "Crone Knife"), rare("Weapon 1 Set 3", "Warmonger Bow"), rare("Weapon 2 Set 3", "Sacral Quiver"), rare("Helmet", "Face Mask")];
    const xml = guideToPobXml({
      name: "Shadow starter",
      source: "Mobalytics",
      className: "Shadow",
      ascendancy: "Shadow2",
      variants: [{ title: "lvl 1-5", passives: [], items, skills: [] }],
    });
    const store = new SettingsStore(dir);
    store.update({ guide: { input: "", sourceLabel: "Mobalytics guide", xml, hash: "h", importedAt: "2026-12-12T00:00:00.000Z" } });
    const guide = new GuideState(store);

    const slots = guide.settingsState("Ctrl+D", false).guide!.slots;
    assert.deepEqual(slots.filter((s) => s.slot.startsWith("Weapon")).map((s) => [s.slot, s.item, !!s.target]), [
      ["Weapon 1", "Clay Trap", true],
      ["Weapon 1 Swap", "Crone Knife", true],
      ["Weapon 1 Set 3", "Warmonger Bow", true],
      ["Weapon 2 Swap", "Crone Knife", true],
      ["Weapon 2 Set 3", "Sacral Quiver", true],
    ]);

    const { sources } = guide.filterSources()!;
    assert.ok(sources.bases.includes("Crone Knife"));
    assert.ok(sources.bases.includes("Warmonger Bow"));
    const plan = planFilter(sources, gameData().bases, 1, filterBaseList());
    assert.deepEqual(plan.exact, ["Clay Trap", "Crone Knife", "Face Mask", "Sacral Quiver", "Warmonger Bow"]);
    assert.deepEqual(plan.unknown, []);
  } finally {
    setGame("poe1");
    rmSync(dir, { recursive: true, force: true });
  }
});

test("guide updates: downloads the link again, at most so often, keeping edits and undo", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { SettingsStore } = await import("./store.js");
  const { GuideState, GUIDE_AUTO_CHECK_MS, GUIDE_MANUAL_CHECK_MS } = await import("./guide.js");
  const fixture = fileURLToPath(new URL("../../../importer/tests/fixtures/pob-testbuilds/Generals-Perforate-Zerker.xml", import.meta.url));
  const v1 = readFileSync(fixture, "utf8");
  const v2 = v1.replace('<Build level="93"', '<Build level="94"');
  let served = v1;
  let fail = false;
  const urls: string[] = [];
  const fetch = (async (url: string) => {
    urls.push(url);
    if (fail) throw new TypeError("fetch failed");
    return new Response(served, { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  const dir = mkdtempSync(join(tmpdir(), "poess-guide-"));
  try {
    const store = new SettingsStore(dir);
    const guide = new GuideState(store, { fetch });
    await guide.importGuide("https://pobb.in/abc123");
    assert.deepEqual(urls, ["https://pobb.in/pob/abc123"]);
    const start = Date.parse(store.get().guide!.importedAt);
    const h1 = store.get().guide!.hash;
    const loadout = guide.settingsState("Ctrl+D", false).guide!.loadouts.at(-1)!.key;
    guide.select({ kind: "loadout", key: loadout });
    guide.setSlot("Helmet", { stats: [], niceAtLeast: 0, baseTypes: ["Royal Burgonet"] });

    // Right after the import: too soon, nothing downloaded.
    assert.equal((await guide.refetch(true, start + 60_000)).status, "wait");
    assert.equal(guide.dueForAutoCheck(start + GUIDE_AUTO_CHECK_MS - 1), false);
    assert.equal(guide.dueForAutoCheck(start + GUIDE_AUTO_CHECK_MS), true);
    assert.equal(urls.length, 1);

    // Same build: only the check time changes.
    let t = start + GUIDE_MANUAL_CHECK_MS;
    assert.equal((await guide.refetch(true, t)).status, "unchanged");
    assert.equal(store.get().guide!.hash, h1);
    assert.equal(store.get().guide!.checkedAt, new Date(t).toISOString());
    assert.equal(store.get().previousGuide, undefined);
    // A check counts as a download: no automatic one for a while, no manual one straight away.
    assert.equal(guide.dueForAutoCheck(t + GUIDE_AUTO_CHECK_MS - 1), false);
    assert.equal((await guide.refetch(true, t + 1000)).status, "wait");

    // A failed download counts too.
    fail = true;
    t += GUIDE_MANUAL_CHECK_MS;
    assert.equal((await guide.refetch(true, t)).status, "failed");
    assert.equal((await guide.refetch(true, t + 1000)).status, "wait");
    assert.equal(guide.settingsState("Ctrl+D", false).guide!.update.last?.status, "failed");
    fail = false;

    // The author changed the build: it's used, with the same loadout and gear edits.
    served = v2;
    t += GUIDE_MANUAL_CHECK_MS;
    assert.equal((await guide.refetch(false, t)).status, "wait"); // automatic checks wait longer
    assert.equal((await guide.refetch(true, t)).status, "updated");
    const g2 = store.get().guide!;
    assert.notEqual(g2.hash, h1);
    assert.equal(g2.input, "https://pobb.in/abc123");
    assert.equal(g2.updatedAt, new Date(t).toISOString());
    assert.equal(guide.build?.meta.level, 94);
    const view = guide.settingsState("Ctrl+D", false).guide!;
    assert.equal(view.current.key, loadout);
    assert.equal(view.canUndo, true);
    assert.equal(view.update.updatedAt, g2.updatedAt);
    assert.deepEqual(guide.editorState().slots.find((s) => s.slot === "Helmet")?.target?.baseTypes, ["Royal Burgonet"]);

    // Undo goes back to the old version, and automatic checks leave the newer one alone.
    assert.equal(guide.undoImport(), true);
    assert.equal(store.get().guide!.hash, h1);
    assert.equal(store.get().guide!.skippedHash, g2.hash);
    assert.equal(guide.build?.meta.level, 93);
    assert.deepEqual(guide.editorState().slots.find((s) => s.slot === "Helmet")?.target?.baseTypes, ["Royal Burgonet"]);
    t += GUIDE_AUTO_CHECK_MS;
    assert.equal((await guide.refetch(false, t)).status, "unchanged");
    assert.equal(store.get().guide!.hash, h1);
    // Asked for by hand, it's taken again.
    t += GUIDE_MANUAL_CHECK_MS;
    assert.equal((await guide.refetch(true, t)).status, "updated");
    assert.equal(store.get().guide!.hash, g2.hash);
    assert.equal(store.get().guide!.skippedHash, undefined);

    // Switched off: no automatic checks.
    guide.setAutoUpdate(false);
    assert.equal(guide.dueForAutoCheck(t + 10 * GUIDE_AUTO_CHECK_MS), false);
    assert.equal(store.get().guideAutoUpdate, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("guide updates: Maxroll and Mobalytics guides are only checked by hand, and every link guide can be opened", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { SettingsStore } = await import("./store.js");
  const { GuideState, GUIDE_AUTO_CHECK_MS, manualChecksOnly } = await import("./guide.js");
  const fixture = fileURLToPath(new URL("../../../importer/tests/fixtures/pob-testbuilds/Generals-Perforate-Zerker.xml", import.meta.url));
  const xml = readFileSync(fixture, "utf8");
  const urls: string[] = [];
  const fetch = (async (url: string) => {
    urls.push(url);
    return new Response(xml.replace('<Build level="93"', '<Build level="94"'), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  const dir = mkdtempSync(join(tmpdir(), "poess-guide-"));
  const importedAt = "2026-12-01T00:00:00.000Z";
  const later = Date.parse(importedAt) + 10 * GUIDE_AUTO_CHECK_MS;
  try {
    const store = new SettingsStore(dir);
    // A guide saved earlier, as the app finds it on start.
    const use = (input: string, sourceLabel: string) => {
      store.update({ guide: { input, sourceLabel, xml, hash: "h", importedAt } });
      return new GuideState(store, { fetch });
    };

    for (const [input, label, site] of [
      ["https://mobalytics.gg/poe-2/builds/ice-shot", "Mobalytics guide", "Mobalytics"],
      ["https://www.maxroll.gg/poe2/build-guides/ice-shot", "Maxroll guide", "Maxroll"],
      ["https://maxroll.gg/poe/pob/abc123", "Maxroll", "Maxroll"],
    ] as const) {
      const guide = use(input, label);
      assert.equal(manualChecksOnly(store.get().guide), true, input);
      assert.equal(guide.autoUpdate(), true);
      assert.equal(guide.dueForAutoCheck(later), false, input);
      assert.equal((await guide.refetch(false, later)).status, "unavailable", input);
      const view = guide.settingsState("Ctrl+D", false).guide!.update;
      assert.deepEqual([view.available, view.manualOnly, view.site, view.page], [true, true, site, input]);
      // Saved before PoEssential read all of the site's items: the card says a check brings it in.
      assert.equal(view.outdated, site === "Maxroll" ? "quality, runes, anoints and crafted mods were missed before" : "jewel stats, anoints, runes and base stats were missed before", input);
    }
    assert.deepEqual(urls, [], "no automatic download");

    // By hand it still works (Maxroll's PoE1 PoB link, served as XML here).
    assert.equal((await use("https://maxroll.gg/poe/pob/abc123", "Maxroll").refetch(true, later)).status, "updated");
    assert.deepEqual(urls, ["https://maxroll.gg/poe/api/pob/abc123"]);
    // Downloaded again by this version: read in full, and that's kept across restarts.
    assert.equal(new SettingsStore(dir).get().guide?.reader, 4);
    assert.equal(new GuideState(new SettingsStore(dir), { fetch }).settingsState("Ctrl+D", false).guide!.update.outdated, undefined);

    // Other sites keep their automatic checks; their page opens too.
    const pobb = use("https://pobb.in/abc123", "pobb.in");
    assert.equal(pobb.dueForAutoCheck(later), true);
    const view = pobb.settingsState("Ctrl+D", false).guide!.update;
    assert.deepEqual([view.manualOnly, view.site, view.page, view.outdated], [false, "pobb.in", "https://pobb.in/abc123", undefined]);
    // Look-alike hosts aren't Maxroll.
    use("https://notmaxroll.gg/poe/pob/abc123", "Rentry");
    assert.equal(manualChecksOnly(store.get().guide), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("author's notes: matched with the stage's gear and gems, short ones for the strip", async () => {
  const { guideNotes } = await import("./guide.js");
  const { parseBuildXml, setGame } = await import("@poe-build-checker/importer");
  setGame("poe2");
  try {
    const notes = (sections: unknown) => `<Stage trees="1">${JSON.stringify(sections).replace(/"/g, "&quot;")}</Stage>`;
    const view = (sections: unknown, author = ' author="Pohx"') => {
      const b = parseBuildXml(`<PathOfBuilding2><Build level="1"/><Tree activeSpec="1"><Spec title="Maps" nodes=""/><Spec title="Later" nodes=""/></Tree><PoEssentialNotes${author}>${notes(sections)}</PoEssentialNotes></PathOfBuilding2>`);
      const slots = [{ slot: "Ring 1", item: "Ruby Ring", rarity: "RARE", art: "Rings/Ruby" }, { slot: "Ring 2", item: "Ruby Ring", rarity: "RARE" }, { slot: "Amulet", item: "Fireflower, Solar Amulet", rarity: "UNIQUE" }];
      const gem = { name: "Living Lightning I", key: "k", support: true, enabled: true };
      const skills = [{ label: "x", gems: [gem] }] as unknown as Parameters<typeof guideNotes>[3];
      return [guideNotes(b, b.loadouts[0]!, slots, skills), guideNotes(b, { ...b.loadouts[0]!, treeSpecIndex: 2 }, slots, skills)] as const;
    };
    const p = (...text: unknown[]) => ({ kind: "p", text });
    const [short, none] = view([{ id: "stage", blocks: [p("Wear ", { name: "Ruby Ring" }, { name: "fireflower" }, { name: "Living Lightning" }, { name: "No Such Thing" })] }]);
    assert.equal(none, undefined);
    assert.deepEqual([short!.author, short!.stage, short!.short], ["Pohx", "Maps", true]);
    const names = short!.sections[0]!.blocks[0]!.text.filter((t) => typeof t !== "string");
    assert.deepEqual(names.map((n) => [n.name, n.slots, n.rarity, n.gem?.name]), [
      ["Ruby Ring", ["Ring 1", "Ring 2"], "RARE", undefined],
      ["fireflower", ["Amulet"], "UNIQUE", undefined],
      ["Living Lightning", undefined, undefined, "Living Lightning I"],
      ["No Such Thing", undefined, undefined, undefined],
    ]);
    assert.equal(names[0]!.art, "Rings/Ruby");
    // Long text, lists or several sections open in the panel instead.
    assert.equal(view([{ id: "stage", blocks: [p("word ".repeat(100))] }])[0]!.short, false);
    assert.equal(view([{ id: "stage", blocks: [{ kind: "li", text: ["x"] }] }])[0]!.short, false);
    const two = view([{ id: "skills", blocks: [p("a")] }, { id: "gear", blocks: [p("b")] }], "")[0]!;
    assert.deepEqual([two.short, two.author, two.sections.map((s) => s.title)], [false, undefined, ["Skills", "Gear"]]);
  } finally {
    setGame("poe1");
  }
});

test("guides read before the third ring was: only Ritualist ones are worth another download", () => {
  const guide = (input: string, ascendancy: string, reader?: number) => ({
    input, sourceLabel: "", hash: "h", importedAt: "2026-12-01T00:00:00.000Z", ...(reader ? { reader } : {}),
    xml: `<PathOfBuilding2><Build level="90" className="Huntress" ascendClassName="${ascendancy}"/></PathOfBuilding2>`,
  });
  const mobalytics = "https://mobalytics.gg/poe-2/builds/x";
  const maxroll = "https://maxroll.gg/poe2/planner/x";
  const ring = "the third ring was missed before";
  assert.equal(readByOlderVersion(guide(mobalytics, "Ritualist")), ring);
  assert.equal(readByOlderVersion(guide(mobalytics, "Ritualist", readerFor(mobalytics))), undefined);
  const missed = "jewel stats, anoints, runes and base stats were missed before";
  assert.equal(readByOlderVersion(guide(mobalytics, "Amazon")), missed);
  assert.equal(readByOlderVersion(guide(mobalytics, "Amazon", readerFor(mobalytics))), undefined);
  assert.equal(readByOlderVersion(guide(maxroll, "Ritualist", 2)), ring);
  const ranks = "which stats matter most and the stages' levels were missed before";
  assert.equal(readByOlderVersion(guide(maxroll, "Amazon", 2)), ranks);
  assert.match(readByOlderVersion(guide(maxroll, "Amazon", 1))!, /^quality, runes/);
  // Read before 0.9.39: Mobalytics' items missed much, Maxroll's Time-Lost jewels had the wrong stats.
  const jewel = (g: ReturnType<typeof guide>, base: string, mods = "") => ({ ...g, xml: `${g.xml}<Item id="1">\nRarity: RARE\n${base}\n${base}\nImplicits: 0\n${mods}</Item>` });
  assert.equal(readByOlderVersion(jewel(guide(mobalytics, "Ritualist", 1), "Diamond")), missed);
  assert.equal(readByOlderVersion(jewel(guide(mobalytics, "Ritualist", readerFor(mobalytics)), "Diamond")), undefined);
  assert.equal(readByOlderVersion(guide(maxroll, "Amazon", 3)), ranks);
  assert.equal(readByOlderVersion(guide(maxroll, "Amazon", readerFor(maxroll))), undefined);
});

test("guide updates: guides from a code or XML have no link to download", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { SettingsStore } = await import("./store.js");
  const { GuideState, GUIDE_AUTO_CHECK_MS } = await import("./guide.js");
  const fixture = fileURLToPath(new URL("../../../importer/tests/fixtures/pob-testbuilds/Generals-Perforate-Zerker.xml", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "poess-guide-"));
  try {
    const guide = new GuideState(new SettingsStore(dir), { fetch: (() => assert.fail("no download")) as unknown as typeof fetch });
    await guide.importGuide(readFileSync(fixture, "utf8"));
    assert.equal(guide.settingsState("Ctrl+D", false).guide!.update.available, false);
    assert.equal(guide.settingsState("Ctrl+D", false).guide!.update.page, undefined);
    assert.equal(guide.dueForAutoCheck(Date.now() + 2 * GUIDE_AUTO_CHECK_MS), false);
    assert.equal((await guide.refetch(true, Date.now() + 2 * GUIDE_AUTO_CHECK_MS)).status, "unavailable");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
