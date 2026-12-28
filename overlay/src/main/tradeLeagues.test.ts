import assert from "node:assert/strict";
import { test } from "node:test";
import { currentLeague, effectiveLeague, leaguesUrl, parseLeagues, TradeLeagues } from "./tradeLeagues.js";

// The trade site's answers (December 2026), trimmed: PoE1 lists every realm, PoE2 its own.
const POE1 = {
  result: [
    { id: "Covens", realm: "pc", text: "Covens" },
    { id: "Hardcore Covens", realm: "pc", text: "Hardcore Covens" },
    { id: "Ruthless Covens", realm: "pc", text: "Ruthless Covens" },
    { id: "HC Ruthless Covens", realm: "pc", text: "HC Ruthless Covens" },
    { id: "Standard", realm: "pc", text: "Standard" },
    { id: "Hardcore", realm: "pc", text: "Hardcore" },
    { id: "Ruthless", realm: "pc", text: "Ruthless" },
    { id: "Hardcore Ruthless", realm: "pc", text: "Hardcore Ruthless" },
    { id: "Covens", realm: "xbox", text: "Covens" },
    { id: "Standard", realm: "sony", text: "Standard" },
  ],
};
const POE2 = {
  result: [
    { id: "Conquerors of Wraeclast", realm: "poe2", text: "Conquerors of Wraeclast" },
    { id: "HC Conquerors of Wraeclast", realm: "poe2", text: "HC Conquerors of Wraeclast" },
    { id: "Standard", realm: "poe2", text: "Standard" },
    { id: "Hardcore", realm: "poe2", text: "Hardcore" },
  ],
};

test("each game's league list comes from its own trade site", () => {
  assert.equal(leaguesUrl("poe1"), "https://www.pathofexile.com/api/trade/data/leagues");
  assert.equal(leaguesUrl("poe2"), "https://www.pathofexile.com/api/trade2/data/leagues");
});

