import { exchangeIds, gameData } from "@poe-build-checker/importer";
import type { GameId } from "../game.js";
import { tradeUrl } from "../gap/actions.js";
import { PRICE_CURRENCIES, PRICE_MARGINS, type PriceCurrency, type PriceMargin, type TradeStatus } from "../store.js";
import { effectiveLeague, type LeagueList } from "../tradeLeagues.js";
import { displayUnit, type DivineRate, type ExchangePrice, type ExchangePrices, type ExchangeRates, type LoadResult, type Unit } from "./exchange.js";
import { minimumFor, readPriceItem, type PriceItem, type PriceRow } from "./item.js";
import { typeKey, type CaughtKeys, type TypedKey } from "./keys.js";
import { priceQuery } from "./query.js";
import type { Listing, SearchAnswer, SearchBlock, TradeSearch } from "./tradeSearch.js";

/**
 * The price check pop-up's state: the item that's open, its ticks and minimums, its exchange
 * price or listings, and typing. The page draws a PriceView and sends back only row numbers,
 * minimums and places in lists it was sent (docs/spec-price-check.md). No Electron here.
 */

/** Everything the pop-up shows. The page gets a whole new one with every change. */
export interface PriceView {
  kind: PriceItem["kind"];
  /** Why it can't be priced (kind "none"). */
  reason?: "unidentified" | "unsupported";
  item: { name: string; baseType?: string; rarity: string; itemLevel?: number; type?: string; corrupted: boolean; mirrored: boolean };
  /** The league prices are for; null when none is known yet (loading, or the player has to pick one). */
  league: string | null;
  /** The leagues to pick from (the page answers with a place in this list). */
  leagues: { name: string; current: boolean }[];
  /** The trade site's league list is being fetched. */
  leaguesLoading: boolean;
  /** Neither the trade site nor the exchange could say which leagues there are: most likely no connection. */
  leaguesFailed?: true;
  /** What prices are converted to: exalted in PoE2, chaos in PoE1. */
  unit: Unit;
  /** What one divine buys in that league, for every item; null when it isn't known (yet: `divineLoading`). */
  divine: DivineRate | null;
  divineLoading: boolean;
  /** Kind "exchange". */
  exchange?: {
    /** offline: no answer; `price` is then a saved one, if there is any. failed: the hours couldn't be had. */
    state: "loading" | "ready" | "noTrades" | "offline" | "failed";
    price?: ExchangePrice;
    /** More of the week's points are on their way. */
    weekLoading: boolean;
  };
  /** Kinds "unique" and "gear". */
  search?: {
    /** Live search is switched on in Settings. Off: no Search and no listings. */
    live: boolean;
    rows: Omit<PriceRow, "key">[];
    /** "Only this base"; null when there's no such choice (uniques, an unknown base). */
    onlyBase: boolean | null;
    /** "base": as a base to craft on, by its base name, item level and the like; `rows` are those then. */
    by: SearchBy;
    /** Whether the player can choose between the two. */
    canChoose: boolean;
    currency: PriceCurrency;
    currencies: PriceCurrency[];
    /** The field being typed in. `fresh`: its number is selected, so the next digit replaces it. */
    typing: { row: number; text: string; fresh: boolean } | null;
    /** False once the keys couldn't be caught: only minus and plus then. */
    canType: boolean;
    /** Search can be pressed now. */
    canSearch: boolean;
    /** How far below the item the minimums start, in percent, and the choices. */
    margin: PriceMargin;
    margins: readonly PriceMargin[];
    /** The last search: running, or how it failed. "complex": more stats than the site takes in one search. */
    state: "idle" | "searching" | "timeout" | "offline" | "failed" | "complex";
    /** No search may be sent until then (Unix ms); a new view comes when it's over. */
    block: SearchBlock | null;
    /** A unique that would have been searched by itself waits for a click: a wait or a refusal, or no league yet. */
    clickFirst: boolean;
    answer: {
      at: number;
      total: number;
      /** `value`: the price in `unit`; null without a rate for its currency. */
      listings: (Listing & { value: number | null })[];
      /** The choices have changed since: search again to update. */
      stale: boolean;
      /** How many stats it was searched with. */
      stats: number;
      currency: PriceCurrency;
    } | null;
    rates: ExchangeRates | null;
    ratesLoading: boolean;
  };
}

