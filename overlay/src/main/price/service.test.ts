import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setGame } from "@poe-build-checker/importer";
import type { PriceCurrency, PriceMargin } from "../store.js";
import type { LeagueList } from "../tradeLeagues.js";
import { ExchangePrices } from "./exchange.js";
import { CaughtKeys } from "./keys.js";
import { PriceService, type PriceView } from "./service.js";
import { TradeSearch } from "./tradeSearch.js";

const example = (name: string) => readFileSync(new URL(`../../../../importer/examples/items/${name}`, import.meta.url), "utf8");
const [RING, GOLDRIM] = [example("ring-ctrl-alt-c.txt"), example("goldrim-ctrl-c.txt")];
const C = "Metadata/Items/Currency/";
const market = (league: string, paid: number) => ({ league, market_pair: [`${C}CurrencyModValues`, `${C}CurrencyRerollRare`], volume_traded: { [`${C}CurrencyModValues`]: 10, [`${C}CurrencyRerollRare`]: paid } });
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

/** The price check with a made-up trade site, exchange, keyboard and settings. */
function setup(o: { list?: LeagueList | null; league?: string; live?: boolean; status?: number; taken?: string; game?: "poe1" | "poe2"; hold?: boolean } = {}) {
  const game = o.game ?? "poe1";
  setGame(game);
  const list = o.list === undefined ? { leagues: ["Covens", "Standard"], current: "Covens" } : (o.list ?? undefined);
  const w = {
    now: 1798457400_000,
    settings: { status: "securable" as const, currency: "any" as PriceCurrency, margin: 10 as PriceMargin, live: o.live ?? true, ...(o.league ? { league: o.league } : {}) } as { league?: string; status: "securable"; currency: PriceCurrency; margin: PriceMargin; live: boolean },
    searches: [] as { url: string; body: string }[],
    status: o.status ?? 200,
    keys: new Map<string, () => void>(),
    views: [] as PriceView[],
    opened: [] as string[],
    /** Every address asked for. */
    asked: [] as string[],
    headers: {} as Record<string, string>,
    /** With `hold`: searches wait here until they're let go. */
    waiting: [] as (() => void)[],
    offline: false,
    front: "PoEssential.exe",
    view: () => w.views.at(-1)!,
  };
  const dir = mkdtempSync(join(tmpdir(), "price-"));
  const fetch = async (url: string, init: { body?: string }) => {
    w.asked.push(url);
    if (w.offline) throw new Error("net::ERR_INTERNET_DISCONNECTED");
    if (url.includes("poecdn")) return new Response(JSON.stringify({ markets: [market("Covens", 2000), market("Standard", 1000)] }));
    if (url.includes("/search/")) {
      w.searches.push({ url, body: init.body! });
      if (o.hold) await new Promise<void>((r) => w.waiting.push(r));
      return new Response(w.status === 200 ? JSON.stringify({ id: "Q1", result: ["a"], total: 1 }) : "<html>", { status: w.status, headers: w.headers });
    }
    return new Response(JSON.stringify({ result: [{ listing: { indexed: "2026-12-28T10:00:00Z", price: { amount: 2, currency: "divine" } } }] }));
  };
  const now = () => w.now;
  const service = new PriceService({
    game,
    settings: () => w.settings,
    saveLeague: (league) => (w.settings.league = league),
    saveCurrency: (currency) => (w.settings.currency = currency),
    saveMargin: (margin) => (w.settings.margin = margin),
    leagues: { peek: () => list, get: async () => list },
    exchange: new ExchangePrices({ game, dir: join(dir, "hours"), fetch, now }),
    search: new TradeSearch({ game, file: join(dir, "limits.json"), fetch, now }),
    keys: new CaughtKeys({ register: (a, fn) => a !== o.taken && !!w.keys.set(a, fn), unregister: (a) => void w.keys.delete(a) }),
    send: (_id, view) => w.views.push(view),
    openTrade: (url) => w.opened.push(url),
    front: () => w.front,
    now,
  });
  const show = async (id: number, text: string) => {
    w.views.push(service.open(id, text));
    await service.start();
    await settle();
  };
  return { w, service, show };
}

