import type { GapGem, GemAsk, GemCard } from "./pob/engine.js";

/** A gem the app shows, with the key its card is filed under. */
export interface KeyedGem extends GemAsk {
  key: string;
}

/** The same gem at the same level and quality has the same card, whatever group or guide it's in. */
export const gemKey = (g: GemAsk) => [g.skillId ?? g.gemId ?? "", g.name, g.level ?? "", g.quality ?? ""].join("|");

/** A gem a page names, as its hover card needs it. */
export interface GemView extends KeyedGem {
  support: boolean;
  enabled: boolean;
  /** Its picture (poess-art path, see itemArt.ts). */
  art?: string;
}

/** A gem of a build Path of Building has read (the reports' snapshots). */
export function gemView(g: GapGem): GemView {
  const ask: GemAsk = {
    name: g.name || g.nameSpec || "",
    ...(g.effectId || g.skillId ? { skillId: g.effectId || g.skillId } : {}),
    ...(g.gemId ? { gemId: g.gemId } : {}),
    ...(g.level ? { level: g.level } : {}),
    ...(g.quality ? { quality: g.quality } : {}),
  };
  return { ...ask, key: gemKey(ask), support: !!g.support, enabled: g.enabled !== false };
}

export interface GemCardsAnswer {
  /** By gem key; null for a gem Path of Building doesn't know. */
  cards: Record<string, GemCard | null>;
  error?: string;
}

/**
 * The hover cards of every gem the app names: the guide's on Home, the ones in the Guide gap and
 * Patch impact reports, and the skill picked for DPS. The text is Path of Building's (its data has every gem's
 * description and stats per level, and updates with the game), asked for once per gem and kept, so
 * a card opens at once even after the PoB process has gone idle.
 */
export class GemCards {
  private known = new Map<string, GemCard | null>();
  private knownFor?: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    /** The gems the pages show now. */
    private readonly gems: () => KeyedGem[],
    private readonly ask: (gems: GemAsk[]) => Promise<(GemCard | undefined)[]>,
    /** Which Path of Building answers: another version can say something else. */
    private readonly engine: () => string | undefined,
  ) {}

  /** Every card of the gems shown now. Calls wait for each other, so a gem is asked for once. */
  cards(): Promise<GemCardsAnswer> {
    const next = this.queue.then(() => this.read());
    this.queue = next;
    return next;
  }

  private async read(): Promise<GemCardsAnswer> {
    const engine = this.engine();
    if (engine !== this.knownFor) {
      this.known.clear();
      this.knownFor = engine;
    }
    const gems = this.gems();
    const missing = [...new Map(gems.filter((g) => !this.known.has(g.key)).map((g) => [g.key, g])).values()];
    let error: string | undefined;
    if (missing.length) {
      try {
        const found = await this.ask(missing.map(({ key: _key, ...g }) => g));
        missing.forEach((g, i) => this.known.set(g.key, found[i] ?? null));
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
    }
    const cards: GemCardsAnswer["cards"] = {};
    for (const g of gems) {
      const c = this.known.get(g.key);
      if (c !== undefined) cards[g.key] = c;
    }
    return { cards, ...(error ? { error } : {}) };
  }
}
