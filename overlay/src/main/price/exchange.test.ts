import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { exchangeIds, setGame } from "@poe-build-checker/importer";
import { ExchangePrices, lastFullHour, parseHour, sampleHours } from "./exchange.js";

const C = "Metadata/Items/Currency/";
const [EX, CHAOS, DIV] = [`${C}CurrencyAddModToRare`, `${C}CurrencyRerollRare`, `${C}CurrencyModValues`];
const GEM = "Metadata/Items/Gems/SkillGemUncut13";
const market = (a: string, na: number, b: string, nb: number, league = "Test League") => ({ league, market_pair: [a, b], volume_traded: { [a]: na, [b]: nb } });
const NOW = 1798457400_000; // 11:30 UTC
const LATEST = 1798452000;

/** The hourly files, by hour; a missing one is a 404, and `offline` fails every request. */
function feed(hours: Record<number, unknown[]>) {
  const f = { asked: [] as number[], offline: false };
  const fetch = async (url: string) => {
    if (f.offline) throw new Error("net::ERR_INTERNET_DISCONNECTED");
    const hour = Number(/\/(\d+)$/.exec(url)![1]);
    f.asked.push(hour);
    const markets = hours[hour];
    return new Response(markets ? JSON.stringify({ markets }) : "gone", { status: markets ? 200 : 404 });
  };
  return { f, fetch };
}
const dir = () => mkdtempSync(join(tmpdir(), "price-hours-"));

test("the last full hour, once it's surely published", () => {
  assert.equal(lastFullHour(NOW), LATEST);
  assert.equal(lastFullHour(NOW - 10 * 60_000), LATEST - 3600);
});

test("average price, number traded and the week's change", async () => {
  const week = sampleHours(LATEST);
  assert.equal(week.length, 7);
  const { f, fetch } = feed({ [LATEST]: [market(GEM, 200, EX, 100), market(EX, 1680, CHAOS, 100)], [week[0]!]: [market(EX, 25, GEM, 100)] });
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW });
  assert.equal(await x.loadPrice([GEM], "Test League"), "ok");
  assert.deepEqual(f.asked, [LATEST]);
  await x.loadWeek();
  assert.equal(f.asked.length, 8);
  const p = x.price([GEM], "test league")!;
  assert.deepEqual([p.price, p.unit, p.hour, p.traded], [0.5, "exalted", LATEST, 200]);
  assert.deepEqual(p.points.map((y) => y.price), [0.25, null, null, null, null, null, null, 0.5]);
  assert.deepEqual(p.change, { pct: 100, days: 7 });
  assert.deepEqual(x.rates("Test League"), { hour: LATEST, rates: { exalted: 1, chaos: 16.8 } });
});

test("goes through divine without a market in exalted, and shows exalted itself in chaos", async () => {
  const { fetch } = feed({ [LATEST]: [market(GEM, 4, DIV, 2), market(DIV, 1, EX, 300), market(CHAOS, 10, EX, 200)] });
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW });
  await x.loadPrice([GEM], "Test League");
  assert.equal(x.price([GEM], "Test League")?.price, 150);
  assert.deepEqual([x.price([EX], "Test League")?.price, x.unitFor([EX])], [0.05, "chaos"]);
});

test("steps back at most six hours, and keeps hours on disk", async () => {
  const { f, fetch } = feed({ [LATEST]: [], [LATEST - 3600]: [market(GEM, 1, EX, 3)], [LATEST - 6 * 3600]: [market(GEM, 1, EX, 9, "Old League")] });
  const at = dir();
  const x = new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW });
  await x.loadPrice([GEM], "Test League");
  assert.deepEqual(f.asked, [LATEST, LATEST - 3600]);
  assert.equal(x.price([GEM], "Test League")?.hour, LATEST - 3600);
  await x.loadPrice([GEM], "Old League");
  assert.equal(Math.min(...f.asked), LATEST - 5 * 3600);
  assert.equal(x.price([GEM], "Old League"), undefined);
  // Started again, offline, three hours later: the saved price, with its hour.
  f.offline = true;
  const later = new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW + 8 * 3600_000 });
  assert.equal(await later.loadPrice([GEM], "Test League"), "offline");
  assert.equal(later.price([GEM], "Test League"), undefined);
  assert.equal(later.price([GEM], "Test League", true)?.hour, LATEST - 3600);
});

