import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { GameId } from "../game.js";
import type { TradeQuery } from "../gap/actions.js";
import { readJson, retryAfterMs, type PriceFetch } from "./fetch.js";

/**
 * The ten cheapest listings for a search, from the official trade site's own (undocumented)
 * addresses. One search runs at a time; the site's rate-limit headers are followed, a refusal
 * stops searches for a while, and nothing is ever retried by itself. No Electron here;
 * main.ts passes its fetch (the app's name, no cookies, no redirects).
 */

export interface Listing {
  amount: number;
  /** The trade site's currency id ("exalted", "chaos", "regal"). */
  currency: string;
  /** When it was listed (Unix ms). */
  listedAt: number;
}
export interface SearchAnswer {
  /** When the site answered (Unix ms). */
  at: number;
  /** How many listings match in all. */
  total: number;
  listings: Listing[];
}
export type SearchOutcome =
  | { ok: true; answer: SearchAnswer }
  /** complex: more stats than the site takes in one search. stopped: a wait or refusal is on (see `block`). superseded: another item was opened meanwhile. */
  | { ok: false; why: "stopped" | "superseded" | "timeout" | "offline" | "failed" | "complex" };
/** Why no search may be sent now, and until when (Unix ms). */
export interface SearchBlock {
  why: "wait" | "refused";
  until: number;
}

const MAX_LISTINGS = 10;
/** From asking to the listings, the wait for its turn included. */
const TIMEOUT_MS = 8000;
const MAX_BYTES = 1024 * 1024;
const CACHE_MS = 5 * 60 * 1000;
const CACHE_SIZE = 50;
const DEFAULT_WAIT_MS = 60 * 1000;
const REFUSED_MS = 5 * 60 * 1000;
/** No wait is longer than this, whatever a header or the saved file says. */
const MAX_WAIT_MS = 24 * 60 * 60 * 1000;
/** The site's ids go back to it in an address. A search's can be long and have signs in it (it is escaped); a listing's is part of the path. */
const SEARCH_ID = /^[\w.~=+/-]{1,4000}$/;
const LISTING_ID = /^[\w-]{1,200}$/;
const CURRENCY = /^[a-z0-9-]{1,40}$/;

type Endpoint = "search" | "fetch";
type Headers = { get(name: string): string | null };

interface Saved {
  /** When this was saved: the times below count from here if the clock is set back. */
  at: number;
  /** The site asked for a wait, or one of its windows is nearly full. */
  waitUntil: number;
  refusedUntil: number;
  /** A refusal, with no search that worked since: uniques aren't searched by themselves. */
  refused: boolean;
}

/** "8:10:60,15:60:120" -> [[8, 10, 60], [15, 60, 120]]: hits, window and restriction in seconds. */
function parseRules(header: string | null): [number, number, number][] {
  return (header ?? "")
    .slice(0, 500)
    .split(",")
    .map((r) => r.split(":").map(Number))
    .filter((r): r is [number, number, number] => r.length === 3 && r.every((n) => Number.isFinite(n) && n >= 0));
}

/**
 * How long to hold back after an answer (ms), from its rate-limit headers: an active restriction
 * in full (`all`: it stops both addresses at once), or, one request before a window is full, until that window
 * has room again. `sent`: when this address was last used (Unix ms).
 */
export function waitFrom(headers: Headers, sent: readonly number[], now: number): { ms: number; all: boolean } {
  let ms = 0;
  let all = false;
  const names = (headers.get("X-Rate-Limit-Rules") ?? "").split(",").map((r) => r.trim()).filter((r) => /^[A-Za-z-]{1,40}$/.test(r));
  for (const name of names.slice(0, 5)) {
    const rules = parseRules(headers.get(`X-Rate-Limit-${name}`));
    const state = parseRules(headers.get(`X-Rate-Limit-${name}-State`));
    state.forEach(([hits, window, restricted], i) => {
      if (restricted > 0) {
        all = true;
        ms = Math.max(ms, restricted * 1000);
      }
      const max = rules[i]?.[0];
      if (!max || hits < Math.max(1, max - 1)) return;
      // The window empties as its oldest request leaves it. If others are in it too (the player's
      // browser), when that is isn't known: wait it out.
      const ours = sent.filter((t) => t > now - window * 1000 && t <= now);
      ms = Math.max(ms, ours.length >= hits ? Math.min(...ours) + window * 1000 - now : window * 1000);
    });
  }
  return { ms, all };
}