test("a rare is only searched when asked, and changes make its listings out of date", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  assert.equal(w.searches.length, 0);
  assert.deepEqual([w.view().league, w.view().search!.canSearch, w.view().search!.answer], ["Covens", true, null]);
  service.act({ id: 1, do: "search" });
  await settle();
  assert.equal(w.searches.length, 1);
  const answer = () => w.view().search!.answer!;
  assert.deepEqual([answer().listings[0]!.value, answer().stale, answer().stats], [400, false, 2]); // 2 divine at 200 chaos
  service.act({ id: 1, do: "min", row: 0, value: 50 });
  assert.equal(answer().stale, true);
  service.act({ id: 1, do: "min", row: 0, value: 72 });
  assert.equal(answer().stale, false);
  service.act({ id: 1, do: "league", index: 1 });
  assert.deepEqual([w.settings.league, w.view().league, answer().stale], ["Standard", "Standard", true]);
  service.act({ id: 1, do: "currency", index: 2 });
  assert.equal(w.settings.currency, "divine");
  service.act({ id: 1, do: "trade" });
  assert.match(decodeURIComponent(w.opened[0]!), /trade\/search\/Standard\?q=.*"price":\{"option":"divine"\}/);
  assert.equal(w.searches.length, 1);
});

test("the same item within five minutes: its ticks and listings, without a request", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "tick", row: 1, on: false });
  service.act({ id: 1, do: "search" });
  await settle();
  service.close();
  await show(2, RING);
  assert.deepEqual([w.view().search!.rows[1]!.on, w.view().search!.answer!.stale, w.searches.length], [false, false, 1]);
  service.act({ id: 2, do: "search" });
  await settle();
  assert.equal(w.searches.length, 2);
  service.act({ id: 1, do: "search" }); // an older panel's id
  await settle();
  assert.equal(w.searches.length, 2);
});

test("a unique is searched once on the key press, by name; after a refusal it waits for a click", async () => {
  const { w, service, show } = setup();
  await show(1, GOLDRIM);
  assert.equal(w.searches.length, 1);
  assert.equal(w.view().search!.answer!.stats, 0);
  await show(2, GOLDRIM);
  assert.equal(w.searches.length, 1); // from the cache
  w.now += 10 * 60_000;
  w.status = 403;
  await show(3, GOLDRIM);
  assert.deepEqual([w.view().search!.block?.why, w.view().search!.canSearch], ["refused", false]);
  w.now += 6 * 60_000;
  w.status = 200;
  await show(4, GOLDRIM);
  assert.deepEqual([w.searches.length, w.view().search!.clickFirst, w.view().search!.canSearch], [2, true, true]);
  service.act({ id: 4, do: "search" });
  await settle();
  assert.equal(w.view().search!.answer!.total, 1);
});

test("live search off: nothing is sent", async () => {
  const { w, service, show } = setup({ live: false });
  await show(1, GOLDRIM);
  service.act({ id: 1, do: "search" });
  await settle();
  assert.deepEqual([w.searches.length, w.view().search!.live, w.view().search!.canSearch], [0, false, false]);
});

test("an exchange item is priced without a search, and changes league at once", async () => {
  const { w, service, show } = setup();
  await show(1, "Item Class: Stackable Currency\nRarity: Currency\nDivine Orb\n--------\nStack Size: 1/20");
  const x = w.view().exchange!;
  assert.deepEqual([x.state, x.price?.price, x.price?.unit, x.weekLoading], ["ready", 200, "chaos", false]);
  service.act({ id: 1, do: "league", index: 1 });
  assert.equal(w.view().exchange!.price?.price, 100);
  assert.equal(w.searches.length, 0);
});

test("every item says what a divine buys, in the league picked, from one download and no search", async () => {
  for (const text of [RING, ORB, GEM]) {
    const { w, service, show } = setup({ live: false });
    const first = service.open(1, text);
    assert.deepEqual([first.divine, first.divineLoading], [null, true]);
    await show(1, text);
    assert.deepEqual([w.view().divine?.buys, w.view().divineLoading], [{ chaos: 200 }, false]);
    service.act({ id: 1, do: "league", index: 1 });
    assert.deepEqual(w.view().divine?.buys, { chaos: 100 });
    assert.equal(w.searches.length, 0);
    assert.equal(new Set(w.asked).size, w.asked.length);
  }
});

test("no connection: no divine rate, and it stops loading", async () => {
  const { w, show } = setup();
  w.offline = true;
  await show(1, RING);
  assert.deepEqual([w.view().divine, w.view().divineLoading], [null, false]);
});