export interface PriceDeps {
  game: GameId;
  /** The saved choices, read fresh each time. */
  settings: () => { league?: string; status: TradeStatus; currency: PriceCurrency; margin: PriceMargin; live: boolean };
  saveLeague: (league: string) => void;
  saveCurrency: (currency: PriceCurrency) => void;
  saveMargin: (margin: PriceMargin) => void;
  /** The trade site's league list: what's here already, and fetching it. */
  leagues: { peek: () => LeagueList | undefined; get: (retryMs?: number) => Promise<LeagueList | undefined> };
  exchange: ExchangePrices;
  search: TradeSearch;
  keys: CaughtKeys;
  send: (requestId: number, view: PriceView) => void;
  openTrade: (url: string) => void;
  /** The program in front, by name. */
  front: () => string;
  now?: () => number;
}

/** The currencies a search can be limited to (PoE1 prices gear in chaos or divine). */
export const priceCurrencies = (game: GameId): PriceCurrency[] => PRICE_CURRENCIES.filter((c) => game === "poe2" || c !== "exalted");

type SearchBy = "stats" | "base";

const TYPING_TIMEOUT_MS = 15_000;
const LEAGUE_WAIT_MS = 2000;
const LEAGUE_RETRY_MS = 10_000;
/** How long an item's ticks are remembered, as long as its listings. */
const REMEMBER_MS = 5 * 60 * 1000;
const REMEMBER_ITEMS = 50;
/** Named when no list of leagues can be had. */
const PERMANENT = ["Standard", "Hardcore"];

interface Open {
  id: number;
  text: string;
  item: PriceItem;
  /** To search by its stats, and as a base; `by` says which. */
  stats: PriceRow[];
  base: PriceRow[];
  by: SearchBy;
  onlyBase: boolean;
  /** The league names the page was last sent. */
  leagues: string[];
  leaguesLoading: boolean;
  exchange?: { result?: LoadResult; loading: boolean; week: boolean };
  state: NonNullable<PriceView["search"]>["state"];
  /** A unique whose search is about to go out by itself: shown as searching. */
  auto: boolean;
  clickFirst: boolean;
  ratesLoading: boolean;
  shown?: { key: string; answer: SearchAnswer; stats: number; currency: PriceCurrency; league: string };
  canType: boolean;
  typing?: { row: number; text: string; fresh: boolean; before: { min: number | null; on: boolean }; front: string; timer: NodeJS.Timeout };
}

export class PriceService {
  private open_?: Open;
  private blockTimer?: NodeJS.Timeout;
  /** The ticks an item was last searched with, by its text. */
  private readonly remembered = new Map<string, { at: number; stats: PriceRow[]; base: PriceRow[]; by: SearchBy; onlyBase: boolean; margin: PriceMargin }>();

  constructor(private readonly o: PriceDeps) {}

  /** Loads the game data an item needs, so the first key press isn't slow (no network). */
  warm(): void {
    try {
      gameData();
      exchangeIds("");
    } catch {
      /* the key press says what's wrong */
    }
  }

