import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isExchangeId } from "@poe-build-checker/importer";
import type { GameId } from "../game.js";
import { validLeague } from "../store.js";
import { readJson, retryAfterMs, type PriceFetch } from "./fetch.js";

/**
 * Prices from the in-game Currency Exchange: Grinding Gear Games' public hourly files, one per
 * hour with every league's trades (no account, and the request doesn't say which item it's for).
 * Only downloaded when a price needs it. Past hours never change, so each is kept on disk in a
 * reduced form. No Electron here; main.ts passes its fetch.
 */

export type Unit = "exalted" | "chaos" | "divine";
/** The same ids in both games. */
const UNIT_IDS: Record<Unit, string> = {
  exalted: "Metadata/Items/Currency/CurrencyAddModToRare",
  chaos: "Metadata/Items/Currency/CurrencyRerollRare",
  divine: "Metadata/Items/Currency/CurrencyModValues",
};
const UNITS = Object.keys(UNIT_IDS) as Unit[];
/** What prices are shown in and converted to. */
export const displayUnit = (game: GameId): Unit => (game === "poe2" ? "exalted" : "chaos");

const HOUR = 3600;
const DAY = 24 * HOUR;
/** A "not found" answer is cached for very long, so an hour isn't asked for until it's surely there. */
const PUBLISH_DELAY = 25 * 60;
/** How far back the price itself may come from. */
const PRICE_HOURS = 6;
/** Offline, and for conversion rates: a saved hour up to this old will do. */
const SAVED_MAX_AGE = DAY;
const WEEK_DAYS = 7;
/** Each day's sample is the same hour (UTC), so prices checked all day long share seven downloads. */
const SAMPLE_HOUR = 18;
const TIMEOUT_MS = 8000;
/** About 4 MB unpacked (200 KB on the wire). */
const MAX_BYTES = 16 * 1024 * 1024;
const AT_ONCE = 3;
/** An hour that wasn't there isn't asked for again for a while. */
const MISSING_RETRY_MS = 10 * 60 * 1000;
/** After an answer that isn't an hour (too many requests, a server error), nothing is asked for this long, or as long as it says. */
const FAILED_WAIT_MS = 60 * 1000;
/** The display unit's market counts when at least this share of what was sold went there. */
const MIN_SHARE = 0.05;
/** A market that sold fewer than this in the hour is only a rough guide. */
const THIN = 10;
const ITEM_ID = /^Metadata\/Items\/[\w/]{1,150}$/;

/** Trades of an item against one currency in an hour: [currency, items traded, currency paid]. */
type Market = [Unit, number, number];
interface League {
  name: string;
  markets: Map<string, Market[]>;
}
interface Hour {
  start: number;
  /** By lower-case name. */
  leagues: Map<string, League>;
}

export interface ExchangeRates {
  /** The hour they're from (Unix seconds, its start). */
  hour: number;
  /** What one of each is worth in the display unit. */
  rates: Partial<Record<Unit, number>>;
}
/** What one divine buys of the other two orbs. */
export interface DivineRate {
  /** The hour it's from (Unix seconds, its start). */
  hour: number;
  buys: Partial<Record<Exclude<Unit, "divine">, number>>;
}
export interface ExchangePrice {
  /** Average price per item in the hour. */
  price: number;
  unit: Unit;
  /** The same price in divine. Left out for the three orbs (DivineRate has those) and without a rate. */
  divine?: number;
  /** The hour it's from (Unix seconds, its start; it ends an hour later). */
  hour: number;
  /** How many were traded that hour, for any of the three orbs. */
  traded: number;
  /** The average comes from fewer than ten of them. */
  thin?: true;
  /** Oldest first, the price itself last; null for a sampled hour with no trades or not (yet) downloaded. */
  points: { hour: number; price: number | null }[];
  /** From the oldest point to the price; undefined without an older point. */
  change?: { pct: number; days: number };
}

/** The last hour that has surely been published. */
export const lastFullHour = (nowMs: number): number => Math.floor((nowMs / 1000 - PUBLISH_DELAY) / HOUR) * HOUR - HOUR;

/** The seven sampled hours before `hour`, oldest first: the sample hour nearest to each day before. */
export function sampleHours(hour: number): number[] {
  const at = SAMPLE_HOUR * HOUR;
  return Array.from({ length: WEEK_DAYS }, (_, i) => Math.round((hour - (WEEK_DAYS - i) * DAY - at) / DAY) * DAY + at);
}

