// Mock window.poeOverlay for the design preview: ?case=keep|rings|skip|unique|loading|nopob|jewels|jewel|message
// The panel is drawn 470 px wide over a dim "game" backdrop, like in game.
(() => {
  const q = new URLSearchParams(location.search);
  const which = q.get("case") || "keep";
  const req = (name, min, unit = "", priority = "must", extra = {}) => ({ label: `+# ${name}`, name, unit, min, priority, ...extra });
  const ring = {
    slot: "Ring 1",
    matched: 3,
    total: 4,
    base: "same",
    itemLevelOk: true,
    item: { itemLevel: 84 },
    verdict: { level: "strong", label: "Strong" },
    target: { source: "guide", baseTypes: ["Sapphire Ring"] },
    rows: [
      { status: "match", requirement: req("Maximum Life", 50), value: 68, tier: 2 },
      { status: "match", requirement: req("Cold Resistance", 30, "%"), value: 41, tier: 3 },
      { status: "partial", requirement: req("Lightning Resistance", 30, "%"), value: 24, tier: 5 },
      { status: "missing", requirement: req("Mana", 50, "", "nice"), craftable: "+(55–60) to maximum Mana" },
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
      { name: "Cold", before: 75, after: 75, dir: 1 },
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
  const base = { kind: "result", loadout: "Early maps", guide: "Ice Shot Deadeye", hotkey: "Ctrl+D", showHint: true, requestId: 1 };
  const cases = {
    keep: {
      ...base,
      item: { name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 84, quality: 0 },
      results: [ring, { ...ring, slot: "Ring 2", matched: 2 }],
      verdict: { action: "keep", title: "Keep", reason: "Strong match for your ring · +5.8% Full DPS", tone: "ok" },
      pob: { state: "ready", comparing: "character", mainSkill: "Ice Shot", dps: { mode: "full" }, character: "Exile", impact: impactGood, others: [{ slot: "Ring 2", summary: "DPS +3.2%, Life +68" }] },
    },
    // A ring, checked in both hands: the left ring replaces a life ring, the right one a resistance ring.
    rings: {
      ...base,
      item: { name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 84, quality: 0 },
      results: [ring, { ...ring, slot: "Ring 2", matched: 2 }],
      verdict: { action: "keep", title: "Keep", reason: "Strong match for your ring · +5.8% Full DPS", tone: "ok" },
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
            resistances: [{ name: "Fire", before: 75, after: 64, dir: -1 }, { name: "Cold", before: 75, after: 75, dir: 1 }],
            warnings: [{ text: "Fire resistance drops below the cap: 75% → 64%.", bad: true }],
            summary: "DPS +3.2%, Life +68",
            metrics: { dpsLabel: "Full DPS", dpsPct: 3.2, ehpPct: -3.4, lifeDelta: 68 },
          },
        ],
        others: [],
      },
    },
    skip: {
      ...base,
      item: { name: "Grim Shell", baseType: "Sacrificial Garb", rarity: "RARE", itemLevel: 79, sockets: "G-G-G-R", flags: ["Corrupted"] },
      results: [{ ...ring, slot: "Body Armour", matched: 1, total: 3, verdict: { level: "weak", label: "Weak" }, rows: ring.rows.slice(0, 3).map((r, i) => (i ? { ...r, status: "missing", value: undefined } : r)), extras: [], affixes: undefined }],
      verdict: { action: "skip", title: "Skip", reason: "fire res below cap", tone: "bad" },
      pob: { state: "ready", comparing: "character", mainSkill: "Ice Shot", dps: { mode: "skill", skill: "Ice Shot", found: true }, impact: impactBad },
    },
    unique: {
      ...base,
      item: { name: "The Covenant", baseType: "Altar Robe", rarity: "UNIQUE", itemLevel: 82 },
      results: [{ slot: "Body Armour", matched: 3, total: 3, uniqueMatch: true, base: "same", itemLevelOk: true, item: {}, verdict: { level: "unique", label: "Same unique" }, target: { source: "guide", unique: "The Covenant", guideItem: { name: "The Covenant", baseType: "Altar Robe", rarity: "UNIQUE" } }, rows: [{ status: "match", requirement: req("Spell Damage", 40, "%"), value: 52, rollQuality: 0.85 }, { status: "match", requirement: req("Energy Shield", 220), value: 241, rollQuality: 0.62 }], extras: [] }],
      verdict: { action: "keep", title: "Keep", reason: "the guide's unique, good rolls", tone: "ok" },
      pob: { state: "ready", comparing: "character", mainSkill: "Ice Shot", impact: { ...impactGood, slot: "Body Armour", replacing: "Leather Coat", rows: impactGood.rows.slice(0, 2), resistances: [] } },
    },
    loading: {
      ...base,
      item: { name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 84 },
      results: [ring],
      verdict: { action: "pending", title: "Checking…", reason: "Strong guide match · waiting for Path of Building", tone: "dim" },
      pob: { state: "loading", message: "Calculating with Path of Building…" },
    },
    nopob: {
      ...base,
      item: { name: "Doom Loop", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 84 },
      results: [ring],
      verdict: { action: "keep", title: "Keep", reason: "Strong match for your ring", tone: "ok" },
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
        item: { name: "Flaming Ruby of Rallying", baseType: "Ruby", rarity: "MAGIC", itemLevel: 66 },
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
      item: { name: "Flaming Ruby of Rallying", baseType: "Ruby", rarity: "MAGIC", itemLevel: 66 },
      results: [["Jewel 2491", 2], ["Jewel 3367", 2], ["Jewel 11184", 4], ["Jewel 13511", 2], ["Jewel 15438", 2], ["Jewel 17788", 2], ["Jewel 19598", 4]].map(([s, t]) => guideJewel(s, t)),
      verdict: { action: "skip", title: "Skip", reason: "None of the guide's stats", tone: "bad" },
      pob: {
        state: "ready", comparing: "character", mainSkill: "Poisonburst Arrow", character: "ChayulaGoth",
        impact: jewelImpact("Jewel 15438", "Behemoth Dream, Emerald", "−2.7%", "2,491", "2,423", -2.7, "DPS"),
        sockets: { label: "DPS", choices: [{ slot: "Jewel 15438", replacing: "Behemoth Dream, Emerald", delta: "−2.7%", dir: -1, changes: [] }] },
        others: [],
      },
    },
    message: { kind: "message", title: "No item copied", message: "Hover an item in game, then press the hotkey.", hotkey: "Ctrl+D" },
  };
  // A dim, busy "game" backdrop so contrast is judged the way it's seen.
  const html = document.documentElement;
  html.style.background = "radial-gradient(ellipse at 30% 20%, #4a4436, #1d1a14 60%), #1d1a14";
  window.addEventListener("DOMContentLoaded", () => {
    const r = document.getElementById("root");
    r.style.width = "470px";
    r.style.margin = "24px";
    r.style.height = "auto";
    document.body.style.overflow = "auto";
  });
  window.poeOverlay = {
    // window.__show(payload) shows any payload again; window.__cases are the ones above (tour-videos/).
    onShow: (cb) => ((window.__show = cb), (window.__cases = cases), setTimeout(() => cb(cases[which] ?? cases.keep), 0)),
    onUpdate: () => {},
    onLayout: () => {},
    resize: (h) => (document.body.dataset.h = String(h)),
  };
})();