test("odd data is dropped", () => {
  assert.equal(parseHour(null, 0), undefined);
  assert.equal(parseHour({ markets: "x" }, 0), undefined);
  const hour = parseHour({ markets: [null, {}, market(GEM, 0, EX, 5), market(GEM, -1, EX, 5), market("../x", 1, EX, 5), { league: "a/b", market_pair: [GEM, EX], volume_traded: { [GEM]: 1, [EX]: 1 } }, { ...market(GEM, 1, EX, 1), volume_traded: null }] }, 0);
  assert.equal(hour?.leagues.size, 0);
});

// ---- Cut from two real hourly files (28 December 2026): "Conquerors of Wraeclast" (PoE2) and "Covens"
// (PoE1), the trades of a few items. The files name no players.
const [GEM19, MIRROR, CHROMATIC] = ["Metadata/Items/Gems/SkillGemUncut19", `${C}CurrencyDuplicate`, `${C}CurrencyRerollSocketColours`];
const POE2_HOUR = [
  market(GEM, 21, CHAOS, 8), market(GEM, 0, DIV, 0), market(GEM, 223, EX, 196), market(CHAOS, 0, MIRROR, 0), market(CHAOS, 7325143, DIV, 363382), market(CHAOS, 74398, EX, 1293295),
  market(CHAOS, 1942, GEM19, 1812), market(MIRROR, 51, DIV, 135942), market(MIRROR, 0, EX, 0), market(DIV, 12652, EX, 4286020), market(DIV, 25, GEM19, 329), market(EX, 20562, GEM19, 2037),
];
const POE1_HOUR = [market(CHROMATIC, 11591, CHAOS, 21642), market(CHROMATIC, 3808, DIV, 44), market(CHAOS, 364381, DIV, 1907), market(CHAOS, 4268, EX, 4343), market(MIRROR, 9, DIV, 11930), market(DIV, 18, EX, 3070)];
const near = (a: number | undefined, b: number) => assert.ok(a !== undefined && Math.abs(a / b - 1) < 1e-6, `${a} isn't ${b}`);

test("real hours, both games: prices, the orbs themselves, and a mirror that only trades for divines", async () => {
  // Item, and by hand: its price, the unit, and how many were traded for the three orbs together.
  const cases: ["poe1" | "poe2", unknown[], [string, number, string, number][]][] = [
    ["poe2", POE2_HOUR, [
      [GEM, 196 / 223, "exalted", 223 + 21],
      [GEM19, 20562 / 2037, "exalted", 2037 + 1812 + 329],
      [MIRROR, (135942 / 51) * (4286020 / 12652), "exalted", 51],
      [EX, 74398 / 1293295, "chaos", 1293295 + 4286020],
      [CHAOS, 1293295 / 74398, "exalted", 74398 + 7325143],
      [DIV, 4286020 / 12652, "exalted", 12652 + 363382],
    ]],
    ["poe1", POE1_HOUR, [
      [CHROMATIC, 21642 / 11591, "chaos", 11591 + 3808],
      [MIRROR, (11930 / 9) * (364381 / 1907), "chaos", 9],
      [EX, 4268 / 4343, "chaos", 4343 + 3070],
      [CHAOS, 1907 / 364381, "divine", 364381 + 4268],
      [DIV, 364381 / 1907, "chaos", 1907 + 18],
    ]],
  ];
  for (const [game, markets, items] of cases) {
    const { fetch } = feed({ [LATEST]: markets });
    const x = new ExchangePrices({ game, dir: dir(), fetch, now: () => NOW });
    await x.loadLatest();
    for (const [id, price, unit, traded] of items) {
      const p = x.price([id], "Test League");
      near(p?.price, price);
      assert.deepEqual([p?.unit, p?.traded, p?.hour, p?.change], [unit, traded, LATEST, undefined], id);
    }
  }
});

