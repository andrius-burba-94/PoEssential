import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { PriceView } from "./service.js";

// The pop-up's page (src/renderer/price.js, plain JS) on a stand-in for the browser's document, just
// enough to draw into: what each state says, and what a click sends. How it looks isn't tested here.

type Listener = (e: { target: El }) => void;
class El {
  nodeType = 1;
  parent?: El;
  childNodes: El[] = [];
  attributes = new Map<string, string>();
  dataset: Record<string, string> = {};
  checked = false;
  data = "";
  scrollHeight = 300;
  isConnected = true;
  constructor(readonly tag: string) {}
  get className() { return this.attributes.get("class") ?? ""; }
  set className(v: string) { this.attributes.set("class", v); }
  get classList() {
    const names = () => this.className.split(" ").filter(Boolean);
    return { contains: (n: string) => names().includes(n), add: (n: string) => (this.className = [...names(), n].join(" ")), remove: (n: string) => (this.className = names().filter((x) => x !== n).join(" ")) };
  }
  get disabled() { return this.attributes.has("disabled"); }
  get lastChild() { return this.childNodes.at(-1); }
  get textContent(): string { return this.nodeType === 3 ? this.data : this.childNodes.map((c) => c.textContent).join(" ").replace(/\s+/g, " ").trim(); }
  setAttribute(k: string, v: unknown) {
    this.attributes.set(k, String(v));
    if (k.startsWith("data-")) this.dataset[k.slice(5)] = String(v);
  }
  removeAttribute(k: string) {
    this.attributes.delete(k);
    if (k.startsWith("data-")) delete this.dataset[k.slice(5)];
  }
  append(...kids: El[]) { for (const k of kids) (k.parent = this), this.childNodes.push(k); }
  replaceChildren(...kids: El[]) { this.childNodes = []; this.append(...kids); }
  replaceWith(other: El) { const at = this.parent!.childNodes; other.parent = this.parent; at[at.indexOf(this)] = other; }
  remove() { const at = this.parent!.childNodes; at.splice(at.indexOf(this), 1); }
  all(): El[] { return [this, ...this.childNodes.flatMap((c) => c.all())]; }
  contains(e: El) { return this.all().includes(e); }
  has(selector: string) {
    const attr = /^\[([\w-]+)\]$/.exec(selector);
    if (attr) return this.attributes.has(attr[1]!);
    const [tag, ...names] = selector.split(".");
    return (!tag || tag === this.tag) && names.every((n) => this.classList.contains(n));
  }
  closest(selector: string): El | null { return this.has(selector) ? this : (this.parent?.closest(selector) ?? null); }
  querySelector(selector: string) { return this.all().find((e) => e.has(selector)) ?? null; }
  getBoundingClientRect() { return { top: 100 }; }
  getContext() { return { measureText: (t: string) => ({ width: t.length * 7 }) }; }
}
const listeners: Record<string, Listener> = {};
const sent: unknown[][] = [];
const say = (name: string) => (...args: unknown[]) => void sent.push([name, ...args]);
Object.assign(globalThis, {
  window: { poeOverlay: { price: Object.fromEntries(["tick", "min", "onlyBase", "league", "currency", "type", "endTyping", "search", "trade"].map((n) => [n, say(n)])) } },
  Image: class { addEventListener() {} },
  document: {
    createElement: (tag: string) => new El(tag),
    createElementNS: (_: string, tag: string) => new El(tag),
    createTextNode: (data: string) => Object.assign(new El("#text"), { nodeType: 3, data }),
    addEventListener: (type: string, fn: Listener) => (listeners[type] = fn),
    fonts: { load: async () => [] },
  },
});
const page = "../../../src/renderer/price.js";
const { showPrice, leavePrice, priceSentence } = (await import(page)) as {
  showPrice: (box: El, p: { price: PriceView; requestId: number; hotkey: string }, isNew: boolean, resize: (h: number) => void) => void;
  leavePrice: () => void;
  priceSentence: (p: { price: PriceView }) => string;
};
await new Promise((r) => setImmediate(r));
afterEach(() => (leavePrice(), (sent.length = 0)));