  /** Opens an item from its text: the first view, from what's here already. Throws when it isn't an item. */
  open(id: number, text: string): PriceView {
    this.close();
    const item = readPriceItem(text, this.o.game === "poe1", this.o.settings().margin);
    const known = this.remembered.get(text);
    // Minimums from another margin would look as if they were set by hand.
    const again = known && this.now() - known.at < REMEMBER_MS && known.margin === this.o.settings().margin ? known : undefined;
    const o: Open = {
      id,
      text,
      item,
      stats: copy(again?.stats ?? item.rows),
      base: copy(again?.base ?? item.base ?? []),
      by: again?.by ?? (item.rarity === "NORMAL" && item.base ? "base" : "stats"),
      onlyBase: again?.onlyBase ?? false,
      leagues: [],
      leaguesLoading: !this.o.leagues.peek(),
      ...(item.kind === "exchange" ? { exchange: { loading: true, week: false } } : {}),
      state: "idle",
      auto: false,
      clickFirst: false,
      ratesLoading: true, // start() loads them
      canType: true,
    };
    this.open_ = o;
    const league = this.league();
    const earlier = (): Open["shown"] => {
      if (!league || (item.kind !== "unique" && item.kind !== "gear")) return undefined;
      const { key, currency } = this.searchFor(o, league);
      const answer = this.o.search.cached(key);
      return answer && { key, answer, stats: ticked(o), currency, league };
    };
    let shown = earlier();
    // A unique is searched by itself, by name: ticks whose answer is gone would narrow that search.
    if (item.kind === "unique" && again && !shown) {
      o.stats = copy(item.rows);
      shown = earlier();
    }
    if (shown && this.o.settings().live) o.shown = shown;
    o.auto = item.kind === "unique" && !o.shown && this.o.settings().live && !this.o.search.clickOnly && !this.o.search.block();
    return this.view(o);
  }

  /** What the open item needs from the network: the league list, the exchange's hours, a unique's search. */
  async start(): Promise<void> {
    const o = this.open_;
    if (!o) return;
    const before = this.league();
    this.loadRates(o);
    if (o.exchange && before) void this.loadExchange(o);
    // With no league at all nothing can be priced: ask again soon after a failure.
    const list = this.o.leagues.get(before ? undefined : LEAGUE_RETRY_MS).then(() => {
      if (this.open_ !== o) return;
      if (this.league()) o.leaguesLoading = false;
      if (o.exchange && this.league() !== before) void this.loadExchange(o);
      this.send(o);
    });
    // The saved league may have ended, which the list tells: worth a short wait. With none saved it's needed.
    if (!this.o.leagues.peek()) await (before ? Promise.race([list, new Promise((r) => setTimeout(r, LEAGUE_WAIT_MS))]) : list);
    // Still no league: the exchange's own hours name some to pick from.
    if (!this.league()) {
      await this.o.exchange.loadLatest();
      o.leaguesLoading = false;
    }
    if (this.open_ !== o) return;
    if (o.item.kind === "unique" && !o.shown && o.state === "idle") {
      const go = o.auto && this.canSearch(o);
      o.auto = false;
      o.clickFirst = !go;
      if (go) void this.runSearch(o);
    }
    this.send(o);
  }

  /** The panel closed, or shows something else. Sends nothing: an update would make the page ask to be shown again. */
  close(): void {
    clearTimeout(this.open_?.typing?.timer);
    clearTimeout(this.blockTimer);
    this.open_ = undefined;
    this.o.keys.release();
  }

  get isOpen(): boolean {
    return !!this.open_;
  }

  /** Something the open item asked for hasn't answered yet (for the self-test). */
  get busy(): boolean {
    const o = this.open_;
    return !!o && (!!o.auto || o.ratesLoading || o.state === "searching" || !!o.exchange?.loading || !!o.exchange?.week);
  }

  /** Esc: leaves the field being typed in, with its old number. False when there's none (Esc closes the panel then). */
  escape(): boolean {
    if (!this.open_?.typing) return false;
    this.endTyping(true);
    return true;
  }

  /** Stops catching keys. The number typed so far stays, unless `restore`. */
  endTyping(restore = false): void {
    this.o.keys.release();
    const o = this.open_;
    if (!o?.typing) return;
    const { row, before, timer } = o.typing;
    clearTimeout(timer);
    delete o.typing;
    if (restore) Object.assign(rowsOf(o)[row]!, before);
    this.send(o);
  }