test("without the trade site's list, the exchange names the leagues to pick from", async () => {
  const { w, service, show } = setup({ list: null });
  await show(1, RING);
  assert.equal(w.view().league, null);
  assert.deepEqual(w.view().leagues.map((l) => l.name).sort(), ["Covens", "Hardcore", "Standard"]);
  assert.equal(w.view().search!.canSearch, false);
  service.act({ id: 1, do: "league", index: 0 });
  assert.equal(w.view().search!.canSearch, true);
});

test("typing: digits replace the minimum, Enter searches, Esc brings the old one back, and no key stays caught", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  const type = (...keys: string[]) => keys.forEach((k) => w.keys.get(k)!());
  service.act({ id: 1, do: "type", row: 3 });
  assert.deepEqual([w.view().search!.typing, w.view().search!.rows[3]!.on], [{ row: 3, text: "17", fresh: true }, true]);
  type("1", "num5", "Backspace", "8");
  assert.deepEqual([w.view().search!.typing!.text, w.view().search!.rows[3]!.min], ["18", 18]);
  assert.equal(service.escape(), true);
  assert.deepEqual([w.view().search!.rows[3]!.min, w.view().search!.rows[3]!.on, w.keys.size], [17, false, 0]);
  assert.equal(service.escape(), false); // the next Esc closes the panel
  service.act({ id: 1, do: "type", row: 0 });
  type("6", "0", "Return");
  await settle();
  assert.equal(w.keys.size, 0);
  assert.match(w.searches[0]!.body, /"min":60/);
  service.act({ id: 1, do: "type", row: 0 });
  service.close();
  assert.equal(w.keys.size, 0);
});

test("a key that's taken: nothing is caught, and minus and plus still work", async () => {
  const { w, service, show } = setup({ taken: "Backspace" });
  await show(1, RING);
  service.act({ id: 1, do: "type", row: 0 });
  assert.deepEqual([w.keys.size, w.view().search!.canType, w.view().search!.typing], [0, false, null]);
  service.act({ id: 1, do: "min", row: 0, value: 70 });
  assert.equal(w.view().search!.rows[0]!.min, 70);
});

test("what doesn't fit the open item is ignored", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  const before = JSON.stringify(w.view());
  for (const m of [null, 5, {}, { id: 1, do: "min", row: 99, value: 5 }, { id: 1, do: "min", row: 0, value: "9" }, { id: 1, do: "min", row: 0, value: -1 }, { id: 1, do: "league", index: 9 }, { id: 1, do: "league", index: "length" }, { id: 1, do: "currency", index: -1 }, { id: 1, do: "constructor" }]) service.act(m);
  assert.equal(JSON.stringify(w.view()), before);
  assert.equal(w.searches.length, 0);
});

// ---- What is sent, and when

const ORB = "Item Class: Stackable Currency\nRarity: Currency\nDivine Orb\n--------\nStack Size: 1/20";
const GEM = "Item Class: Skill Gems\nRarity: Gem\nFireball\n--------\nLevel: 3";
const HIDDEN = "Item Class: Rings\nRarity: Rare\nGold Ring\n--------\nItem Level: 5\n--------\nUnidentified";
/** Every action the page has, as it sends them. */
const everything = (id: number) => [
  { id, do: "tick", row: 0, on: false }, { id, do: "tick", row: 0, on: true }, { id, do: "min", row: 0, value: 40 }, { id, do: "base", on: true }, { id, do: "league", index: 1 },
  { id, do: "currency", index: 1 }, { id, do: "type", row: 0 }, { id, do: "endTyping" }, { id, do: "trade" }, { id, do: "search" },
];

test("without a key press nothing is asked for, nor half an hour after one", async (t) => {
  const { w, service, show } = setup();
  service.warm();
  await settle();
  assert.deepEqual(w.asked, []);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await show(1, RING);
  const asked = w.asked.length;
  assert.equal(w.searches.length, 0);
  for (let i = 0; i < 30; i++) {
    w.now += 60_000;
    t.mock.timers.tick(60_000);
    await settle();
  }
  assert.deepEqual([w.asked.length, w.searches.length], [asked, 0]);
});

test("items that aren't gear or uniques are never searched, whatever is clicked", async () => {
  for (const text of [ORB, GEM, HIDDEN]) {
    const { w, service, show } = setup();
    await show(1, text);
    for (const m of everything(1)) service.act(m);
    await settle();
    assert.equal(w.searches.length, 0, text.slice(0, 40));
    assert.equal(w.opened.length, 1); // Trade still works
    assert.equal(w.keys.size, 0);
  }
});