const MIN = 60_000;
type Search = NonNullable<PriceView["search"]>;
type Answer = NonNullable<Search["answer"]>;
const row = (name: string, min: number | null, on = true, more: Partial<Search["rows"][number]> = {}): Search["rows"][number] => ({ name, unit: "", value: min, min, step: 1, on, searchable: true, from: [], ...more });
const view = (more: Partial<PriceView> = {}): PriceView => ({
  kind: "gear", item: { name: "Miracle Turn", baseType: "Sapphire Ring", rarity: "RARE", type: "ring", corrupted: false, mirrored: false },
  league: "Covens", leagues: [{ name: "Covens", current: true }, { name: "Standard", current: false }], leaguesLoading: false, unit: "exalted", divine: null, divineLoading: false, ...more,
});
const search = (more: Partial<Search> = {}): Search => ({
  live: true, rows: [row("Total life", 61), row("Dexterity", 20)], onlyBase: false, by: "stats", canChoose: true, margin: 10, margins: [0, 10, 20], currency: "any", currencies: ["any", "exalted", "chaos", "divine"], typing: null, canType: true, canSearch: true,
  state: "idle", block: null, clickFirst: false, answer: null, rates: null, ratesLoading: false, ...more,
});
const listing = (amount: number, currency: string, value: number | null, old = 5 * MIN) => ({ amount, currency, value, listedAt: Date.now() - old });
const answer = (listings: Answer["listings"], more: Partial<Answer> = {}): Answer => ({ at: Date.now(), total: 38, listings, stale: false, stats: 2, currency: "any", ...more });
function draw(price: PriceView, isNew = true, box = new El("div")) {
  showPrice(box, { price, requestId: 7, hotkey: "Ctrl+G" }, isNew, () => {});
  return box;
}
const gear = (more: Partial<Search>, rest: Partial<PriceView> = {}) => draw(view({ search: search(more), ...rest })).textContent;
const button = (box: El, act: string) => box.all().find((e) => e.dataset.act === act)!;
const FIVE = [5, 6, 7, 8, 9].map((n) => listing(n, "exalted", n));