  /** The program in front now: if typing began with another one there, the keys are needed elsewhere. */
  frontIs(program: string): void {
    const typing = this.open_?.typing;
    if (typing && typing.front !== program) this.endTyping();
  }

  /** Something done on the page. Anything that doesn't fit the open item is ignored. */
  act(raw: unknown): void {
    const m = (raw && typeof raw === "object" ? raw : {}) as { id?: unknown; do?: unknown; row?: unknown; on?: unknown; value?: unknown; index?: unknown; by?: unknown };
    const o = this.open_;
    if (!o || m.id !== o.id) return;
    this.endTyping();
    const row = typeof m.row === "number" ? rowsOf(o)[m.row] : undefined;
    switch (m.do) {
      case "tick":
        if (row?.searchable) row.on = m.on === true;
        break;
      case "min":
        // 0.005: what would round to nothing isn't a minimum.
        if (row?.searchable && row.min !== null && typeof m.value === "number" && m.value >= 0.005 && m.value <= 999_999) {
          row.min = Math.round(m.value * 100) / 100;
          row.on = true;
        }
        break;
      case "base":
        if (o.item.kind === "gear" && o.item.baseType) o.onlyBase = m.on === true;
        break;
      case "by":
        if (o.item.kind === "gear" && o.item.base && o.item.rarity !== "NORMAL" && (m.by === "stats" || m.by === "base")) o.by = m.by;
        break;
      case "type":
        if (row?.searchable && row.min !== null) this.startTyping(o, m.row as number);
        break;
      case "league": {
        const league = typeof m.index === "number" ? o.leagues[m.index] : undefined;
        if (!league) break;
        this.o.saveLeague(league);
        if (o.exchange) void this.loadExchange(o);
        break;
      }
      case "currency": {
        const currency = typeof m.index === "number" ? priceCurrencies(this.o.game)[m.index] : undefined;
        if (currency) this.o.saveCurrency(currency);
        break;
      }
      case "margin": {
        const margin = typeof m.index === "number" ? PRICE_MARGINS[m.index] : undefined;
        if (margin === undefined) break;
        // A minimum the player set by hand stays.
        const old = this.o.settings().margin;
        for (const r of o.stats) if (r.value !== null && r.min === minimumFor(r.value, old)) r.min = minimumFor(r.value, margin);
        this.o.saveMargin(margin);
        break;
      }
      case "search":
        void this.runSearch(o);
        break;
      case "trade": {
        const league = this.league();
        if (league) this.o.openTrade(tradeUrl(this.o.game, league, this.searchFor(o, league).query));
        break;
      }
      default: // "endTyping": done above
    }
    this.send(o);
  }

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  private league(): string | undefined {
    return effectiveLeague(this.o.settings().league, this.o.leagues.peek());
  }

  /** The leagues to pick from: the trade site's, else those of the exchange's hours. The one in use is always among them. */
  private leagueNames(): string[] {
    const league = this.league();
    const names = this.o.leagues.peek()?.leagues ?? [...this.o.exchange.leagues(), ...PERMANENT];
    const all = [...new Set(names)];
    return !league || all.some((n) => n.toLowerCase() === league.toLowerCase()) ? all : [league, ...all];
  }

  private currency(): PriceCurrency {
    const { currency } = this.o.settings();
    return priceCurrencies(this.o.game).includes(currency) ? currency : "any";
  }

  private searchFor(o: Open, league: string) {
    const currency = this.currency();
    const query = priceQuery(o.item, { rows: rowsOf(o), onlyBase: o.onlyBase, asBase: o.by === "base", status: this.o.settings().status, currency }, this.o.game === "poe1");
    return { query, currency, key: JSON.stringify([league.toLowerCase(), query]) };
  }