test("with live search off nothing is searched, whatever is clicked, and Trade still opens", async () => {
  for (const text of [RING, GOLDRIM]) {
    const { w, service, show } = setup({ live: false });
    await show(1, text);
    for (const m of everything(1)) service.act(m);
    service.act({ id: 1, do: "type", row: 0 });
    w.keys.get("Return")!();
    await settle();
    assert.deepEqual([w.searches.length, w.opened.length, w.view().search!.block], [0, 1, null]);
  }
});

test("switched off after a search: its listings go, and nothing more is sent", async () => {
  const { w, service, show } = setup();
  await show(1, GOLDRIM);
  w.settings.live = false;
  service.act({ id: 1, do: "search" });
  await settle();
  assert.deepEqual([w.searches.length, w.view().search!.answer, w.view().search!.canSearch], [1, null, false]);
});

test("nothing ticked, or no league: no search", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "tick", row: 0, on: false });
  service.act({ id: 1, do: "tick", row: 1, on: false });
  service.act({ id: 1, do: "search" });
  await settle();
  assert.deepEqual([w.searches.length, w.view().search!.canSearch], [0, false]);
  const none = setup({ list: null });
  await none.show(1, GOLDRIM);
  for (const m of [{ id: 1, do: "search" }, { id: 1, do: "trade" }]) none.service.act(m);
  await settle();
  assert.deepEqual([none.w.searches.length, none.w.opened.length, none.w.view().search!.clickFirst], [0, 0, true]);
});

test("clicking Search many times while one runs sends one", async () => {
  const { w, service, show } = setup({ hold: true });
  await show(1, RING);
  for (let i = 0; i < 10; i++) service.act({ id: 1, do: "search" });
  await settle();
  assert.deepEqual([w.searches.length, w.view().search!.state, w.view().search!.canSearch], [1, "searching", false]);
  w.waiting.shift()!();
  await settle();
  assert.deepEqual([w.searches.length, w.view().search!.state], [1, "idle"]);
});

test("a late answer is never shown for a newer item, and is there when its own item is opened again", async () => {
  const { w, show } = setup({ hold: true });
  await show(1, GOLDRIM);
  await show(2, RING);
  const before = w.views.length;
  w.waiting.shift()!();
  await settle();
  assert.equal(w.views.length, before); // no update at all
  assert.deepEqual([w.view().item.name, w.view().search!.answer, w.view().search!.state], ["Dusk Coil", null, "idle"]);
  assert.equal(w.asked.filter((u) => u.includes("/fetch/")).length, 0);
  await show(3, GOLDRIM);
  assert.deepEqual([w.searches.length, w.view().search!.answer?.total], [1, 1]);
});