/** The listings of the site's answer, in its order. Sellers' names are never read. */
export function parseListings(json: unknown): Listing[] | undefined {
  const result = (json as { result?: unknown } | null | undefined)?.result;
  if (!Array.isArray(result)) return undefined;
  return result.slice(0, MAX_LISTINGS).flatMap((r) => {
    const l = (r as { listing?: { indexed?: unknown; price?: { amount?: unknown; currency?: unknown } | null } | null } | null)?.listing;
    const { amount, currency } = l?.price ?? {};
    const listedAt = typeof l?.indexed === "string" && l.indexed.length <= 40 ? Date.parse(l.indexed) : NaN;
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > 1e9) return [];
    if (typeof currency !== "string" || !CURRENCY.test(currency) || !Number.isFinite(listedAt)) return [];
    return [{ amount, currency, listedAt }];
  });
}

interface Found {
  at: number;
  id: string;
  ids: string[];
  total: number;
  answer?: SearchAnswer;
}

export class TradeSearch {
  private saved: Saved = { at: 0, waitUntil: 0, refusedUntil: 0, refused: false };
  private readonly sent: Record<Endpoint, number[]> = { search: [], fetch: [] };
  private readonly cache = new Map<string, Found>();
  private tail: Promise<unknown> = Promise.resolve();

  /** `file` keeps waits and refusals across a restart (one for both games: it's the same site). */
  constructor(private readonly o: { game: GameId; file: string; fetch: PriceFetch; log?: (event: string, detail?: unknown) => void; now?: () => number }) {
    try {
      const s = JSON.parse(readFileSync(o.file, "utf8")) as Partial<Record<keyof Saved, unknown>>;
      const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      this.saved = { at: time(s.at), waitUntil: time(s.waitUntil), refusedUntil: time(s.refusedUntil), refused: s.refused === true };
      this.followClock();
      const most = this.now() + MAX_WAIT_MS;
      this.saved.waitUntil = Math.min(this.saved.waitUntil, most);
      this.saved.refusedUntil = Math.min(this.saved.refusedUntil, most);
    } catch {
      /* first run */
    }
  }

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  /** The clock is earlier than when the waits were set: it was set back, so they move with it. */
  private followClock(): void {
    const back = this.saved.at - this.now();
    if (back > 0) this.save({ ...this.saved, waitUntil: this.saved.waitUntil - back, refusedUntil: this.saved.refusedUntil - back });
  }

  /** Why no search may go out now, if so. */
  block(): SearchBlock | undefined {
    this.followClock();
    const now = this.now();
    if (this.saved.refusedUntil > now) return { why: "refused", until: this.saved.refusedUntil };
    return this.saved.waitUntil > now ? { why: "wait", until: this.saved.waitUntil } : undefined;
  }

  /** The site refused a search and none has worked since: only search when the player asks. */
  get clickOnly(): boolean {
    return this.saved.refused;
  }

  /** The answer to this search from the last five minutes. */
  cached(key: string): SearchAnswer | undefined {
    return this.fresh(key)?.answer;
  }

  private fresh(key: string): Found | undefined {
    const f = this.cache.get(key);
    return f && this.now() - f.at < CACHE_MS ? f : undefined;
  }