test("PC leagues only, in the trade site's order, without repeats", () => {
  assert.deepEqual(parseLeagues(POE1, "poe1"), ["Covens", "Hardcore Covens", "Ruthless Covens", "HC Ruthless Covens", "Standard", "Hardcore", "Ruthless", "Hardcore Ruthless"]);
  assert.deepEqual(parseLeagues(POE2, "poe2"), ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard", "Hardcore"]);
  assert.deepEqual(parseLeagues(POE2, "poe1"), []); // the other game's realm
  assert.deepEqual(parseLeagues({ result: [{ id: "a/b" }, { id: 7 }, { id: "Fine League" }] }, "poe1"), ["Fine League"]); // only valid names
  assert.deepEqual(parseLeagues(null, "poe1"), []);
  assert.deepEqual(parseLeagues({ error: { code: 3 } }, "poe2"), []);
});

test("the current league: the newest softcore trade league, not permanent, hardcore, Ruthless or solo", () => {
  assert.equal(currentLeague(parseLeagues(POE1, "poe1")), "Covens");
  assert.equal(currentLeague(parseLeagues(POE2, "poe2")), "Conquerors of Wraeclast");
  assert.equal(currentLeague(["HC Mercenaries", "SSF Mercenaries", "Mercenaries", "Standard"]), "Mercenaries");
  assert.equal(currentLeague(["Standard", "Hardcore"]), "Standard"); // between leagues
  assert.equal(currentLeague([]), undefined);
});

test("the player's pick wins while it exists; otherwise the current league", () => {
  const list = { leagues: parseLeagues(POE2, "poe2"), current: "Conquerors of Wraeclast" };
  assert.equal(effectiveLeague(undefined, list), "Conquerors of Wraeclast"); // nothing picked: no question asked
  assert.equal(effectiveLeague("Standard", list), "Standard");
  assert.equal(effectiveLeague("hardcore", list), "hardcore"); // case doesn't matter
  assert.equal(effectiveLeague("Dawn of the Hunt", list), "Conquerors of Wraeclast"); // that league ended
  assert.equal(effectiveLeague("My Friends (PL12345)", list), "My Friends (PL12345)"); // private leagues aren't listed
  // Offline: the pick as it is, or nothing (then the page asks for a name).
  assert.equal(effectiveLeague("Standard", undefined), "Standard");
  assert.equal(effectiveLeague(undefined, undefined), undefined);
  assert.equal(effectiveLeague(undefined, { leagues: [], current: "" }), undefined);
});

/** A trade site that counts requests; `fail` makes it answer 503. */
function fakeSite(answer: unknown) {
  const site = { calls: 0, fail: false, lastHeaders: {} as Record<string, string> };
  const fetchFn = async (_url: string, init?: { headers?: Record<string, string> }) => {
    site.calls++;
    site.lastHeaders = init?.headers ?? {};
    return new Response(JSON.stringify(answer), { status: site.fail ? 503 : 200 });
  };
  return { site, fetchFn };
}

test("the list is fetched once and kept for 6 hours; a failure keeps the last list", async () => {
  let now = 0;
  const { site, fetchFn } = fakeSite(POE2);
  const leagues = new TradeLeagues(fetchFn, "PoEssential/test", undefined, () => now);
  const [a, b] = await Promise.all([leagues.get("poe2"), leagues.get("poe2")]);
  assert.equal(site.calls, 1); // two asks at once: one request
  assert.deepEqual(a, { leagues: ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard", "Hardcore"], current: "Conquerors of Wraeclast" });
  assert.equal(b, a);
  assert.equal(site.lastHeaders["User-Agent"], "PoEssential/test");
  now += 5 * 60 * 60 * 1000;
  await leagues.get("poe2");
  assert.equal(site.calls, 1); // still fresh
  now += 2 * 60 * 60 * 1000;
  site.fail = true;
  assert.deepEqual(await leagues.get("poe2"), a); // stale and the site is down: the last list
  assert.equal(site.calls, 2);
});

test("unreachable from the start: no list, and no new request for 10 minutes", async () => {
  let now = 0;
  const { site, fetchFn } = fakeSite(POE1);
  site.fail = true;
  const leagues = new TradeLeagues(fetchFn, "PoEssential/test", undefined, () => now);
  assert.equal(await leagues.get("poe1"), undefined);
  now += 5 * 60 * 1000;
  assert.equal(await leagues.get("poe1"), undefined);
  assert.equal(site.calls, 1);
  now += 6 * 60 * 1000;
  site.fail = false;
  assert.equal((await leagues.get("poe1"))?.current, "Covens");
  assert.equal(site.calls, 2);
});

test("the list as it's known now: never a request, and the last one while a new one loads or fails", async () => {
  let now = 0;
  const { site, fetchFn } = fakeSite(POE2);
  const leagues = new TradeLeagues(fetchFn, "PoEssential/test", undefined, () => now);
  assert.equal(leagues.peek("poe2"), undefined);
  assert.equal(site.calls, 0);
  const first = leagues.get("poe2");
  assert.equal(leagues.peek("poe2"), undefined);
  await first;
  assert.equal(leagues.peek("poe2")?.current, "Conquerors of Wraeclast");
  assert.equal(leagues.peek("poe1"), undefined);
  now += 7 * 60 * 60 * 1000;
  site.fail = true;
  const again = leagues.get("poe2");
  assert.equal(leagues.peek("poe2")?.leagues.length, 4);
  await again;
  assert.equal(leagues.peek("poe2")?.leagues.length, 4);
  assert.equal(site.calls, 2);
});

test("a list over a megabyte is given up on, without reading the rest", async () => {
  let pieces = 0;
  const head = new TextEncoder().encode(`{"result":[{"id":"Covens","realm":"pc"}]`);
  const endless = new ReadableStream<Uint8Array>({
    pull: (c) => (++pieces === 1 ? c.enqueue(head) : pieces > 60 ? (c.enqueue(new TextEncoder().encode("}")), c.close()) : c.enqueue(new Uint8Array(64 * 1024).fill(32))),
  });
  assert.equal(await new TradeLeagues(async () => new Response(endless), "PoEssential/test").get("poe1"), undefined);
  assert.ok(pieces < 25, `${pieces} pieces of 64 KB read`);
});

test("unreachable, but the league is needed now: asked again as soon as the caller allows", async () => {
  let calls = 0;
  let now = 0;
  const t = new TradeLeagues(async () => { calls++; throw new Error("offline"); }, "ua", undefined, () => now);
  await t.get("poe2");
  now = 9_000;
  await t.get("poe2", 10_000);
  assert.equal(calls, 1);
  now = 11_000;
  await t.get("poe2");
  assert.equal(calls, 1);
  await t.get("poe2", 10_000);
  assert.equal(calls, 2);
});

test("the site answered with an error: its wait counts, however soon the caller would ask", async () => {
  let calls = 0;
  let now = 0;
  const t = new TradeLeagues(async () => { calls++; return new Response("", { status: 429, headers: { "Retry-After": "1200" } }); }, "ua", undefined, () => now);
  for (now of [0, 11_000, 700_000, 1_199_000]) await t.get("poe2", 10_000);
  assert.equal(calls, 1);
  now = 1_201_000;
  await t.get("poe2", 10_000);
  assert.equal(calls, 2);
});