test("many uniques in a row: those passed over are never searched", async () => {
  const { w, show, service } = setup({ hold: true });
  const other = (name: string) => GOLDRIM.replace("Goldrim", name);
  await show(1, GOLDRIM);
  for (const [i, name] of ["Aaa", "Bbb", "Ccc"].entries()) await show(i + 2, other(name));
  assert.equal(w.searches.length, 1);
  w.waiting.shift()!();
  await settle();
  assert.deepEqual(w.searches.map((s) => /"name":"(\w+)/.exec(s.body)![1]), ["Goldrim", "Ccc"]);
  service.close();
  w.waiting.shift()!();
  await settle();
  assert.equal(w.asked.filter((u) => u.includes("/fetch/")).length, 0); // closed: its listings aren't asked for
});

test("the league or currency changed while a search runs: its answer comes in as out of date", async () => {
  for (const change of [{ do: "league", index: 1 }, { do: "currency", index: 2 }, { do: "tick", row: 1, on: false }]) {
    const { w, service, show } = setup({ hold: true });
    await show(1, RING);
    service.act({ id: 1, do: "search" });
    await settle();
    service.act({ id: 1, ...change });
    w.waiting.shift()!();
    await settle();
    assert.deepEqual([w.view().search!.answer!.stale, w.view().search!.answer!.stats, w.searches.length], [true, 2, 1], change.do);
  }
});

test("five minutes: the earlier answer until then, a new search after", async () => {
  const { w, show } = setup();
  await show(1, GOLDRIM);
  const at = w.view().search!.answer!.at;
  w.now += 5 * 60_000 - 1;
  await show(2, GOLDRIM);
  assert.deepEqual([w.searches.length, w.view().search!.answer!.at], [1, at]); // with its own age
  w.now += 1;
  await show(3, GOLDRIM);
  assert.deepEqual([w.searches.length, w.view().search!.answer!.at], [2, w.now]);
});

// ---- Waits

test("a wait: nothing goes out whatever is pressed, it ends with a new view, and still nothing is sent", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { w, service, show } = setup({ status: 429 });
  w.headers = { "Retry-After": "45" };
  await show(1, GOLDRIM);
  assert.deepEqual([w.searches.length, w.view().search!.block?.why, w.view().search!.canSearch], [1, "wait", false]);
  w.status = 200;
  for (const m of everything(1)) service.act(m);
  service.act({ id: 1, do: "type", row: 0 });
  w.keys.get("Return")!();
  await show(2, RING);
  service.act({ id: 2, do: "search" });
  await show(3, GOLDRIM);
  assert.deepEqual([w.searches.length, w.view().search!.clickFirst], [1, true]);
  w.now += 45_100;
  t.mock.timers.tick(45_100);
  await settle();
  assert.deepEqual([w.view().search!.block, w.view().search!.canSearch, w.searches.length], [null, true, 1]);
  t.mock.timers.tick(3600_000);
  await settle();
  assert.equal(w.searches.length, 1);
  service.act({ id: 3, do: "search" });
  await settle();
  assert.equal(w.searches.length, 2);
});

test("no connection: said so, nothing tried again, and the stats stay", async () => {
  const { w, service, show } = setup();
  w.offline = true;
  await show(1, RING);
  service.act({ id: 1, do: "search" });
  await settle();
  assert.deepEqual([w.view().search!.state, w.view().search!.canSearch, w.searches.length], ["offline", true, 0]);
  await show(2, ORB);
  assert.deepEqual([w.view().exchange!.state, w.view().exchange!.price], ["offline", undefined]);
});

// ---- Trade and Search ask for the same

test("Trade opens the same search as Search sends, in both games", async () => {
  const wand = "Item Class: Wands\nRarity: Rare\nDoom Song\nWithered Wand\n--------\nItem Level: 82\n--------\n10% increased Cast Speed (rune)\n--------\n+155 to maximum Mana\n23% increased Cast Speed\n--------\nCorrupted";
  const items: ["poe1" | "poe2", string][] = [["poe1", RING], ["poe1", example("sword-ctrl-c.txt")], ["poe1", GOLDRIM], ["poe2", wand]];
  const changes = [[], [{ do: "tick", row: 0, on: true }, { do: "min", row: 0, value: 12.5 }], [{ do: "tick", row: 1, on: true }, { do: "currency", index: 2 }], [{ do: "league", index: 1 }, { do: "base", on: true }]];
  for (const [game, text] of items)
    for (const change of changes) {
      const { w, service, show } = setup({ game });
      await show(1, text);
      for (const c of change) service.act({ id: 1, ...c });
      service.act({ id: 1, do: "search" });
      await settle();
      service.act({ id: 1, do: "trade" });
      const sent = w.searches.at(-1)!;
      const { sort: _sort, ...query } = JSON.parse(sent.body) as { sort: unknown };
      const link = new URL(w.opened[0]!);
      assert.deepEqual(JSON.parse(link.searchParams.get("q")!), query);
      assert.equal(link.origin, "https://www.pathofexile.com");
      assert.equal(link.pathname, new URL(sent.url).pathname.replace("/api/trade2/", "/trade2/").replace("/api/trade/", "/trade/"));
      assert.equal(w.view().search!.answer!.stale, false);
    }
});

// ---- The page can't be trusted

test("odd actions change nothing and send nothing", async () => {
  const { w, service, show } = setup();
  await show(3, RING);
  const before = JSON.stringify(w.view());
  const odd: unknown[] = [NaN, Infinity, -Infinity, -1, 0, 0.5, 1e9, 1e308, "1", null, undefined, true, {}, [], [0], { valueOf: () => 0 }, "__proto__", "length", "constructor"];
  for (const v of odd) {
    for (const m of [{ do: "tick", row: v, on: true }, { do: "tick", row: v, on: false }, { do: "min", row: v, value: 50 }, { do: "type", row: v }]) if (v !== 0) service.act({ id: 3, ...m });
    if (!(typeof v === "number" && v > 0 && v < 1e6)) service.act({ id: 3, do: "min", row: 0, value: v });
    if (v !== 0) for (const what of ["league", "currency"]) service.act({ id: 3, do: what, index: v });
    if (v !== true) service.act({ id: 3, do: "base", on: v });
    service.act({ id: 3, do: v });
    service.act(v);
    if (v !== undefined) for (const m of everything(1)) service.act({ ...m, id: v });
  }
  for (const id of [2, 4, "3", 3.0001, [3], { id: 3 }]) for (const m of everything(1)) service.act({ ...m, id });
  service.act(JSON.parse('{"__proto__":{"id":3,"do":"search"}}'));
  await settle();
  assert.equal(JSON.stringify(w.view()), before);
  assert.deepEqual([w.searches.length, w.opened.length, w.keys.size, w.settings.league], [0, 0, 0, undefined]);
});

test("a minimum is rounded to cents and stays within what the page can set", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  const set = (value: number) => (service.act({ id: 1, do: "min", row: 0, value }), w.view().search!.rows[0]!.min);
  assert.deepEqual([set(999_999), set(1_000_000), set(12.345), set(0.5)], [999_999, 999_999, 12.35, 0.5]);
});