  /**
   * Sends one search and gets its ten cheapest listings. `key` names it in the cache; `wanted`
   * says whether the panel still waits for it (if not, it isn't sent, or its listings aren't
   * asked for); `again`: a search the player asked to repeat.
   */
  search(key: string, league: string, query: TradeQuery, wanted: () => boolean, again = false): Promise<SearchOutcome> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const run = this.tail.then(() => this.run(key, league, query, wanted, again, signal));
    this.tail = run;
    return run;
  }

  private async run(key: string, league: string, query: TradeQuery, wanted: () => boolean, again: boolean, signal: AbortSignal): Promise<SearchOutcome> {
    if (!wanted()) return { ok: false, why: "superseded" };
    let found = this.fresh(key);
    // An answer whose listings were never asked for (the panel had closed) still saves the search.
    if (found?.answer && again) found = undefined;
    if (found?.answer) return { ok: true, answer: found.answer };
    if (this.block()) return { ok: false, why: "stopped" };
    if (signal.aborted) return { ok: false, why: "timeout" };

    const poe2 = this.o.game === "poe2";
    const api = `https://www.pathofexile.com/api/${poe2 ? "trade2" : "trade"}`;
    try {
      if (!found) {
        const res = await this.request("search", `${api}/search/${poe2 ? "poe2/" : ""}${encodeURIComponent(league)}`, signal, JSON.stringify({ ...query, sort: { price: "asc" } }));
        if (!res.json) return { ok: false, why: res.why };
        const { id, result, total } = res.json as { id?: unknown; result?: unknown; total?: unknown };
        if (typeof id !== "string" || !SEARCH_ID.test(id) || !Array.isArray(result)) {
          // What it looks like, not what it says: enough to correct the check above.
          const like = (v: unknown) => (typeof v === "string" ? `${v.length}: ${[...new Set(v.replace(/[A-Za-z]/g, "a").replace(/\d/g, "0"))].join("").slice(0, 40)}` : v === null ? "null" : typeof v);
          this.o.log?.("trade-answer-unknown", { fields: Object.keys(res.json).slice(0, 10).map((k) => k.slice(0, 30)), id: like(id), result: Array.isArray(result) ? `${result.length} of ${like(result[0])}` : like(result) });
          return { ok: false, why: "failed" };
        }
        const ids = result.slice(0, MAX_LISTINGS).filter((x): x is string => typeof x === "string" && LISTING_ID.test(x));
        found = { at: this.now(), id, ids, total: typeof total === "number" && Number.isInteger(total) && total >= ids.length ? total : ids.length };
        this.remember(key, found);
        if (ids.length && res.stop) return { ok: false, why: "stopped" };
      }
      if (found.ids.length && !wanted()) return { ok: false, why: "superseded" };
      let listings: Listing[] | undefined = [];
      if (found.ids.length) {
        const res = await this.request("fetch", `${api}/fetch/${found.ids.join(",")}?query=${encodeURIComponent(found.id)}${poe2 ? "&realm=poe2" : ""}`, signal);
        if (!res.json) return { ok: false, why: res.why };
        listings = parseListings(res.json);
        if (!listings) return { ok: false, why: "failed" };
      }
      found.answer = { at: found.at, total: found.total, listings };
      return { ok: true, answer: found.answer };
    } catch (err) {
      // Sent elsewhere (a login or a check for browsers): as good as refused.
      if (err instanceof Error && /redirect/i.test(err.message)) {
        this.refuse();
        return { ok: false, why: "stopped" };
      }
      const why = signal.aborted ? "timeout" : "offline";
      this.o.log?.("trade-search-failed", { why, error: err instanceof Error ? err.message : String(err) });
      return { ok: false, why };
    }
  }

  /** One request, and what its answer says about the next ones. */
  private async request(endpoint: Endpoint, url: string, signal: AbortSignal, body?: string): Promise<{ json: object; stop: boolean } | { json?: undefined; why: "stopped" | "failed" | "complex" }> {
    this.sent[endpoint] = [...this.sent[endpoint].slice(-99), this.now()];
    const res = await this.o.fetch(url, {
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { method: "POST", body } : {}),
      signal,
    });
    const now = this.now();
    const wait = waitFrom(res.headers, this.sent[endpoint], now);
    this.o.log?.("trade-request", { endpoint, status: res.status, waitMs: wait.ms });
    let { ms } = wait;
    if (res.status === 429 || wait.all) ms = Math.max(ms, retryAfterMs(res.headers) || (wait.all ? 0 : DEFAULT_WAIT_MS));
    if (ms > 0) this.save({ ...this.saved, waitUntil: Math.max(this.saved.waitUntil, now + Math.min(ms, MAX_WAIT_MS)) });
    if (res.status === 429) return { why: "stopped" };

    const json = res.status === 403 ? undefined : await readJson(res, MAX_BYTES);
    if (!json || typeof json !== "object") {
      this.refuse();
      return { why: "stopped" };
    }
    // An error the site explains (a league or stat it doesn't know): not a refusal, but no result either.
    if (res.status !== 200) {
      const said = (json as { error?: { message?: unknown } }).error?.message;
      this.o.log?.("trade-search-rejected", { status: res.status, ...(typeof said === "string" ? { message: said.slice(0, 200) } : {}) });
      return { why: typeof said === "string" && /too complex/i.test(said) ? "complex" : "failed" };
    }
    if (this.saved.refused) this.save({ ...this.saved, refusedUntil: 0, refused: false });
    return { json, stop: wait.all };
  }

  private refuse(): void {
    this.save({ ...this.saved, refusedUntil: this.now() + REFUSED_MS, refused: true });
  }

  private remember(key: string, found: Found): void {
    this.cache.delete(key);
    this.cache.set(key, found);
    if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
  }

  private save(changed: Omit<Saved, "at">): void {
    const saved = { ...changed, at: this.now() };
    this.saved = saved;
    try {
      mkdirSync(dirname(this.o.file), { recursive: true });
      writeFileSync(this.o.file, JSON.stringify(saved));
    } catch {
      /* kept until the app closes */
    }
  }
}
