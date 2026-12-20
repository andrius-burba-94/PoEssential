import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { GameId } from "@poe-build-checker/importer";
import { rustyPobDir } from "./pob/flatpak.js";

export type { GameId };

/**
 * Which game PoEssential runs for. It's picked when the app starts (the game chooser, the
 * `--game poe1|poe2` argument, or the remembered choice) and stays fixed until the app restarts:
 * game data, Path of Building, characters and guides all belong to one game.
 */
export interface GameProfile {
  id: GameId;
  /** "Path of Exile" / "Path of Exile 2". */
  name: string;
  /** "PoE1" / "PoE2". */
  short: string;
  /** The game client's window title, exactly. */
  windowTitle: RegExp;
  /** Folder under Documents\My Games with the game's settings and loot filters. */
  filterFolderName: string;
  /** Steam's app id: on Linux, Proton keeps the game's Documents under compatdata/<id> (gameFolders.ts). */
  steamAppId: string;
  /** Path of Building's GitHub repository for this game. */
  pobRepo: string;
  /** Path of Building's name for this game, as players know it. */
  pobName: string;
  /** Where a player's own Path of Building install usually is on Windows (first one found wins). */
  pobInstallDirs: () => string[];
  /** The same on Linux. */
  pobInstallDirsLinux: () => string[];
  /** Path of Building's folder under Documents (its "Builds" folder is inside). */
  pobUserFolder: string;
  /** Folder under PoEssential's settings for this game's files (settings, log, PoB engine); "" = the top folder. */
  dataSubdir: string;
  /** The game has socket links, a crafting bench and Spell Suppression (PoE1 only). */
  poe1Mechanics: boolean;
}

const env = (name: string) => process.env[name];

export const GAMES: Record<GameId, GameProfile> = {
  poe1: {
    id: "poe1",
    name: "Path of Exile",
    short: "PoE1",
    windowTitle: /^Path of Exile$/i,
    filterFolderName: "Path of Exile",
    steamAppId: "238960",
    pobRepo: "PathOfBuildingCommunity/PathOfBuilding",
    pobName: "Path of Building Community",
    pobUserFolder: "Path of Building",
    pobInstallDirs: () =>
      [
        env("APPDATA") && join(env("APPDATA")!, "Path of Building Community"),
        env("LOCALAPPDATA") && join(env("LOCALAPPDATA")!, "Programs", "Path of Building Community"),
        "C:\\Program Files\\Path of Building Community",
        "C:\\Program Files (x86)\\Path of Building Community",
      ].filter((d): d is string => !!d),
    // Linux: the Rusty Path of Building Flatpak (both games), run through flatpak (pob/flatpak.ts).
    pobInstallDirsLinux: () => [rustyPobDir("poe1")],
    dataSubdir: "",
    poe1Mechanics: true,
  },
  poe2: {
    id: "poe2",
    name: "Path of Exile 2",
    short: "PoE2",
    windowTitle: /^Path of Exile 2$/i,
    filterFolderName: "Path of Exile 2",
    steamAppId: "2694490",
    pobRepo: "PathOfBuildingCommunity/PathOfBuilding-PoE2",
    pobName: "Path of Building (PoE2)",
    pobUserFolder: "Path of Building (PoE2)",
    pobInstallDirs: () =>
      [
        env("APPDATA") && join(env("APPDATA")!, "Path of Building Community (PoE2)"),
        env("APPDATA") && join(env("APPDATA")!, "Path of Building (PoE2)"),
        env("LOCALAPPDATA") && join(env("LOCALAPPDATA")!, "Programs", "Path of Building Community (PoE2)"),
        "C:\\Program Files\\Path of Building Community (PoE2)",
        "C:\\Program Files (x86)\\Path of Building Community (PoE2)",
      ].filter((d): d is string => !!d),
    pobInstallDirsLinux: () => [rustyPobDir("poe2")],
    dataSubdir: "poe2",
    poe1Mechanics: false,
  },
};

let current: GameProfile = GAMES.poe1;

export function game(): GameProfile {
  return current;
}

export function setGame(id: GameId): GameProfile {
  current = GAMES[id];
  return current;
}

export function isGameId(v: unknown): v is GameId {
  return v === "poe1" || v === "poe2";
}

/**
 * Which game a Path of Building folder is for, from its manifest.xml (PoE2's points at the
 * PathOfBuilding-PoE2 repository). Undefined when there's no manifest to tell.
 */
export function pobGameOf(manifestXml: string): "poe1" | "poe2" | undefined {
  if (/PathOfBuilding-PoE2/i.test(manifestXml)) return "poe2";
  if (/PathOfBuildingCommunity\/PathOfBuilding\b(?!-)/i.test(manifestXml)) return "poe1";
  return undefined;
}

/** Where this game's own files go: settings.json, the log and the managed PoB engine. */
export function gameDataDir(userData: string, g: GameProfile = current): string {
  return g.dataSubdir ? join(userData, g.dataSubdir) : userData;
}

// ---- The launch choice (userData/game.json, shared by both games).

export interface GameChoice {
  /** The game used last. */
  last: GameId;
  /** Start straight into the last game without asking. */
  remember: boolean;
}

const CHOICE_FILE = "game.json";

/** game.json as it is on disk ({} when missing or damaged). */
function readChoiceFile(userData: string): Record<string, unknown> {
  try {
    const raw: unknown = JSON.parse(readFileSync(join(userData, CHOICE_FILE), "utf8"));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writeChoiceFile(userData: string, content: Record<string, unknown>): void {
  const file = join(userData, CHOICE_FILE);
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(content, null, 2));
    renameSync(`${file}.tmp`, file);
  } catch {
    /* best effort: the chooser simply asks again, the tour simply shows again */
  }
}

export function readGameChoice(userData: string): GameChoice | undefined {
  const raw = readChoiceFile(userData);
  if (!isGameId(raw.last)) return undefined;
  return { last: raw.last, remember: raw.remember === true };
}

export function writeGameChoice(userData: string, choice: GameChoice): void {
  writeChoiceFile(userData, { ...choice, ...(tourHidden(userData) ? { hideTour: true } : {}) });
}

/**
 * The tour's "Don't show this at start" (game.json too: it's one choice for both games).
 * Until it's ticked, the tour opens with the main window once per start.
 */
export function tourHidden(userData: string): boolean {
  return readChoiceFile(userData).hideTour === true;
}

export function setTourHidden(userData: string, hidden: boolean): void {
  const { hideTour: _was, ...rest } = readChoiceFile(userData);
  writeChoiceFile(userData, { ...rest, ...(hidden ? { hideTour: true } : {}) });
}

/**
 * Which game to start, before any window opens:
 *  - an explicit `--game poe1|poe2` wins (shortcuts, the tray's "Switch game");
 *  - started by Windows at sign-in, or "don't ask again": the last game;
 *  - otherwise the chooser asks (no `game`; `last` is preselected there).
 * Players who never chose (everyone from before PoE2 support) played PoE1, so `last` starts
 * as PoE1 and they're asked once.
 */
export function gameAtLaunch(argGame: string | undefined, hidden: boolean, userData: string): { game?: GameId; last: GameId } {
  const choice = readGameChoice(userData);
  const last: GameId = choice?.last ?? "poe1";
  if (isGameId(argGame)) return { game: argGame, last };
  if (hidden || choice?.remember) return { game: last, last };
  return { last };
}
