import { readFileSync } from "node:fs";
import { join } from "node:path";
import { currentGame, dataFolderName, onGameChange } from "./game.js";
import { gameDataDirOverride } from "./stats/data.js";

let cached: { byName: Map<string, string[]>; all: Set<string> } | undefined;
onGameChange(() => {
  cached = undefined;
});

function ids() {
  if (cached) return cached;
  let byName = new Map<string, string[]>();
  try {
    const dir = gameDataDirOverride();
    const file = dir ? join(dir, "exchange-ids.json") : new URL(`../data/${dataFolderName(currentGame())}/exchange-ids.json`, import.meta.url);
    byName = new Map(Object.entries((JSON.parse(readFileSync(file, "utf8")) as { ids: Record<string, string[]> }).ids));
  } catch {
    /* no list shipped: nothing is priced from the exchange */
  }
  return (cached = { byName, all: new Set([...byName.values()].flat()) });
}

/**
 * The ids an item's name can have in the Currency Exchange's hourly data, from
 * data/generated(-poe2)/exchange-ids.json (scripts/build-data.ts). Empty for gear and anything
 * else that isn't sold there.
 */
export function exchangeIds(name: string): string[] {
  return ids().byName.get(name) ?? [];
}

/** Whether an id from the exchange's data is one of those. */
export const isExchangeId = (id: string): boolean => ids().all.has(id);
