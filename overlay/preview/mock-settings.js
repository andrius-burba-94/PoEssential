// Mock window.poeSettings for the design preview (scripts/serve-renderer.mjs).
// #tour opens the tour
// ?hotkey=<label> (shown as the hotkey, default Ctrl+B)
// ?game=poe1|poe2  ?empty=1 (nothing set up)  ?custom=1 (own list)  ?nochar=1  ?pob=error
(() => {
  const q = new URLSearchParams(location.search);
  const poe2 = q.get("game") !== "poe1";
  const empty = q.has("empty");
  let mockTradeStatus = "securable";
  const mockLeagues = ["Dawn of the Hunt", "Hardcore Dawn of the Hunt", "Standard", "Hardcore"];
  let mockLeague = { league: "Dawn of the Hunt", leagues: q.has("noleague") ? [] : mockLeagues, current: q.has("noleague") ? null : "Dawn of the Hunt" };
  if (q.has("noleague")) mockLeague.league = null;
  const target = (must, nice, extra = {}) => ({ must, nice, niceAtLeast: nice.length ? 1 : 0, edited: false, ...extra });
  const slots = poe2
    ? [
        {
          slot: "Weapon 1",
          item: "Dualstring Bow",
          rarity: "RARE",
          card: {
            facts: {
              type: "Bow", itemLevel: 78, quality: 20, requires: { level: 62, dex: 148 }, sockets: { count: 2, runes: ["Greater Iron Rune", "Greater Iron Rune"] },
              weapon: { damage: [{ type: "physical", min: [104, 104], max: [193, 193] }, { type: "cold", min: [20, 20], max: [41, 41] }], dps: [225.5, 225.5], physicalDps: [187.1, 187.1], attacksPerSecond: [1.26, 1.26], crit: [5, 5], base: { min: 37, max: 69, attacksPerSecond: 1.15, crit: 5 } },
            },
            implicit: [],
            mods: [{ text: "126% increased Physical Damage", want: "must", need: "120%+" }, { text: "Adds 20 to 41 Cold Damage", want: "must" }, { text: "10% increased Attack Speed", want: "must" }, { text: "+3 to Level of all Projectile Skills", want: "nice", mark: "crafted" }, { text: "Gain 26 Life per enemy killed" }],
            rune: [{ text: "36% increased Physical Damage" }],
          },
          target: target(["Physical Damage 120%+", "Added Cold Damage 20–40", "Attack Speed 10%+"], ["Projectile Skills +3"], { bases: ["Dualstring Bow"] }),
        },
        { slot: "Weapon 2", item: "Fletching Quiver", rarity: "MAGIC", target: target(["Projectile Speed 20%+"], []) },
        { slot: "Weapon 1 Swap", item: "Crone Knife", rarity: "RARE", target: target(["Critical Strike Chance 20%+"], ["Attack Speed 8%+"], { bases: ["Crone Knife"] }) },
        { slot: "Weapon 2 Swap", item: "Crone Knife", rarity: "NORMAL" },
        { slot: "Helmet", item: "Feathered Tiara", rarity: "RARE", card: { facts: { type: "Helmet", itemLevel: 74, requires: { level: 45, int: 83 } }, implicit: [], mods: [{ text: "+38 to Spirit" }, { text: "+84 to maximum Life", want: "must", need: "80+" }, { text: "+92 to maximum Energy Shield" }, { text: "+34% to Cold Resistance", want: "nice", need: "30%+" }, { text: "+31% to Lightning Resistance", want: "nice", need: "30%+" }], rune: [] }, target: target(["Maximum Life 80+"], ["Cold Resistance 30%+", "Lightning Resistance 30%+"]) },
        {
          slot: "Body Armour",
          item: "The Covenant, Altar Robe",
          rarity: "UNIQUE",
          card: {
            facts: { type: "Body Armour", itemLevel: 80, corrupted: true, requires: { level: 48, int: 110 }, sockets: { count: 2, runes: ["Greater Body Rune"] } },
            implicit: [],
            enchant: [{ text: "21% increased maximum Energy Shield" }],
            rune: [{ text: "+40 to maximum Life" }],
            mods: ["Socketed Gems are Supported by Level 22 Blood Magic", "Socketed Gems gain Added Chaos Damage", "+(250–300) to maximum Energy Shield", "+(30–40) to Intelligence", "(8–10)% increased Skill Effect Duration"].map((text) => ({ text })),
          },
          target: target([], [], { unique: "The Covenant" }),
        },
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
    // the other stage's gear (STAGE_GEAR below)
    "Obliterator Bow": "Weapons/TwoHandWeapons/Bows/Basetypes/Bow09", "Primed Quiver": "Quivers/Basetypes/QuiverPrimed", "Ancestral Tiara": "Armours/Helmets/Basetypes/HelmetInt08",
    "Vaal Gloves": "Armours/Gloves/Basetypes/GlovesInt05", "Stellar Amulet": "Amulets/Basetypes/StellarAmulet", "Prismatic Ring": "Rings/Basetypes/PrismaticRing",
    Polcirkeln: "Rings/Uniques/Polcirkeln", "Utility Belt": "Belts/Basetypes/Belt10",
    "Storm Cloud": "Weapons/TwoHandWeapons/Bows/Stormcloud", "Hyrri's Bite": "Quivers/HryyisBite", Goldrim: "Armours/Helmets/HelmetDexUnique2",
    "Tabula Rasa": "Armours/BodyArmours/TabulaRasa", "Deerskin Gloves": "Armours/Gloves/GlovesDex3", Wanderlust: "Armours/Boots/Wanderlust",
    "Karui Ward": "Amulets/Amulet4Unique", "Ruby Ring": "Rings/Ring7", "Topaz Ring": "Rings/Ring5", "Meginord's Girdle": "Belts/Belt7Unique",
  };
  // Another stage of the guide wears other gear: picking it in the Guide menu (select, below) shows
  // this instead. PoE2: "Endgame (budget)", later than the stage the preview opens on; PoE1:
  // "Early maps", earlier than it. The other stages keep the opening stage's gear.
  const STAGE_GEAR = poe2
    ? {
        4: {
          "Weapon 1": ["Obliterator Bow", "RARE"], "Weapon 2": ["Primed Quiver", "RARE"], Helmet: ["Ancestral Tiara", "RARE"], Gloves: ["Vaal Gloves", "RARE"],
          Amulet: ["Stellar Amulet", "RARE"], "Ring 1": ["Prismatic Ring", "RARE"], "Ring 2": ["Polcirkeln, Sapphire Ring", "UNIQUE"], Belt: ["Utility Belt", "RARE"],
        },
      }
    : {
        2: {
          "Weapon 1": ["Storm Cloud, Long Bow", "UNIQUE"], "Weapon 2": ["Hyrri's Bite, Sharktooth Arrow Quiver", "UNIQUE"], Helmet: ["Goldrim, Leather Cap", "UNIQUE"],
          "Body Armour": ["Tabula Rasa, Simple Robe", "UNIQUE"], Gloves: ["Deerskin Gloves", "RARE"], Boots: ["Wanderlust, Wool Shoes", "UNIQUE"],
          Amulet: ["Karui Ward, Jade Amulet", "UNIQUE"], "Ring 1": ["Ruby Ring", "RARE"], "Ring 2": ["Topaz Ring", "RARE"], Belt: ["Meginord's Girdle, Leather Belt", "UNIQUE"],
        },
      };
  const stageSlots = (key) =>
    slots.map((s) => {
      const alt = STAGE_GEAR[key]?.[s.slot];
      if (!alt) return s;
      const [item, rarity] = alt;
      const name = item.split(", ")[0];
      const wants = rarity === "UNIQUE" ? target([], [], { unique: name }) : target(s.target?.unique ? ["Maximum Life 60+"] : (s.target?.must ?? []), s.target?.nice ?? []);
      return { slot: s.slot, item, rarity, target: wants, ...(q.has("noart") ? {} : { art: ART[name] }) };
    });
  // ?jewels=N: N tree jewels in all (fills the second jewel row and the "+N more" cell).
  for (let i = slots.filter((x) => x.slot.startsWith("Jewel")).length; i < Number(q.get("jewels") ?? 0); i++) slots.push({ slot: `Jewel ${50000 + i}`, item: i % 2 ? "Crimson Jewel" : "Medium Cluster Jewel", rarity: "RARE", target: target([], []) });
  if (!q.has("noart")) for (const s of slots) s.art = ART[s.item.split(", ")[0]];
  // Base defences, as the app sends them (from bases.json): PoE2 bases have one value, PoE1's a range.
  const DEF = poe2
    ? { "Feathered Tiara": { es: [54, 54] }, "Altar Robe": { es: [95, 95] }, "Silk Robe": { es: [64, 64] }, "Keth Raiment": { es: [74, 74] }, "Gauze Wraps": { ev: [9, 9], es: [6, 6] } }
    : { "Lion Pelt": { ev: [380, 437] }, "Assassin's Garb": { ev: [737, 811] }, "Slink Gloves": { ev: [242, 278] }, "Two-Toned Boots": { ev: [126, 145], es: [26, 30] }, "Silk Robe": { es: [69, 80] } };
  const DEF_NAME = { ar: ["armour", "Armour"], ev: ["evasion", "Evasion"], es: ["energyShield", "Energy Shield"] };
  for (const s of slots) {
    const def = DEF[s.item.split(", ").pop()];
    // Items without a card of their own above: the wanted stats, as the item would list them.
    s.card ??= { facts: {}, implicit: [], mods: [], rune: [], rest: [...(s.target?.must ?? []).map((x) => [x, "must"]), ...(s.target?.nice ?? []).map((x) => [x, "nice"])].map(([x, want]) => ({ text: x.replace(/ [\d–%+]+$/, ""), need: / ([\d–%+]+)$/.exec(x)?.[1], want })) };
    s.card.rest ??= [];
    if (s.rarity !== "UNIQUE") {
      for (const l of s.card.mods) l.affix = /Attack Speed|Resistance|Spirit|Level of|per enemy killed/.test(l.text) ? "suffix" : "prefix";
      s.card.mods.sort((a, b) => a.affix.localeCompare(b.affix));
    }
    if (def) s.card.facts.defences = Object.entries(def).map(([k, v]) => ({ kind: DEF_NAME[k][0], label: DEF_NAME[k][1], base: v, value: s.slot === "Body Armour" && poe2 ? [345, 395] : v }));
  }
  // Gem pictures as art.json has them: the gem item's, or for a PoE2 gem whose item has only the
  // game's placeholder its skill icon (full Art/2DArt path).
  const GEM_ART = {
    "Ice Shot": "Gems/New/IceShotSkillGem", Fork: "Gems/New/NewSupport/ForkSupportGem", "Frost Bomb": "Gems/New/FrostBombSkillGem",
    "Concentrated Area": "Gems/New/NewSupport/ConcentratedEffectSupportGem", "Escape Shot": "Gems/New/FrostEscapeSkillGem",
    "Herald of Ice": "Gems/New/HeraldofIceSkillGem", "Cold Exposure": "Gems/New/NewSupport/ColdExposureSupportGem",
    "Wind Dancer": "Gems/New/WindDancerSkillGem", "Sniper's Mark": "Gems/New/SnipersMarkSkillGem",
    "Purity of Ice": "Art/2DArt/SkillIcons/PurityofColdWeaponSkill", "Living Lightning I": "Gems/New/NewSupport/LivingLightningSupportGem",
  };
  const gem = (name, support = true, level = 20, quality = 0) => ({ name, support, level, quality, key: `${name}|${level}|${quality}`, enabled: true, ...(poe2 && !q.has("noart") && GEM_ART[name] ? { art: GEM_ART[name] } : {}) });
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
  // Sample notes in the shape of guideNotes (guide.ts), short (Mobalytics) or long (Maxroll).
  const authorNotes = (short) => {
    const item = (name) => {
      const held = slots.filter((x) => x.item.split(", ")[0] === name);
      return { name, ...(held.length ? { slots: held.map((x) => x.slot), rarity: held[0].rarity, art: held[0].art } : {}) };
    };
    const skill = skills[0].gems[0];
    const gem = { name: skill.name, art: skill.art, gem: skill };
    const p = (...text) => ({ kind: "p", text });
    const li = (...text) => ({ kind: "li", text });
    const step = (...text) => ({ kind: "step", text });
    const base = { author: "Fubgun", stage: loadouts[2].label };
    if (short) return { ...base, short: true, sections: [{ id: "stage", title: "This stage", blocks: [p("Fill your resistances first, then look for a better bow. ", item("The Covenant"), " can wait until you have the mana for it.")] }] };
    return {
      ...base,
      short: false,
      sections: [
        { id: "skills", title: "Skills", blocks: [{ kind: "h", text: ["Main skill"] }, li(gem, " clears packs from off screen. Keep moving between shots."), li("Add quality to ", gem, " before anything else."), { kind: "li", sub: true, text: ["Twenty percent is enough for now."] }, { kind: "h", text: ["Bosses"] }, step("Curse the boss as it appears."), step(gem, ": shoot until it's frozen."), step("Step away while the freeze ends, then start again.")] },
        { id: "gear", title: "Gear", blocks: [p("Damage comes from the bow, so spend there first."), li(item("The Covenant"), " is worth it once your mana holds."), li("Get cold resistance on the ", item("Sapphire Ring"), "."), li("Take the ", item("Emerald"), " jewel before the ", item("Sapphire"), ".")] },
        { id: "passives", title: "Passives", blocks: [li("Take the projectile damage passives before the second jewel socket."), li("Swap attribute passives freely to wear new gear.")] },
      ],
    };
  };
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
        update: { available: true, auto: true, manualOnly: poe2, site: poe2 ? "Mobalytics" : "pobb.in", page: poe2 ? "https://mobalytics.gg/poe-2/builds/ice-shot-deadeye" : "https://pobb.in/abc123", checking: false, checkedAt: new Date(Date.now() - 3 * 3600_000).toISOString(), updatedAt: "2026-12-10T18:00:00Z", nextManualAt: new Date(Date.now() - 1000).toISOString(), ...(new URLSearchParams(location.search).has("outdated") ? { outdated: "uniques such as Blackheart were missed before" } : {}) },
        sets: { trees: [{ id: 1, title: "Endgame" }], items: [{ id: 1, title: "Endgame" }], skills: [{ id: 1, title: "Main" }], configs: [{ id: 1, title: "Default" }] },
        selection: { kind: "loadout", key: "3" },
        current: { key: "3", label: loadouts[2].label, treeSpecIndex: 1, itemSetId: 1, skillSetId: 1, configSetId: 1 },
        slots,
        skills,
        // ?notes=short or ?notes=none for the other lengths of an author's notes.
        ...(!poe2 || q.get("notes") === "none" ? {} : { notes: authorNotes(q.get("notes") === "short") }),
        warnings: ["The \"Campaign\" passive tree doesn't say which class it's for, so Path of Building may not load it.", "The guide has no loadouts, so each of its gear sets is offered on its own, with the guide's main tree and skills."],
      };
  const custom = q.has("custom");
  const nochar = q.has("nochar") || empty;
  const pobErr = q.get("pob") === "error";
  // The character is a Monk in PoE2 and a Ranger in PoE1 (each game has its own classes).
  const who = poe2 ? { label: "Exile · Martial Artist · Lv 86", className: "Monk", ascendancy: "Martial Artist" } : { label: "Exile · Deadeye · Lv 86", className: "Ranger", ascendancy: "Deadeye" };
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
        : [{ id: "c1", label: who.label, source: "Exile.xml", synced: true, importedAt: "2026-12-09T10:00:00Z", auto: true }],
    ...(q.has("account") ? { accountDownload: { name: "Garen", className: "Duelist", level: 23, league: "Conquerors of Wraeclast", at: "2026-12-13T19:11:00Z" } } : {}),
    activeId: "c1",
    active: nochar ? undefined : { ...who, level: 86 },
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
      ...(q.get("dps") === "skill" ? { gem: gem("Ice Shot", false) } : {}),
      ...(q.get("dps") === "missing" ? { found: false } : q.has("dps") ? { found: true } : {}),
    },
    comparing: { kind: nochar ? "guide" : "character", mainSkill: "Ice Shot" },
    buildsDir: "C:/Users/you/Documents/Path of Building (PoE2)/Builds",
  };
  const state = {
    // ?hotkey=<label>: the tour's videos are filmed with "your key", since players set their own.
    hotkey: q.get("hotkey") || "Ctrl+B",
    poeActive: q.has("active"),
    targets: { mode: custom ? "custom" : "guide", customCount: custom ? 4 : 0, editedCount: 0 },
    setupDone: true,
    tierSlack: 1,
    guide,
    character,
    shell: { startup: { enabled: false, available: true }, update: { state: "idle" }, version: "0.2.0", packaged: true },
    itemArt: { available: true, enabled: !q.has("noart"), host: "the image server" },
    diag: { helperLoaded: true, foregroundExe: "Code.exe", poeActive: false, hotkeyRegistered: false, lastPress: null, logFile: "C:/Users/you/AppData/Roaming/PoEssential/poe2/log.txt" },
    hideout: { hotkey: "F5", hotkeyRegistered: false },
    // The price check: ?pricekey=<label> (empty: removed), ?pricetaken: another program has it.
    price: { hotkey: q.get("pricekey") ?? "Ctrl+G", margin: 0, margins: [0, 10, 20], hotkeyRegistered: false, hotkeyError: q.has("pricetaken") ? "Ctrl+G is taken: another program (e.g. Awakened PoE Trade) already uses it." : undefined, search: true, currency: "any", currencies: poe2 ? ["any", "exalted", "chaos", "divine"] : ["any", "chaos", "divine"], unit: poe2 ? "exalted" : "chaos", league: mockLeague.league },
    game: poe2
      ? { id: "poe2", name: "Path of Exile 2", short: "PoE2", pob: "Path of Building (PoE2)", filterFolder: "Path of Exile 2", other: "Path of Exile" }
      : { id: "poe1", name: "Path of Exile", short: "PoE1", pob: "Path of Building Community", filterFolder: "Path of Exile", other: "Path of Exile 2" },
  };
  const same = async () => state;
  // ---- Loot filter (filter.js). The plan, the looks and the base catalogue come from the app's
  // own logic (dist/main/lootFilter.js, served by the preview at /app-logic/: `npm run build`
  // first) over the importer's base data, so the preview shows what the app would.
  // ?filterskip=1 adds names that aren't base types; ?nofolder=1 a wrong folder.
  const filterOptions = { fromGuide: true, fromCharacter: false, tiersBelow: 2, tiersAbove: 2, base: "neversink-2", style: "default", colour: "#00dcdc", looks: {}, adjust: { icons: "same", beams: "same", labels: 100, sound: 100 }, extra: [], skipped: [], fileName: "PoEssential", rarities: ["Normal", "Magic", "Rare", "Unique"], plain: "levelling", levellingHide: { by: "none", names: [], defences: [] } };
  const strictness = ["Soft", "Regular", "Semi-strict", "Strict", "Very strict", "Uber strict", "Uber plus strict"];
  const filterStyles = poe2
    ? ["Default", "Aura", "Cobalt", "Dark mode", "Mythic", "Nebula", "Sunprism", "Vaal", "Zen"].map((label) => ({ id: label.toLowerCase().replace(" ", ""), label }))
    : [{ id: "default", label: "Default" }];
  let filterLogic;
  const loadFilterLogic = () =>
    (filterLogic ??= (async () => {
      const dir = poe2 ? "generated-poe2" : "generated";
      const json = async (file) => (await fetch(`/game-data/${dir}/${file}.json`)).json();
      const [lf, ex, adj, { bases }, list, { classes }] = await Promise.all([import("/app-logic/lootFilter.js"), import("/app-logic/filterExamples.js"), import("/app-logic/filterAdjust.js"), json("bases"), json("filter-bases"), json("item-classes")]);
      const valid = { gear: new Set(list.gear), all: new Set([...list.gear, ...list.other]) };
      return { lf, ex, adj, bases, valid, catalogue: lf.baseCatalogue(bases, (c) => classes[c]?.n ?? c, valid) };
    })());
  // The mock gear as the app's sources: uniques with their bases, and the other gear's bases.
  const filterSources = () => {
    const src = { bases: [], uniques: [] };
    if (filterOptions.fromGuide && guide)
      for (const s of slots) {
        const [name, base] = s.item.split(", ");
        if (s.rarity === "UNIQUE") src.uniques.push({ name, base });
        else src.bases.push(...(s.target?.bases ?? [name]));
      }
    if (filterOptions.fromCharacter && !nochar) src.bases.push(...(poe2 ? ["Wrapped Quarterstaff", "Quilted Vest"] : ["Hubris Circlet"]));
    if (q.has("filterskip")) src.bases.push("Greentusk", "heart-of-the-well");
    return src;
  };
  // The mock gear has a few names the game dropped since: they'd show as "skipped", which is ?filterskip=1's job.
  const filterPlan = (L, picks = filterOptions) => {
    const src = filterSources();
    if (!q.has("filterskip")) src.bases = src.bases.filter((n) => L.lf.gameBaseName(n, L.bases, L.valid));
    return L.lf.planFilter(src, L.bases, { below: filterOptions.tiersBelow, above: filterOptions.tiersAbove }, L.valid, picks);
  };
  const filterSource = () =>
    [filterOptions.fromGuide && guide ? `the guide's "${guide.current.label}" gear (${guide.title})` : "", filterOptions.fromCharacter && !nochar ? `your character (${character.active.label})` : ""].filter(Boolean).join(" + ") || "nothing selected";
  const filterRun = { folderOk: !q.has("nofolder") };
  // The main filter's own text: an included one from the app's resources, or a small made-up file of the player's.
  const OWN_FILTER = 'Show\n\tBaseType == "Divine Orb" "Exalted Orb" "Chaos Orb"\n\tSetFontSize 45\n\tSetTextColor 255 255 255\n\tSetBorderColor 255 0 120\n\tSetBackgroundColor 90 0 50\n\tPlayEffect Pink\nHide\n\tClass "Flasks" "Bows" "Wands"\n\tRarity Normal Magic\nHide\n\tBaseType "Scroll" "Transmutation" "Alteration"\nShow';
  const filterFiles = new Map();
  const filterFile = async (name) => {
    const url = `/app-filters/${poe2 ? "filters-poe2" : "filters"}/${name}`;
    if (!filterFiles.has(url)) filterFiles.set(url, fetch(url).then((r) => (r.ok ? r.text() : undefined)));
    return filterFiles.get(url);
  };
  const FOLLOWED = [{ id: "followed~PjKzQBtL", name: "Default Semi-Strict", version: "1.0.0c" }, { id: "followed~nANRyvTR", name: "Starter", version: "4.5.2" }];
  const mainFilter = async (L) => {
    const b = L.lf.BUNDLED_FILTERS[poe2 ? "poe2" : "poe1"].find((x) => x.id === filterOptions.base);
    if (!b) return OWN_FILTER;
    const [text, style] = await Promise.all([filterFile(b.file), poe2 ? filterFile(`styles/${filterOptions.style}.json`) : undefined]);
    return L.lf.bundledFilterText(b, filterOptions.style, (f) => (f === b.file ? text : style));
  };
  /** Our own part of the file, as LootFilters.readMain has it: what makes the file out of date. */
  const oursNow = (L) =>
    L.lf.renderFilter(filterPlan(L), { source: "", generatedAt: "", tiers: { below: filterOptions.tiersBelow, above: filterOptions.tiersAbove }, colour: filterOptions.colour, looks: filterOptions.looks, endgameAreaLevel: poe2 ? 65 : 68, rarities: filterOptions.rarities, plain: filterOptions.plain, levellingHide: filterOptions.levellingHide });
  /** PoE1 loads the player's own filter by name, so its look can't be changed. */
  const adjustable = () => poe2 || /^(neversink-\d$|followed~)/.test(filterOptions.base);
  const examplesNow = async (L, adjust = filterOptions.adjust) => {
    const text = await mainFilter(L);
    return L.ex.filterExamples(poe2 ? "poe2" : "poe1", adjustable() ? L.adj.adjustFilter(text, adjust) : text, oursNow(L), L.bases);
  };
  const printNow = (L) => [oursNow(L), JSON.stringify(filterOptions.adjust), filterOptions.base, filterOptions.style, filterOptions.fileName].join("|");
  const filterMock = async () => {
    const L = await loadFilterLogic();
    return {
      options: structuredClone(filterOptions),
      picksFor: "guide|c1",
      looks: L.lf.resolveLooks(filterOptions.colour, filterOptions.looks),
      palette: { colours: L.lf.GAME_COLOUR_TABLE, shapes: L.lf.MINIMAP_SHAPES, limits: L.lf.LOOK_LIMITS },
      outputFile: `${filterOptions.fileName}.filter`,
      maxTiers: L.lf.MAX_TIERS,
      mapsAreaLevel: poe2 ? 65 : 68,
      bundled: (poe2 ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3]).map((n) => ({ id: `neversink-${n}`, label: `NeverSink's filter: ${strictness[n]}` })),
      styles: filterStyles,
      files: filterRun.folderOk && !q.has("noown") ? ["My FilterBlade.filter", "NeverSink's filter - 3-STRICT (Cobalt) my own changes for the new league, version 12.filter"] : [],
      // ?noown=1: no filter files of the player's; ?nofollowed=1: none followed online.
      followed: filterRun.folderOk && !q.has("nofollowed") ? FOLLOWED : [],
      folderLooksRight: filterRun.folderOk,
      folder: filterRun.folderOk ? `C:/Users/you/Documents/My Games/Path of Exile${poe2 ? " 2" : ""}` : "C:/Users/you/Documents/My Games/Path of Exile Old",
      plan: filterPlan(L),
      defences: L.lf.DEFENCES,
      ...(() => {
        const p = filterPlan(L);
        const names = [...p.exact, ...p.similar];
        const planDefences = Object.fromEntries(names.flatMap((n) => (L.lf.defenceOf(L.bases[n]) ? [[n, L.lf.defenceOf(L.bases[n])]] : [])));
        const levellingHidden = filterOptions.plain === "crafting" ? L.lf.hiddenWhileLevelling(names, L.bases, filterOptions.levellingHide) : [];
        return { planDefences, levellingHidden };
      })(),
      sourceLabel: filterSource(),
      // ?noexamples=1: a main filter that can't be read.
      ...(q.has("noexamples") ? {} : { examples: await examplesNow(L) }),
      adjustable: adjustable(),
      reset: filterOptions.colour !== "#00dcdc" || Object.keys(filterOptions.looks).length || L.adj.isAdjusted(filterOptions.adjust) || filterOptions.extra.length || filterOptions.skipped.length ? "ready" : filterRun.beforeReset ? "undo" : "none",
      picksReset: filterOptions.extra.length || filterOptions.skipped.length ? "ready" : filterRun.picksBefore ? "undo" : "none",
      file: !filterRun.lastAt ? "none" : filterRun.print === printNow(L) ? "current" : "changed",
      ...(filterRun.lastAt ? { lastAt: filterRun.lastAt } : {}),
      ...(filterRun.message ? { message: filterRun.message } : {}),
    };
  };
  /** A patch as LootFilters.patched applies it (lootFilterFiles.ts): tiers, colour, one kind's look, the file's name. */
  const patchFilter = (L, target, patch) => {
    for (const key of ["fromGuide", "fromCharacter", "base", "style", "tiersBelow", "tiersAbove", "colour"]) if (key in patch) target[key] = patch[key];
    if (patch.rarities) target.rarities = L.lf.highlightRarities(patch.rarities);
    if ("plain" in patch) target.plain = L.lf.plainMode(patch.plain);
    if (patch.levellingHide) target.levellingHide = L.lf.levellingHide({ ...target.levellingHide, ...patch.levellingHide });
    if (patch.adjust !== undefined) target.adjust = L.adj.mergeAdjust(patch.adjust ? target.adjust : L.adj.NO_ADJUST, patch.adjust);
    if (patch.look) {
      const merged = patch.look.reset ? {} : L.lf.mergeLook(target.looks[patch.look.kind], patch.look.set);
      target.looks = { ...target.looks, [patch.look.kind]: merged };
      if (!Object.keys(merged).length) delete target.looks[patch.look.kind];
    }
    if (patch.fileName === "") target.fileName = "PoEssential";
    else if ("fileName" in patch && L.lf.filterFileName(patch.fileName)) target.fileName = L.lf.filterFileName(patch.fileName);
    return target;
  };
  // ---- Item targets editor (targets.js): the guide's gear as targets, edits, own list, a stat catalog.
  const CAT = [
    ["pseudo_life", "+# total maximum Life", "Total maximum Life", "", { pseudo: true }],
    ["pseudo_eleres", "+#% total Elemental Resistance", "Total Elemental Resistance", "%", { pseudo: true }],
    ["life", "+# to maximum Life", "Maximum Life", "", { affix: "prefix", best: 119, tiers: 10 }],
    ["phys", "#% increased Physical Damage", "Increased Physical Damage", "%", { affix: "prefix", best: 179, tiers: 8 }],
    ["addphys", "Adds # to # Physical Damage", "Added Physical Damage", "", { affix: "prefix", best: 68.5, tiers: 9 }],
    ["leech", "#% of Physical Attack Damage Leeched as Life", "Physical Damage Leeched as Life", "%", { affix: "suffix", best: 9.9, tiers: 4 }],
    ["aspd", "#% increased Attack Speed", "Increased Attack Speed", "%", { affix: "suffix", best: 27, tiers: 8 }],
    ["cold", "+#% to Cold Resistance", "Cold Resistance", "%", { affix: "suffix", best: 48, tiers: 8 }],
    ["fire", "+#% to Fire Resistance", "Fire Resistance", "%", { affix: "suffix", best: 48, tiers: 8 }],
    ["light", "+#% to Lightning Resistance", "Lightning Resistance", "%", { affix: "suffix", best: 48, tiers: 8 }],
    ["chaos", "+#% to Chaos Resistance", "Chaos Resistance", "%", { affix: "suffix", best: 35, tiers: 6 }],
    ["ms", "#% increased Movement Speed", "Movement Speed", "%", { affix: "prefix", best: 35, tiers: 6 }],
    ["proj", "+# to Level of all Projectile Skills", "Level of all Projectile Skills", "", { affix: "suffix", best: 3, tiers: 3 }],
    ["dex", "+# to Dexterity", "Dexterity", "", { affix: "suffix", best: 55, tiers: 9 }],
    ["es", "+# to maximum Energy Shield", "Maximum Energy Shield", "", { affix: "both", best: 64, tiers: 11 }],
    ["mana", "+# to maximum Mana", "Maximum Mana", "", { affix: "prefix", best: 79, tiers: 10 }],
    ["recov", "#% increased Recovery rate", "Increased Recovery Rate", "%", { affix: "prefix", best: 70, tiers: 5 }],
    ["eldritch", "#% increased Attack Speed (Eldritch)", "Attack Speed (implicit)", "%", { craftedOnly: true, best: 8 }],
  ].map(([key, label, name, unit, extra]) => ({ key, label, name, unit, ...extra }));
  const catStat = Object.fromEntries(CAT.map((c) => [c.key, c]));
  const req = ([key, v, priority = "must"]) => ({ key, label: catStat[key].label, name: catStat[key].name, unit: catStat[key].unit, priority, min: v, guideValue: v });
  const TGT = {
    "Weapon 1": [["phys", 155], ["addphys", 28.5], ["leech", 7, "nice"], ["aspd", 10, "nice"]],
    "Weapon 2": [["proj", 1], ["dex", 30, "nice"]],
    Boots: [["ms", 30], ["life", 70], ["chaos", 15, "nice"]],
    Gloves: [["life", 60], ["aspd", 8], ["fire", 25, "nice"]],
    Belt: [["life", 70], ["es", 30, "nice"]],
    "Flask 1": [["recov", 20, "nice"]],
  };
  const guideTargets = {};
  for (const s of slots) {
    if (!s.target) continue;
    const [name, base] = s.item.split(", ");
    const guideItem = { name, baseType: base ?? name, rarity: s.rarity, ...(s.slot === "Body Armour" ? { baseRolls: [{ label: "Energy Shield", pct: 0.84 }] } : {}) };
    const stats = (TGT[s.slot] ?? (/^(Flask|Charm|Jewel)/.test(s.slot) ? [] : [["life", 70], ["cold", 30, "nice"], ["light", 30, "nice"]])).map(req);
    guideTargets[s.slot] = s.target.unique
      ? { slot: s.slot, source: "guide", unique: s.target.unique, stats: [], niceAtLeast: 0, guideItem }
      : { slot: s.slot, source: "guide", baseTypes: [base ?? name], stats, niceAtLeast: stats.some((x) => x.priority === "nice") ? 1 : 0, guideItem };
  }
  // One edited slot and one that isn't checked, so the doll shows every mark.
  const targetEdits = guide ? { "Weapon 1": { ...structuredClone(guideTargets["Weapon 1"]), minItemLevel: 82 }, "Flask 2": null } : {};
  let customTargets = custom ? Object.fromEntries(["Weapon 1", "Helmet", "Gloves", "Boots"].map((k) => [k, { ...structuredClone(guideTargets[k] ?? { stats: [], niceAtLeast: 0 }), slot: k, source: "custom" }])) : {};
  const STANDARD = poe2 ? ["Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt", "Flask 1", "Flask 2", "Charm 1", "Charm 2", "Charm 3"] : ["Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt", "Flask 1", "Flask 2", "Flask 3", "Flask 4", "Flask 5"];
  const editorState = () => {
    const mode = state.targets.mode;
    const own = mode === "custom";
    const g = guide ? guideTargets : {};
    const names = [...STANDARD, ...Object.keys(own ? customTargets : g).filter((k) => !STANDARD.includes(k))];
    return {
      mode,
      guideAvailable: !!guide,
      loadoutLabel: guide?.current.label,
      customCount: Object.keys(customTargets).length,
      slots: names.map((slot) => {
        if (own) return { slot, status: customTargets[slot] ? "custom" : "empty", ...(customTargets[slot] ? { target: customTargets[slot] } : {}), ...(g[slot] ? { guideTarget: g[slot] } : {}) };
        const e = targetEdits[slot];
        if (e === null) return { slot, status: "removed", ...(g[slot] ? { guideTarget: g[slot] } : {}) };
        if (e) return { slot, status: "edited", target: e, ...(g[slot] ? { guideTarget: g[slot] } : {}) };
        return g[slot] ? { slot, status: "guide", target: g[slot], guideTarget: g[slot] } : { slot, status: "empty" };
      }),
    };
  };
  const targetsApi = {
    targets: async () => editorState(),
    // The slot's real bases from the game data, as the app's slotCatalog sends them (a rough slot -> item class map).
    catalog: async (slot = "") => {
      const { bases } = await (await fetch(`/game-data/${poe2 ? "generated-poe2" : "generated"}/bases.json`)).json().catch(() => ({ bases: {} }));
      const s = slot.replace(/ (Swap|Set 3)$/, "");
      const weapons = ["Bow", "Claw", "Dagger", "Rune Dagger", "One Hand Sword", "Thrusting One Hand Sword", "Two Hand Sword", "One Hand Axe", "Two Hand Axe", "One Hand Mace", "Two Hand Mace", "Sceptre", "Staff", "Warstaff", "Wand", "Crossbow", "Quarterstaff", "Spear", "Flail"];
      const classes = /^Ring/.test(s) ? ["Ring"] : s === "Weapon 1" ? weapons : s === "Weapon 2" ? ["Shield", "Quiver", "Buckler", "Focus"] : [s];
      const real = Object.entries(bases).filter(([, b]) => classes.includes(b.c)).map(([name, b]) => ({ name, level: b.r?.[0] ?? 1, itemClass: b.c, ...(b.p ? { def: b.p } : {}) })).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
      return { stats: CAT, bases: real.length ? real : Object.entries(DEF).map(([name, def], i) => ({ name, level: 60 - i * 5, itemClass: "Body Armour", def })) };
    },
    setSlot: async (slot, t) => {
      if (state.targets.mode === "custom") customTargets[slot] = { ...structuredClone(t), slot, source: "custom" };
      else targetEdits[slot] = { ...structuredClone(t), slot, source: "guide", ...(guideTargets[slot]?.guideItem ? { guideItem: guideTargets[slot].guideItem } : {}) };
      return editorState();
    },
    resetSlot: async (slot) => (delete targetEdits[slot], editorState()),
    clearSlot: async (slot) => {
      if (state.targets.mode === "custom") delete customTargets[slot];
      else targetEdits[slot] = null;
      return editorState();
    },
    setTargetMode: async (mode) => ((state.targets.mode = mode), editorState()),
    copyGuideToCustom: async () => {
      customTargets = Object.fromEntries(Object.entries(guideTargets).map(([k, t]) => [k, { ...structuredClone(t), source: "custom" }]));
      return editorState();
    },
    // The trade site's Status filter for searches (Instant Buyout until changed).
    tradeStatus: async (status) => (status ? (mockTradeStatus = status) : mockTradeStatus),
    // The League dropdown (?noleague: the list couldn't be loaded, type a name).
    tradeLeague: async (league) => (league ? ((state.price.league = league), (mockLeague = { ...mockLeague, league })) : mockLeague),
    // Search the trade site: logs what the app would search for (?noleague with no name typed asks for one).
    tradeTargets: async (slot, keys, bases) => {
      if (!mockLeague.league) return { ok: false, needLeague: true };
      console.log("[preview] trade search", { slot, keys, bases, league: mockLeague.league, status: mockTradeStatus });
      return { ok: true, league: mockLeague.league, opened: Math.max(1, Math.min(5, bases.length)) };
    },
  };
  // The gems' hover cards: a real answer of Path of Building's for the mock guides' gems (?gemwait: it never comes; ?gemfail: PoB isn't set up).
  const gemCards = async () => {
    if (q.has("gemwait")) return new Promise(() => {});
    if (q.has("gemfail")) return { cards: {}, error: "Path of Building isn't set up yet." };
    const known = (await (await fetch("/preview/gem-cards.json")).json())[poe2 ? "poe2" : "poe1"];
    return { cards: { ...known, ...Object.fromEntries(skills.flatMap((s) => s.gems.map((g) => [g.key, known[g.name] ?? null]))) } };
  };
  window.poeSettings = new Proxy(
    {
      get: same,
      gemCards,
      onState: (cb) => (window.__pickLeague = (league) => ((state.price.league = league), (mockLeague = { ...mockLeague, league }), cb(state))), // as if picked on the price check's pop-up
      // Report a problem (?report=long: the text doesn't fit in the link; ?report=fail: no browser).
      reportInfo: async () => ({
        details: [["PoEssential", "0.9.50"], ["System", "Windows 11 Home 10.0.26300"], ["Game", state.game.name], ["Path of Building", "0.28.0 (PoEssential's copy), ready"], ["System helper", "loaded"], ["Item check Ctrl+B", "off (Path of Exile 2 isn't the active window)"], ["Last press", "20:52:18: item copied (Item Class: Belts / Rarity: Unique / Keelhaul) -> price: unique"]],
        log: Array.from({ length: 40 }, (_, i) => `2026-12-29T20:52:${String(i).padStart(2, "0")}.110Z pob-ready {"bootMs":2909,"version":"0.28.0","dir":"<path>"}`).join("\n"),
      }),
      copyReportLog: async () => true,
      openReport: async (kind, text) => (console.log("[preview] report", { kind, text }), { ok: q.get("report") !== "fail", pasted: q.get("report") === "long" }),
      // As in the app: a key another one has is refused, and "" removes the price check's or the hideout's.
      setHotkey: async (accel, which) => {
        const keys = { check: ["item check", state], price: ["price check", state.price], hideout: ["hideout", state.hideout] };
        const mine = keys[which] ? which : "check";
        const other = Object.entries(keys).find(([name, [, k]]) => accel && name !== mine && k.hotkey === accel);
        if (other) return { ...state, hotkeyProblem: `${accel} is already your ${other[1][0]} key. Pick another.` };
        keys[mine][1].hotkey = accel;
        if (mine !== "check") keys[mine][1].hotkeyError = undefined;
        return state;
      },
      setPriceSearch: async (on) => ((state.price.search = on), state),
      setPriceMargin: async (m) => ((state.price.margin = m), state),
      setPriceCurrency: async (c) => ((state.price.currency = c), state),
      // Picking a stage in the Guide menu: its name everywhere, and its gear (STAGE_GEAR).
      select: async (selection) => {
        const picked = selection?.kind === "loadout" && state.guide?.loadouts.find((l) => l.key === selection.key);
        if (!picked) return state;
        state.guide.selection = { kind: "loadout", key: picked.key };
        state.guide.current = { ...state.guide.current, key: picked.key, label: picked.label };
        state.guide.slots = stageSlots(picked.key);
        return state;
      },
      // window.__view("tree") switches the view, as the app menu or the self-test would.
      onView: (cb) => (window.__view = cb),
      setDps: async (focus) => {
        const d = state.character.dps;
        d.mode = focus.mode;
        if (focus.skill) d.skill = focus.skill;
        else if (focus.mode === "skill" && !d.skill) d.skill = d.skills[0];
        d.gem = d.mode === "skill" ? skills.flatMap((s) => s.gems).find((g) => g.name === d.skill) : undefined;
        d.found = d.mode === "skill" ? d.skills.includes(d.skill) : undefined;
        return state;
      },
      plannerList: async () => ({ available: poe2, folder: "C:/Users/you/Documents/My Games/Path of Exile 2/BuildPlanner", guides: [{ key: "k", name: "[1.0] Fubgun Ice Shot Deadeye", author: "Fubgun", variants: ["a", "b", "c", "d", "e", "f"], files: [1, 2, 3, 4, 5, 6], modified: 1 }] }),
      ...targetsApi,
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
      gap: window.makeFakeGapApi?.(),
      patch: window.makeFakePatchApi?.(),
      filterState: async () => filterMock(),
      filterBases: async () => (await loadFilterLogic()).catalogue,
      setFilterOptions: async (patch) => {
        const L = await loadFilterLogic();
        patchFilter(L, filterOptions, patch);
        filterRun.message = "fileName" in patch && patch.fileName !== "" && !L.lf.filterFileName(patch.fileName) ? { text: 'That name can\'t be used for a file. Leave out \\ / : * ? " < > | and keep it under 60 characters.', tone: "bad" } : undefined;
        return filterMock();
      },
      previewFilterLooks: async (patch) => {
        const L = await loadFilterLogic();
        const next = patchFilter(L, structuredClone(filterOptions), patch);
        return L.lf.resolveLooks(next.colour, next.looks);
      },
      previewFilterAdjust: async (patch) => {
        const L = await loadFilterLogic();
        return q.has("noexamples") ? undefined : examplesNow(L, L.adj.mergeAdjust(filterOptions.adjust, patch));
      },
      // Mirrors LootFilters.setBase: a base the build highlights is switched off by skipping it, any other switched on by adding it.
      setFilterBase: async (name, on) => {
        const L = await loadFilterLogic();
        const auto = filterPlan(L, {});
        const fromBuild = auto.exact.includes(name) || auto.similar.includes(name);
        filterOptions.extra = filterOptions.extra.filter((n) => n !== name).concat(on && !fromBuild ? [name] : []);
        filterOptions.skipped = filterOptions.skipped.filter((n) => n !== name).concat(!on && fromBuild ? [name] : []);
        filterRun.message = filterRun.beforeReset = filterRun.picksBefore = undefined;
        return filterMock();
      },
      // Mirrors LootFilters.resetPicks and undoPicks (without telling guides apart).
      resetFilterPicks: async (undo) => {
        const { extra, skipped } = filterOptions;
        const back = filterRun.picksBefore;
        filterRun.picksBefore = undo ? undefined : { extra, skipped };
        Object.assign(filterOptions, undo ? back : { extra: [], skipped: [] });
        filterRun.message = filterRun.beforeReset = undefined;
        return filterMock();
      },
      // Mirrors LootFilters.resetAll and undoReset (without telling guides apart).
      resetFilter: async (undo) => {
        const L = await loadFilterLogic();
        const { colour, looks, adjust, extra, skipped } = filterOptions;
        const back = filterRun.beforeReset;
        filterRun.beforeReset = undo ? undefined : { colour, looks, adjust, extra, skipped };
        Object.assign(filterOptions, undo ? back : { colour: "#00dcdc", looks: {}, adjust: { ...L.adj.NO_ADJUST }, extra: [], skipped: [] });
        filterRun.message = undefined;
        return filterMock();
      },
      // Mirrors LootFilters.write's messages (lootFilterFiles.ts).
      writeFilter: async () => {
        const L = await loadFilterLogic();
        const p = filterPlan(L);
        if (!filterRun.folderOk) filterRun.message = { text: `That folder doesn't exist. Pick ${state.game.name}'s folder (Documents\\My Games\\${state.game.filterFolder}).`, tone: "bad" };
        else if (!p.exact.length && !p.uniques.length) filterRun.message = { text: "Import a guide, add a character or pick a base first.", tone: "bad" };
        else {
          filterRun.message = { text: filterRun.lastAt ? "The filter is updated." : "The filter is saved.", tone: "ok" };
          filterRun.lastAt = new Date().toISOString();
          filterRun.print = printNow(L);
        }
        return filterMock();
      },
      openFilterFolder: async () => filterMock(),
      locateFilterFolder: async () => {
        filterRun.folderOk = true;
        filterRun.message = undefined;
        return filterMock();
      },
    },
    { get: (t, k) => t[k] ?? same },
  );
})();
