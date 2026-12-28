import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseListings, TradeSearch, waitFrom } from "./tradeSearch.js";

const NOW = 1_800_000_000_000;
const listing = (amount: unknown, currency: unknown) => ({ id: "a", listing: { indexed: "2026-12-28T10:00:00Z", price: { type: "~b/o", amount, currency }, account: { name: "Seller" } } });
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), init);
const Q = { query: { status: { option: "any" } } };
const yes = () => true;

/** A made-up trade site: `answers` are taken in order. */
function site(...answers: (Response | Error)[]) {
  const s = { asked: [] as string[], now: NOW };
  const file = join(mkdtempSync(join(tmpdir(), "trade-")), "limits.json");
  const fetch = async (url: string) => {
    s.asked.push(url);
    const a = answers.shift();
    if (!a || a instanceof Error) throw a ?? new Error("nothing left to answer");
    return a;
  };
  const make = () => new TradeSearch({ game: "poe2", file, fetch, now: () => s.now });
  return { s, make };
}
const found = (n = 2, headers = {}) => json({ id: "Abc123", result: Array.from({ length: n }, (_, i) => `f${i}`), total: 38 }, { headers });

test("one search asks for at most ten listings, and is answered from the cache for five minutes", async () => {
  const { s, make } = site(found(25), json({ result: [listing(5, "exalted"), null, listing(1, "chaos")] }), found(0));
  const t = make();
  const out = await t.search("k", "My League", Q, yes);
  assert.ok(out.ok);
  assert.deepEqual(out.answer.listings.map((l) => [l.amount, l.currency]), [[5, "exalted"], [1, "chaos"]]);
  assert.equal(out.answer.total, 38);
  assert.match(s.asked[0]!, /\/api\/trade2\/search\/poe2\/My%20League$/);
  assert.equal(/fetch\/([^?]+)/.exec(s.asked[1]!)![1]!.split(",").length, 10);
  assert.ok((await t.search("k", "My League", Q, yes)).ok);
  assert.equal(s.asked.length, 2);
  s.now += 5 * 60_000;
  assert.equal(t.cached("k"), undefined);
  assert.ok((await t.search("k", "My League", Q, yes)).ok); // no listings: one request
  assert.equal(s.asked.length, 3);
});

test("a wait the site asks for stops everything, also after a restart", async () => {
  const { s, make } = site(new Response("slow down", { status: 429, headers: { "Retry-After": "45" } }), found(0));
  assert.deepEqual(await make().search("k", "L", Q, yes), { ok: false, why: "stopped" });
  const again = make();
  assert.deepEqual(again.block(), { why: "wait", until: NOW + 45_000 });
  await again.search("k", "L", Q, yes);
  assert.equal(s.asked.length, 1);
  assert.equal(again.clickOnly, false);
  s.now += 45_000;
  assert.ok((await again.search("k", "L", Q, yes)).ok);
});

test("a refusal cools down for five minutes, and clicks are needed until a search works", async () => {
  for (const no of [new Response("<html>Attention", { status: 200 }), json({ error: 1 }, { status: 403 }), new Error("Attempted to redirect, but redirect policy was 'error'")]) {
    const { s, make } = site(no, found(0));
    await make().search("k", "L", Q, yes);
    const t = make();
    assert.deepEqual([t.block(), t.clickOnly], [{ why: "refused", until: NOW + 300_000 }, true]);
    s.now += 300_000;
    assert.equal(t.clickOnly, true);
    assert.ok((await t.search("k", "L", Q, yes)).ok);
    assert.equal(t.clickOnly, false);
  }
});

test("a newer item: a queued search isn't sent, a sent one doesn't ask for listings", async () => {
  const { s, make } = site(found(), json({ result: [listing(5, "exalted")] }));
  const t = make();
  let wanted = true;
  const first = t.search("a", "L", Q, () => wanted);
  const second = t.search("b", "L", Q, () => false);
  await Promise.resolve().then(() => (wanted = false));
  assert.deepEqual([await first, await second], [{ ok: false, why: "superseded" }, { ok: false, why: "superseded" }]);
  assert.equal(s.asked.length, 1);
  assert.ok((await t.search("a", "L", Q, yes)).ok); // the search is kept: only its listings are asked for
  assert.equal(s.asked.length, 2);
});

