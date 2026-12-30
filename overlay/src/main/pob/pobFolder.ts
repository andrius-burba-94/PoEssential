import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isNetworkDrive } from "../platform/index.js";
import { localFolder } from "../store.js";

/**
 * A folder that can run PoB headless: Launch.lua and the calculation modules, plus on Windows
 * PoB's LuaJIT (lua51.dll). On Linux the LuaJIT comes from elsewhere (the Flatpak's, see
 * flatpak.ts), so the Lua files are enough.
 */
export function isPobFolder(dir: string, platform: NodeJS.Platform = process.platform): boolean {
  const lua = platform === "win32" ? existsSync(join(dir, "lua51.dll")) : true;
  return lua && existsSync(join(dir, "Launch.lua")) && existsSync(join(dir, "Modules", "Main.lua"));
}

/** Whether a folder is on this PC once links in its path are followed (false when it doesn't exist). */
export function staysLocal(dir: string): boolean {
  try {
    const real = localFolder(realpathSync.native(dir));
    return !!real && !isNetworkDrive(real);
  } catch {
    return false;
  }
}