test("the week's change, up and down, and since the league began", async () => {
  const week = sampleHours(LATEST);
  const at = async (hours: Record<number, unknown[]>) => {
    const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch: feed({ [LATEST]: [market(GEM, 100, EX, 50)], ...hours }).fetch, now: () => NOW });
    await x.loadPrice([GEM], "Test League");
    await x.loadWeek();
    return x.price([GEM], "Test League")!;
  };
  assert.deepEqual((await at({ [week[0]!]: [market(GEM, 100, EX, 200)] })).change, { pct: -75, days: 7 });
  const young = await at({ [week[4]!]: [market(GEM, 100, EX, 40)], [week[5]!]: [market(GEM, 0, EX, 0)] });
  assert.equal(young.change!.days, 3);
  near(young.change!.pct, 25);
  assert.deepEqual(young.points.map((p) => p.price), [null, null, null, null, 0.4, null, null, 0.5]);
  assert.equal((await at({})).change, undefined);
});

test("the sampled hours: one a day at the same time, all before the price", () => {
  for (let h = 0; h < 48; h++) {
    const latest = LATEST + h * 3600;
    const week = sampleHours(latest);
    assert.equal(new Set(week.map((s) => s % 86400)).size, 1);
    assert.ok(week.every((s, i) => s < latest && (i === 0 || s - week[i - 1]! === 86400)), String(h));
  }
});

test("just after an hour ends, it isn't asked for yet: its address could stay \"not found\" for long", async () => {
  const noon = 1798459200; // 12:00 UTC
  for (const [minutes, expected] of [[0, noon - 7200], [1, noon - 7200], [24, noon - 7200], [25, noon - 3600], [59, noon - 3600]] as const) {
    const { f, fetch } = feed({ [expected]: [market(GEM, 1, EX, 1)] });
    await new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => (noon + minutes * 60) * 1000 }).loadPrice([GEM], "Test League");
    assert.deepEqual(f.asked, [expected], `${minutes} minutes past`);
  }
});

test("a missing hour: the one before it is used, and it isn't asked for again for ten minutes", async () => {
  const hours: Record<number, unknown[]> = { [LATEST - 3600]: [market(GEM, 1, EX, 3)] };
  const { f, fetch } = feed(hours);
  let now = NOW;
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => now });
  assert.equal(await x.loadPrice([GEM], "Test League"), "ok");
  assert.equal(x.price([GEM], "Test League")?.hour, LATEST - 3600);
  now += 9 * 60_000;
  await x.loadPrice([GEM], "Test League");
  assert.equal(f.asked.length, 2);
  now += 2 * 60_000;
  hours[LATEST] = [market(GEM, 1, EX, 4)];
  await x.loadPrice([GEM], "Test League");
  assert.equal(x.price([GEM], "Test League")?.price, 4);
});

test("no trades anywhere: exactly six hours are asked for, and the week isn't guessed from", async () => {
  const seven = Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [LATEST - i * 3600, [market(GEM, 0, EX, 0), market(CHAOS, 1, EX, 9)]]));
  const { f, fetch } = feed({ ...seven, [LATEST - 6 * 3600]: [market(GEM, 5, EX, 5)] });
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW });
  assert.equal(await x.loadPrice([GEM], "Test League"), "ok"); // the hours came, without this item
  assert.deepEqual(f.asked, [0, 1, 2, 3, 4, 5].map((i) => LATEST - i * 3600));
  assert.equal(x.price([GEM], "Test League"), undefined);
});