  private canSearch(o: Open): boolean {
    return this.o.settings().live && !!this.league() && o.state !== "searching" && !this.o.search.block() && (o.item.kind === "unique" || (o.item.kind === "gear" && (o.by === "base" || ticked(o) > 0)));
  }

  private async runSearch(o: Open): Promise<void> {
    const league = this.league();
    if (!league || !this.canSearch(o)) return;
    const { query, currency, key } = this.searchFor(o, league);
    const stats = ticked(o);
    this.remembered.delete(o.text);
    this.remembered.set(o.text, { at: this.now(), stats: copy(o.stats), base: copy(o.base), by: o.by, onlyBase: o.onlyBase, margin: this.o.settings().margin });
    if (this.remembered.size > REMEMBER_ITEMS) this.remembered.delete(this.remembered.keys().next().value!);
    o.state = "searching";
    o.clickFirst = false;
    // The rates come beside the search; the listings don't wait for them.
    this.loadRates(o);
    this.send(o);
    const out = await this.o.search.search(key, league, query, () => this.open_ === o, o.shown?.key === key);
    o.state = out.ok || out.why === "stopped" || out.why === "superseded" ? "idle" : out.why;
    if (out.ok) o.shown = { key, answer: out.answer, stats, currency, league };
    this.send(o);
  }

  /** The last full hour, for what a divine buys and for converting listings. Every league is in it. */
  private loadRates(o: Open): void {
    o.ratesLoading = true;
    void this.o.exchange.loadLatest().then(() => {
      o.ratesLoading = false;
      this.send(o);
    });
  }

  private async loadExchange(o: Open): Promise<void> {
    const league = this.league();
    if (!league) return;
    const run = { loading: true, week: false } as NonNullable<Open["exchange"]>;
    o.exchange = run;
    const update = () => {
      if (o.exchange === run) this.send(o);
    };
    run.result = await this.o.exchange.loadPrice(o.item.ids, league);
    run.loading = false;
    run.week = run.result !== "offline" && !!this.o.exchange.price(o.item.ids, league);
    update();
    if (!run.week || this.open_ !== o) return;
    await this.o.exchange.loadWeek();
    run.week = false;
    update();
  }

  private startTyping(o: Open, index: number): void {
    const row = rowsOf(o)[index]!;
    if (!this.o.keys.catch((key) => this.typed(o, key))) {
      o.canType = false;
      return;
    }
    o.typing = { row: index, text: String(row.min), fresh: true, before: { min: row.min, on: row.on }, front: this.o.front(), timer: this.typingTimer() };
    row.on = true;
  }

  private typingTimer(): NodeJS.Timeout {
    return setTimeout(() => this.endTyping(), TYPING_TIMEOUT_MS);
  }

  private typed(o: Open, key: TypedKey): void {
    if (this.open_ !== o || !o.typing) return this.o.keys.release();
    if (key === "enter") {
      this.endTyping();
      void this.runSearch(o);
      return;
    }
    const t = o.typing;
    clearTimeout(t.timer);
    t.timer = this.typingTimer();
    t.text = typeKey(t.text, key, t.fresh);
    t.fresh = false;
    // An empty field keeps the old minimum until there's a number again.
    const n = Number(t.text);
    rowsOf(o)[t.row]!.min = t.text && n > 0 ? n : t.before.min;
    this.send(o);
  }

  /** Sends the page a new view, if this item is still the open one. */
  private send(o: Open): void {
    if (this.open_ !== o) return;
    this.o.send(o.id, this.view(o));
  }

