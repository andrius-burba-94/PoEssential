// Mock price check for the design preview: /overlay.html?case=price-<state> (the names are the keys of
// `cases` below). Ticks, minus and plus, typing (click a minimum, then use the keyboard), both menus,
// Search and the graph's loading work as in the app. Add &noart for pictures switched off, &poe1 for
// chaos, &hint for the key hints of the first uses, &long for a long item name in the longest league,
// &norate or &rateloading for no divine rate (yet),
// &room for a window that opens near the bottom of the screen, as tall as the panel may become,
// &menu=league or &menu=currency to open a menu, &type=<row> to start typing. Everything is made up.
(() => {
  const q = new URLSearchParams(location.search);
  const which = (q.get("case") || "").replace(/^price-?/, "") || "rare";
  const poe1 = q.has("poe1");
  const unit = poe1 ? "chaos" : "exalted";
  const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  const now = Date.now();
  const hour = Math.floor((now - 25 * MIN) / HOUR) * 3600 - 3600;

  const row = (name, value, step, on = false, extra = {}) => ({ name, unit: "", value, min: value === null ? null : value < 10 ? value : Math.floor(value * 0.9), step, on, searchable: true, from: [], ...extra });
  const pct = { unit: "%" };
  const tier = (n, min, max) => ({ tiers: [n].flat(), ...(min ? { range: { min, max } } : {}) });
  const ring = () => [row("Total life", 68, 3, true, tier(3, 60, 69)), row("Fire Resistance", 35, 2, true, { ...pct, ...tier(3, 31, 35) }), row("Increased Cast Speed", 12, 1, true, { ...pct, ...tier(2, 12, 14) }), row("Total resistance", 65, 3, false, pct), row("Cold Resistance", 30, 2, false, { ...pct, ...tier(4, 26, 30) }), row("Increased Rarity of Items found", 8, 1, false, { ...pct, ...tier(3, 6, 10) })];
  // All four resistances, a rune, a line that can't be searched and one that takes two lines.
  const plate = () => [
    row("Increased Armour", 107, 5, true, { ...pct, ...tier(1, 101, 110) }),
    row("Fire Resistance", 34, 2, true, { ...pct, ...tier(3, 31, 35) }),
    row("Chaos Resistance", 17, 1, true, { ...pct, ...tier(3, 16, 19) }),
    row("Stun Threshold", 186, 9, true, tier(3, 164, 206)),
    row("Total life", 147, 7, false, tier(5, 140, 159)),
    row("Total resistance", 79, 4, false, pct),
    row("Lightning Resistance", 28, 1, false, { ...pct, ...tier(4, 26, 30) }),
    row("Armour", 326, 16, false, tier([1, 2])),
    row("Cold Resistance", 36, 2, false, { ...pct, from: ["rune"] }),
    row("Intimidate enemies when they Hit you", null, 1, false, { searchable: false }),
    row("18% of Armour also applies to Elemental Damage", 18, 1, false, { ...pct, ...tier(6, 14, 19) }),
  ];
  const many = () => [
    row("DPS", 412.6, 21, true),
    row("Total life", 124, 6, true, tier(2, 120, 139)),
    row("Increased Critical Hit Chance for Attacks", 34, 2, true, { ...pct, ...tier(2, 30, 34) }),
    row("Level of all Projectile Skills", 3, 1, true, tier(2)),
    row("Lightning Resistance", 31, 2, false, { ...pct, ...tier(3, 31, 35) }),
    row("Gain # Life per Enemy Killed", 22, 1),
    row("Damage Penetrates # Cold Resistance", 12, 1, false, { ...pct, from: ["rune"] }),
    row("Increased Magnitude of Ailments you inflict", 18, 1, false, { ...pct, from: ["desecrated"] }),
    row("Reduced Attribute Requirements", 25, 1, false, { ...pct, reduced: true }),
    row("Grants Skill: Level 14 Chaos Bolt, which fires at the nearest enemy whenever you use a Movement Skill", null, 1, false, { searchable: false }),
    row("Projectiles Pierce all targets", null, 1, false, { from: ["fractured"] }),
    row("Increased Stun Threshold", 41, 2, false, { ...pct, from: ["implicit"] }),
  ];
  const rolls = () => [row("Increased Physical Damage", 187, 9, false, pct), row("Maximum Life", 74, 4), row("Increased Attack Speed", 14, 1, false, pct), row("Life per Enemy Killed", 5, 1)];
  // Icefang Orbit: a line with two numbers, searched by their average.
  const added = (on = true) => [row("Adds 7 to 10 Physical Damage to Attacks", 8.5, 1, on, { average: true }), row("Dexterity", 26, 1, on), row("Increased Magnitude of Poison you inflict", 28, 1, on, pct)];
  // The longest there is to fit on a rare: two numbers, a badge, a tier and its range.
  const addedRare = () => [row("Adds 122 to 240 Lightning Damage to Attacks", 181, 9, true, { average: true, ...tier(1, 170.5, 190.5) }), row("Adds 7 to 10 Physical Damage to Attacks", 8.5, 1, true, { average: true, from: ["fractured"], ...tier(3, 7, 10) }), row("Allies in your Presence deal 12 to 21 added Attack Lightning Damage", 16.5, 1, false, { average: true, from: ["desecrated"], ...tier(4, 14.5, 18.5) }), row("Total life", 68, 3, true, tier(3, 60, 69))];
  const low = () => ring().map((r, i) => ({ ...r, on: false, value: [18, 9, 5, 14, 5, 6][i], min: [16, 9, 5, 12, 5, 6][i], tiers: r.tiers && [8], range: undefined }));

  const ago = (ms) => now - ms;
  const LISTINGS = poe1
    ? [[5, "chaos", 2 * HOUR], [8, "chaos", 12 * MIN], [10, "chaos", 6 * DAY], [15, "chaos", DAY], [0.2, "divine", 41 * MIN], [35, "chaos", 3 * HOUR], [60, "chaos", 9 * DAY], [0.5, "divine", 5 * HOUR], [90, "chaos", 2 * DAY], [1, "divine", 4 * DAY]]
    : [[5, "exalted", 2 * HOUR], [5, "exalted", 6 * DAY], [6, "exalted", 12 * MIN], [8, "exalted", DAY], [10, "exalted", 41 * MIN], [12, "exalted", 2 * DAY], [1, "chaos", 5 * HOUR], [2, "chaos", 22 * MIN], [60, "exalted", 9 * DAY], [1, "divine", 4 * DAY]];
  const RATES = poe1 ? { chaos: 1, divine: 172.4, exalted: 11.2 } : { exalted: 1, chaos: 16.8, divine: 346 };
  const ODD = [[5, "exalted", HOUR], [1, "regal", 3 * HOUR], [2.5, "chaos", 30_000], [1240, "exalted", DAY], [3, "greater-exalted-orb", 20 * DAY], [4, "divine", 2 * DAY], [2, "mirror", 8 * DAY]];
  const answer = (list = LISTINGS, more = {}) => ({ at: now, total: 38, stale: false, stats: 3, currency: "any", listings: list.map(([amount, currency, old]) => ({ amount, currency, listedAt: ago(old) })), ...more });

  const leagues = ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard", "Hardcore"].map((name, i) => ({ name, current: i === 0 }));
  const view = (kind, item, rest = {}) => ({
    kind,
    item: { name: "Miracle Turn", baseType: "Sapphire Ring", rarity: "RARE", itemLevel: 81, type: "ring", corrupted: false, mirrored: false, ...item },
    league: "Conquerors of Wraeclast",
    leagues,
    leaguesLoading: false,
    unit,
    divine: q.has("norate") || q.has("rateloading") ? null : { hour, buys: poe1 ? { chaos: 172.4, exalted: 15.4 } : { exalted: 346, chaos: 20.6 } },
    divineLoading: q.has("rateloading"),
    ...rest,
  });
  const search = (more = {}) => ({
    live: true, rows: ring(), onlyBase: false, by: "stats", canChoose: true, margin: 0, margins: [0, 10, 20], currency: "any", currencies: poe1 ? ["any", "chaos", "divine"] : ["any", "exalted", "chaos", "divine"],
    typing: null, canType: true, canSearch: true, state: "idle", block: null, clickFirst: false, answer: null, rates: null, ratesLoading: false, ...more,
  });
  const rates = { hour, rates: RATES };
  const gear = (more, item, rest) => view("gear", item, { search: search(more), ...rest });
  const found = (more, item, rest) => gear({ answer: answer(), rates, ...more }, item, rest);
  const unique = (more, rest) => view("unique", { name: "Quill Rain", baseType: "Shortbow", rarity: "UNIQUE", type: "bow" }, { search: search({ rows: rolls(), onlyBase: null, canChoose: false, ...more }), ...rest });

  const WEEK = [0.54, 0.8, 0.42, 0.4, 0.32, 0.65, 0.52, 0.99];
  const price = (points, more = {}) => {
    const at = points.map((p, i) => ({ hour: hour - (points.length - 1 - i) * 86400, price: p }));
    const first = at.find((p) => p.price !== null);
    const last = at.at(-1);
    const days = Math.round((last.hour - first.hour) / 86400);
    return { price: last.price, unit, divine: last.price / (poe1 ? 172.4 : 346), hour, traded: 344, points: at, ...(days ? { change: { pct: (last.price / first.price - 1) * 100, days } } : {}), ...more };
  };
  const gem = { name: "Uncut Skill Gem (Level 13)", baseType: undefined, rarity: "NORMAL", itemLevel: undefined, type: undefined };
  const exchange = (state, p, more = {}, rest = {}) => view("exchange", gem, { exchange: { state, ...(p ? { price: p } : {}), weekLoading: false, ...more }, ...rest });
  const wait = (why, ms) => ({ canSearch: false, block: { why, until: now + ms } });

  const base = () => [row("Item level", 84, 82, true, { step: 1 }), row("Quality", 25, 25, true, { unit: "%", step: 1 }), row("Rune sockets", 1, 1, false, { step: 1 })];
  const cases = {
    base: () => gear({ by: "base", onlyBase: null, rows: base().slice(0, 1) }),
    basefound: () => found({ by: "base", onlyBase: null, rows: base().slice(0, 1) }),
    basenone: () => gear({ by: "base", onlyBase: null, rows: base(), answer: answer([], { total: 0, stats: 2 }) }, { name: "Stone Greaves", baseType: undefined, type: "boots", rarity: "NORMAL" }),
    normal: () => gear({ by: "base", canChoose: false, onlyBase: null, rows: base() }, { name: "Stone Greaves", baseType: undefined, type: "boots", rarity: "NORMAL", itemLevel: 84 }),
    // Gear
    rare: () => gear(),
    found: () => found(),
    plate: () => gear({ rows: plate() }, { name: "Soul Carapace", baseType: "Conqueror Plate", type: "body armour", itemLevel: 71 }),
    platefound: () => found({ rows: plate(), answer: answer(LISTINGS, { stats: 4 }) }, { name: "Soul Carapace", baseType: "Conqueror Plate", type: "body armour", itemLevel: 71 }),
    stale: () => found({ answer: answer(LISTINGS, { stale: true }), rows: ring().map((r, i) => ({ ...r, on: i < 2 })) }),
    many: () => found({ rows: many(), answer: answer(LISTINGS, { stats: 4 }) }, { name: "Armageddon Thirst", baseType: "Advanced Dualstring Bow", type: "bow", itemLevel: 82, corrupted: true }),
    manytwenty: () => found({ rows: [...many(), ...many().slice(4)] }, { name: "Armageddon Thirst", baseType: "Advanced Dualstring Bow", type: "bow", itemLevel: 82 }),
    lowrolls: () => gear({ rows: low(), canSearch: false }),
    norows: () => gear({ rows: [row("Allocates a passive skill the trade site has no name for", null, 1, false, { searchable: false })], canSearch: false }),
    notype: () => gear({ canType: false }),
    searching: () => gear({ state: "searching", canSearch: false }),
    searchagain: () => found({ state: "searching", canSearch: false }),
    none: () => gear({ answer: answer([], { total: 0, stats: 3 }) }),
    nonecurrency: () => gear({ currency: "divine", onlyBase: true, answer: answer([], { total: 0, stats: 1, currency: "divine" }) }),
    few: () => found({ answer: answer(LISTINGS.slice(0, 2), { total: 2 }) }),
    earlier: () => found({ answer: answer(LISTINGS, { at: ago(3 * MIN) }) }),
    norates: () => found({ rates: null }),
    ratesloading: () => found({ rates: null, ratesLoading: true }),
    oddcurrencies: () => found({ answer: answer(ODD, { total: 7 }) }),
    timeout: () => gear({ state: "timeout" }),
    timeoutagain: () => found({ state: "timeout" }),
    offline: () => gear({ state: "offline" }), // the trade site can't be reached
    complex: () => found({ state: "complex" }),
    offlineagain: () => found({ state: "offline" }),
    failed: () => gear({ state: "failed" }),
    wait: () => gear(wait("wait", 45_000)),
    waitagain: () => found({ ...wait("wait", 45_000), answer: answer(LISTINGS, { stale: true }) }),
    waitfresh: () => found(wait("wait", 30_000)),
    waitlong: () => found(wait("wait", 59 * MIN + 59_000)),
    refused: () => gear(wait("refused", 5 * MIN)),
    off: () => gear({ live: false, canSearch: false }),
    noleague: () => gear({ canSearch: false }, {}, { league: null }),
    leaguesloading: () => gear({ canSearch: false }, {}, { league: null, leagues: [], leaguesLoading: true }),
    // Uniques
    unique: () => unique({ answer: answer(LISTINGS, { stats: 0, total: 214 }), rates }),
    uniquelong: () => view("unique", { name: "Ashcaller", baseType: "Searing Wand", rarity: "UNIQUE", type: "wand", itemLevel: 69 }, { search: search({ onlyBase: null, canChoose: false, margin: 10, rates, answer: answer(Array.from({ length: 10 }, (_, i) => [1, "chaos", [17, 240, 70, 80, 28, 90, 4, 75, 130, 85][i] * MIN]), { stats: 3, total: 2290, at: ago(2 * MIN) }), rows: [
      row("Gain 16% of Damage as Extra Fire Damage", 16, 1, false, { ...pct, from: ["rune"] }),
      row("Gain 50% of Damage as Extra Fire Damage", 50, 3, false, pct),
      row("More Spell Fire Damage", 50, 3, true, pct),
      row("The next 3 Fire Spells you cast after gaining a Fire Infusion are Ancestrally Boosted", 3, 1, true),
      row("Ancestral Boost has 19% increased effect on your skills per summoned Spirit of Ngamahu", 19, 1, true, pct),
      row("Maximum Fire Infusions", 1, 1),
    ] }) }),
    uniquesearching: () => unique({ state: "searching", canSearch: false }),
    uniqueclick: () => unique({ clickFirst: true }),
    uniquenone: () => unique({ answer: answer([], { total: 0, stats: 0 }) }),
    uniquefailed: () => unique({ state: "failed" }),
    uniqueadded: () => view("unique", { name: "Icefang Orbit", baseType: "Iron Ring", rarity: "UNIQUE", type: "ring", itemLevel: 53 }, { search: search({ rows: added(), onlyBase: null, canChoose: false, rates, answer: answer() }) }),
    uniqueaddedoff: () => view("unique", { name: "Icefang Orbit", baseType: "Iron Ring", rarity: "UNIQUE", type: "ring", itemLevel: 53 }, { search: search({ rows: added(false), onlyBase: null, canChoose: false, rates, answer: answer() }) }),
    added: () => gear({ rows: addedRare() }),
    uniquenorolls: () => unique({ rows: [], answer: answer(LISTINGS, { stats: 0, total: 214 }), rates }),
    // The Currency Exchange
    exchange: () => exchange("ready", price(WEEK)),
    thin: () => exchange("ready", price(WEEK, { thin: true, traded: 6 })),
    falling: () => exchange("ready", price([...WEEK].reverse())),
    flat: () => exchange("ready", price([12, 12, 12, 12, 12, 12, 12, 12])),
    gaps: () => exchange("ready", price([null, null, 1240, null, 980, 1105, null, 1386])),
    newleague: () => exchange("ready", price([0.4, 0.52])),
    oneprice: () => exchange("ready", price([null, null, 0.99])),
    exchangeloading: () => exchange("loading", undefined, { weekLoading: true }),
    weekloading: () => exchange("ready", price([null, null, null, 0.4, null, null, null, 0.99], { change: undefined }), { weekLoading: true }),
    otherunit: () => exchange("ready", price([0.071, 0.066, 0.062, 0.058, 0.061, 0.06, 0.0592, 0.0595], { unit: poe1 ? "divine" : "chaos", divine: undefined, traded: 12904 })),
    notrades: () => exchange("noTrades"),
    exchangefailed: () => exchange("failed"),
    exchangeoffline: () => exchange("offline"),
    exchangesaved: () => exchange("offline", price(WEEK, { hour: hour - 5 * 3600 })),
    exchangenoleague: () => exchange("loading", undefined, { weekLoading: true }, { league: null }),
    // Can't be priced
    unidentified: () => view("none", { name: "Gold Ring", baseType: undefined }, { reason: "unidentified" }),
    unsupported: () => view("none", { name: "Waystone (Tier 15)", rarity: "NORMAL", baseType: undefined, type: undefined, itemLevel: 79 }, { reason: "unsupported" }),
  };
  // Taller windows than what's in them (as with &room).
  Object.assign(cases, { room: cases.rare, roomunique: cases.uniqueclick, roomnone: cases.none });
  window.__priceCases = Object.keys(cases);

  // The name comes from the address bar: only one of these, never something every object has.
  const known = new Map(Object.entries(cases));
  const make = known.has(which) ? known.get(which) : undefined;
  const v = typeof make === "function" ? make() : cases.rare();
  if (q.has("long")) {
    v.league = "HC Conquerors of Wraeclast";
    v.item.name = v.kind === "exchange" ? "Uncut Spirit Gem of the Forgotten Conquerors (Level 19)" : "Vaporous Transcendent Tourmaline Ring of the Conquering Archmage";
  }

  // ---- The app's side
  const id = 7;
  let update = () => {};
  const send = () => update({ requestId: id, price: structuredClone(v) });
  const s = v.search;
  const count = () => s.rows.filter((r) => r.on && r.searchable).length;
  const refresh = () => {
    s.canSearch = s.live && !!v.league && s.state !== "searching" && !(s.block && s.block.until > Date.now()) && (v.kind === "unique" || count() > 0);
    if (s.answer) for (const l of s.answer.listings) l.value = l.currency === unit ? l.amount : s.rates?.rates[l.currency] ? l.amount * s.rates.rates[l.currency] : null;
  };
  const changed = () => {
    if (s?.answer) s.answer.stale = true;
    if (s) refresh();
    send();
  };
  let before;
  const end = (restore) => {
    if (!s?.typing) return;
    if (restore) Object.assign(s.rows[s.typing.row], before);
    s.typing = null;
  };
  const act = (fn) => (rid, ...args) => rid === id && (end(), fn(...args));
  const run = () => {
    if (!s.canSearch) return send();
    Object.assign(s, { state: "searching", clickFirst: false });
    refresh();
    send();
    setTimeout(() => {
      const list = LISTINGS.filter(([, c]) => s.currency === "any" || c === s.currency);
      Object.assign(s, { state: "idle", rates, answer: answer(list, { at: Date.now(), stats: count(), currency: s.currency, ...(list.length < 10 ? { total: list.length } : {}) }) });
      refresh();
      send();
    }, 900);
  };
  if (s) {
    refresh();
    if (s.block) setTimeout(() => ((s.block = null), refresh(), send()), s.block.until - Date.now() + 50);
  }
  window.addEventListener("keydown", (e) => {
    const t = s?.typing;
    if (!t) return;
    e.preventDefault();
    if (e.key === "Escape") end(true);
    else if (e.key === "Enter") return end(), run();
    else if (/^[\d.]$/.test(e.key) || e.key === "Backspace") {
      t.text = e.key === "Backspace" ? (t.fresh ? "" : t.text.slice(0, -1)) : (t.fresh ? "" : t.text) + e.key;
      t.fresh = false;
      s.rows[t.row].min = Number(t.text) || before.min;
      return changed();
    }
    send();
  });

  // Pictures: the app's own scheme becomes the preview's /art/ proxy.
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  const art = (url) => String(url).replace("poess-art://item/", q.has("noart") ? "/no-art/" : "/art/");
  Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(url) { src.set.call(this, art(url)); } });
  const setAttribute = Element.prototype.setAttribute;
  HTMLImageElement.prototype.setAttribute = function (name, value) { setAttribute.call(this, name, name === "src" ? art(value) : value); };

  // The window: as tall as the panel has been, never shorter.
  let tallest = 0;
  window.__log = [];
  const log = (name, fn) => (...args) => (window.__log.push([name, ...args.slice(1)]), fn(...args));
  const api = {
    tick: act((row, on) => ((s.rows[row].on = on), changed())),
    min: act((row, value) => (Object.assign(s.rows[row], { min: value, on: true }), changed())),
    onlyBase: act((on) => ((s.onlyBase = on), changed())),
    league: act((i) => ((v.league = v.leagues[i].name), changed())),
    margin: act((i) => {
      const old = s.margin;
      const at = (v, m) => (v < 10 || !m ? v : Math.floor((v * (100 - m)) / 100));
      s.margin = s.margins[i];
      for (const r of s.rows) if (r.value !== null && r.min === at(r.value, old)) r.min = at(r.value, s.margin);
      changed();
    }),
    currency: act((i) => ((s.currency = s.currencies[i]), changed())),
    type: act((row) => {
      const r = s.rows[row];
      before = { min: r.min, on: r.on };
      s.typing = { row, text: String(r.min), fresh: true };
      if (r.on) return send();
      r.on = true;
      changed();
    }),
    by: act((by) => {
      if (s.by === by) return send();
      Object.assign(s, { by, onlyBase: by === "base" ? null : false, rows: by === "base" ? base().slice(0, 1) : ring() });
      changed();
    }),
    endTyping: act(send),
    search: act(run),
    trade: act(() => (console.log("[preview] opens the trade site in the browser"), send())),
  };
  window.poeOverlay = {
    onShow: (cb) => setTimeout(() => {
      cb({ kind: "price", price: structuredClone(v), requestId: id, hotkey: "Ctrl+G", showHint: q.has("hint") });
      if (q.has("menu")) setTimeout(() => document.querySelector(`[data-menu="${q.get("menu")}"]`)?.click(), 120); // the first item waits for the fonts
      if (q.has("type")) api.type(id, Number(q.get("type")));
    }, 0),
    onUpdate: (cb) => (update = cb),
    onLayout: () => {},
    resize: (h, room) => {
      tallest = Math.max(tallest, h, q.has("room") || which.startsWith("room") ? (room ?? 0) : 0);
      document.body.dataset.h = String(h);
      if (room !== undefined) document.body.dataset.room = String(room);
      document.getElementById("root").style.height = `${tallest}px`;
    },
    price: Object.fromEntries(Object.entries(api).map(([k, fn]) => [k, log(k, fn)])),
  };
})();