/** The trades worth keeping of an hourly file: those paid in exalted, chaos or divine, by league and item. */
export function parseHour(json: unknown, start: number): Hour | undefined {
  const markets = (json as { markets?: unknown } | null | undefined)?.markets;
  if (!Array.isArray(markets)) return undefined;
  const leagues = new Map<string, League>();
  for (const raw of markets.slice(0, 50_000)) {
    const m = raw as { league?: unknown; market_pair?: unknown; volume_traded?: unknown } | null;
    const name = validLeague(m?.league);
    const pair = m?.market_pair;
    const volume = m?.volume_traded as Record<string, unknown> | null | undefined;
    if (!name || !Array.isArray(pair) || pair.length !== 2 || !volume || typeof volume !== "object") continue;
    for (const [item, paid] of [pair, [pair[1], pair[0]]]) {
      const unit = UNITS.find((u) => UNIT_IDS[u] === paid);
      if (!unit || typeof item !== "string" || !(ITEM_ID.test(item) || isExchangeId(item))) continue;
      addMarket(leagues, name, item, [unit, volume[item] as number, volume[UNIT_IDS[unit]] as number]);
    }
  }
  return { start, leagues };
}

function addMarket(leagues: Map<string, League>, name: string, item: string, market: Market): void {
  const [, count, paid] = market;
  if (!(Number.isFinite(count) && count > 0 && Number.isFinite(paid) && paid > 0)) return;
  const key = name.toLowerCase();
  let league = leagues.get(key);
  if (!league) leagues.set(key, (league = { name, markets: new Map() }));
  // One market per currency, so an item never has more than three: a file that repeats a pair tens of
  // thousands of times would make every price lookup go through all of them, for each of them.
  const known = league.markets.get(item) ?? [];
  const same = known.find(([unit]) => unit === market[0]);
  if (same) {
    same[1] += count;
    same[2] += paid;
  } else league.markets.set(item, [...known, market]);
}

/** One of the three orbs prices are paid in. */
const isOrb = (ids: readonly string[]): boolean => UNITS.some((u) => ids.includes(UNIT_IDS[u]));

/** What one `from` is worth in `to`: their own market, else through the third currency. */
function rate(league: League, from: Unit, to: Unit): number | undefined {
  if (from === to) return 1;
  const direct = (a: Unit, b: Unit) => {
    const m = league.markets.get(UNIT_IDS[a])?.find(([u]) => u === b);
    return m && m[2] / m[1];
  };
  const third = UNITS.find((u) => u !== from && u !== to)!;
  const [a, b] = [direct(from, third), direct(third, to)];
  return direct(from, to) ?? (a && b ? a * b : undefined);
}

/**
 * An item's average price in an hour. From its market in `unit`, unless hardly any of what was sold
 * went for that (a few odd trades then make a wild price): then from the market most were sold in,
 * converted. The three orbs always keep their own market, which the conversions use too.
 */
function priceIn(league: League | undefined, ids: readonly string[], unit: Unit): { price: number; traded: number; thin: boolean } | undefined {
  if (!league) return undefined;
  const marketsOf = (id: string) =>
    (league.markets.get(id) ?? []).flatMap(([via, count, paid]) => {
      const worth = rate(league, via, unit);
      return worth ? [{ via, count, price: (paid / count) * worth }] : [];
    });
  const sold = (markets: { count: number }[]) => markets.reduce((t, m) => t + m.count, 0);
  // Several ids can share a name; only one of them is traded.
  const markets = ids.map(marketsOf).sort((a, b) => sold(b) - sold(a))[0]?.sort((a, b) => b.count - a.count) ?? [];
  if (!markets.length) return undefined;
  const traded = sold(markets);
  const own = markets.find((m) => m.via === unit);
  const used = own && (isOrb(ids) || own.count >= traded * MIN_SHARE) ? own : markets[0]!;
  return { price: used.price, traded, thin: used.count < THIN };
}

/** missing: not published. failed: the server answered with something else. offline: no answer. */
export type LoadResult = "ok" | "missing" | "failed" | "offline";

export class ExchangePrices {
  private readonly hours = new Map<number, Hour>();
  private readonly onDisk = new Set<number>();
  private readonly loading = new Map<number, Promise<LoadResult>>();
  private readonly missing = new Map<number, number>();
  /** After a failed answer: no requests until this long after. */
  private pause = { at: 0, ms: 0 };
  private running = 0;
  private readonly queue: (() => void)[] = [];

