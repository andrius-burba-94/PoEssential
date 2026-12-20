import { app } from "electron";
import { homedir } from "node:os";
import { join } from "node:path";
import { game, gameDataDir } from "./game.js";
import { myGamesDir } from "./gameFolders.js";

/**
 * Where the app's own files are, run from source (`electron .` in overlay/) or installed.
 * Game-specific files follow the game picked at start (see game.ts).
 *
 * Installed layout (see scripts/package.mjs):
 *   resources/app.asar             bundle/main.js, bundle/hostProcess.js, src/renderer/**
 *   resources/pob/                 bridge.lua, host.lua, _SimpleGraphic.def.lua (read by Lua, so not in the asar)
 *   resources/lua-runtime/linux-x64/   Linux: PoEssential's LuaJIT and lua-utf8.so (scripts/build-lua-runtime.sh)
 *   resources/data/, data-poe2/    the importer's generated game data (PoE1, PoE2)
 *   resources/engines.json, engines-poe2.json   PoB versions this build was tested with
 *   resources/filters/, filters-poe2/           bundled base loot filters
 *
 * Settings, the log and the managed PoB engine are per game: PoE1 in the settings folder
 * itself (as before PoE2 support), PoE2 in its "poe2" subfolder.
 */
const packaged = () => app.isPackaged;
const appDir = () => app.getAppPath();
const poe2 = () => game().id === "poe2";

export const paths = {
  renderer: () => join(appDir(), "src", "renderer"),
  preload: () => join(appDir(), "src", "renderer", "preload.cjs"),
  preloadOverlay: () => join(appDir(), "src", "renderer", "preload-overlay.cjs"),
  preloadChooser: () => join(appDir(), "src", "renderer", "preload-chooser.cjs"),
  preloadUpdate: () => join(appDir(), "src", "renderer", "preload-update.cjs"),
  preloadTree: () => join(appDir(), "src", "renderer", "preload-tree.cjs"),
  preloadGap: () => join(appDir(), "src", "renderer", "preload-gap.cjs"),
  preloadPatch: () => join(appDir(), "src", "renderer", "preload-patch.cjs"),
  /** The child process that runs PoB's Lua. */
  hostScript: () => (packaged() ? join(appDir(), "bundle", "hostProcess.js") : join(appDir(), "dist", "main", "pob", "hostProcess.js")),
  bridgeDir: () => (packaged() ? join(process.resourcesPath, "pob") : join(appDir(), "pob")),
  /** Linux: PoEssential's LuaJIT (libluajit-5.1.so.2) and lua-utf8.so, for its own PoB and the Flatpak's. */
  luaRuntimeDir: () => join(packaged() ? process.resourcesPath : join(appDir(), "resources"), "lua-runtime", `${process.platform}-${process.arch}`),
  /** Game data for the importer; undefined = the importer's own folder (from source). */
  gameData: () => (packaged() ? join(process.resourcesPath, poe2() ? "data-poe2" : "data") : undefined),
  /** The built-in list of approved PoB engine versions. */
  builtinEngines: () => {
    const file = poe2() ? "engines-poe2.json" : "engines.json";
    return packaged() ? join(process.resourcesPath, file) : join(appDir(), "pob", file);
  },
  /** Bundled base loot filters (NeverSink's, MIT). */
  filtersDir: () => {
    const dir = poe2() ? "filters-poe2" : "filters";
    return packaged() ? join(process.resourcesPath, dir) : join(appDir(), "resources", dir);
  },
  /** Build-time settings: where updates and the online engine list come from. */
  appConfig: () => (packaged() ? join(process.resourcesPath, "app-config.json") : join(appDir(), "app-config.json")),
  /** This game's settings folder: settings.json and overlay.log. */
  gameUserData: () => gameDataDir(app.getPath("userData")),
  /**
   * The game's own folder (loot filters, Build Planner): Documents\My Games\<game> on Windows
   * (Electron follows OneDrive-redirected Documents), the Proton prefix's on Linux.
   */
  myGames: () => myGamesDir(game(), app.getPath("documents"), { home: homedir() }),
  /** Managed PoB engines live here (one folder per version). */
  enginesDir: () => join(gameDataDir(app.getPath("userData")), "pob-engine"),
};