test("only the past day's saved hours count offline, and none is no price", async () => {
  const { f, fetch } = feed({ [LATEST]: [market(GEM, 2, EX, 3)] });
  const at = dir();
  await new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW }).loadLatest();
  f.offline = true;
  const later = async (hours: number) => {
    const x = new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW + hours * 3600_000 });
    assert.equal(await x.loadPrice([GEM], "Test League"), hours ? "offline" : "ok");
    return x.price([GEM], "Test League", true)?.hour;
  };
  assert.deepEqual([await later(0), await later(20), await later(24)], [LATEST, LATEST, undefined]);
  const empty = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW });
  assert.equal(await empty.loadPrice([GEM], "Test League"), "offline");
  assert.equal(empty.price([GEM], "Test League", true), undefined);
  // Back online: asked for at once.
  f.offline = false;
  assert.equal(await empty.loadPrice([GEM], "Test League"), "ok");
});

test("a broken saved hour is downloaded again; a folder that can't be written to only costs the saving", async () => {
  for (const text of ["", "{", "null", "[]", "5", '{"leagues":5}', '{"leagues":{"Test League":null}}', `{"leagues":{"Test League":{"${GEM}":[null]}}}`, `{"leagues":{"Test League":{"${GEM}":[["exalted","2",1]]}}}`, `{"leagues":{"Test League":{"${GEM}":[["gold",2,1]]}}}`]) {
    const at = dir();
    writeFileSync(join(at, `${LATEST}.json`), text);
    const { f, fetch } = feed({ [LATEST]: [market(GEM, 2, EX, 3)] });
    const x = new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW });
    await x.loadPrice([GEM], "Test League");
    const p = x.price([GEM], "Test League");
    // Readable but empty of this item: no price from it, never a wrong one.
    assert.ok(f.asked.includes(LATEST) ? p?.price === 1.5 : p === undefined, text);
  }
  const file = join(dir(), "a-file");
  writeFileSync(file, "");
  const x = new ExchangePrices({ game: "poe2", dir: file, fetch: feed({ [LATEST]: [market(GEM, 2, EX, 3)] }).fetch, now: () => NOW });
  assert.equal(await x.loadPrice([GEM], "Test League"), "ok");
  assert.equal(x.price([GEM], "Test League")?.price, 1.5);
});

test("odd league names, kept apart and through the disk", async () => {
  const names = ["Don't Panic (PL12345)", "A & B: C, D!", "Überliga №5", "__proto__", "constructor", "[DNT] x"];
  const { fetch } = feed({ [LATEST]: names.map((n, i) => market(GEM, 1, EX, i + 1, n)) });
  const at = dir();
  await new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW }).loadLatest();
  const saved = new ExchangePrices({ game: "poe2", dir: at, fetch: feed({}).fetch, now: () => NOW });
  assert.deepEqual(names.map((n) => saved.price([GEM], n.toUpperCase())?.price), [1, 2, 3, 4, 5, 6]);
  assert.equal(saved.price([GEM], "toString"), undefined);
  assert.equal(saved.rates("toString"), undefined);
});

test("a name shared by several ids: the one that's traded", async () => {
  const [a, b, c] = ["Metadata/Items/Pinnacle/PinnacleKey2", "Metadata/Items/Pinnacle/BurningMonolithKey2", "Metadata/Items/Pinnacle/Other"];
  const { fetch } = feed({ [LATEST]: [market(a!, 0, EX, 0), market(b!, 40, EX, 80), market(c!, 1, EX, 900)] });
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW });
  await x.loadLatest();
  for (const ids of [[a!, b!, c!], [c!, b!, a!]]) assert.deepEqual([x.price(ids, "Test League")?.price, x.price(ids, "Test League")?.traded], [2, 40]);
  assert.equal(x.price([a!], "Test League"), undefined);
  assert.equal(x.price([], "Test League"), undefined);
});