  private view(o: Open): PriceView {
    const { item } = o;
    const league = this.league();
    const current = this.o.leagues.peek()?.current;
    const divine = (league && this.o.exchange.divineRate(league)) || null;
    o.leagues = this.leagueNames();
    return {
      kind: item.kind,
      ...(item.reason ? { reason: item.reason } : {}),
      item: {
        name: item.name,
        ...(item.baseType && item.baseType !== item.name ? { baseType: item.baseType } : {}),
        rarity: item.rarity,
        ...(item.itemLevel !== undefined ? { itemLevel: item.itemLevel } : {}),
        ...(item.type ? { type: item.type } : {}),
        corrupted: item.corrupted === true,
        mirrored: item.mirrored,
      },
      league: league ?? null,
      leagues: o.leagues.map((name) => ({ name, current: name === current })),
      leaguesLoading: o.leaguesLoading,
      ...(!o.leaguesLoading && !this.league() && !this.o.exchange.leagues().length ? { leaguesFailed: true as const } : {}),
      unit: displayUnit(this.o.game),
      divine,
      divineLoading: !divine && o.ratesLoading,
      ...(o.exchange ? { exchange: this.exchangeView(o, o.exchange, league) } : {}),
      ...(item.kind === "unique" || item.kind === "gear" ? { search: this.searchView(o, league) } : {}),
    };
  }

  private exchangeView(o: Open, run: NonNullable<Open["exchange"]>, league: string | undefined): NonNullable<PriceView["exchange"]> {
    const offline = run.result === "offline";
    const price = league ? this.o.exchange.price(o.item.ids, league, offline) : undefined;
    const state = offline ? "offline" : price ? "ready" : run.loading ? "loading" : run.result === "missing" || run.result === "failed" ? "failed" : "noTrades";
    return { state, ...(price ? { price } : {}), weekLoading: run.week || run.loading };
  }

  private searchView(o: Open, league: string | undefined): NonNullable<PriceView["search"]> {
    const { live } = this.o.settings();
    const block = live ? (this.o.search.block() ?? null) : null;
    clearTimeout(this.blockTimer);
    if (block) {
      this.blockTimer = setTimeout(() => this.send(o), block.until - this.now() + 50);
      this.blockTimer.unref?.();
    }
    const shown = live ? o.shown : undefined;
    // Listings keep the rates of the league they were searched in.
    const rates = this.o.exchange.rates(shown?.league ?? league ?? "") ?? null;
    const unit = displayUnit(this.o.game);
    const value = (l: Listing): number | null => {
      if (l.currency === unit) return l.amount;
      const rate = Object.hasOwn(rates?.rates ?? {}, l.currency) ? rates!.rates[l.currency as Unit] : undefined;
      return rate ? l.amount * rate : null;
    };
    return {
      live,
      rows: rowsOf(o).map(({ key: _key, ...r }) => r),
      by: o.by,
      canChoose: o.item.kind === "gear" && !!o.item.base && o.item.rarity !== "NORMAL",
      onlyBase: o.item.kind === "gear" && o.item.baseType && o.by === "stats" ? o.onlyBase : null,
      currency: this.currency(),
      margin: this.o.settings().margin,
      margins: PRICE_MARGINS,
      currencies: priceCurrencies(this.o.game),
      typing: o.typing ? { row: o.typing.row, text: o.typing.text, fresh: o.typing.fresh } : null,
      canType: o.canType,
      canSearch: !o.auto && this.canSearch(o),
      state: o.auto ? "searching" : o.state,
      block,
      clickFirst: o.clickFirst,
      answer: shown
        ? {
            at: shown.answer.at,
            total: shown.answer.total,
            listings: shown.answer.listings.map((l) => ({ ...l, value: value(l) })),
            stale: !league || shown.key !== this.searchFor(o, league).key,
            stats: shown.stats,
            currency: shown.currency,
          }
        : null,
      rates,
      ratesLoading: o.ratesLoading,
    };
  }
}

const copy = (rows: readonly PriceRow[]): PriceRow[] => rows.map((r) => ({ ...r }));
const rowsOf = (o: Open): PriceRow[] => (o.by === "base" ? o.base : o.stats);
const ticked = (o: Open): number => rowsOf(o).filter((r) => r.on && r.searchable).length;
