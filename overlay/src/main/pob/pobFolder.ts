import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * A folder that can run PoB headless: Launch.lua and the calculation modules, plus on Windows
 * PoB's LuaJIT (lua51.dll). On Linux the LuaJIT comes from elsewhere (the Flatpak's, see
 * flatpak.ts), so the Lua files are enough.
 */
export function isPobFolder(dir: string, platform: NodeJS.Platform = process.platform): boolean {
  const lua = platform === "win32" ? existsSync(join(dir, "lua51.dll")) : true;
  return lua && existsSync(join(dir, "Launch.lua")) && existsSync(join(dir, "Modules", "Main.lua"));
}