  constructor(
    private readonly o: { game: GameId; dir: string; fetch: PriceFetch; log?: (event: string, detail?: unknown) => void; now?: () => number },
  ) {
    try {
      for (const f of readdirSync(o.dir)) if (/^\d{9,11}\.json$/.test(f)) this.onDisk.add(parseInt(f, 10));
    } catch {
      /* nothing saved yet */
    }
    this.prune();
  }

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  /** The unit an item's price is shown in: the game's, unless the item is that currency itself. */
  unitFor(ids: readonly string[]): Unit {
    const unit = displayUnit(this.o.game);
    if (!ids.includes(UNIT_IDS[unit])) return unit;
    return unit === "chaos" ? "divine" : "chaos";
  }

  /** The price from the hours already here, without a download. `old`: any saved hour of the last day will do (offline). */
  price(ids: readonly string[], leagueName: string, old = false): ExchangePrice | undefined {
    const unit = this.unitFor(ids);
    const at = (hour: number) => priceIn(this.hour(hour)?.leagues.get(leagueName.toLowerCase()), ids, unit);
    const latest = lastFullHour(this.now());
    for (let i = 0; i < (old ? SAVED_MAX_AGE / HOUR : PRICE_HOURS); i++) {
      const hour = latest - i * HOUR;
      const found = at(hour);
      if (!found) continue;
      const points = [...sampleHours(latest).filter((h) => h < hour).map((h) => ({ hour: h, price: at(h)?.price ?? null })), { hour, price: found.price }];
      const first = points.find((p) => p.price !== null)!;
      const days = Math.round((hour - first.hour) / DAY);
      const divine = isOrb(ids) ? undefined : rate(this.hour(hour)!.leagues.get(leagueName.toLowerCase())!, "divine", unit);
      return { price: found.price, unit, ...(divine ? { divine: found.price / divine } : {}), hour, traded: found.traded, ...(found.thin ? { thin: true as const } : {}), points, ...(days > 0 ? { change: { pct: (found.price / first.price! - 1) * 100, days } } : {}) };
    }
    return undefined;
  }

  /** Downloads hours until one has a price: the last full one, then up to five before it. */
  async loadPrice(ids: readonly string[], league: string): Promise<LoadResult> {
    const latest = lastFullHour(this.now());
    let result: LoadResult = "missing";
    for (let i = 0; i < PRICE_HOURS; i++) {
      const hour = latest - i * HOUR;
      const r = await this.load(hour);
      if (r === "offline" || r === "failed") return r;
      if (r === "ok") result = "ok";
      // An older saved price doesn't end it: the hours in between may have a newer one.
      if ((this.price(ids, league)?.hour ?? 0) >= hour) break;
    }
    return result;
  }

  /** Downloads the week's sampled hours that aren't here yet. */
  async loadWeek(): Promise<void> {
    await Promise.all(sampleHours(lastFullHour(this.now())).map((h) => this.load(h)));
  }

  /** Conversion rates into the display unit, from the newest hour here that's under a day old. */
  rates(leagueName: string): ExchangeRates | undefined {
    const unit = displayUnit(this.o.game);
    return this.newest(leagueName, (league, hour) => {
      const rates = Object.fromEntries(UNITS.map((u) => [u, rate(league, u, unit)]).filter(([, r]) => r)) as ExchangeRates["rates"];
      return Object.keys(rates).length > 1 ? { hour, rates } : undefined;
    });
  }

  /** What one divine buys, from the newest hour here that's under a day old. */
  divineRate(leagueName: string): DivineRate | undefined {
    return this.newest(leagueName, (league, hour) => {
      const [exalted, chaos] = [rate(league, "divine", "exalted"), rate(league, "divine", "chaos")];
      return exalted || chaos ? { hour, buys: { ...(exalted ? { exalted } : {}), ...(chaos ? { chaos } : {}) } } : undefined;
    });
  }

  /** What `read` finds in a league's newest hour here, going back a day at most. */
  private newest<T>(leagueName: string, read: (league: League, hour: number) => T | undefined): T | undefined {
    const latest = lastFullHour(this.now());
    for (let hour = latest; hour > latest - SAVED_MAX_AGE; hour -= HOUR) {
      const league = this.hour(hour)?.leagues.get(leagueName.toLowerCase());
      const found = league && read(league, hour);
      if (found) return found;
    }
    return undefined;
  }

