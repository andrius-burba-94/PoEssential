/**
 * The leagues the official trade site searches in, for the league picker of trade searches
 * (Item targets, Guide gap) and the price check. The list is the trade site's own public data (no account, nothing
 * sent but the request): /api/trade/data/leagues for Path of Exile, /api/trade2/... for PoE2.
 * The current league is pre-selected, so a search needs no question; the player's own pick wins
 * while that league exists. No Electron here, so it can be tested; main.ts passes Electron's fetch.
 */
import type { GameId } from "./game.js";
import { readJson, retryAfterMs, type PriceFetch } from "./price/fetch.js";
import { validLeague } from "./store.js";

export interface LeagueList {
  /** The trade site's leagues for this game, in its order (the current league first). */
  leagues: string[];
  /** The current trade league: the newest non-permanent, softcore, non-Ruthless one. */
  current: string;
}

/** The trade site's league list for a game. */
export const leaguesUrl = (game: GameId): string => `https://www.pathofexile.com/api/${game === "poe2" ? "trade2" : "trade"}/data/leagues`;

/** Permanent leagues, and the hardcore, Ruthless and solo ones: never "the current league". */
const NOT_CURRENT = /^(standard|hardcore|ruthless|hardcore ruthless|hc ruthless)$|^(hardcore|hc|ssf|solo)\b|\bruthless\b/i;

/** The leagues in the trade site's answer that this game's PC players trade in (PoE1: "pc", PoE2: "poe2"). */
export function parseLeagues(json: unknown, game: GameId): string[] {
  const realm = game === "poe2" ? "poe2" : "pc";
  const result = (json as { result?: unknown } | null)?.result;
  if (!Array.isArray(result)) return [];
  const out: string[] = [];
  for (const entry of result.slice(0, 200)) {
    const e = entry as { id?: unknown; realm?: unknown };
    if (e?.realm !== undefined && e.realm !== realm) continue;
    const id = validLeague(e?.id);
    if (id && !out.includes(id)) out.push(id);
  }
  return out.slice(0, 40);
}

/** The current trade league: the first that isn't permanent, hardcore, Ruthless or solo (else Standard). */
export function currentLeague(leagues: readonly string[]): string | undefined {
  return leagues.find((l) => !NOT_CURRENT.test(l)) ?? leagues.find((l) => /^standard$/i.test(l)) ?? leagues[0];
}

/** A private league ("Name (PL12345)") never shows in the public list, but the trade site searches it. */
const PRIVATE_LEAGUE = /\(PL\d+\)$/;

/**
 * The league a search uses: the player's pick while the trade site still has it (or it's their
 * private league), otherwise the current league. Without the list (offline), the pick as it is.
 */
export function effectiveLeague(saved: string | undefined, list: LeagueList | undefined): string | undefined {
  if (!list?.leagues.length) return saved;
  if (saved && (list.leagues.some((l) => l.toLowerCase() === saved.toLowerCase()) || PRIVATE_LEAGUE.test(saved))) return saved;
  return list.current;
}

const FRESH_MS = 6 * 60 * 60 * 1000;
/** After a failed fetch, don't ask again for a while (each search would wait for it). */
const RETRY_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 8000;
const MAX_BYTES = 1024 * 1024;

/** Fetches and keeps each game's league list (6 hours; a failure is remembered for 10 minutes). */
export class TradeLeagues {
  private readonly cache = new Map<GameId, { at: number; list?: LeagueList; pending?: Promise<LeagueList | undefined> }>();
  /** The site answered with an error: not asked again before this, whatever the caller allows. */
  private readonly holdUntil = new Map<GameId, number>();

  constructor(
    private readonly fetchFn: PriceFetch,
    private readonly userAgent: string,
    private readonly log: (event: string, detail?: unknown) => void = () => undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /** The list as it's known now, without a request. */
  peek(game: GameId): LeagueList | undefined {
    return this.cache.get(game)?.list;
  }

  /** The game's leagues, or undefined when the trade site can't be reached. `retryMs`: how soon after a failure to ask again. */
  get(game: GameId, retryMs = RETRY_MS): Promise<LeagueList | undefined> {
    const c = this.cache.get(game);
    if (c?.pending) return c.pending;
    if ((this.holdUntil.get(game) ?? 0) > this.now()) return Promise.resolve(c?.list);
    if (c && this.now() - c.at < (c.list ? FRESH_MS : retryMs)) return Promise.resolve(c.list);
    const pending = this.load(game).then((list) => {
      this.cache.set(game, { at: this.now(), ...(list ? { list } : {}) });
      return list;
    });
    this.cache.set(game, { at: c?.at ?? 0, ...(c?.list ? { list: c.list } : {}), pending });
    return pending;
  }

  private async load(game: GameId): Promise<LeagueList | undefined> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    try {
      const res = await this.fetchFn(leaguesUrl(game), { headers: { "User-Agent": this.userAgent, Accept: "application/json" }, signal });
      if (res.status !== 200) {
        this.holdUntil.set(game, this.now() + Math.max(RETRY_MS, retryAfterMs(res.headers)));
        throw new Error(`HTTP ${res.status}`);
      }
      const leagues = parseLeagues(await readJson(res, MAX_BYTES), game);
      const current = currentLeague(leagues);
      if (!current) throw new Error("no leagues in the answer");
      this.log("trade-leagues", { game, current, count: leagues.length });
      return { leagues, current };
    } catch (err) {
      this.log("trade-leagues-failed", { game, error: err instanceof Error ? err.message : String(err) });
      // A list fetched earlier stays usable.
      return this.cache.get(game)?.list;
    }
  }
}
