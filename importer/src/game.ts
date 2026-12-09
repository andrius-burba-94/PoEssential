/**
 * The game the importer works for. Game data (stats, mods, bases), build sites and item text
 * rules differ between Path of Exile 1 and 2; an app works for one game at a time, so this is
 * set once at start (default: PoE1).
 */
export type GameId = "poe1" | "poe2";

let current: GameId = "poe1";
const listeners: (() => void)[] = [];

export function currentGame(): GameId {
  return current;
}

export function setGame(id: GameId): void {
  if (id !== "poe1" && id !== "poe2") throw new Error(`Unknown game: ${String(id)}`);
  if (id === current) return;
  current = id;
  for (const fn of listeners) fn();
}

/** Called when the game changes (caches that hold game data reset themselves). */
export function onGameChange(fn: () => void): void {
  listeners.push(fn);
}

/** Folder name of the game's generated data, next to the package's data/generated. */
export function dataFolderName(id: GameId = current): string {
  return id === "poe2" ? "generated-poe2" : "generated";
}