/** The spec's "When it goes wrong", and the other states: what each has to say. */
const states: [string, () => string, RegExp[]][] = [
  ["no listings", () => gear({ answer: answer([], { total: 0, stats: 4 }) }), [/No listings match all 4 stats\. Untick one or lower a minimum\./]],
  ["no listings at the item's own values", () => gear({ margin: 0, answer: answer([], { total: 0, stats: 4 }) }), [/with these stats Minimums: item's values/, /You can also start 10% below the item\./]],
  ["as a base", () => gear({ by: "base", onlyBase: null, rows: [row("Item level", 82)] }), [/By its stats ?As a base item/, /Sapphire Ring with at least/]],
  // A normal item's name is its base, so the view has no baseType of its own.
  ["a normal item, as a base", () => gear({ by: "base", canChoose: false, onlyBase: null, rows: [row("Item level", 82)] }, { item: { name: "Miracle Turn", rarity: "NORMAL", type: "boots", corrupted: false, mirrored: false } }), [/Miracle Turn with at least/]],
  ["no listings for a base", () => gear({ by: "base", onlyBase: null, rows: [row("Item level", 82)], answer: answer([], { total: 0, stats: 1 }) }), [/No listings for this base right now\. ?Untick a line, or lower its minimum\./]],
  ["no listings in one currency", () => gear({ answer: answer([], { total: 0, stats: 4, currency: "divine" }) }), [/allow any currency/]],
  ["one listing", () => gear({ answer: answer(FIVE.slice(0, 1), { total: 1 }) }), [/Only 1 listing, so this is a rough guide/, /Asking prices, not sales\. It may sell for less\./]],
  ["four listings", () => gear({ answer: answer(FIVE.slice(0, 4), { total: 4 }) }), [/Only 4 listings, so this is a rough guide/]],
  ["enough listings", () => gear({ answer: answer(FIVE) }), [/38 listed/, /Asking prices, not sales\. It may sell for less\./]],
  ["slow", () => gear({ state: "searching", canSearch: false }), [/Searching the trade site/]],
  ["no answer", () => gear({ state: "timeout" }), [/The trade site didn't answer/]],
  ["too many searches", () => gear({ canSearch: false, block: { why: "wait", until: Date.now() + 44_500 } }), [/Too many searches for now\. You can search again in 45 seconds\./, /Nothing is sent by itself/]],
  ["too many searches, with current listings", () => gear({ answer: answer(FIVE), canSearch: false, block: { why: "wait", until: Date.now() + 29_500 } }), [/Trade You can search again in 30 seconds\. Cheapest listings/, /38 listed/]],
  ["a repeat search that fails, with listings", () => gear({ answer: answer(FIVE), state: "offline" }), [/Trade Couldn't reach the trade site\. Cheapest listings/]],
  ["a repeat search that is refused, with listings", () => gear({ answer: answer(FIVE, { stale: true }), canSearch: false, block: { why: "refused", until: Date.now() + 5 * MIN - 500 } }), [/Trade The site refused\. Search again in 5 min\. Cheapest listings/]],
  ["refused", () => gear({ canSearch: false, block: { why: "refused", until: Date.now() + 5 * MIN - 500 } }), [/The trade site refused the search\. ?Use Trade to open it in your browser/, /again in 5 min/]],
  ["too many stats for one search", () => gear({ state: "complex" }), [/more stats than the trade site takes in one search\. ?Untick one or two/]],
  ["where the minimums start", () => gear({}), [/Any ring with these stats Minimums: 10% below/]],
  ["offline", () => gear({ state: "offline" }), [/Couldn't reach the trade site\. ?Check your internet, then search again\. The site may also be down\./]],
  ["couldn't be done", () => gear({ state: "failed" }), [/couldn't do this search\. ?Try other stats/]],
  ["a unique's name couldn't be searched", () => gear({ state: "failed", rows: [row("Dexterity", 9, false)], onlyBase: null }, { kind: "unique" }), [/Check the league, or use Trade to open it in your browser\./]],
  ["only this base", () => gear({ onlyBase: true }), [/Sapphire Ring with these stats/]],
  ["league asked for", () => gear({ canSearch: false }, { league: null }), [/Pick your league/]],
  ["live search off", () => gear({ live: false, canSearch: false }), [/Live search is switched off in Settings/]],
  ["out of date", () => gear({ answer: answer(FIVE, { stale: true }) }), [/Search again to update/, /Asking prices, not sales/]],
  ["nothing ticked", () => gear({ canSearch: false, rows: [row("Dexterity", 9, false)] }), [/No high rolls to search by\. Tick a stat to search\./]],
  ["a line that can't be searched", () => gear({ rows: [row("Odd line", null, false, { searchable: false }), row("Total life", 61)] }), [/can't be searched/]],
  ["a stat's tier and what it rolls", () => gear({ rows: [row("Fire Resistance", 34, true, { unit: "%", tiers: [3], range: { min: 31, max: 35 } }), row("Armour", 326, true, { tiers: [1, 2] }), row("Odd line", 5)] }), [/Fire Resistance T3 31–35% /, /Armour T1 \+ T2 /]],
  ["a unique, any rolls", () => gear({ answer: answer(FIVE, { stats: 0 }), rows: [row("Dexterity", 9, false)], onlyBase: null }, { kind: "unique" }), [/38 listed, any rolls/]],
  ["a unique waiting for a click", () => gear({ clickFirst: true, onlyBase: null }, { kind: "unique" }), [/Click Search/]],
  ["no trades", () => draw(view({ kind: "exchange", exchange: { state: "noTrades", weekLoading: false } })).textContent, [/No trades in the last six hours/, /Trade/]],
  ["exchange offline", () => draw(view({ kind: "exchange", exchange: { state: "offline", weekLoading: false } })).textContent, [/Couldn't load the exchange's prices/]],
  ["hours missing", () => draw(view({ kind: "exchange", exchange: { state: "failed", weekLoading: false } })).textContent, [/couldn't be loaded/]],
  ["unidentified", () => draw(view({ kind: "none", reason: "unidentified" })).textContent, [/Identify it first/, /Trade/]],
  ["unsupported", () => draw(view({ kind: "none", reason: "unsupported" })).textContent, [/PoEssential can't price this kind of item yet/, /Trade/]],
];
for (const [name, text, expected] of states)
  test(`the pop-up says: ${name}`, () => {
    const said = text();
    for (const e of [...expected, /Miracle Turn/]) assert.match(said, e);
    assert.doesNotMatch(said, /\bworth(less)?\b|estimate/i);
    assert.doesNotMatch(said, /undefined|NaN|\[object|null/);
  });

test("Search is there only with live search on, and off while it can't be used; Trade is off only without a league", () => {
  const state = (more: Partial<Search>, rest: Partial<PriceView> = {}) => {
    const box = draw(view({ search: search(more), ...rest }));
    return [button(box, "search")?.disabled, button(box, "trade").disabled];
  };
  assert.deepEqual(state({}), [false, false]);
  assert.deepEqual(state({ canSearch: false, block: { why: "wait", until: Date.now() + MIN } }), [true, false]);
  assert.deepEqual(state({ live: false, canSearch: false }), [undefined, false]);
  assert.deepEqual(state({ state: "offline" }), [false, false]);
  assert.deepEqual(state({ canSearch: false }, { league: null }), [true, true]);
});

test("other currencies: as listed, and converted at the feed's rate, or said that there is none", () => {
  const hour = Math.floor(Date.now() / 3600_000) * 3600 - 3600;
  const mixed = [listing(5, "exalted", 5), listing(2, "divine", 692), listing(3, "regal", null)];
  const rated = gear({ answer: answer(mixed), rates: { hour, rates: { exalted: 1, divine: 346 } } });
  for (const e of [/2 divine ≈ 692/, /3 regal –/, /1 divine is 346 exalted/, /no exchange rate for regal/]) assert.match(rated, e);
  const none = gear({ answer: answer([listing(2, "divine", null)]) });
  assert.match(none, /2 divine/);
  assert.match(none, /There is no exchange rate right now, so prices are only shown as listed/);
  assert.doesNotMatch(none, /≈/);
});

test("what a divine buys is on every item, the game's own orb first, or it says there is no rate", () => {
  const hour = Math.floor(Date.now() / 3600_000) * 3600 - 3600;
  const divine = { hour, buys: { exalted: 346, chaos: 20.6 } };
  const kinds: Partial<PriceView>[] = [{ search: search() }, { kind: "exchange", exchange: { state: "noTrades", weekLoading: false } }, { kind: "none", reason: "unsupported" }];
  for (const more of kinds) {
    assert.match(draw(view({ ...more, divine })).textContent, /1 divine = 346 exalted or 20\.6 chaos (yesterday, )?\d\d:00 to \d\d:00/);
    assert.match(draw(view({ ...more, divine, unit: "chaos" })).textContent, /1 divine = 20\.6 chaos or 346 exalted/);
    assert.match(draw(view(more)).textContent, /There is no divine rate right now\./);
    assert.match(draw(view({ ...more, divineLoading: true })).textContent, /Loading the divine rate\./);
  }
  assert.match(gear({}, { divine: { hour, buys: { chaos: 20.6 } } }), /1 divine = 20\.6 chaos \D*\d\d:00/);
  assert.doesNotMatch(gear({ canSearch: false }, { league: null }), /divine rate/); // the league comes first
  // Under the listings it isn't said twice.
  const mixed = gear({ answer: answer([listing(2, "divine", 692), listing(1, "chaos", 16.8)]), rates: { hour, rates: { exalted: 1, divine: 346, chaos: 16.8 } } }, { divine });
  assert.match(mixed, /2 divine ≈ 692/);
  assert.doesNotMatch(mixed, /1 (divine|chaos) is/);
});

test("an exchange item in divines: how many one buys, or its price once it costs more than one", () => {
  const hour = Math.floor(Date.now() / 3600_000) * 3600 - 7200;
  const text = (price: number, divine?: number) => draw(view({ kind: "exchange", exchange: { state: "ready", price: { price, unit: "exalted", ...(divine ? { divine } : {}), hour, traded: 344, points: [{ hour, price }] }, weekLoading: false } })).textContent;
  assert.match(text(0.5, 0.5 / 346), /1 divine buys 692 /);
  assert.match(text(865, 2.5), /In divine 2\.5 divine/);
  assert.doesNotMatch(text(0.5), /divine buys|In divine/);
});

test("an exchange price: average, the hour, how many, the change with a sign and a word, and the hour of a saved one", () => {
  const hour = Math.floor(Date.now() / 3600_000) * 3600 - 7200;
  const price = (pct: number) => ({ price: 0.99, unit: "exalted" as const, hour, traded: 344, points: [{ hour: hour - 7 * 86400, price: 0.5 }, { hour, price: 0.99 }], change: { pct, days: 7 } });
  const text = (pct: number, state: "ready" | "offline" = "ready") => draw(view({ kind: "exchange", exchange: { state, price: price(pct), weekLoading: false } })).textContent;
  for (const e of [/Average price 0\.99 exalted/, /\d\d:00 to \d\d:00/, /Traded that hour 344/, /up 98%/]) assert.match(text(98.4), e);
  assert.match(draw(view({ kind: "exchange", exchange: { state: "ready", price: { ...price(1), thin: true }, weekLoading: false } })).textContent, /Average price Few sold, a rough guide 0\.99 exalted/);
  const cheap = (extra: object) => draw(view({ kind: "exchange", exchange: { state: "ready", price: { ...price(1), price: 0.00521, unit: "divine", ...extra }, weekLoading: false } })).textContent;
  assert.match(cheap({}), /Average price 1 divine buys about 192 0\.00521 divine/);
  assert.match(cheap({ thin: true }), /Few sold, a rough guide/);
  assert.match(text(-12.2), /down 12%/);
  assert.match(text(0.2), /about the same/);
  assert.match(text(5, "offline"), /Couldn't load new prices\. This is the last price PoEssential saved\..*\d\d:00 to \d\d:00/);
  assert.match(priceSentence({ price: view({ kind: "exchange", exchange: { state: "ready", price: price(1), weekLoading: false } }) }), /average price 0\.99 exalted/);
});

test("extreme and tiny numbers stay readable", () => {
  const text = gear({ answer: answer([listing(1e9, "exalted", 1e9), listing(0.01, "divine", 3.46), listing(1, "chaos", 0.00012)]), rates: { hour: 1798452000, rates: { exalted: 1, divine: 346, chaos: 0.00012 } } });
  for (const e of [/1,000,000,000 exalted/, /0\.01 divine/, /0\.00012/]) assert.match(text, e);
  assert.doesNotMatch(text, /e[-+]\d|Infinity|NaN/);
});

test("names from the game or the site are text, never markup", () => {
  const evil = '<img src=x onerror="alert(1)">';
  const v = view({ league: evil, leagues: [{ name: evil, current: true }], search: search({ rows: [row(evil, 5)], answer: answer([listing(1, "x-<b>", null)]) }) });
  v.item = { ...v.item, name: evil, baseType: evil, type: evil };
  const box = draw(v);
  assert.ok(box.textContent.includes(evil));
  assert.equal(box.all().filter((e) => e.tag === "img" || e.tag === "script" || e.tag === "b").length, 0);
});

test("a click sends the open item's id and a place in a list, and a disabled button nothing", () => {
  const box = draw(view({ search: search() }));
  const click = (e: El) => listeners.click!({ target: e });
  const acts = (act: string) => box.all().filter((e) => e.dataset.act === act);
  click(acts("search")[0]!);
  click(acts("trade")[0]!);
  click(acts("type")[1]!);
  click(acts("min")[0]!); // minus on the first stat
  click(acts("min")[3]!); // plus on the second
  const tick = acts("tick")[1]!;
  tick.checked = false;
  listeners.change!({ target: tick });
  assert.deepEqual(sent.splice(0), [["search", 7], ["trade", 7], ["type", 7, 1], ["min", 7, 0, 60], ["min", 7, 1, 21], ["tick", 7, 1, false]]);
  // The menus: opening one sends nothing, picking sends its place.
  click(acts("menu")[0]!);
  assert.deepEqual(sent, []);
  click(acts("league")[1]!);
  assert.deepEqual(sent.splice(0), [["league", 7, 1]]);
  assert.equal(acts("league").length, 0); // closed again
  const off = draw(view({ search: search({ canSearch: false }) }));
  listeners.click!({ target: button(off, "search") });
  assert.deepEqual(sent, []);
});

test("while typing, a click elsewhere on the panel ends it; the field shows the typed text", () => {
  const box = draw(view({ search: search({ typing: { row: 0, text: "7", fresh: false } }) }));
  assert.ok(box.querySelector(".typing"));
  assert.equal(box.querySelector(".field.active")!.textContent, "7");
  assert.match(box.textContent, /Enter to search, Esc to cancel/);
  listeners.click!({ target: box.querySelector(".item-name")! });
  assert.deepEqual(sent, [["endTyping", 7]]);
  assert.match(gear({ canSearch: false, typing: { row: 0, text: "7", fresh: false } }), /Enter to finish, Esc to cancel/);
  const plain = draw(view({ search: search({ canType: false }) }));
  assert.equal(button(plain, "type"), undefined); // keys couldn't be caught: minus and plus only
  assert.ok(button(plain, "min"));
});

test("an update redraws the same panel, with no leftovers of the state before", () => {
  const box = draw(view({ search: search({ state: "searching", canSearch: false }) }));
  const before = button(box, "search");
  draw(view({ search: search({ answer: answer(FIVE) }) }), false, box);
  assert.equal(button(box, "search"), before); // the same button, so a press isn't lost
  assert.doesNotMatch(box.textContent, /Searching/);
  draw(view({ search: search({ answer: answer(FIVE.slice(0, 1), { total: 1 }) }) }), false, box);
  assert.match(box.textContent, /Only 1 listing/);
  draw(view({ kind: "none", reason: "unsupported" }), false, box);
  assert.doesNotMatch(box.textContent, /listing|Total life/);
});

test("no connection and no known league: it says why there is nothing to pick", () => {
  const none = { league: null, leagues: [], leaguesLoading: false };
  assert.match(gear({ canSearch: false }, { ...none, leaguesFailed: true }), /Couldn't load the leagues\. Check your internet, then press the key again\./);
  assert.match(gear({ canSearch: false }, none), /Pick your league at the top first/);
});
