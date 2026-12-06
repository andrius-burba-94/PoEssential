import { app } from "electron";
import { join } from "node:path";

/**
 * Where the app's own files are, run from source (`electron .` in overlay/) or installed.
 *
 * Installed layout (see electron-builder.yml):
 *   resources/app.asar        bundle/main.js, bundle/hostProcess.js, src/renderer/**
 *   resources/pob/            bridge.lua + _SimpleGraphic.def.lua (read by Lua, so not in the asar)
 *   resources/data/           the importer's generated game data
 *   resources/engines.json    PoB versions this build was tested with
 */
const packaged = () => app.isPackaged;
const appDir = () => app.getAppPath();

export const paths = {
  renderer: () => join(appDir(), "src", "renderer"),
  preload: () => join(appDir(), "src", "renderer", "preload.cjs"),
  preloadOverlay: () => join(appDir(), "src", "renderer", "preload-overlay.cjs"),
  /** The child process that runs PoB's Lua. */
  hostScript: () => (packaged() ? join(appDir(), "bundle", "hostProcess.js") : join(appDir(), "dist", "main", "pob", "hostProcess.js")),
  bridgeDir: () => (packaged() ? join(process.resourcesPath, "pob") : join(appDir(), "pob")),
  /** Game data for the importer; undefined = the importer's own folder (from source). */
  gameData: () => (packaged() ? join(process.resourcesPath, "data") : undefined),
  /** The built-in list of approved PoB engine versions. */
  builtinEngines: () => (packaged() ? join(process.resourcesPath, "engines.json") : join(appDir(), "pob", "engines.json")),
  /** Build-time settings: where updates and the online engine list come from. */
  appConfig: () => (packaged() ? join(process.resourcesPath, "app-config.json") : join(appDir(), "app-config.json")),
  /** Managed PoB engines live here (one folder per version). */
  enginesDir: () => join(app.getPath("userData"), "pob-engine"),
};