test("a minimum so small that it rounds to nothing isn't taken", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "min", row: 0, value: 0.001 });
  assert.ok(w.view().search!.rows[0]!.min! > 0);
});

// ---- Typing: no key may stay caught

test("every way out of a field gives all keys back", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  type World = ReturnType<typeof setup>;
  const press = (x: World, key: string) => x.w.keys.get(key)!();
  const ways: [string, (x: World) => unknown, number][] = [
    ["Enter", (x) => press(x, "Return"), 45],
    ["Esc", (x) => assert.equal(x.service.escape(), true), 72],
    ["the mouse leaves, or a hotkey is pressed", (x) => x.service.endTyping(), 45],
    ["a click elsewhere", (x) => x.service.act({ id: 1, do: "endTyping" }), 45],
    ["a tick", (x) => x.service.act({ id: 1, do: "tick", row: 1, on: false }), 45],
    ["Search", (x) => x.service.act({ id: 1, do: "search" }), 45],
    ["Trade", (x) => x.service.act({ id: 1, do: "trade" }), 45],
    ["an action nobody knows", (x) => x.service.act({ id: 1, do: "???" }), 45],
    ["15 seconds without a key", () => t.mock.timers.tick(15_000), 45],
  ];
  for (const [name, leave, min] of ways) {
    const x = setup();
    await x.show(1, RING);
    x.service.act({ id: 1, do: "type", row: 0 });
    assert.ok(x.w.keys.size > 20, name);
    press(x, "4");
    press(x, "5");
    leave(x);
    assert.deepEqual([x.w.keys.size, x.w.view().search!.typing, x.w.view().search!.rows[0]!.min], [0, null, min], name);
    await settle();
  }
  for (const [name, leave] of [["closing", (x: World) => x.service.close()], ["a new item", (x: World) => x.show(2, GOLDRIM)], ["text that isn't an item", (x: World) => assert.throws(() => x.service.open(2, ""))]] as const) {
    const x = setup();
    await x.show(1, RING);
    x.service.act({ id: 1, do: "type", row: 0 });
    await leave(x);
    assert.equal(x.w.keys.size, 0, name);
    t.mock.timers.tick(60_000); // the old field's 15 seconds change nothing
    assert.equal(x.w.keys.size, 0, name);
  }
});

test("the 15 seconds start again with every key", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "type", row: 0 });
  for (const k of ["1", "2", "3"]) {
    t.mock.timers.tick(14_000);
    w.keys.get(k)!();
  }
  assert.deepEqual([w.view().search!.typing?.text, w.keys.size > 0], ["123", true]);
  t.mock.timers.tick(15_000);
  assert.deepEqual([w.view().search!.typing, w.keys.size, w.view().search!.rows[0]!.min], [null, 0, 123]);
});

test("a field left by closing doesn't cut the next item's typing short", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "type", row: 0 });
  t.mock.timers.tick(10_000);
  await show(2, RING);
  service.act({ id: 2, do: "type", row: 0 });
  t.mock.timers.tick(10_000);
  assert.ok(w.keys.size > 0 && w.view().search!.typing);
});

test("Esc leaves the field first, then isn't the price check's any more", async () => {
  const { service, show } = setup();
  assert.equal(service.escape(), false);
  await show(1, RING);
  service.act({ id: 1, do: "type", row: 0 });
  assert.deepEqual([service.escape(), service.escape(), service.isOpen], [true, false, true]);
});

