/**
 * Where the game keeps its own files (loot filters, the PoE2 Build Planner): its "My Games"
 * folder under Documents. On Windows that's the player's Documents. On Linux the game runs under
 * Steam's Proton, which gives each game its own Windows folder tree (a "prefix"), so the folder is:
 *
 *   <Steam library>/steamapps/compatdata/<app id>/pfx/drive_c/users/steamuser/Documents/My Games/<game>
 *
 * Steam libraries are listed in libraryfolders.vdf (native Steam, ~/.steam, or the Steam Flatpak).
 * No Electron here, so it can be tested; main-process callers pass Electron's Documents folder.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { posix, win32 } from "node:path";

// Steam and Proton paths are Linux paths, whatever system runs the tests.
const { join } = posix;

/** Steam's own folders on Linux (native install, its ~/.steam links, the Flatpak). */
export function steamRoots(home: string): string[] {
  return [
    join(home, ".local", "share", "Steam"),
    join(home, ".steam", "steam"),
    join(home, ".steam", "root"),
    join(home, ".var", "app", "com.valvesoftware.Steam", ".local", "share", "Steam"),
    join(home, ".var", "app", "com.valvesoftware.Steam", "data", "Steam"),
  ];
}

export interface SteamLibrary {
  path: string;
  apps: string[];
}

/** Tokens of Valve's KeyValues text format: quoted strings and braces. */
function vdfTokens(text: string): string[] {
  const tokens: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
  for (const m of text.matchAll(re)) {
    if (m[2]) tokens.push(m[2]);
    else if (m[1] !== undefined) tokens.push(m[1].replace(/\\(.)/g, "$1"));
  }
  return tokens;
}

type Vdf = { [key: string]: string | Vdf };

/** Parses KeyValues text (libraryfolders.vdf). Unbalanced input gives what was read so far. */
export function parseVdf(text: string): Vdf {
  const tokens = vdfTokens(text.slice(0, 2_000_000));
  let i = 0;
  const block = (depth: number): Vdf => {
    const out: Vdf = {};
    while (i < tokens.length) {
      const key = tokens[i++]!;
      if (key === "}") return out;
      if (key === "{") continue; // stray brace
      const next = tokens[i++];
      if (next === undefined) break;
      if (next === "{") out[key] = depth < 20 ? block(depth + 1) : {};
      else if (next !== "}") out[key] = next;
      else return out;
    }
    return out;
  };
  return block(0);
}

/** The libraries in a libraryfolders.vdf, with the app ids installed in each. */
export function steamLibraries(vdfText: string): SteamLibrary[] {
  const root = parseVdf(vdfText);
  const folders = root.libraryfolders ?? root.LibraryFolders;
  if (!folders || typeof folders === "string") return [];
  const libs: SteamLibrary[] = [];
  for (const entry of Object.values(folders)) {
    if (typeof entry !== "object" || typeof entry.path !== "string" || !entry.path.startsWith("/")) continue;
    const apps = typeof entry.apps === "object" ? Object.keys(entry.apps) : [];
    libs.push({ path: entry.path, apps });
  }
  return libs;
}

export interface FolderProbe {
  exists: (path: string) => boolean;
  read: (path: string) => string | undefined;
  realpath: (path: string) => string;
}

const realFs: FolderProbe = {
  exists: existsSync,
  read: (p) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return undefined;
    }
  },
  realpath: (p) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  },
};

/** The Documents folder of a Steam game's Proton prefix, if the game has run under Proton. */
export function protonDocuments(appId: string, home: string, fs: FolderProbe = realFs): string | undefined {
  const seen = new Set<string>();
  const libraries: SteamLibrary[] = [];
  for (const root of steamRoots(home)) {
    if (!fs.exists(root)) continue;
    const real = fs.realpath(root);
    if (seen.has(real)) continue;
    seen.add(real);
    const vdf = fs.read(join(root, "steamapps", "libraryfolders.vdf"));
    const listed = vdf ? steamLibraries(vdf) : [];
    // The library that has the game first, then the others, then the Steam folder itself.
    libraries.push(...listed.filter((l) => l.apps.includes(appId)), ...listed.filter((l) => !l.apps.includes(appId)), { path: root, apps: [] });
  }
  const tried = new Set<string>();
  for (const lib of libraries) {
    const docs = join(lib.path, "steamapps", "compatdata", appId, "pfx", "drive_c", "users", "steamuser", "Documents");
    if (tried.has(docs)) continue;
    tried.add(docs);
    if (fs.exists(docs)) return docs;
  }
  return undefined;
}

/**
 * The game's "My Games" folder (loot filters, Build Planner). `documents` is Electron's Documents
 * folder: used on Windows, and on Linux when the game isn't found under Proton.
 */
export function myGamesDir(
  game: { filterFolderName: string; steamAppId: string },
  documents: string,
  opts: { platform?: NodeJS.Platform; home?: string; fs?: FolderProbe } = {},
): string {
  const platform = opts.platform ?? process.platform;
  const docs = platform === "linux" && opts.home ? (protonDocuments(game.steamAppId, opts.home, opts.fs) ?? documents) : documents;
  return (platform === "win32" ? win32.join : posix.join)(docs, "My Games", game.filterFolderName);
}

/** How Settings describes where that folder is, for the folder picker's hints. */
export function myGamesHint(game: { filterFolderName: string; steamAppId: string }, platform: NodeJS.Platform = process.platform): string {
  return platform === "linux"
    ? `steamapps/compatdata/${game.steamAppId}/pfx/drive_c/users/steamuser/Documents/My Games/${game.filterFolderName} (the game's Proton folder)`
    : `Documents\\My Games\\${game.filterFolderName}`;
}
