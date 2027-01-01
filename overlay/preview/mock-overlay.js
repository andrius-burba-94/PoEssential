// Mock window.poeOverlay for the design preview: ?case=keep|rings|rings3|ringskip|skip|nodps|weapon|daggers|daggerbow|krises|twins|unique|loading|nopob|jewels|jewel|message|messageprice
// The panel is drawn 480 px wide over a dim "game" backdrop, like in game.
// ?case=price-... is the price check, with its own mocks: mock-price.js. &bright puts either over a bright map.
(() => {
  const q = new URLSearchParams(location.search);
  const which = q.get("case") || "keep";
  const req = (name, min, unit = "", priority = "must", extra = {}) => ({ label: `+# ${name}`, name, unit, min, priority, ...extra });
  const ring = {
    slot: "Ring 1",
    matched: 2,
    total: 4,
    base: "same",
    itemLevelOk: true,
    item: { itemLevel: 84 },
    verdict: { level: "usable", label: "Usable" },
    target: { source: "guide", baseTypes: ["Sapphire Ring"] },
    rows: [
      { status: "match", affix: "prefix", requirement: req("Maximum Life", 50), value: 68, tier: 2 },
      { status: "match", affix: "suffix", requirement: req("Cold Resistance", 30, "%"), value: 41, tier: 3 },
      { status: "partial", affix: "suffix", requirement: req("Lightning Resistance", 30, "%"), value: 24, tier: 5 },
      { status: "missing", affix: "prefix", requirement: req("Mana", 50, "", "nice"), craftable: "+(55–60) to maximum Mana" },
    ],
    extras: [{ text: "+18 to Dexterity" }, { text: "8% increased Rarity of Items found" }],
    affixes: { maxPrefixes: 3, maxSuffixes: 3, openPrefixes: 1, openSuffixes: 0 },
  };
  const impactGood = {
    slot: "Ring 1",
    replacing: "Sapphire Ring",
    rows: [
      { key: "FullDPS", label: "Full DPS", before: "412.3k", after: "436.1k", delta: "+5.8%", dir: 1 },
      { key: "Life", label: "Life", before: "4,812", after: "4,880", delta: "+68", dir: 1 },
      { key: "Mana", label: "Mana", before: "1,020", after: "985", delta: "−35", dir: -1 },
      { key: "TotalEHP", label: "EHP", before: "38.2k", after: "39.4k", delta: "+3.1%", dir: 1 },
      { key: "Evasion", label: "Evasion", before: "21,400", after: "21,610", delta: "+210", dir: 1 },
    ],
    unchanged: [],
    resistances: [
      { name: "Lightning", before: 68, after: 75, dir: 1 },
    ],
    warnings: [{ text: "All requirements still met.", bad: false }],
    summary: "DPS +5.8%",
    metrics: { dpsLabel: "Full DPS", dpsPct: 5.8, ehpPct: 3.1, lifeDelta: 68 },
  };
  const impactBad = {
    slot: "Body Armour",
    replacing: "The Covenant",
    rows: [
      { key: "FullDPS", label: "Full DPS", before: "412.3k", after: "350.9k", delta: "−14.9%", dir: -1 },
      { key: "Life", label: "Life", before: "4,812", after: "5,130", delta: "+318", dir: 1 },
      { key: "TotalEHP", label: "EHP", before: "38.2k", after: "35.0k", delta: "−8.4%", dir: -1 },
    ],
    unchanged: ["Energy Shield"],
    resistances: [{ name: "Fire", before: 75, after: 61, dir: -1 }],
    warnings: [
      { text: "Fire resistance drops below the cap: 75% → 61%.", bad: true },
      { text: "Needs 6 linked sockets for Ice Shot; this item has 4. A crafting bench can link them.", bad: false, fix: true },
    ],
    summary: "DPS −14.9%",
    metrics: { dpsLabel: "Full DPS", dpsPct: -14.9, ehpPct: -8.4, lifeDelta: 318 },
  };
  const guideJewel = (slot, total) => ({ slot, matched: 0, total, base: "different", itemLevelOk: true, item: { itemLevel: 66 }, verdict: { level: "weak", label: "Weak" }, target: { source: "guide", baseTypes: ["Emerald"] }, rows: [{ status: "missing", requirement: req("Increased Magnitude of Poison you inflict", 12, "%") }, { status: "missing", requirement: req("Increased Damage with Bows", 12, "%") }], extras: [], affixes: { maxPrefixes: 2, maxSuffixes: 2, openPrefixes: 1, openSuffixes: 1 } });
  const jewelImpact = (slot, replacing, delta, before, after, pct, label) => ({ slot, replacing, rows: [{ key: "FullDPS", label, before, after, delta, dir: pct > 0 ? 1 : -1 }], unchanged: [], resistances: [], warnings: [], summary: `${label} ${delta}`, metrics: { dpsLabel: label, dpsPct: pct, ehpPct: 0, lifeDelta: 0 } });
  const base = { kind: "result", loadout: "Early maps", guide: "Ice Shot Deadeye", hotkey: "Ctrl+B", priceHotkey: "Ctrl+G", showHint: true, requestId: 1 };
  const cases = {
    keep: {
      ...base,
      item: { name: "Doom Torc", baseType: "Lapis Amulet", rarity: "RARE", itemLevel: 84, facts: { type: "Amulet", itemLevel: 84, requires: { level: 60 } } },
      results: [{ ...ring, slot: "Amulet", target: { source: "guide", baseTypes: ["Lapis Amulet"] } }],
      verdict: { action: "keep", title: "Keep", reason: "2 of 4 guide stats · +5.8% Full DPS", tone: "ok" },
      pob: { state: "ready", comparing: "character", mainSkill: "Ice Shot", dps: { mode: "full" }, character: "Exile", impact: { ...impactGood, slot: "Amulet", replacing: "Lapis Amulet" }, others: [] },
    },
    // A ring, checked in both hands: the left ring replaces a life ring, the right one a resistance ring.
    rings: {
      ...base,
      item: { name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 84, facts: { type: "Ring", itemLevel: 84, requires: { level: 60 } } },
      results: [ring, { ...ring, slot: "Ring 2", matched: 1 }],
      verdict: { action: "keep", title: "Keep", reason: "2 of 4 guide stats · +5.8% Full DPS", tone: "ok" },
      pob: {
        state: "ready", comparing: "character", mainSkill: "Ice Shot", dps: { mode: "full" }, character: "Exile",
        impact: impactGood,
        pair: [
          impactGood,
          {
            ...impactGood,
            slot: "Ring 2",
            replacing: "Storm Loop, Prismatic Ring",
            rows: [
              { key: "FullDPS", label: "Full DPS", before: "412.3k", after: "425.5k", delta: "+3.2%", dir: 1 },
              { key: "Life", label: "Life", before: "4,812", after: "4,880", delta: "+68", dir: 1 },
              { key: "TotalEHP", label: "EHP", before: "38.2k", after: "36.9k", delta: "−3.4%", dir: -1 },
            ],
            resistances: [{ name: "Fire", before: 75, after: 64, dir: -1 }],
            warnings: [{ text: "Fire resistance drops below the cap: 75% → 64%.", bad: true }],
            summary: "DPS +3.2%, Life +68",
            metrics: { dpsLabel: "Full DPS", dpsPct: 3.2, ehpPct: -3.4, lifeDelta: 68 },
          },
        ],
        others: [],
      },
    },
    // A Ritualist's third ring slot, empty: the ring costs DPS in the other two, not there.
    rings3: {
      ...base, loadout: "Adding in Fireflower",
      item: { name: "Miracle Turn", baseType: "Lazuli Ring", rarity: "RARE", itemLevel: 38, facts: { type: "Ring", itemLevel: 38 } },
      results: ["Ring 2", "Ring 1"].map((slot) => ({ ...ring, slot, matched: 0, total: 3, base: "different", target: { source: "guide", ...(slot === "Ring 1" ? { unique: "Blackflame" } : { baseTypes: ["Topaz Ring"] }) }, verdict: { level: "weak", label: "Not the guide's item" }, extras: [], affixes: { maxPrefixes: 3, maxSuffixes: 3, openPrefixes: 2, openSuffixes: 0 }, rows: [
        { status: "missing", requirement: req("Accuracy Rating", 21) },
        { status: "missing", requirement: req("Increased Fire Damage", 18, "%") },
        { status: "missing", requirement: req("Increased Light Radius", 10, "%") },
      ] })),
      verdict: { action: "keep", title: "Keep", reason: "Weak guide match, but better for you · +15% EHP", tone: "ok" },
      pob: (() => {
        const side = (slot, replacing, dps, ehp, chaos) => ({
          slot, replacing, unchanged: [], summary: "", metrics: { dpsLabel: "DPS", dpsPct: dps, ehpPct: ehp, lifeDelta: 0 },
          rows: [...(dps ? [{ key: "CombinedDPS", label: "DPS", before: "41.8k", after: "", delta: `−${-dps}%`, dir: -1 }] : []), { key: "Mana", label: "Mana", before: "399", after: "424", delta: "+25", dir: 1 }, { key: "TotalEHP", label: "EHP", before: "2,476", after: "", delta: `+${ehp}%`, dir: 1 }],
          resistances: [{ name: "Cold", before: -24, after: 6, dir: 1 }, { name: "Lightning", before: -9, after: 11, dir: 1 }, ...(chaos ? [{ name: "Chaos", before: 12, after: 0, dir: -1 }] : [])],
          warnings: slot === "Ring 3" ? [] : [{ text: "Not enough Strength: 80 of 95 (for Radiant Grief).", bad: true }],
        });
        const pair = [side("Ring 1", "Blackflame, Amethyst Ring", -71, 14, true), side("Ring 2", "Topaz Ring", -10, 15), side("Ring 3", undefined, 0, 15)];
        return { state: "ready", comparing: "guide", mainSkill: "Radiance", impact: pair[2], pair, others: [] };
      })(),
    },
    // A ring that's worse in either hand, each for its own reason.
    ringskip: {
      ...base, loadout: "Early Maps",
      item: { name: "Brood Nail", baseType: "Amethyst Ring", rarity: "RARE", itemLevel: 72, facts: { type: "Ring", itemLevel: 72, requires: { level: 40 } } },
      results: ["Ring 1", "Ring 2"].map((slot) => ({ ...ring, slot, matched: 0, total: 5, base: "different", target: { source: "guide", baseTypes: ["Ruby Ring"] }, affixes: { maxPrefixes: 3, maxSuffixes: 3, openPrefixes: 1, openSuffixes: 1 }, rows: [
        { status: "missing", affix: "prefix", requirement: req("Maximum Mana", 103) },
        { status: "missing", affix: "prefix", requirement: req("Added Lightning damage to Attacks", 1) },
        { status: "missing", affix: "prefix", requirement: req("Accuracy Rating", 13) },
        { status: "missing", affix: "suffix", requirement: req("Strength", 29) },
        { status: "partial", affix: "suffix", requirement: req("Total Elemental Resistance", 92, "%"), value: 22, tier: 5 },
      ] })),
      verdict: { action: "skip", title: "Skip", reason: "Left: not enough Strength · Right: costs 29% Full DPS", tone: "bad" },
      pob: (() => {
        const side = (slot, replacing, rows, resistances, warnings) => ({ slot, replacing, rows, unchanged: [], resistances, warnings, summary: "", metrics: { dpsLabel: "Full DPS", dpsPct: 0, ehpPct: 0, lifeDelta: 0 } });
        const l = side("Ring 1", "Corpse Band, Ruby Ring", [{ key: "FullDPS", label: "Full DPS", before: "2,177", after: "2,303", delta: "+5.8%", dir: 1 }, { key: "Life", label: "Life", before: "1,682", after: "1,677", delta: "−5", dir: -1 }, { key: "TotalEHP", label: "EHP", before: "8,627", after: "7,592", delta: "−12%", dir: -1 }, { key: "Mana", label: "Mana", before: "798", after: "695", delta: "−103", dir: -1 }], [{ name: "Fire", before: 62, after: 58, dir: -1 }, { name: "Cold", before: 68, after: 34, dir: -1 }, { name: "Chaos", before: 45, after: 57, dir: 1 }], [{ text: "Not enough Strength: 43 of 46 (for War Banner).", bad: true }]);
        const r = side("Ring 2", "Blight Grasp, Amethyst Ring", [{ key: "FullDPS", label: "Full DPS", before: "2,177", after: "1,546", delta: "−29%", dir: -1 }, { key: "Life", label: "Life", before: "1,682", after: "1,729", delta: "+47", dir: 1 }, { key: "TotalEHP", label: "EHP", before: "8,627", after: "8,187", delta: "−5.1%", dir: -1 }, { key: "Evasion", label: "Evasion", before: "5,047", after: "4,643", delta: "−404", dir: -1 }], [{ name: "Fire", before: 62, after: 53, dir: -1 }], []);
        return { state: "ready", comparing: "guide", dps: { mode: "full" }, impact: r, pair: [l, r], others: [] };
      })(),
    },
    skip: {
      ...base,
      item: { name: "Grim Shell", baseType: "Sacrificial Garb", rarity: "RARE", itemLevel: 79, sockets: "G-G-G-R", flags: ["Corrupted"], facts: { type: "Body Armour", itemLevel: 79, corrupted: true, requires: { level: 68, dex: 107, int: 107 }, defences: [{ kind: "evasion", label: "Evasion", value: [641, 641], base: [320, 320] }, { kind: "energyShield", label: "Energy Shield", value: [214, 214], base: [98, 98] }] } },
      results: [{ ...ring, slot: "Body Armour", matched: 1, total: 3, verdict: { level: "weak", label: "Weak" }, rows: ring.rows.slice(0, 3).map((r, i) => (i ? { ...r, status: "missing", value: undefined } : r)), extras: [], affixes: undefined }],
      verdict: { action: "skip", title: "Skip", reason: "Only 1 of 3 guide stats · fire res drops to 61%", tone: "bad" },
      pob: { state: "ready", comparing: "character", mainSkill: "Ice Shot", dps: { mode: "skill", skill: "Ice Shot", found: true }, impact: impactBad },
    },
    // The skill picked to compare has no damage of its own, so there is no DPS to compare.
    nodps: {
      ...base,
      item: { name: "Empyrean Branch", baseType: "Cavalry Bow", rarity: "RARE", itemLevel: 74 },
      results: [{ ...ring, slot: "Weapon 1", matched: 1, total: 4, verdict: { level: "weak", label: "Weak" }, rows: ring.rows.map((r, i) => (i ? { ...r, status: "missing", value: undefined } : r)), extras: [], affixes: undefined }],
      verdict: { action: "skip", title: "Skip", reason: "Only 1 of 4 guide stats", tone: "bad" },
      pob: {
        state: "ready", comparing: "character", mainSkill: "Projected Mirage", dps: { mode: "skill", skill: "Projected Mirage", found: true }, others: [],
        impact: { slot: "Weapon 1", replacing: "Rune Fletch, Artillery Bow", rows: [], unchanged: ["DPS", "Life", "EHP"], resistances: [], noDps: true, summary: "DPS 0%", metrics: { dpsLabel: "DPS", dpsPct: 0, ehpPct: 0, lifeDelta: 0 }, warnings: [{ text: "All requirements still met.", bad: false }, { text: "This skill has no damage of its own, so DPS can't be compared. Pick another under DPS to compare in Settings.", bad: false, info: true }] },
      },
    },
    // A weapon with several problems at once, and no character: the item's own needs are shown.
    weapon: {
      ...base,
      item: {
        name: "Brimstone Hunger", baseType: "Phantom Kris", rarity: "RARE", itemLevel: 50,
        facts: {
          type: "Dagger", itemLevel: 50, requires: { level: 49, dex: 57, int: 40 }, sockets: { count: 1, runes: [] },
          weapon: { damage: [{ type: "physical", min: [30, 30], max: [92, 92] }, { type: "cold", min: [2, 2], max: [3, 3] }], dps: [121.3, 121.3], physicalDps: [116.5, 116.5], attacksPerSecond: [1.91, 1.91], crit: [15, 15], range: 1.4, base: { min: 14, max: 43, attacksPerSecond: 1.75, crit: 15 } },
        },
      },
      results: [
        {
          ...ring, slot: "Weapon 2", matched: 2, total: 6, target: { source: "guide", baseTypes: ["Phantom Kris"] },
          rows: [
            { status: "match", affix: "prefix", requirement: req("Increased Physical Damage", 73, "%"), value: 95, tier: 4 },
            { status: "partial", affix: "suffix", requirement: req("Increased Attack Speed", 14, "%"), value: 9, tier: 6 },
            { status: "match", affix: "prefix", requirement: req("Accuracy Rating", 40), value: 34, tier: 5, near: { tiers: 1, guideTier: 4 } },
            { status: "missing", affix: "suffix", requirement: req("Intelligence", 24) },
            { status: "missing", affix: "suffix", requirement: req("Gain # Life per enemy killed", 26) },
            { status: "missing", affix: "prefix", requirement: req("Added Cold Damage", 8.5, "", "nice") },
          ],
        },
      ],
      verdict: { action: "maybe", title: "Maybe", reason: "2 of 6 guide stats", tone: "warn" },
    },
    // A dagger for a guide with two: Winter's Bite in the main hand, a rare in the off hand.
    ...(() => {
      const item = { name: "Dusk Impaler", baseType: "Cinquedea", rarity: "RARE", itemLevel: 70, facts: { type: "Dagger", itemLevel: 70, requires: { level: 61, dex: 69, int: 49 } } };
      const affixes = { maxPrefixes: 3, maxSuffixes: 3, openPrefixes: 1, openSuffixes: 1 };
      const off = { ...ring, slot: "Weapon 2", matched: 0, total: 1, base: "different", verdict: { level: "weak", label: "Weak" }, target: { source: "guide", baseTypes: ["Phantom Kris"], guideItem: { name: "Phantom Kris", baseType: "Phantom Kris", rarity: "RARE" } }, rows: [{ status: "missing", affix: "suffix", requirement: req("Increased Attack Speed", 14, "%") }], affixes };
      const main = { ...ring, slot: "Weapon 1", matched: 0, total: 0, base: "any", uniqueMatch: false, verdict: { level: "other-item", label: "Not the guide's item" }, target: { source: "guide", unique: "Winter's Bite", guideItem: { name: "Winter's Bite", baseType: "Glass Shank", rarity: "UNIQUE" } }, rows: [], affixes };
      const side = (slot, replacing, dps, dir, extra = {}) => ({ slot, replacing, rows: [{ key: "CombinedDPS", label: "DPS", before: "2,534", after: dps[0], delta: dps[1], dir }], unchanged: [], resistances: [], warnings: [], summary: `DPS ${dps[1]}`, metrics: { dpsLabel: "DPS", dpsPct: 0, ehpPct: 0, lifeDelta: 0 }, ...extra });
      const l = side("Weapon 1", "Winter's Bite, Glass Shank", ["1,723", "−32%"], -1);
      const r = side("Weapon 2", "Loath Barb, Phantom Kris", ["2,701", "+6.6%"], 1);
      const pob = { state: "ready", comparing: "character", mainSkill: "Whirling Assault", dps: { mode: "skill", skill: "Whirling Assault", found: true } };
      const bow = side("Weapon 1", "Splinterheart, Recurve Bow", ["0", "−100%"], -1, { warnings: [{ text: "Your DPS drops to 0: your main skill can't be used with this item (it may need a different weapon type).", bad: true }, { text: "Compared in your main hand only: it can't go in the off hand next to Splinterheart, Recurve Bow.", bad: false, info: true }] });
      return {
        daggers: { ...base, item, results: [off, main], verdict: { action: "keep", title: "Keep", reason: "Weak guide match, but better for you · +6.6% DPS", tone: "ok" }, pob: { ...pob, impact: r, pair: [l, r], others: [] } },
        daggerbow: { ...base, item, results: [off, main], verdict: { action: "skip", title: "Skip", reason: "None of the guide's stats · your skill can't use it", tone: "bad" }, pob: { ...pob, mainSkill: "Poisonburst Arrow", impact: bow, others: [] } },
        // Two rares wanting different stats, against the guide build itself.
        krises: (() => {
          const want = (key, name, min, unit, status, affix, value, extra = {}) => ({ status, affix, requirement: { ...req(name, min, unit), key }, ...(value !== undefined ? { value } : {}), ...extra });
          const m = { ...off, slot: "Weapon 1", matched: 3, total: 7, target: { source: "guide", baseTypes: ["Mail Breaker"] }, rows: [want("phys", "Added Physical Damage", 16, "", "missing", "prefix"), want("light", "Added Lightning Damage", 1, "", "missing", "prefix"), want("inc", "Increased Physical Damage", 20, "%", "match", "prefix", 36, { tier: 5 }), want("acc", "Accuracy Rating", 46, "", "match", "prefix", 228, { tier: 5 }), want("leech", "Leeches of Physical Damage as Life", 9.5, "%", "match", "suffix", 8.7, { tier: 2, near: { min: 8, tiers: 2 } }), want("crit", "Increased Critical Hit Chance", 28, "%", "missing", "suffix"), want("stun", "Causes increased Stun Buildup", 48, "%", "missing", "suffix")] };
          const o = { ...off, matched: 1, total: 6, base: "match", rows: [want("cold", "Added Cold Damage", 2.5, "", "missing", "prefix"), want("inc", "Increased Physical Damage", 73, "%", "partial", "prefix", 36, { tier: 5 }), want("acc", "Accuracy Rating", 34, "", "match", "prefix", 228, { tier: 5 }), want("int", "Intelligence", 24, "", "missing", "suffix"), want("kill", "Gain Life per enemy killed", 26, "", "missing", "suffix"), want("as", "Increased Attack Speed", 9, "%", "missing", "suffix")] };
          return { ...base, item: { ...item, name: "Demon Barb", baseType: "Phantom Kris" }, results: [m, o], verdict: { action: "skip", title: "Skip", reason: "Only 3 of 7 guide stats", tone: "bad" }, pob: { ...pob, comparing: "guide", impact: l, pair: [{ ...l, replacing: "Mail Breaker" }, { ...r, replacing: "Phantom Kris" }], others: [] } };
        })(),
        // The guide holds two alike, and no character: said once for both hands.
        twins: { ...base, item, results: [{ ...off, slot: "Weapon 1" }, off], verdict: { action: "skip", title: "Skip", reason: "None of the guide's stats", tone: "bad" } },
      };
    })(),
    unique: {
      ...base,
      item: { name: "The Covenant", baseType: "Altar Robe", rarity: "UNIQUE", itemLevel: 82, facts: { type: "Body Armour", itemLevel: 82, quality: 12, requires: { level: 68, int: 194 }, defences: [{ kind: "energyShield", label: "Energy Shield", value: [412, 412], base: [122, 122] }] } },
      results: [{ slot: "Body Armour", matched: 3, total: 3, uniqueMatch: true, base: "same", itemLevelOk: true, item: {}, verdict: { level: "unique", label: "Same unique" }, target: { source: "guide", unique: "The Covenant", guideItem: { name: "The Covenant", baseType: "Altar Robe", rarity: "UNIQUE" } }, rows: [{ status: "match", requirement: req("Spell Damage", 40, "%"), value: 52, rollQuality: 0.85 }, { status: "match", requirement: req("Energy Shield", 220), value: 241, rollQuality: 0.62 }], extras: [] }],
      verdict: { action: "keep", title: "Keep", reason: "Guide unique · rolls 74%", tone: "ok" },
      pob: { state: "ready", comparing: "character", mainSkill: "Ice Shot", impact: { ...impactGood, slot: "Body Armour", replacing: "Leather Coat", rows: impactGood.rows.slice(0, 2), resistances: [] } },
    },
    loading: {
      ...base,
      item: { name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 84, facts: { type: "Ring", itemLevel: 84, requires: { level: 60 } } },
      results: [ring],
      verdict: { action: "pending", title: "Checking", reason: "2 of 4 guide stats", tone: "dim" },
      pob: { state: "loading", message: "Calculating with Path of Building…" },
    },
    nopob: {
      ...base,
      item: { name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 84, facts: { type: "Ring", itemLevel: 84, requires: { level: 60 } } },
      results: [ring],
      verdict: { action: "keep", title: "Keep", reason: "2 of 4 guide stats", tone: "ok" },
    },
    // A tree jewel: the guide has 7 jewels and the character 7 allocated sockets, so it fits many slots.
    jewels: (() => {
      // [slot, jewel in it now, DPS change, other changes, problem]
      const sockets = [
        ["Jewel 61834", "Bramble Creed, Ruby", "+1.4%", [["EHP", "−0.6%", -1]]],
        ["Jewel 32763", "Blight Joy, Sapphire", "−2.6%", [["Mana", "−24", -1]]],
        ["Jewel 26725", "Grim Eye, Emerald", "+0.4%", [["Life", "−40", -1], ["EHP", "−1.1%", -1], ["Cold res", "−7%", -1]], "Cold resistance drops below the cap: 75% → 68%."],
        ["Jewel 7960", "Dread Spark, Ruby", "−0.8%", []],
        ["Jewel 50864", "Rune Bite, Sapphire", "−1.9%", [["Life", "+12", 1]]],
        ["Jewel 21984", "Vortex Gaze, Emerald", "−4.2%", []],
        ["Jewel 55190", undefined, "+3.9%", [["Life", "+18", 1], ["EHP", "+0.3%", 1], ["Fire res", "+2%", 1]]],
      ].map(([slot, replacing, delta, changes, problem]) => ({ slot, replacing, delta, dir: delta.startsWith("+") ? 1 : -1, changes: changes.map(([label, d, dir]) => ({ label, delta: d, dir })), ...(problem ? { problem } : {}) }));
      // As rankSockets (impact.ts) sends them: no new problem first, then the most DPS.
      const choices = [...sockets].sort((a, b) => Number(!!a.problem) - Number(!!b.problem) || parseFloat(b.delta.replace("−", "-")) - parseFloat(a.delta.replace("−", "-")));
      return {
        ...base,
        loadout: "Mapping",
        item: { name: "Flaming Ruby of Rallying", baseType: "Ruby", rarity: "MAGIC", itemLevel: 66, facts: { type: "Jewel", itemLevel: 66 } },
        results: [["Jewel 2491", 2], ["Jewel 3367", 2], ["Jewel 11184", 4], ["Jewel 13511", 2], ["Jewel 15438", 2], ["Jewel 17788", 2], ["Jewel 19598", 4]].map(([s, t]) => guideJewel(s, t)),
        verdict: { action: "maybe", title: "Maybe", reason: "None of the guide's stats · +3.9% Full DPS in an empty socket", tone: "warn" },
        pob: {
          state: "ready", comparing: "character", mainSkill: "Tempest Flurry", dps: { mode: "full" }, character: "Monkuozas",
          impact: jewelImpact("Jewel 55190", undefined, "+3.9%", "412.3k", "428.4k", 3.9, "Full DPS"),
          sockets: { label: "Full DPS", choices },
          others: [],
        },
      };
    })(),
    // The player's own case: one tree socket, holding Behemoth Dream.
    jewel: {
      ...base,
      loadout: "Mapping",
      item: { name: "Flaming Ruby of Rallying", baseType: "Ruby", rarity: "MAGIC", itemLevel: 66, facts: { type: "Jewel", itemLevel: 66 } },
      results: [["Jewel 2491", 2], ["Jewel 3367", 2], ["Jewel 11184", 4], ["Jewel 13511", 2], ["Jewel 15438", 2], ["Jewel 17788", 2], ["Jewel 19598", 4]].map(([s, t]) => guideJewel(s, t)),
      verdict: { action: "skip", title: "Skip", reason: "None of the guide's stats", tone: "bad" },
      pob: {
        state: "ready", comparing: "character", mainSkill: "Poisonburst Arrow", character: "ChayulaGoth",
        impact: jewelImpact("Jewel 15438", "Behemoth Dream, Emerald", "−2.7%", "2,491", "2,423", -2.7, "DPS"),
        sockets: { label: "DPS", choices: [{ slot: "Jewel 15438", replacing: "Behemoth Dream, Emerald", delta: "−2.7%", dir: -1, changes: [] }] },
        others: [],
      },
    },
    message: { kind: "message", title: "No item copied", message: "Hover an item in game, then press Ctrl+B.", hotkey: "Ctrl+B" },
    // The same after the price check's key.
    messageprice: { kind: "message", which: "price", title: "No item copied", message: "Hover an item in game, then press Ctrl+G.", hotkey: "Ctrl+G" },
  };
  // A dim, busy "game" backdrop so contrast is judged the way it's seen.
  const html = document.documentElement;
  html.style.background = "radial-gradient(ellipse at 30% 20%, #4a4436, #1d1a14 60%), #1d1a14";
  window.addEventListener("DOMContentLoaded", () => {
    const r = document.getElementById("root");
    r.style.width = "480px";
    r.style.margin = "24px";
    r.style.height = "auto";
    document.body.style.overflow = "auto";
  });
  if (q.has("bright")) html.style.background = "radial-gradient(ellipse at 40% 30%, #fff6dc, #d8c08a 55%, #b9c9cf)";
  // Before overlay.js runs, which asks for the bridge at once.
  if (which.startsWith("price")) return void document.write('<script src="/preview/mock-price.js"></script>');
  window.poeOverlay = {
    // window.__show(payload) shows any payload again; window.__cases are the ones above (tour-videos/).
    onShow: (cb) => ((window.__show = cb), (window.__cases = cases), setTimeout(() => cb(cases[which] ?? cases.keep), 0)),
    onUpdate: () => {},
    onLayout: () => {},
    resize: (h) => (document.body.dataset.h = String(h)),
  };
})();