test("a key that comes in after the field was left does nothing", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "type", row: 0 });
  const [five, enter] = [w.keys.get("5")!, w.keys.get("Return")!];
  service.act({ id: 1, do: "endTyping" });
  five();
  enter();
  await settle();
  assert.deepEqual([w.view().search!.rows[0]!.min, w.searches.length], [72, 0]);
  service.act({ id: 1, do: "type", row: 0 });
  const old = w.keys.get("5")!;
  await show(2, RING);
  old();
  assert.equal(w.view().search!.rows[0]!.min, 72);
});

test("an empty field, a zero or a lone dot keep the old minimum; moving to another field keeps what was typed", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  const type = (...keys: string[]) => keys.forEach((k) => w.keys.get(k)!());
  for (const keys of [["Backspace"], ["0"], ["."], ["0", ".", "0"], ["5", "Backspace"]]) {
    service.act({ id: 1, do: "type", row: 0 });
    type(...keys);
    service.endTyping();
    assert.equal(w.view().search!.rows[0]!.min, 72, keys.join(" "));
  }
  service.act({ id: 1, do: "type", row: 0 });
  type("8", "0");
  service.act({ id: 1, do: "type", row: 1 });
  type("3", "0");
  assert.deepEqual(w.view().search!.rows.slice(0, 2).map((r) => r.min), [80, 30]);
  assert.equal(service.escape(), true);
  assert.deepEqual(w.view().search!.rows.slice(0, 2).map((r) => r.min), [80, 36]);
});

// ---- League

test("a saved league that has ended: the current one is used, and searched", async () => {
  const { w, show } = setup({ league: "Mercenaries" });
  await show(1, GOLDRIM);
  assert.equal(w.view().league, "Covens");
  assert.match(w.searches[0]!.url, /\/Covens$/);
});

test("a listing in a currency without a rate keeps its price as listed", async () => {
  const { w, show } = setup({ league: "My Friends (PL123)" }); // the hourly data hasn't this league
  await show(1, GOLDRIM);
  const s = w.view().search!;
  assert.deepEqual([s.answer!.listings[0]!.amount, s.answer!.listings[0]!.value, s.rates], [2, null, null]);
});

test("PoE1 offers no exalted for gear, and a saved exalted counts as any currency there", async () => {
  const { w, service, show } = setup();
  w.settings.currency = "exalted";
  await show(1, RING);
  assert.deepEqual([w.view().search!.currencies, w.view().search!.currency], [["any", "chaos", "divine"], "any"]);
  service.act({ id: 1, do: "trade" });
  assert.ok(!decodeURIComponent(w.opened[0]!).includes("trade_filters"));
  const two = setup({ game: "poe2" });
  await two.show(1, "Item Class: Rings\nRarity: Rare\nDoom Loop\nGold Ring\n--------\nItem Level: 80\n--------\n+125 to maximum Life");
  assert.deepEqual([two.w.view().search!.currencies, two.w.view().unit], [["any", "exalted", "chaos", "divine"], "exalted"]);
});

test("a unique's old ticks don't narrow its own search: they come back only with their answer", async () => {
  const { w, service, show } = setup();
  await show(1, GOLDRIM);
  const row = w.view().search!.rows.findIndex((r) => r.searchable);
  service.act({ id: 1, do: "tick", row, on: true });
  service.act({ id: 1, do: "search" });
  await settle();
  assert.equal(w.view().search!.answer!.stats, 1);
  await show(2, GOLDRIM); // answered a moment ago: the ticks and their listings
  assert.deepEqual([w.view().search!.rows[row]!.on, w.view().search!.answer!.stats, w.searches.length], [true, 1, 2]);
  service.act({ id: 2, do: "league", index: 1 });
  await show(3, GOLDRIM);
  assert.deepEqual([w.view().search!.rows[row]!.on, w.view().search!.answer!.stats, w.searches.length], [false, 0, 3]);
  assert.deepEqual((JSON.parse(w.searches[2]!.body) as { query: unknown }).query, (JSON.parse(w.searches[0]!.body) as { query: unknown }).query);
  // A rare isn't searched by itself, so it keeps its ticks.
  await show(4, RING);
  service.act({ id: 4, do: "tick", row: 1, on: false });
  service.act({ id: 4, do: "search" });
  await settle();
  service.act({ id: 4, do: "league", index: 0 });
  await show(5, RING);
  assert.deepEqual([w.view().search!.rows[1]!.on, w.view().search!.answer], [false, null]);
});