test("numbers and types that can't be: dropped, and no price is infinite", () => {
  const bad = [["2", 1], [2, "1"], [NaN, 1], [null, 1], [-1, -1], [{}, []], [true, true]] as unknown as [number, number][];
  for (const [n, paid] of bad) assert.equal(parseHour({ markets: [market(GEM, n, EX, paid)] }, 0)?.leagues.size, 0, JSON.stringify([n, paid]));
  const odd = [5, "x", { league: "L", market_pair: "ab", volume_traded: {} }, { league: "L", market_pair: [GEM, EX, DIV], volume_traded: { [GEM]: 1, [EX]: 1 } }, { league: "x".repeat(61), market_pair: [GEM, EX], volume_traded: { [GEM]: 1, [EX]: 1 } }, { league: "L", market_pair: ["__proto__", EX], volume_traded: { [EX]: 1 } }];
  assert.equal(parseHour({ markets: odd }, 0)?.leagues.size, 0);
  assert.equal(({} as Record<string, unknown>).league, undefined);
});

test("at most three downloads at once, and one hour is only downloaded once", async () => {
  let open = 0;
  let most = 0;
  const asked: string[] = [];
  const fetch = async (url: string) => {
    asked.push(url);
    most = Math.max(most, ++open);
    await new Promise((r) => setImmediate(r));
    open--;
    return new Response(JSON.stringify({ markets: [market(CHAOS, 1, EX, 9)] }));
  };
  const x = new ExchangePrices({ game: "poe1", dir: dir(), fetch, now: () => NOW });
  await Promise.all([x.loadWeek(), x.loadWeek(), x.loadLatest(), x.loadLatest()]);
  assert.deepEqual([most, asked.length, new Set(asked).size], [3, 8, 8]);
  assert.equal(asked.find((u) => u.endsWith(String(LATEST))), `https://web.poecdn.com/api/currency-exchange/${LATEST}`);
  assert.ok(asked.every((u) => /^https:\/\/web\.poecdn\.com\/api\/currency-exchange\/\d+$/.test(u))); // never which item
});

test("an endless hourly file is given up on", async () => {
  let chunks = 0;
  const piece = new Uint8Array(1024 * 1024).fill(32);
  const fetch = async () => new Response(new ReadableStream<Uint8Array>({ pull: (c) => (++chunks > 40 ? c.close() : c.enqueue(piece)) }));
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW });
  assert.equal(await x.loadLatest(), "failed");
  assert.ok(chunks <= 19, `${chunks} MB read`);
});

test("saved hours are cleared out: a day of them, and the week's samples", async () => {
  const at = dir();
  const { fetch } = feed({ [LATEST]: [market(GEM, 1, EX, 1)] });
  const week = sampleHours(LATEST);
  for (const h of [LATEST - 5 * 3600, LATEST - 39 * 3600, LATEST - 30 * 86400, week[0]!, week[0]! - 7 * 86400]) writeFileSync(join(at, `${h}.json`), '{"leagues":{}}');
  writeFileSync(join(at, "notes.txt"), "not ours");
  await new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW }).loadLatest();
  assert.deepEqual(readdirSync(at).sort(), [`${week[0]}.json`, `${LATEST - 5 * 3600}.json`, `${LATEST}.json`, "notes.txt"].sort());
  assert.ok(existsSync(join(at, "notes.txt")));
});

test("rates: a saved hour of the last day will do, an older one won't", async () => {
  const at = dir();
  const { f, fetch } = feed({ [LATEST]: POE2_HOUR });
  await new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW }).loadLatest();
  f.offline = true;
  const rates = (hours: number, league = "Test League") => new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW + hours * 3600_000 }).rates(league);
  assert.equal(rates(23)?.hour, LATEST);
  near(rates(0)?.rates.chaos, 1293295 / 74398);
  near(rates(0)?.rates.divine, 4286020 / 12652);
  assert.deepEqual([rates(24), rates(0, "Other League")], [undefined, undefined]);
});

