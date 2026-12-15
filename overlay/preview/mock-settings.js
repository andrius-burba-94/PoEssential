// Mock window.poeSettings for the design preview (scripts/serve-renderer.mjs).
// ?game=poe1|poe2  ?empty=1 (nothing set up)  ?custom=1 (own list)  ?nochar=1  ?pob=error
(() => {
  const q = new URLSearchParams(location.search);
  const poe2 = q.get("game") !== "poe1";
  const empty = q.has("empty");
  const target = (must, nice, extra = {}) => ({ must, nice, niceAtLeast: nice.length ? 1 : 0, edited: false, ...extra });
  const slots = poe2
    ? [
        { slot: "Weapon 1", item: "Dualstring Bow", rarity: "RARE", target: target(["Physical Damage 120%+", "Added Cold Damage 20–40", "Attack Speed 10%+"], ["Projectile Skills +3"], { bases: ["Dualstring Bow"] }) },
        { slot: "Weapon 2", item: "Fletching Quiver", rarity: "MAGIC", target: target(["Projectile Speed 20%+"], []) },
        { slot: "Weapon 1 Swap", item: "Crone Knife", rarity: "RARE", target: target(["Critical Strike Chance 20%+"], ["Attack Speed 8%+"], { bases: ["Crone Knife"] }) },
        { slot: "Weapon 2 Swap", item: "Crone Knife", rarity: "NORMAL" },
        { slot: "Helmet", item: "Feathered Tiara", rarity: "RARE", target: target(["Maximum Life 80+"], ["Cold Resistance 30%+", "Lightning Resistance 30%+"]) },
        { slot: "Body Armour", item: "The Covenant, Altar Robe", rarity: "UNIQUE", target: target([], [], { unique: "The Covenant" }) },
        { slot: "Gloves", item: "Gauze Wraps", rarity: "RARE", target: target(["Maximum Life 60+", "Attack Speed 8%+"], ["Fire Resistance 25%+"]) },
        { slot: "Boots", item: "Leatherbound Boots", rarity: "RARE", target: target(["Movement Speed 30%+", "Maximum Life 70+"], ["Chaos Resistance 15%+"]) },
        { slot: "Amulet", item: "Lapis Amulet", rarity: "RARE", target: target(["+1 to Level of all Projectile Skills"], ["Dexterity 20+"]) },
        { slot: "Ring 1", item: "Sapphire Ring", rarity: "RARE", target: target(["Cold Resistance 30%+"], ["Mana 50+"]) },
        { slot: "Ring 2", item: "Doedre's Damning, Iron Ring", rarity: "UNIQUE", target: target([], [], { unique: "Doedre's Damning" }) },
        { slot: "Belt", item: "Heavy Belt", rarity: "RARE", target: target(["Maximum Life 70+"], ["Armour 100+"]) },
        { slot: "Flask 1", item: "Ultimate Life Flask", rarity: "MAGIC", target: target([], ["Recovery Rate 20%+"]) },
        { slot: "Flask 2", item: "Ultimate Mana Flask", rarity: "MAGIC", target: target([], []) },
        { slot: "Charm 1", item: "Thawing Charm", rarity: "MAGIC", target: target([], []) },
        { slot: "Charm 2", item: "Stone Charm", rarity: "NORMAL", target: target([], []) },
        { slot: "Jewel 61666", item: "Emerald", rarity: "RARE", target: target(["Projectile Damage 10%+"], []) },
        { slot: "Jewel 21984", item: "Sapphire", rarity: "RARE", target: target([], []) },
      ]
    : [
        { slot: "Weapon 1", item: "Spine Bow", rarity: "RARE", target: target(["Physical Damage 170%+", "Attack Speed 14%+", "+2 to Level of Socketed Bow Gems"], ["Critical Strike Chance 25%+"], { bases: ["Spine Bow", "Thicket Bow"] }) },
        { slot: "Weapon 2", item: "Rigwald's Quills, Ornate Quiver", rarity: "UNIQUE", target: target([], [], { unique: "Rigwald's Quills" }) },
        { slot: "Helmet", item: "Lion Pelt", rarity: "RARE", target: target(["Maximum Life 80+"], ["Elemental Resistance 60%+"]) },
        { slot: "Body Armour", item: "Assassin's Garb", rarity: "RARE", target: target(["Maximum Life 100+"], ["Elemental Resistance 60%+"]) },
        { slot: "Gloves", item: "Slink Gloves", rarity: "RARE", target: target(["Maximum Life 60+"], ["Attack Speed 8%+"]) },
        { slot: "Boots", item: "Two-Toned Boots", rarity: "RARE", target: target(["Movement Speed 30%+", "Maximum Life 70+"], []) },
        { slot: "Amulet", item: "Astramentis, Onyx Amulet", rarity: "UNIQUE", target: target([], [], { unique: "Astramentis" }) },
        { slot: "Ring 1", item: "Vermillion Ring", rarity: "RARE", target: target(["Maximum Life 50+"], []) },
        { slot: "Ring 2", item: "Two-Stone Ring", rarity: "RARE", target: target(["Maximum Life 50+"], []) },
        { slot: "Belt", item: "Stygian Vise", rarity: "RARE", target: target(["Maximum Life 80+"], []) },
        { slot: "Flask 1", item: "Divine Life Flask", rarity: "MAGIC", target: target([], []) },
        { slot: "Flask 2", item: "Quicksilver Flask", rarity: "MAGIC", target: target([], []) },
        { slot: "Flask 3", item: "Granite Flask", rarity: "MAGIC", target: target([], []) },
        { slot: "Flask 4", item: "Jade Flask", rarity: "MAGIC", target: target([], []) },
        { slot: "Flask 5", item: "Silver Flask", rarity: "MAGIC", target: target([], []) },
        { slot: "Jewel 61666", item: "Watcher's Eye, Prismatic Jewel", rarity: "UNIQUE", target: target([], [], { unique: "Watcher's Eye" }) },
      ];
  // Item pictures (served by the preview server's /art/ proxy, see serve-renderer.mjs).
  const ART = {
    "Dualstring Bow": "Weapons/TwoHandWeapons/Bows/Basetypes/Bow06", "Feathered Tiara": "Armours/Helmets/Basetypes/HelmetInt05",
    "The Covenant": "Armours/BodyArmours/Uniques/TheCovenant", "Gauze Wraps": "Armours/Gloves/Basetypes/GlovesDexInt01",
    "Lapis Amulet": "Amulets/Basetypes/LapisAmulet", "Sapphire Ring": "Rings/Basetypes/SapphireRing", "Doedre's Damning": "Rings/Uniques/DoedresDamning",
    "Heavy Belt": "Belts/Basetypes/Belt09", "Ultimate Life Flask": "Flasks/Basetypes/FlaskLife09", "Ultimate Mana Flask": "Flasks/Basetypes/FlaskMana09",
    "Thawing Charm": "Charms/Basetypes/ThawingCharm", "Stone Charm": "Charms/Basetypes/StoneCharm", Emerald: "Jewels/EmeraldJewel", Sapphire: "Jewels/SapphireJewel",
    "Spine Bow": "Weapons/TwoHandWeapons/Bows/Bow6", "Rigwald's Quills": "Quivers/RigwaldsQuills", "Lion Pelt": "Armours/Helmets/HelmetDex10",
    "Assassin's Garb": "Armours/BodyArmours/BodyDex2C", "Slink Gloves": "Armours/Gloves/GlovesDex4", "Two-Toned Boots": "Armours/Boots/TwoTonedBoots",
    Astramentis: "Amulets/Amulet36", "Vermillion Ring": "Rings/VermillionRing", "Two-Stone Ring": "Rings/TopazRuby", "Stygian Vise": "Belts/AbyssBelt",
    "Divine Life Flask": "Flasks/lifeflask11", "Quicksilver Flask": "Flasks/sprint", "Granite Flask": "Flasks/granite", "Jade Flask": "Flasks/evasionflask01",
    "Crone Knife": "Weapons/OneHandWeapons/Daggers/Basetypes/Dagger02",
  };
  // ?jewels=N: N tree jewels in all (fills the second jewel row and the "+N more" cell).
  for (let i = slots.filter((x) => x.slot.startsWith("Jewel")).length; i < Number(q.get("jewels") ?? 0); i++) slots.push({ slot: `Jewel ${50000 + i}`, item: i % 2 ? "Crimson Jewel" : "Medium Cluster Jewel", rarity: "RARE", target: target([], []) });
  if (!q.has("noart")) for (const s of slots) s.art = ART[s.item.split(", ")[0]];
  // Base defences, as the app sends them (from bases.json): PoE2 bases have one value, PoE1's a range.
  const DEF = poe2
    ? { "Feathered Tiara": { es: [54, 54] }, "Altar Robe": { es: [95, 95] }, "Silk Robe": { es: [64, 64] }, "Keth Raiment": { es: [74, 74] }, "Gauze Wraps": { ev: [9, 9], es: [6, 6] } }
    : { "Lion Pelt": { ev: [380, 437] }, "Assassin's Garb": { ev: [737, 811] }, "Slink Gloves": { ev: [242, 278] }, "Two-Toned Boots": { ev: [126, 145], es: [26, 30] }, "Silk Robe": { es: [69, 80] } };
  for (const s of slots) if (DEF[s.item.split(", ").pop()]) s.def = DEF[s.item.split(", ").pop()];
  // Gem pictures as art.json has them: the gem item's, or for a PoE2 gem whose item has only the
  // game's placeholder its skill icon (full Art/2DArt path).
  const GEM_ART = {
    "Ice Shot": "Gems/New/IceShotSkillGem", Fork: "Gems/New/NewSupport/ForkSupportGem", "Frost Bomb": "Gems/New/FrostBombSkillGem",
    "Concentrated Area": "Gems/New/NewSupport/ConcentratedEffectSupportGem", "Escape Shot": "Gems/New/FrostEscapeSkillGem",
    "Herald of Ice": "Gems/New/HeraldofIceSkillGem", "Cold Exposure": "Gems/New/NewSupport/ColdExposureSupportGem",
    "Wind Dancer": "Gems/New/WindDancerSkillGem", "Sniper's Mark": "Gems/New/SnipersMarkSkillGem",
    "Purity of Ice": "Art/2DArt/SkillIcons/PurityofColdWeaponSkill", "Living Lightning I": "Gems/New/NewSupport/LivingLightningSupportGem",
  };
  const gem = (name, support = true, level = 20, quality = 0) => ({ name, support, level, quality, enabled: true, ...(poe2 && !q.has("noart") && GEM_ART[name] ? { art: GEM_ART[name] } : {}) });
  const skills = poe2
    ? [
        { label: "Ice Shot", slot: "Weapon 1", gems: [gem("Ice Shot", false), gem("Fork"), gem("Pierce"), gem("Cold Infusion"), gem("Primal Armament")] },
        { label: "Frost Bomb", slot: "Helmet", gems: [gem("Frost Bomb", false), gem("Magnified Area"), gem("Concentrated Area")] },
        { label: "Escape Shot", slot: "Gloves", gems: [gem("Escape Shot", false), gem("Chill"), gem("Fortress")] },
        { label: "Herald of Ice", slot: "Body Armour", gems: [gem("Herald of Ice", false), gem("Cold Exposure")] },
        { label: "Wind Dancer", gems: [gem("Wind Dancer", false)] },
        { label: "Sniper's Mark", slot: "Boots", gems: [gem("Sniper's Mark", false), gem("Mark for Death")] },
        { label: "Purity of Ice", gems: [gem("Purity of Ice", false), gem("Living Lightning I", true, 1)] },
      ]
    : [
        { label: "Tornado Shot", slot: "Body Armour", gems: [gem("Tornado Shot", false, 21, 20), gem("Greater Volley"), gem("Mirage Archer"), gem("Elemental Damage with Attacks"), gem("Inspiration"), gem("Trinity")] },
        { label: "Blink Arrow", slot: "Boots", gems: [gem("Blink Arrow", false), gem("Second Wind"), gem("Faster Attacks")] },
        { label: "Auras", slot: "Helmet", gems: [gem("Grace", false), gem("Precision", false), gem("Enlighten")] },
      ];
  const loadouts = poe2
    ? [
        { key: "1", label: "Campaign Act 1–2", kind: "loadout", levelRange: { min: 1, max: 30 } },
        { key: "2", label: "Campaign Act 3–4", kind: "loadout", levelRange: { min: 30, max: 55 } },
        { key: "3", label: "Early maps", kind: "loadout", levelRange: { min: 55, max: 80 } },
        { key: "4", label: "Endgame (budget)", kind: "loadout", levelRange: { min: 80 } },
        { key: "5", label: "Endgame (mirror tier)", kind: "loadout" },
        { key: "6", label: "Boss swap", kind: "loadout" },
      ]
    : [
        { key: "1", label: "Leveling", kind: "loadout", levelRange: { min: 1, max: 70 } },
        { key: "2", label: "Early maps", kind: "loadout", levelRange: { min: 70, max: 90 } },
        { key: "3", label: "Endgame", kind: "loadout", levelRange: { min: 90 } },
      ];
  // ?many=1: a heavy build (a dozen tree jewels and gem groups)
  if (q.has("many")) {
    for (let i = 0; i < 12; i++) slots.push({ slot: `Jewel ${1000 + i}`, item: i % 4 === 0 ? "Watcher's Eye, Prismatic Jewel" : i % 3 ? "Crimson Jewel" : "Large Cluster Jewel", rarity: i % 4 === 0 ? "UNIQUE" : "RARE", target: target(["Maximum Life 7%+"], []) });
    for (let i = 0; i < 6; i++) skills.push({ label: `Group ${i}`, slot: ["Helmet", "Gloves", "Boots", "Weapon 2", undefined, "Amulet"][i], gems: [gem(["Blade Flurry", "Precision", "Dash", "Berserk", "Blood and Sand", "Vaal Ancestral Warchief"][i], false, 21, 20), gem("Faster Attacks"), gem("Brutality"), gem("Ruthless", true, 20, 0)] });
  }
  const guide = empty
    ? undefined
    : {
        title: poe2 ? "[1.0] Fubgun Ice Shot Deadeye (Fubgun)" : "Tornado Shot Deadeye — League Starter to Endgame",
        className: poe2 ? "Ranger" : "Ranger",
        ascendancy: "Deadeye",
        source: poe2 ? "https://mobalytics.gg/poe-2/builds/ice-shot-deadeye" : "https://pobb.in/abc123",
        importedAt: "2026-12-09T18:00:00Z",
        loadouts,
        canUndo: true,
        // ?guideupdate=found: "Check for updates" finds a newer version; =fail: it can't reach the site.
        update: { available: true, auto: true, manualOnly: poe2, site: poe2 ? "Mobalytics" : "pobb.in", page: poe2 ? "https://mobalytics.gg/poe-2/builds/ice-shot-deadeye" : "https://pobb.in/abc123", checking: false, checkedAt: new Date(Date.now() - 3 * 3600_000).toISOString(), updatedAt: "2026-12-10T18:00:00Z", nextManualAt: new Date(Date.now() - 1000).toISOString() },
        sets: { trees: [{ id: 1, title: "Endgame" }], items: [{ id: 1, title: "Endgame" }], skills: [{ id: 1, title: "Main" }], configs: [{ id: 1, title: "Default" }] },
        selection: { kind: "loadout", key: "3" },
        current: { key: "3", label: loadouts[2].label, treeSpecIndex: 1, itemSetId: 1, skillSetId: 1, configSetId: 1 },
        slots,
        skills,
        warnings: ["2 items use bases PoEssential doesn't know yet; their stats are still checked.", "The guide's tree has 2 cluster jewels that aren't shown here."],
      };
  const custom = q.has("custom");
  const nochar = q.has("nochar") || empty;
  const pobErr = q.get("pob") === "error";
  const character = {
    builds: [
      { name: "Exile", file: "a.xml", modified: "2026-12-09T10:00:00Z" },
      { name: "Leaguestart Ice Shot", file: "b.xml", modified: "2026-12-01T10:00:00Z" },
    ],
    // ?account: Path of Building downloaded a character from the account (=missing: the account character lacks skills).
    characters: nochar
      ? []
      : q.get("account") === "missing"
        ? [{ id: "c1", label: "Garen · Duelist · Lv 23", source: "your account, through Path of Building", synced: true, importedAt: "2026-12-13T19:12:00Z", auto: false, missingSkills: ["Charged Slash", "Bloodied Blade"] }]
        : [{ id: "c1", label: "Exile · Martial Artist · Lv 86", source: "Exile.xml", synced: true, importedAt: "2026-12-09T10:00:00Z", auto: true }],
    ...(q.has("account") ? { accountDownload: { name: "Garen", className: "Duelist", level: 23, league: "Conquerors of Wraeclast", at: "2026-12-13T19:11:00Z" } } : {}),
    activeId: "c1",
    active: nochar ? undefined : { label: "Exile · Martial Artist · Lv 86", className: "Monk", ascendancy: "Martial Artist", level: 86 },
    pobDir: pobErr ? undefined : "C:/pob",
    pobVersion: "0.24.0",
    engine: { state: pobErr ? "error" : "ready", reason: "" },
    managed: { state: pobErr ? "error" : "ready", version: "0.24.0", message: pobErr ? "Download failed. Retrying in 10 minutes." : "" },
    engineSource: "managed",
    // ?dps=skill / ?dps=missing: one skill picked (missing: not in this loadout).
    dps: {
      mode: q.get("dps") === "skill" || q.get("dps") === "missing" ? "skill" : "full",
      ...(q.has("dps") ? { skill: q.get("dps") === "missing" ? "Cyclone" : "Ice Shot" } : {}),
      skills: ["Ice Shot", "Lightning Rod", "Herald of Ice", "Escape Shot", "Barrage"],
      ...(q.get("dps") === "missing" ? { found: false } : q.has("dps") ? { found: true } : {}),
    },
    comparing: { kind: nochar ? "guide" : "character", mainSkill: "Ice Shot" },
    buildsDir: "C:/Users/you/Documents/Path of Building (PoE2)/Builds",
  };
  const state = {
    hotkey: "Ctrl+D",
    poeActive: q.has("active"),
    targets: { mode: custom ? "custom" : "guide", customCount: custom ? 4 : 0, editedCount: 0 },
    setupDone: true,
    tierSlack: 1,
    guide,
    character,
    shell: { startup: { enabled: false, available: true }, update: { state: "idle" }, version: "0.2.0", packaged: true },
    itemArt: { available: true, enabled: !q.has("noart"), host: "the image server" },
    diag: { helperLoaded: true, foregroundExe: "Code.exe", poeActive: false, hotkeyRegistered: false, lastPress: null, logFile: "C:/Users/you/AppData/Roaming/PoEssential/poe2/log.txt" },
    game: poe2
      ? { id: "poe2", name: "Path of Exile 2", short: "PoE2", pob: "Path of Building (PoE2)", filterFolder: "Path of Exile 2", other: "Path of Exile" }
      : { id: "poe1", name: "Path of Exile", short: "PoE1", pob: "Path of Building Community", filterFolder: "Path of Exile", other: "Path of Exile 2" },
  };
  const same = async () => state;
  const filterOptions = { fromGuide: true, fromCharacter: false, tiers: 2, base: "neversink-2", style: "default", colour: "#00dcdc" };
  // A rough stand-in for gameColourName (lootFilter.ts): hue buckets are enough for the preview.
  const colourName = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 40) return max > 200 ? "White" : "Grey";
    const h = (max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) * 60;
    const hue = (h + 360) % 360;
    return hue < 20 ? "Red" : hue < 45 ? "Orange" : hue < 70 ? "Yellow" : hue < 160 ? "Green" : hue < 200 ? "Cyan" : hue < 255 ? "Blue" : hue < 300 ? "Purple" : hue < 340 ? "Pink" : "Red";
  };
  const strictness = ["Soft", "Regular", "Semi-strict", "Strict", "Very strict", "Uber strict", "Uber plus strict"];
  const filterStyles = poe2
    ? ["Default", "Aura", "Cobalt", "Dark mode", "Mythic", "Nebula", "Sunprism", "Vaal", "Zen"].map((label) => ({ id: label.toLowerCase().replace(" ", ""), label }))
    : [{ id: "default", label: "Default" }];
  const filterMock = () => ({
    options: { ...filterOptions },
    colourName: colourName(filterOptions.colour),
    maxTiers: 3,
    bundled: (poe2 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3]).map((n) => ({ id: `neversink-${n}`, label: `NeverSink's filter: ${strictness[n]}` })),
    styles: filterStyles,
    files: ["My FilterBlade.filter"],
    folderLooksRight: true,
    folder: `C:/Users/you/Documents/My Games/Path of Exile${poe2 ? " 2" : ""}`,
    plan: { uniques: [{ name: "The Covenant", base: "Altar Robe" }], exact: ["Dualstring Bow", "Feathered Tiara"], similar: filterOptions.tiers ? ["Recurve Bow", "Shortbow", "Silk Robe", "Keth Raiment"].slice(0, filterOptions.tiers + 1) : [], unknown: [] },
    sourceLabel: "the guide's gear",
  });
  const editorSlots = slots.slice(0, 15).map((s) => ({ slot: s.slot, status: "guide", target: { baseTypes: [], stats: [], niceAtLeast: 0 }, guideItem: s.item }));
  window.poeSettings = new Proxy(
    {
      get: same,
      onState: () => {},
      onView: () => {},
      setDps: async (focus) => {
        const d = state.character.dps;
        d.mode = focus.mode;
        if (focus.skill) d.skill = focus.skill;
        else if (focus.mode === "skill" && !d.skill) d.skill = d.skills[0];
        d.found = d.mode === "skill" ? d.skills.includes(d.skill) : undefined;
        return state;
      },
      plannerList: async () => ({ available: poe2, folder: "C:/Users/you/Documents/My Games/Path of Exile 2/BuildPlanner", guides: [{ key: "k", name: "[1.0] Fubgun Ice Shot Deadeye", author: "Fubgun", variants: ["a", "b", "c", "d", "e", "f"], files: [1, 2, 3, 4, 5, 6], modified: 1 }] }),
      targets: async () => ({ mode: state.targets.mode, guideAvailable: !!guide, loadoutLabel: guide?.current.label, customCount: 0, slots: editorSlots }),
      catalog: async () => ({ stats: [], bases: Object.entries(DEF).map(([name, def], i) => ({ name, level: 60 - i * 5, itemClass: "Body Armour", def })) }),
      // ?update=found: the check finds 0.6.0; otherwise it's up to date.
      checkUpdates: async () => {
        await new Promise((r) => setTimeout(r, 900));
        state.shell.update = q.get("update") === "found" ? { state: "available", version: "0.6.0", checkedAt: Date.now() } : { state: "idle", checkedAt: Date.now() };
        return state;
      },
      refetchGuide: async () => {
        await new Promise((r) => setTimeout(r, 900));
        const now = new Date().toISOString();
        const u = state.guide.update;
        const found = q.get("guideupdate") === "found";
        const fail = q.get("guideupdate") === "fail";
        Object.assign(u, { checkedAt: now, nextManualAt: new Date(Date.now() + 5 * 60_000).toISOString(), ...(found ? { updatedAt: now } : {}) });
        const notice = fail
          ? { status: "failed", message: "Couldn't check the guide for changes: Couldn't download the build from Mobalytics." }
          : found
            ? { status: "updated", message: "Mobalytics has a newer version of the guide. It's in use now." }
            : { status: "unchanged", message: "The guide is up to date." };
        if (fail) u.last = { ...notice, at: now };
        return { ...state, guideCheck: notice };
      },
      setGuideAutoUpdate: async (on) => {
        state.guide.update.auto = on;
        return state;
      },
      onGuideCheck: () => {},
      tree: window.makeFakeTreeApi ? window.makeFakeTreeApi() : undefined,
      filterState: async () => filterMock(),
      setFilterOptions: async (patch) => {
        Object.assign(filterOptions, patch);
        return filterMock();
      },
    },
    { get: (t, k) => t[k] ?? same },
  );
})();
