import { readFileSync } from "node:fs";
import { join } from "node:path";
import { currentGame, dataFolderName, onGameChange } from "./game.js";
import { gameDataDirOverride } from "./stats/data.js";

/**
 * Base names the game's loot filters accept, from data/generated(-poe2)/filter-bases.json
 * (scripts/build-filter-bases.ts: the trade site's item list plus the bundled NeverSink filters).
 * A filter naming one base the game doesn't know fails to load as a whole.
 */
export interface FilterBaseList {
  /** Accessories, armour, weapons, flasks and jewels. */
  gear: Set<string>;
  /** Every accepted name, gear included. */
  all: Set<string>;
}

let cached: FilterBaseList | null | undefined;
onGameChange(() => {
  cached = undefined;
});

/** The list for the current game, or undefined if none was shipped. */
export function filterBaseList(): FilterBaseList | undefined {
  if (cached !== undefined) return cached ?? undefined;
  try {
    const dir = gameDataDirOverride();
    const file = dir ? join(dir, "filter-bases.json") : new URL(`../data/${dataFolderName(currentGame())}/filter-bases.json`, import.meta.url);
    const raw = JSON.parse(readFileSync(file, "utf8")) as { gear: string[]; other: string[] };
    const gear = new Set(raw.gear);
    cached = { gear, all: new Set([...raw.gear, ...raw.other]) };
  } catch {
    cached = null;
  }
  return cached ?? undefined;
}