test("what a divine buys, in both games, and an item's price in divines at the same rate", async () => {
  for (const game of ["poe1", "poe2"] as const) {
    const { f, fetch } = feed({ [LATEST]: [market(DIV, 10, EX, 3000), market(DIV, 10, CHAOS, 200), market(GEM, 100, EX, 60_000), market(GEM, 100, CHAOS, 4000)], [LATEST - 3600]: [] });
    const x = new ExchangePrices({ game, dir: dir(), fetch, now: () => NOW });
    assert.equal(x.divineRate("Test League"), undefined);
    await x.loadPrice([GEM], "Test League");
    assert.deepEqual(x.divineRate("test league"), { hour: LATEST, buys: { exalted: 300, chaos: 20 } });
    assert.equal(x.price([GEM], "Test League")?.divine, 2);
    for (const orb of [EX, CHAOS, DIV]) assert.equal(x.price([orb], "Test League")?.divine, undefined);
    assert.equal(x.divineRate("Other League"), undefined);
    assert.deepEqual(f.asked, [LATEST]);
  }
});

test("without divine trades there is no rate, and a price stays without one", async () => {
  const { fetch } = feed({ [LATEST]: [market(GEM, 100, EX, 50)] });
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW });
  await x.loadPrice([GEM], "Test League");
  assert.equal(x.divineRate("Test League"), undefined);
  assert.equal("divine" in x.price([GEM], "Test League")!, false);
});

test("a feed that asks to slow down isn't asked for the next hours at once", async () => {
  let asked = 0;
  const fetch = async () => (asked++, new Response("", { status: 429, headers: { "Retry-After": "60" } }));
  await new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => NOW }).loadPrice([GEM], "Test League");
  assert.equal(asked, 1);
});

test("a failed feed is left alone for as long as it says, else a minute; then the same hour is asked for", async () => {
  for (const [no, wait] of [[() => new Response("", { status: 429, headers: { "Retry-After": "300" } }), 300_000], [() => new Response("", { status: 503 }), 60_000], [() => new Response("<html>"), 60_000]] as const) {
    let now = NOW;
    let asked = 0;
    let works = false;
    const fetch = async () => (asked++, works ? new Response(JSON.stringify({ markets: [market(GEM, 10, EX, 5)] })) : no());
    const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => now });
    assert.equal(await x.loadPrice([GEM], "Test League"), "failed");
    works = true;
    now += wait - 1;
    assert.equal(await x.loadPrice([GEM], "Test League"), "failed");
    await x.loadWeek();
    assert.equal(asked, 1);
    now += 1;
    assert.equal(await x.loadPrice([GEM], "Test League"), "ok");
    assert.equal(x.price([GEM], "Test League")?.price, 0.5);
  }
});

test("a price isn't taken from a handful of trades when hundreds were made in another currency", async () => {
  // Real, PoE1 Covens, 28 December 2026: Tempering Orbs, one sold for 201 chaos, 51 for 132 divines (494 chaos each).
  const ORB = `${C}CurrencyHeistWeaponEnchant`;
  const x = new ExchangePrices({ game: "poe1", dir: dir(), fetch: feed({ [LATEST]: [market(ORB, 1, CHAOS, 201), market(ORB, 51, DIV, 132), market(CHAOS, 364381, DIV, 1907)] }).fetch, now: () => NOW });
  await x.loadLatest();
  const p = x.price([ORB], "Test League")!;
  assert.ok(p.price > 400, `${p.price} from ${p.traded} traded`);
  assert.deepEqual([p.traded, p.thin], [52, undefined]);
});

