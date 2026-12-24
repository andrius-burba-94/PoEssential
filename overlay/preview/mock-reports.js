// Mock Guide gap and Patch impact for the design preview (scripts/serve-renderer.mjs): the same
// calls as preload-gap.cjs / preload-patch.cjs, with a report shaped like a real one (a PoE2
// Poisonburst Arrow character against its Maxroll guide). Used by settings.html's report dialog
// and by gap.html / patch.html.
//   ?patch=none (the update changed nothing)  ?gap=running (stuck on the progress screen)
(() => {
  const q = new URLSearchParams(location.search);
  const D = (dpsPct, ehpPct = 0, life = 0) => ({ dpsPct, lifePct: life ? life / 2.65 : 0, life, ehpPct });
  const stats = (dps, life, ehp, extra = {}) => ({ FullDPS: dps, Life: life, TotalEHP: ehp, ...extra });
  /** A gem a line names, and the reports' cards for them (real ones: gem-cards.json; ?gemwait, ?gemfail as in mock-settings.js). */
  const gem = (name, support = true, level = 1) => ({ name, support, level, enabled: true, key: name, ...(name === "Poisonburst Arrow" ? { art: "Gems/New/RangerPoisonArrowSkillGem" } : {}) });
  const gemCards = async () => {
    if (q.has("gemwait")) return new Promise(() => {});
    if (q.has("gemfail")) return { cards: {}, error: "Path of Building isn't set up yet." };
    return { cards: (await (await fetch("/preview/gem-cards.json")).json()).poe2 };
  };
  const guideItem = (name, base, rarity) => ({ name, base, rarity, raw: `Rarity: ${rarity}\n${name}\n${base}` });
  const lines = [
    {
      id: "gear:Weapon 2", kind: "gear", title: "Weapon 2", subtitle: "Loath Barb, Toxic Quiver", slot: "Weapon 2", art: "Quivers/Basetypes/QuiverToxic",
      delta: D(109.4), before: stats(57, 265, 254), after: stats(120, 265, 254),
      parts: [
        { id: "a", label: "Adds 1 to 38 Lightning damage to Attacks", delta: D(50.2) },
        { id: "b", label: "Adds 13 to 20 Fire damage to Attacks", delta: D(42.1) },
        { id: "c", label: "Adds 11 to 21 Cold damage to Attacks", delta: D(41) },
        { id: "d", label: "Gain 16 Mana per enemy killed", delta: D(0) },
      ],
      notes: [], guideItem: guideItem("Loath Barb", "Toxic Quiver", "RARE"), trade: true, editSlot: "Weapon 2", huntable: true,
    },
    {
      id: "skill:Poisonburst Arrow", kind: "skill", title: "Poisonburst Arrow setup", subtitle: "Poisonburst Arrow, Bursting Plague, Escalating Poison", art: "Gems/New/RangerPoisonArrowSkillGem",
      delta: D(71.1), before: stats(57, 265, 254), after: stats(97.5, 265, 254),
      parts: [{ id: "p1", label: "Add Bursting Plague (level 1)", delta: D(38.4) }, { id: "p2", label: "Add Escalating Poison (level 1)", delta: D(27.9) }], notes: ["The guide doesn't use: Fork."],
      gems: [gem("Poisonburst Arrow", false, 14), gem("Bursting Plague"), gem("Escalating Poison"), gem("Fork")],
    },
    { id: "passives:36931", kind: "passives", title: "Concussive Attack + 3 on the way", nodeId: 36931, delta: D(30.2), before: stats(57, 265, 254), after: stats(74.2, 265, 254), parts: [], notes: ["Needs 4 points."] },
    { id: "passives:26107", kind: "passives", title: "Kite Runner + 6 on the way", nodeId: 26107, delta: D(28.4, 3.1), before: stats(57, 265, 254), after: stats(73.2, 265, 262), parts: [], notes: ["Needs 7 points.", "On the way: Agile Succession."] },
    {
      id: "gear:Weapon 1", kind: "gear", title: "Weapon 1", subtitle: "Splinterheart, Recurve Bow", slot: "Weapon 1", art: "Weapons/TwoHandWeapons/Bows/Uniques/Splinterheart",
      delta: D(27.9), before: stats(57, 265, 254), after: stats(72.9, 265, 254), parts: [], notes: [], guideItem: guideItem("Splinterheart", "Recurve Bow", "UNIQUE"), trade: true, editSlot: "Weapon 1", huntable: true,
    },
    {
      id: "gear:Ring 1", kind: "gear", title: "Ring 1", subtitle: "Foe Nail, Sapphire Ring", slot: "Ring 1", art: "Rings/Basetypes/SapphireRing",
      delta: D(13.6, 1.6, 12), before: stats(57, 265, 254), after: stats(64.8, 277, 258),
      parts: [{ id: "r1", label: "Adds 4 to 5 Physical Damage to Attacks", delta: D(9.2) }, { id: "r2", label: "+16 to Dexterity", delta: D(3.1) }, { id: "r3", label: "+27% to Cold Resistance", delta: D(0, 1.6) }],
      notes: [], guideItem: guideItem("Foe Nail", "Sapphire Ring", "RARE"), trade: true, editSlot: "Ring 1", huntable: true,
      craft: undefined,
    },
    {
      id: "gear:Ring 2", kind: "gear", title: "Ring 2", subtitle: "Blackheart, Iron Ring", slot: "Ring 2", art: "Rings/Uniques/Blackheart",
      delta: D(8.2, 4.4, 20), before: stats(57, 265, 254), after: stats(61.7, 285, 265), parts: [], notes: [], guideItem: guideItem("Blackheart", "Iron Ring", "UNIQUE"), trade: true, editSlot: "Ring 2", huntable: true,
    },
  ];
  // ?stress: tall pictures and very long names, to check nothing runs over its frame.
  if (q.has("stress")) {
    lines.push(
      { id: "gear:Body Armour", kind: "gear", title: "Body Armour", subtitle: "The Covenant of the Unbreakable Will Who Walks Alone, Grand Altar Robe of Endless Devotion", slot: "Body Armour", art: "Armours/BodyArmours/Uniques/TheCovenant", delta: D(6.2, 22.5, 140), before: stats(57, 265, 254), after: stats(60, 405, 311), parts: [{ id: "x", label: "Gain 12% of Damage as Extra Chaos Damage per Endurance Charge while you have at least 3 Frenzy Charges and are on Full Life", delta: D(6.2) }], notes: [], guideItem: guideItem("The Covenant of the Unbreakable Will Who Walks Alone", "Grand Altar Robe of Endless Devotion", "UNIQUE"), trade: true, editSlot: "Body Armour", huntable: true },
      { id: "gear:Weapon 1 Swap", kind: "gear", title: "Weapon 1 Swap", subtitle: "Amor Mandragora, Talisman", slot: "Weapon 1 Swap", art: "Offhand/Talismans/Uniques/AmorMandragora", delta: D(4.1), before: stats(57, 265, 254), after: stats(59.3, 265, 254), parts: [], notes: [], guideItem: guideItem("Amor Mandragora", "Talisman", "UNIQUE") },
      { id: "passives:1", kind: "passives", title: "Unwavering Determination of the Ancient Vaal Guardians + 12 on the way", nodeId: 1, delta: D(3.3, 1.2), before: stats(57, 265, 254), after: stats(58.9, 265, 257), parts: [], notes: [] },
      { id: "gear:Weapon 2 Swap", kind: "gear", title: "Weapon 2 Swap", subtitle: "Hysseg's Claw, Talisman", slot: "Weapon 2 Swap", art: "Offhand/Talismans/Uniques/HandOfTheClan", delta: D(1.8), before: stats(57, 265, 254), after: stats(58, 265, 254), parts: [], notes: [], guideItem: guideItem("Hysseg's Claw", "Talisman", "UNIQUE") },
    );
  }
  const defence = [
    { ...lines[6], delta: D(8.2, 4.4, 20) },
    { id: "gear:Helmet", kind: "gear", title: "Helmet", subtitle: "Morbid Salvation, Feathered Tiara", slot: "Helmet", art: "Armours/Helmets/Basetypes/HelmetInt05", delta: D(0, 38.5, 64), before: stats(57, 265, 254), after: stats(57, 329, 352), parts: [{ id: "h1", label: "+64 to maximum Life", delta: D(0, 21, 64) }, { id: "h2", label: "+31% to Fire Resistance", delta: D(0, 9.4) }], notes: [], guideItem: guideItem("Morbid Salvation", "Feathered Tiara", "RARE"), trade: true, editSlot: "Helmet", huntable: true },
    lines[3],
    { ...lines[5], delta: D(13.6, 1.6, 12) },
  ];
  const gapReport = {
    ok: true, dpsKey: "FullDPS", dpsLabel: "Full DPS",
    character: { label: "ChayulaGoth · Monk · Lv 17", level: 17, className: "Monk", mainSkill: "Poisonburst Arrow" },
    guide: { label: "Acolyte of Chayula (Monk) · Campaign", level: 30, ascendancy: "Acolyte of Chayula", mainSkill: "Poisonburst Arrow" },
    totals: { yours: stats(57, 265, 254), guide: stats(143, 1425, 1688), guideOwn: stats(161, 1425, 1688) },
    total: D(150.9, 564, 1160),
    settings: [
      { key: "a", label: "Interlude 2: Khari Crossing", guide: "On", yours: "Off", dpsPct: 0, ehpPct: 4.4 },
      { key: "b", label: "Act 1: Clearfell", guide: "On", yours: "Off", dpsPct: 0, ehpPct: 2.3 },
      { key: "c", label: "Enemy is poisoned", guide: "Yes", yours: "No", dpsPct: 6.8, ehpPct: 0 },
      { key: "d", label: "Act 3: Jiquani's Machinarium", guide: "On", yours: "Off", dpsPct: 0, ehpPct: 2.3 },
    ],
    smallSettings: 4,
    damage: lines, defence,
    other: { dpsPct: 12.4, ehpPct: 3.1 },
    extraPassives: 3,
    notes: ["The guide is Acolyte of Chayula and you're not ascended yet: its ascendancy passives are left out."],
    errors: [],
    pair: "p", createdAt: new Date(Date.now() - 3 * 60_000).toISOString(), characterUpdatedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
    closed: [{ id: "gear:Boots", title: "Boots", dpsPct: 0, ehpPct: 6.2, closedAt: new Date().toISOString() }],
    skipped: [], hunted: ["gear:Weapon 2"],
  };

  // ?gapnote: the two builds have different main skills.
  if (q.has("gapnote")) Object.assign(gapReport, { notes: ["Your main skill is Ice Shot, the guide's is Poisonburst Arrow: damage gaps compare different skills."], noteGems: [gem("Poisonburst Arrow", false, 14), gem("Ice Shot", false, 20)] });

  window.makeFakeGapApi = () => {
    let report = structuredClone(gapReport);
    const noLeague = q.has("noleague");
    let league = noLeague ? { league: null, leagues: [], current: null } : { league: "Dawn of the Hunt", leagues: ["Dawn of the Hunt", "Hardcore Dawn of the Hunt", "Standard", "Hardcore"], current: "Dawn of the Hunt" };
    let tradeStatus = "securable";
    const listeners = [];
    const done = () => ({ state: "done", report: structuredClone(report) });
    return {
      gemCards,
      status: async () => ({ ...(q.get("gap") === "running" ? { state: "running", step: "Trying the guide's quiver on your character…", progress: 0.4 } : done()), ready: { ok: true } }),
      run: async () => (q.get("gap") === "running" ? { state: "running", step: "Trying the guide's quiver on your character…", progress: 0.4 } : (await new Promise((r) => setTimeout(r, 300)), done())),
      editSlot: async () => true,
      // Trade search's pickers (?noleague: the league list couldn't be loaded, type a name).
      league: async (name) => (name ? (league = { ...league, league: name }) : league),
      tradeStatus: async (v) => (v ? (tradeStatus = v) : tradeStatus),
      trade: async (id) => {
        if (!league.league) return { ok: false, needLeague: true };
        console.log("[preview] gap trade search", { id, league: league.league, status: tradeStatus });
        return { ok: true, league: league.league };
      },
      hunt: async (id, on) => ((report.hunted = on ? [...report.hunted.filter((h) => h !== id), id] : report.hunted.filter((h) => h !== id)), done()),
      skip: async (id, skipped) => ((report.skipped = skipped ? [...report.skipped, id] : report.skipped.filter((s) => s !== id)), done()),
      onChanged: (cb) => listeners.push(cb),
      openWindow: async () => true,
    };
  };

  const none = q.get("patch") === "none";
  const P = (dpsPct, ehpPct = 0, life = 0) => ({ dpsPct, lifePct: life / 3.11, life, ehpPct });
  const patchReport = {
    ok: true, game: "poe2", oldVersion: "0.25.0", newVersion: "0.26.0", source: "character", label: "ChayulaGoth · Monk · Lv 17",
    dpsKey: "FullDPS", dpsLabel: "Full DPS",
    totals: { before: stats(67.8, 311, 291), after: none ? stats(67.8, 311, 291) : stats(74.1, 311, 286) },
    total: none ? P(0) : P(9.3, -1.7),
    lines: none ? [] : [
      ...(q.has("stress") ? [{ id: "w", kind: "unique", name: "The Covenant of the Unbreakable Will Who Walks Alone", art: "Armours/BodyArmours/Uniques/TheCovenant", changes: [{ old: "(10-15)% increased maximum Life", new: "(12-18)% increased maximum Life" }], points: [{ was: "(10-15)% increased maximum Life", now: "(12-18)% increased maximum Life" }], delta: P(12.4, 30.2, 90), before: stats(66, 221, 220), after: stats(74.1, 311, 286) }, { id: "t", kind: "unique", name: "Amor Mandragora", art: "Offhand/Talismans/Uniques/AmorMandragora", changes: [], points: [], delta: P(3), before: stats(72, 311, 286), after: stats(74.1, 311, 286) }] : []),
      { id: "s", kind: "skill", name: "Poisonburst Arrow", gem: gem("Poisonburst Arrow", false, 14), art: "Gems/New/RangerPoisonArrowSkillGem", changes: [{ old: "[20] = { baseMultiplier = 0.9, levelRequirement = 70, }", new: "[20] = { baseMultiplier = 1.0, levelRequirement = 70, }" }], points: [{ note: "Numbers per gem level changed (levels 1–40): base multiplier" }, { note: "Skill types: added hit" }], delta: P(7.6), before: stats(68.9, 311, 286), after: stats(74.1, 311, 286) },
      { id: "u", kind: "unique", name: "Splinterheart", art: "Weapons/TwoHandWeapons/Bows/Uniques/Splinterheart", changes: [{ old: "(20-30)% increased Projectile Speed", new: "(25-35)% increased Projectile Speed" }], points: [{ was: "(20-30)% increased Projectile Speed", now: "(25-35)% increased Projectile Speed" }], delta: P(1.9), before: stats(72.7, 311, 286), after: stats(74.1, 311, 286) },
      { id: "p", kind: "passive", name: "Flow Like Water", changes: [{ old: "8% increased Evasion Rating", new: "5% increased Evasion Rating" }], points: [{ was: "8% increased Evasion Rating", now: "5% increased Evasion Rating" }], delta: P(0, -1.7), before: stats(74.1, 311, 291), after: stats(74.1, 311, 286) },
    ],
    noEffect: [
      { kind: "skill", name: "Escalating Poison", gem: gem("Escalating Poison"), points: [{ note: "Numbers per gem level changed (levels 1–40): its stat values" }, { note: "Skill types: removed trappable, mineable" }], changes: [{ old: "[1] = { 10, 15, statInterpolation = { 1, 1, }, actorLevel = 1, }", new: "[1] = { 21, 15, statInterpolation = { 1, 1, }, actorLevel = 1, }" }] },
      { kind: "base", name: "Toxic Quiver", points: [{ note: "Tags: added karui basetype" }], changes: [{ old: "tags = { quiver = true, default = true, }", new: "tags = { quiver = true, default = true, karui_basetype = true, }" }] },
      { kind: "skill", name: "Bursting Plague", gem: gem("Bursting Plague"), points: [{ note: "Its description was reworded" }], changes: [] },
      { kind: "base", name: "Recurve Bow", points: [{ note: "Weapon: physical min 28 → 29, physical max 65 → 67" }, { note: "Its requirements: level 52 → 54, dex 72 → 75" }], changes: [] },
      { kind: "passive", name: "Blinding Strike", points: [{ was: "20% chance to Blind Enemies on Hit", now: "25% chance to Blind Enemies on Hit" }], changes: [{ old: "20% chance to Blind Enemies on Hit", new: "25% chance to Blind Enemies on Hit" }] },
      { kind: "passive", name: "Lasting Toxins", points: [{ was: "Poison you inflict has 10% increased Duration" }, { now: "Poisons you inflict have 15% increased Duration" }], changes: [] },
      { kind: "misc", name: "The game's numbers (life per level, monster stats, constants)", points: [{ note: "Base numbers the game uses everywhere: life and mana per level, monster damage and defences, and other constants" }], changes: [] },
    ],
    other: { dpsPct: none ? 0 : -0.2, lifePct: 0, ehpPct: 0 },
    codeFiles: ["BuildDisplayStats", "CalcActiveSkill", "CalcBreakdownControl", "CalcDefence", "CalcOffence", "CalcPerform", "CalcSections", "CalcSetup", "CalcTriggers", "CalcsTab", "Common", "CompareTab", "ItemsTab", "ModParser"],
    errors: [], createdAt: new Date().toISOString(), notesUrl: "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/tag/v0.26.0",
  };
  window.makeFakePatchApi = () => ({
    gemCards,
    status: async () => ({ state: "done", report: structuredClone(patchReport), ready: { ok: true, sources: { character: true, guide: true } } }),
    run: async () => (await new Promise((r) => setTimeout(r, 300)), { state: "done", report: structuredClone(patchReport) }),
    openNotes: async () => true,
    onChanged: () => {},
    openWindow: async () => true,
    opened: async () => true,
  });
  if (!window.poeGap) window.poeGap = window.makeFakeGapApi();
  if (!window.poePatch) window.poePatch = window.makeFakePatchApi();
})();