test("typing ends when another program comes to the front, not because one did before the click", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  service.frontIs("PoEssential.exe");
  w.front = "chrome.exe"; // changed since the last look
  service.act({ id: 1, do: "type", row: 0 });
  w.keys.get("8")!();
  service.frontIs("chrome.exe");
  service.frontIs("chrome.exe");
  assert.deepEqual([w.view().search!.typing?.text, w.keys.size > 0], ["8", true]);
  service.frontIs("notepad.exe");
  assert.deepEqual([w.view().search!.typing, w.keys.size, w.view().search!.rows[0]!.min], [null, 0, 8]);
});

test("no connection and no known league: the pop-up says so, and names it only while nothing can be picked", async () => {
  const off = setup({ list: null });
  off.w.offline = true;
  await off.show(1, RING);
  assert.deepEqual([off.w.view().league, off.w.view().leaguesLoading, off.w.view().leaguesFailed], [null, false, true]);
  assert.equal(off.w.searches.length, 0);
  // The exchange knows the leagues: the player can pick one.
  const some = setup({ list: null });
  await some.show(1, RING);
  assert.deepEqual([some.w.view().league, some.w.view().leaguesFailed], [null, undefined]);
  // A saved league is enough.
  const saved = setup({ list: null, league: "Covens" });
  saved.w.offline = true;
  await saved.show(1, RING);
  assert.equal(saved.w.view().leaguesFailed, undefined);
});

test("another margin moves the minimums that weren't set by hand, is kept, and marks the listings out of date", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "search" });
  await settle();
  const before = w.view().search!.rows.map((r) => r.min);
  const big = w.view().search!.rows.findIndex((r) => r.value !== null && r.value >= 20);
  const other = w.view().search!.rows.findIndex((r, i) => i !== big && r.value !== null && r.value >= 20);
  service.act({ id: 1, do: "min", row: other, value: 33 });
  service.act({ id: 1, do: "margin", index: 0 });
  const s = w.view().search!;
  assert.equal(s.margin, 0);
  assert.equal(w.settings.margin, 0);
  assert.equal(s.rows[big]!.min, s.rows[big]!.value);
  assert.notEqual(s.rows[big]!.min, before[big]);
  assert.equal(s.rows[other]!.min, 33);
  assert.equal(s.answer!.stale, true);
  for (const index of [-1, 3, NaN, "0", undefined]) service.act({ id: 1, do: "margin", index });
  assert.equal(w.settings.margin, 0);
});

test("a rare can be searched as a base instead: other rows, nothing sent until Search, and back again", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  const stats = w.view().search!.rows;
  assert.deepEqual([w.view().search!.by, w.view().search!.canChoose], ["stats", true]);
  service.act({ id: 1, do: "by", by: "base" });
  const s = w.view().search!;
  assert.deepEqual([s.by, s.onlyBase, s.rows[0]!.name, s.canSearch, w.searches.length], ["base", null, "Item level", true, 0]);
  // The margin is for stats: an item level stays.
  service.act({ id: 1, do: "margin", index: 2 });
  assert.equal(w.view().search!.rows[0]!.min, s.rows[0]!.min);
  service.act({ id: 1, do: "search" });
  await settle();
  const sent = JSON.parse(w.searches[0]!.body).query;
  assert.ok(sent.type);
  assert.deepEqual(sent.stats, [{ type: "and", filters: [] }]);
  service.act({ id: 1, do: "margin", index: 1 });
  service.act({ id: 1, do: "by", by: "stats" });
  assert.deepEqual(w.view().search!.rows.map((r) => r.name), stats.map((r) => r.name));
  assert.equal(w.view().search!.answer!.stale, true);
  for (const by of ["__proto__", 1, null]) service.act({ id: 1, do: "by", by });
  assert.equal(w.view().search!.by, "stats");
});

test("another margin picked without searching again: the item opens with that margin's minimums", async () => {
  const { w, service, show } = setup();
  await show(1, RING);
  service.act({ id: 1, do: "search" });
  await settle();
  service.act({ id: 1, do: "margin", index: 2 });
  const mins = w.view().search!.rows.map((r) => r.min);
  await show(2, RING);
  assert.deepEqual(w.view().search!.rows.map((r) => r.min), mins);
  assert.equal(w.view().search!.margin, 20);
});