test("rate-limit headers: an active restriction, and stopping before a window is full", () => {
  const h = (state: string) => new Headers({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": "8:10:60,15:60:120", "X-Rate-Limit-Ip-State": state });
  assert.deepEqual(waitFrom(h("1:10:0,1:60:0"), [NOW], NOW), { ms: 0, all: false });
  assert.deepEqual(waitFrom(h("9:10:60,9:60:0"), [NOW], NOW), { ms: 60_000, all: true });
  assert.deepEqual(waitFrom(h("7:10:0,7:60:0"), [NOW], NOW), { ms: 10_000, all: false });
  assert.deepEqual(waitFrom(h("7:10:0,7:60:0"), [NOW - 4000, ...Array(6).fill(NOW)], NOW), { ms: 6000, all: false });
  assert.deepEqual(waitFrom(new Headers({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": "junk" }), [], NOW), { ms: 0, all: false });
});

test("failures say what happened; odd listings are dropped", async () => {
  const t = site(json({ error: { message: "Unknown stat" } }, { status: 400 }), new Error("net::ERR_INTERNET_DISCONNECTED")).make();
  assert.deepEqual(await t.search("a", "L", Q, yes), { ok: false, why: "failed" });
  assert.deepEqual(await t.search("a", "L", Q, yes), { ok: false, why: "offline" });
  assert.equal(parseListings({ result: "x" }), undefined);
  assert.deepEqual(parseListings({ result: [listing("5", "exalted"), listing(5, "<b>"), listing(-1, "chaos"), listing(Infinity, "chaos"), {}] }), []);
});

// ---- Waits and refusals. All answers here are made up.
const limits = (state: string, rules = "8:10:60,15:60:120") => ({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": rules, "X-Rate-Limit-Ip-State": state });
const tooMany = (headers = {}) => new Response("", { status: 429, headers });

test("a 429: Retry-After when it's a number of seconds, the longer of it and the headers, else a minute", async () => {
  const waits: [Record<string, string>, number][] = [
    [{}, 60],
    [{ "Retry-After": "45" }, 45],
    [{ "Retry-After": "Wed, 28 Dec 2026 12:00:00 GMT" }, 60],
    [{ "Retry-After": "-5" }, 60],
    [{ "Retry-After": "NaN" }, 60],
    [{ "Retry-After": "" }, 60],
    [{ "Retry-After": "99999999999" }, 24 * 3600],
    [{ "Retry-After": "30", ...limits("9:10:0,16:60:120") }, 120],
  ];
  for (const [headers, seconds] of waits) {
    const t = site(tooMany(headers)).make();
    assert.deepEqual(await t.search("k", "L", Q, yes), { ok: false, why: "stopped" });
    assert.deepEqual([t.block(), t.clickOnly], [{ why: "wait", until: NOW + seconds * 1000 }, false], JSON.stringify(headers));
  }
});

test("an active restriction on a search that worked: its listings aren't asked for until it's over, then without a second search", async () => {
  const { s, make } = site(found(2, limits("9:10:60,9:60:0")), json({ result: [listing(5, "exalted")] }));
  const t = make();
  assert.deepEqual(await t.search("k", "L", Q, yes), { ok: false, why: "stopped" });
  assert.deepEqual(t.block(), { why: "wait", until: NOW + 60_000 });
  for (const key of ["k", "k", "other"]) assert.deepEqual(await t.search(key, "L", Q, yes), { ok: false, why: "stopped" });
  assert.equal(s.asked.length, 1);
  s.now += 60_000;
  assert.ok((await t.search("k", "L", Q, yes)).ok);
  assert.deepEqual(s.asked.map((u) => /\/(search|fetch)\//.exec(u)![1]), ["search", "fetch"]);
});

test("a nearly full window: this search ends, the next has to wait", async () => {
  const { s, make } = site(found(1, limits("7:10:0,7:60:0")), json({ result: [listing(5, "exalted")] }), found(0));
  const t = make();
  assert.ok((await t.search("a", "L", Q, yes)).ok);
  assert.equal(s.asked.length, 2);
  assert.deepEqual(t.block(), { why: "wait", until: NOW + 10_000 });
  await t.search("b", "L", Q, yes);
  assert.equal(s.asked.length, 2);
  s.now += 10_000;
  assert.ok((await t.search("b", "L", Q, yes)).ok);
});

test("a 429 on the listings counts too", async () => {
  const { s, make } = site(found(), tooMany({ "Retry-After": "20" }));
  assert.deepEqual(await make().search("k", "L", Q, yes), { ok: false, why: "stopped" });
  assert.equal(make().block()?.until, NOW + 20_000);
  assert.equal(s.asked.length, 2);
});

test("several rules: the longest wait of them all", () => {
  const h = new Headers({ "X-Rate-Limit-Rules": "Ip, Account", "X-Rate-Limit-Ip": "8:10:60", "X-Rate-Limit-Ip-State": "7:10:0", "X-Rate-Limit-Account": "3:5:60", "X-Rate-Limit-Account-State": "4:5:300" });
  assert.deepEqual(waitFrom(h, [NOW], NOW), { ms: 300_000, all: true });
});

test("malformed and huge headers never break a search, nor block for more than a day", async () => {
  const odd: Record<string, string>[] = [
    { "X-Rate-Limit-Rules": "Ip" },
    { "X-Rate-Limit-Rules": "__proto__,constructor,,;,Ip" },
    limits(":::,,8:10"),
    limits("-1:-10:-60"),
    limits("NaN:NaN:NaN"),
    limits("1:10:0", ""),
    limits("0:10:0", "0:10:60"),
    limits("1,".repeat(5000)),
    { "X-Rate-Limit-Rules": "Ip,".repeat(5000) },
    limits("1:10:99999999999999"),
    limits("9:99999999999999:0"),
  ];
  for (const headers of odd) {
    const { s, make } = site(found(0, headers));
    const t = make();
    const label = JSON.stringify(headers).slice(0, 120);
    assert.ok((await t.search("k", "L", Q, yes)).ok, label);
    const until = t.block()?.until ?? 0;
    assert.ok(until <= s.now + 24 * 3600_000, `${label}: ${until}`);
  }
});

test("what counts as refused, and what only as failed", async () => {
  const outcome = async (r: Response | Error) => {
    const t = site(r).make();
    const out = await t.search("k", "L", Q, yes);
    return [out.ok || out.why, t.block()?.why];
  };
  assert.deepEqual(await outcome(new Response("<html>Just a moment", { status: 503 })), ["stopped", "refused"]);
  assert.deepEqual(await outcome(new Response("", { status: 200 })), ["stopped", "refused"]);
  assert.deepEqual(await outcome(json("a string")), ["stopped", "refused"]);
  assert.deepEqual(await outcome(json(null)), ["stopped", "refused"]);
  assert.deepEqual(await outcome(json({ error: { code: 1 } }, { status: 500 })), ["failed", undefined]);
  assert.deepEqual(await outcome(json({ error: { code: 1 } })), ["failed", undefined]);
  assert.deepEqual(await outcome(new Error("net::ERR_CONNECTION_RESET")), ["offline", undefined]);
});

test("during a cool-down nothing goes out, whatever is asked, and nothing by itself after it", async () => {
  const { s, make } = site(new Response("no", { status: 403 }), found(0));
  const t = make();
  await t.search("k", "L", Q, yes);
  for (let i = 0; i < 20; i++) {
    s.now = NOW + i * 15_000;
    assert.deepEqual(await (i % 2 ? t : make()).search(`k${i}`, "L", Q, yes, i % 3 === 0), { ok: false, why: "stopped" });
  }
  s.now = NOW + 3600_000;
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(s.asked.length, 1);
});

test("searches queued behind a refusal aren't sent", async () => {
  const { s, make } = site(new Response("no", { status: 403 }), found(0), found(0));
  const t = make();
  const all = await Promise.all(["a", "b", "c"].map((k) => t.search(k, "L", Q, yes)));
  assert.deepEqual(all.map((o) => o.ok || o.why), ["stopped", "stopped", "stopped"]);
  assert.equal(s.asked.length, 1);
});

test("the saved limits: a broken file is a fresh start, one that can't be written still counts until the app closes", async () => {
  for (const text of ["", "{", "null", "[]", "5", '{"waitUntil":"soon","refusedUntil":null,"refused":"yes"}', '{"waitUntil":1e999}', '{"__proto__":{"refused":true}}']) {
    const file = join(mkdtempSync(join(tmpdir(), "trade-")), "limits.json");
    writeFileSync(file, text);
    const t = new TradeSearch({ game: "poe2", file, fetch: async () => found(0), now: () => NOW });
    assert.deepEqual([t.block(), t.clickOnly], [undefined, false], text);
    assert.ok((await t.search("k", "L", Q, yes)).ok, text);
  }
  const file = join(mkdtempSync(join(tmpdir(), "trade-")), "limits.json");
  mkdirSync(file); // a folder in its place: every write fails
  let asked = 0;
  const t = new TradeSearch({ game: "poe2", file, fetch: async () => (asked++, tooMany()), now: () => NOW });
  await t.search("k", "L", Q, yes);
  await t.search("k", "L", Q, yes);
  assert.deepEqual([t.block()?.why, asked], ["wait", 1]);
});

test("a saved wait far in the future lasts a day at most", () => {
  const file = join(mkdtempSync(join(tmpdir(), "trade-")), "limits.json");
  writeFileSync(file, JSON.stringify({ waitUntil: 9e15, refusedUntil: 9e15, refused: true }));
  assert.equal(new TradeSearch({ game: "poe2", file, fetch: async () => found(0), now: () => NOW }).block()?.until, NOW + 24 * 3600_000);
});

test("what's saved is only times: no item, league or address", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "trade-")), "deep", "limits.json");
  const t = new TradeSearch({ game: "poe2", file, fetch: async () => tooMany(), now: () => NOW });
  await t.search("k", "Secret League", Q, yes);
  assert.ok(existsSync(file));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8")) as object).sort(), ["at", "refused", "refusedUntil", "waitUntil"]);
});

test("the clock set back a day: the wait is still no longer than the site asked", async () => {
  const { s, make } = site(tooMany({ "Retry-After": "45" }), found(0));
  const t = make();
  await t.search("k", "L", Q, yes);
  s.now -= 24 * 3600_000;
  assert.ok((t.block()?.until ?? 0) <= s.now + 45_000);
});

test("the clock set back while the app was closed: a wait and a cool-down keep their length", async () => {
  for (const [no, ms] of [[tooMany({ "Retry-After": "45" }), 45_000], [new Response("<html>"), 300_000]] as const) {
    const { s, make } = site(no, found(0));
    await make().search("k", "L", Q, yes);
    s.now -= 3 * 24 * 3600_000;
    const t = make();
    assert.equal(t.block()?.until, s.now + ms);
    s.now += ms - 1;
    assert.ok(t.block());
    s.now += 1;
    assert.equal(t.block(), undefined);
  }
});

test("the clock set back between searches: a nearly full window still only waits for itself", () => {
  const h = new Headers({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": "8:10:60", "X-Rate-Limit-Ip-State": "7:10:0" });
  assert.deepEqual(waitFrom(h, [...Array(6).fill(NOW + 24 * 3600_000), NOW], NOW), { ms: 10_000, all: false });
});

test("no answer in time", async (c) => {
  const timer = new AbortController();
  c.mock.method(AbortSignal, "timeout", (ms: number) => (assert.equal(ms, 8000), timer.signal));
  const { s } = site();
  const never = (url: string, init: { signal: AbortSignal }) =>
    new Promise<Response>((_, no) => (s.asked.push(url), init.signal.addEventListener("abort", () => no(new Error("The operation was aborted")))));
  const file = join(mkdtempSync(join(tmpdir(), "trade-")), "limits.json");
  const t = new TradeSearch({ game: "poe2", file, fetch: never, now: () => NOW });
  const out = t.search("k", "L", Q, yes);
  await new Promise((r) => setImmediate(r));
  timer.abort();
  assert.deepEqual([await out, t.block(), s.asked.length], [{ ok: false, why: "timeout" }, undefined, 1]); // not tried again
});

// ---- Requests

test("one request at a time, whatever is asked at once", async () => {
  let open = 0;
  let most = 0;
  let count = 0;
  const fetch = async () => {
    count++;
    most = Math.max(most, ++open);
    await new Promise((r) => setImmediate(r));
    open--;
    return count % 2 ? found() : json({ result: [listing(1, "chaos")] });
  };
  const t = new TradeSearch({ game: "poe1", file: join(mkdtempSync(join(tmpdir(), "trade-")), "l.json"), fetch, now: () => NOW });
  const all = await Promise.all(["a", "b", "c", "a"].map((k) => t.search(k, "L", Q, yes)));
  assert.ok(all.every((o) => o.ok));
  assert.deepEqual([most, count], [1, 6]); // the second "a" is answered by the first
});

test("asking again sends a new search, and a failure keeps the earlier answer", async () => {
  const { s, make } = site(found(0), found(0), new Error("net::ERR_FAILED"));
  const t = make();
  const first = await t.search("k", "L", Q, yes);
  await t.search("k", "L", Q, yes, true);
  assert.equal(s.asked.length, 2);
  assert.deepEqual(await t.search("k", "L", Q, yes, true), { ok: false, why: "offline" });
  assert.ok(first.ok && t.cached("k"));
});

test("each game's addresses, a league with odd characters, cheapest first, and nothing that names the player", async () => {
  const sent: { url: string; headers?: Record<string, string>; method?: string; body?: string }[] = [];
  for (const game of ["poe1", "poe2"] as const) {
    const fetch = async (url: string, init: { headers?: Record<string, string>; method?: string; body?: string }) => (sent.push({ url, ...init }), url.includes("/search/") ? found(1) : json({ result: [] }));
    await new TradeSearch({ game, file: join(mkdtempSync(join(tmpdir(), "trade-")), "l.json"), fetch, now: () => NOW }).search("k", "Don't & Panic (PL1)", Q, yes);
  }
  assert.deepEqual(sent.map((x) => x.url), [
    "https://www.pathofexile.com/api/trade/search/Don't%20%26%20Panic%20(PL1)",
    "https://www.pathofexile.com/api/trade/fetch/f0?query=Abc123",
    "https://www.pathofexile.com/api/trade2/search/poe2/Don't%20%26%20Panic%20(PL1)",
    "https://www.pathofexile.com/api/trade2/fetch/f0?query=Abc123&realm=poe2",
  ]);
  assert.deepEqual(JSON.parse(sent[0]!.body!), { ...Q, sort: { price: "asc" } });
  assert.deepEqual([sent[0]!.method, sent[1]!.method], ["POST", undefined]);
  assert.ok(sent.every((x) => !Object.keys(x.headers ?? {}).some((h) => /cookie|authorization/i.test(h))));
});

// ---- Answers that can't be trusted

test("odd search answers: ids are checked before they go into an address", async () => {
  const ask = async (body: unknown) => {
    const { s, make } = site(json(body), json({ result: [] }));
    const out = await make().search("k", "L", Q, yes);
    return { out, fetch: s.asked[1] };
  };
  for (const body of [{}, [], { id: "a b", result: ["x"] }, { id: "a?b&c", result: ["x"] }, { id: 5, result: ["x"] }, { id: "ok", result: "x" }, { id: "x".repeat(4001), result: ["x"] }]) {
    const { out, fetch } = await ask(body);
    assert.deepEqual([out, fetch], [{ ok: false, why: "failed" }, undefined], JSON.stringify(body).slice(0, 60));
  }
  // The site's search ids can be long and carry signs: escaped, they go back as they came.
  const long = `eyJ0.a-b_c/${"Z".repeat(600)}+==`;
  const { fetch } = await ask({ id: long, result: ["good1"] });
  assert.equal(new URL(fetch!).searchParams.get("query"), long);
  assert.equal(new URL(fetch!).pathname, "/api/trade2/fetch/good1");
  const mixed = await ask({ id: "ok", result: ["good1", "../../x", "..", 7, null, "a,b", "a?b", { toString: "x" }, "good2"], total: 3 });
  assert.match(mixed.fetch!, /\/fetch\/good1,good2\?query=ok&/);
  for (const [total, expected] of [["38", 2], [-1, 2], [NaN, 2], [1.5, 2], [1, 2], [10_000, 10_000]] as const) {
    const { out } = await ask({ id: "ok", result: ["a", "b"], total });
    assert.equal(out.ok && out.answer.total, expected, String(total));
  }
});

test("odd listings: at most ten, and only real prices in plain currency names", () => {
  assert.equal(parseListings({ result: Array(50).fill(listing(1, "chaos")) })!.length, 10);
  const bad = [
    listing(NaN, "chaos"), listing(0, "chaos"), listing(1e10, "chaos"), listing(true, "chaos"), listing(1, "__proto__"), listing(1, "x".repeat(41)), listing(1, ""), listing(1, null),
    { listing: { indexed: "not a date", price: { amount: 1, currency: "chaos" } } }, { listing: { indexed: 5, price: { amount: 1, currency: "chaos" } } },
    { listing: { indexed: "2026-12-28T10:00:00Z", price: null } }, { listing: null }, "x", 5,
  ];
  for (const b of bad) assert.deepEqual(parseListings({ result: [b] }), [], JSON.stringify(b));
  // A currency the app has no rate for is still a price, and a seller's name goes nowhere.
  assert.deepEqual(parseListings({ result: [listing(3, "greater-exalted-orb")] }), [{ amount: 3, currency: "greater-exalted-orb", listedAt: Date.parse("2026-12-28T10:00:00Z") }]);
  assert.deepEqual(parseListings(JSON.parse('{"result":[{"__proto__":{"listing":{"indexed":"2026-12-28T10:00:00Z","price":{"amount":1,"currency":"chaos"}}}}]}')), []);
  assert.equal(({} as { listing?: unknown }).listing, undefined);
});

test("an answer over a megabyte is given up on, without reading the rest", async () => {
  let chunks = 0;
  const endless = new ReadableStream<Uint8Array>({ pull: (c) => (++chunks > 60 ? c.close() : c.enqueue(new Uint8Array(64 * 1024).fill(32))) });
  const t = site(new Response(endless)).make();
  const out = await t.search("k", "L", Q, yes);
  assert.equal(out.ok, false);
  assert.ok(chunks < 25, `${chunks} pieces of 64 KB read`);
});

test("the eight seconds count from asking: one that waited them out in the queue isn't sent", async (c) => {
  const timers: AbortController[] = [];
  c.mock.method(AbortSignal, "timeout", () => (timers.push(new AbortController()), timers.at(-1)!.signal));
  const asked: string[] = [];
  const never = (url: string, init: { signal: AbortSignal }) =>
    new Promise<Response>((_, no) => {
      asked.push(url);
      const abort = () => no(new Error("The operation was aborted"));
      if (init.signal.aborted) abort();
      else init.signal.addEventListener("abort", abort);
    });
  const t = new TradeSearch({ game: "poe2", file: join(mkdtempSync(join(tmpdir(), "trade-")), "limits.json"), fetch: never, now: () => NOW });
  const both = Promise.all([t.search("a", "L", Q, yes), t.search("b", "L", Q, yes)]);
  assert.equal(timers.length, 2); // each has its own, from now
  await new Promise((r) => setImmediate(r));
  timers.forEach((x) => x.abort());
  assert.deepEqual([await both, asked.length], [[{ ok: false, why: "timeout" }, { ok: false, why: "timeout" }], 1]);
});

test("more stats than the site takes: said as such, and neither a refusal nor a wait", async () => {
  const { make } = site(json({ error: { code: 2, message: "Query is too complex. Please reduce the amount of filters used." } }, { status: 400 }));
  const t = make();
  assert.deepEqual(await t.search("k", "L", Q, yes), { ok: false, why: "complex" });
  assert.equal(t.block(), undefined);
});