  /** Downloads the last full hour, for the rates, if it isn't here. */
  loadLatest(): Promise<LoadResult> {
    return this.load(lastFullHour(this.now()));
  }

  /** The public leagues of the newest hour here, the busiest first: a list to pick from when the trade site's can't be had. */
  leagues(): string[] {
    const newest = Math.max(...this.hours.keys());
    return [...(this.hours.get(newest)?.leagues.values() ?? [])]
      .filter((l) => !/\(PL\d+\)$/.test(l.name))
      .sort((a, b) => b.markets.size - a.markets.size)
      .map((l) => l.name)
      .slice(0, 12);
  }

  private file(start: number): string {
    return join(this.o.dir, `${start}.json`);
  }

  /** An hour from memory, else from disk. */
  private hour(start: number): Hour | undefined {
    const known = this.hours.get(start);
    if (known || !this.onDisk.has(start)) return known;
    try {
      const saved = JSON.parse(readFileSync(this.file(start), "utf8")) as { leagues: Record<string, Record<string, Market[]>> };
      const leagues = new Map<string, League>();
      for (const [name, items] of Object.entries(saved.leagues))
        for (const [item, markets] of Object.entries(items))
          for (const m of markets) if (UNITS.includes(m[0])) addMarket(leagues, name, item, m);
      const hour = { start, leagues };
      this.hours.set(start, hour);
      return hour;
    } catch {
      this.onDisk.delete(start); // unreadable: downloaded again
      return undefined;
    }
  }

  private load(start: number): Promise<LoadResult> {
    if (this.hour(start)) return Promise.resolve("ok");
    if (this.now() - (this.missing.get(start) ?? -Infinity) < MISSING_RETRY_MS) return Promise.resolve("missing");
    let p = this.loading.get(start);
    if (!p) this.loading.set(start, (p = this.download(start).finally(() => this.loading.delete(start))));
    return p;
  }

  private paused(): boolean {
    return Math.abs(this.now() - this.pause.at) < this.pause.ms;
  }

  private async download(start: number): Promise<LoadResult> {
    if (this.running >= AT_ONCE) await new Promise<void>((r) => this.queue.push(r));
    this.running++;
    try {
      if (this.paused()) return "failed";
      const res = await this.o.fetch(`https://web.poecdn.com/api/currency-exchange/${this.o.game === "poe2" ? "poe2/" : ""}${start}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 404) {
        this.missing.set(start, this.now());
        this.o.log?.("exchange-hour-missing", { hour: start });
        return "missing";
      }
      const hour = res.status === 200 ? parseHour(await readJson(res, MAX_BYTES), start) : undefined;
      if (!hour) {
        this.pause = { at: this.now(), ms: retryAfterMs(res.headers) || FAILED_WAIT_MS };
        this.o.log?.("exchange-hour-failed", { hour: start, status: res.status, waitMs: this.pause.ms });
        return "failed";
      }
      this.hours.set(start, hour);
      this.save(hour);
      this.o.log?.("exchange-hour", { hour: start, leagues: hour.leagues.size });
      return "ok";
    } catch (err) {
      this.o.log?.("exchange-hour-failed", { hour: start, error: err instanceof Error ? err.message : String(err) });
      return "offline";
    } finally {
      this.running--;
      this.queue.shift()?.();
    }
  }

  private save(hour: Hour): void {
    try {
      mkdirSync(this.o.dir, { recursive: true });
      const leagues = Object.fromEntries([...hour.leagues.values()].map((l) => [l.name, Object.fromEntries(l.markets)]));
      const tmp = `${this.file(hour.start)}.tmp`;
      writeFileSync(tmp, JSON.stringify({ leagues }));
      renameSync(tmp, this.file(hour.start));
      this.onDisk.add(hour.start);
      this.prune();
    } catch {
      /* kept in memory only */
    }
  }

  /** Keeps the last day, and the sampled hours of the last week. */
  private prune(): void {
    const now = this.now() / 1000;
    for (const start of new Set([...this.onDisk, ...this.hours.keys()])) {
      const age = now - start;
      if (age < SAVED_MAX_AGE + 3 * HOUR || (age < (WEEK_DAYS + 2) * DAY && start % DAY === SAMPLE_HOUR * HOUR)) continue;
      this.hours.delete(start);
      if (!this.onDisk.delete(start)) continue;
      try {
        unlinkSync(this.file(start));
      } catch {
        /* gone already */
      }
    }
  }
}