test("the display unit's market counts from 5% of what was sold; under ten sold is thin", async () => {
  const price = async (...markets: unknown[]) => {
    const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch: feed({ [LATEST]: [...markets, market(CHAOS, 100, EX, 2000)] }).fetch, now: () => NOW });
    await x.loadLatest();
    const p = x.price([GEM], "Test League")!;
    return [p.price, p.traded, p.thin];
  };
  assert.deepEqual(await price(market(GEM, 5, EX, 50), market(GEM, 95, CHAOS, 95)), [10, 100, true]);
  assert.deepEqual(await price(market(GEM, 4, EX, 40), market(GEM, 96, CHAOS, 96)), [20, 100, undefined]);
  assert.deepEqual(await price(market(GEM, 9, EX, 90)), [10, 9, true]);
  assert.deepEqual(await price(market(GEM, 10, EX, 100)), [10, 10, undefined]);
  // Sold for divines, which nothing converts: not counted.
  assert.deepEqual(await price(market(GEM, 10, EX, 100), market(GEM, 5000, DIV, 1)), [10, 10, undefined]);
});

test("every id the app knows a name for can come out of the feed", () => {
  setGame("poe2");
  for (const name of ["Uncut Skill Gem (Level 13)", "Legacy of Mjölner", "Legacy of The Knight-errant"]) {
    const [id] = exchangeIds(name);
    const hour = parseHour({ markets: [market(id!, 1, EX, 5)] }, 0);
    assert.deepEqual([...hour!.leagues.get("test league")?.markets.keys() ?? []], [id], name);
  }
  assert.equal(parseHour({ markets: [market("Metadata/Items/SoulCores/Un-known", 1, EX, 5)] }, 0)!.leagues.size, 0);
});

test("a price saved hours ago doesn't end the search: the newer hours in between are asked for", async () => {
  const hours: Record<number, unknown[]> = { [LATEST - 3 * 3600]: [market(GEM, 1, EX, 3)], [LATEST]: [market(CHAOS, 1, EX, 9)], [LATEST - 3600]: [market(GEM, 1, EX, 5)] };
  const { f, fetch } = feed(hours);
  let now = NOW - 3 * 3600_000;
  const x = new ExchangePrices({ game: "poe2", dir: dir(), fetch, now: () => now });
  await x.loadPrice([GEM], "Test League");
  now = NOW;
  assert.equal(await x.loadPrice([GEM], "Test League"), "ok");
  assert.deepEqual(f.asked, [LATEST - 3 * 3600, LATEST, LATEST - 3600]);
  assert.deepEqual([x.price([GEM], "Test League")?.hour, x.price([GEM], "Test League")?.price], [LATEST - 3600, 5]);
});

test("a pair repeated tens of thousands of times is one market, and priced at once", async () => {
  const { fetch } = feed({ [LATEST]: Array.from({ length: 50_000 }, () => market(DIV, 1, CHAOS, 20)) });
  const at = dir();
  const x = new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW });
  await x.loadLatest();
  for (const prices of [x, new ExchangePrices({ game: "poe2", dir: at, fetch, now: () => NOW })]) {
    const t = performance.now();
    assert.equal(prices.price([DIV], "Test League"), undefined); // nothing leads to exalted
    assert.deepEqual([prices.price([EX], "Test League"), prices.rates("Test League")], [undefined, undefined]);
    assert.ok(performance.now() - t < 2000);
  }
  // The same pair twice counts together.
  const two = parseHour({ markets: [market(GEM, 100, EX, 50), market(GEM, 300, EX, 50)] }, LATEST)!;
  assert.deepEqual(two.leagues.get("test league")!.markets.get(GEM), [["exalted", 400, 100]]);
});

test("fifty thousand trades of one item are read at once", () => {
  const markets = Array(50_000).fill(market(GEM, 1, EX, 2));
  const t = performance.now();
  assert.deepEqual(parseHour({ markets }, 0)!.leagues.get("test league")!.markets.get(GEM), [["exalted", 50_000, 100_000]]);
  assert.ok(performance.now() - t < 1000, `${Math.round(performance.now() - t)} ms`);
});
