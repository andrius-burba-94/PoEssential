/**
 * Runs Path of Building headless, in an Electron utility process started by PobEngine
 * (utilityProcess.fork). Its working directory is the PoB engine folder (the managed copy or
 * the player's own install). Messages: { id, fn, args } -> { id, result } | { id, error }.
 */
import { join } from "node:path";
import { LuaHost, luaCall, luaLiteral } from "./luaHost.js";

interface Request {
  id: number;
  fn: string;
  args: unknown[];
}

interface ParentPort {
  on(event: "message", cb: (e: { data: unknown }) => void): void;
  postMessage(msg: unknown): void;
}

const port = (process as unknown as { parentPort?: ParentPort }).parentPort;
const send = (msg: unknown) => port?.postMessage(msg);
const pobDir = process.env.POB_DIR;
const bridgeDir = process.env.BRIDGE_DIR;
/** Linux: PoEssential's LuaJIT and lua-utf8 (resources/lua-runtime/linux-x64). */
const runtimeDir = process.env.LUA_RUNTIME;

try {
  if (!port) throw new Error("hostProcess must run as an Electron utility process.");
  if (!pobDir || !bridgeDir) throw new Error("POB_DIR and BRIDGE_DIR must be set.");
  process.chdir(pobDir);
  const windows = process.platform === "win32";
  if (!windows && !runtimeDir) throw new Error("LUA_RUNTIME must be set.");
  const lua = new LuaHost(windows ? join(pobDir, "lua51.dll") : join(runtimeDir!, "libluajit-5.1.so.2"));
  if (!windows) {
    // lua-utf8 and PoB's "#@" first lines (prelude.lua).
    lua.run(`LUA_UTF8 = ${luaLiteral(join(runtimeDir!, "lua-utf8.so"))}`);
    lua.runFile(join(bridgeDir, "prelude.lua"));
  }
  lua.run(`BRIDGE_DIR = ${JSON.stringify(bridgeDir.replace(/\\/g, "/"))}`);
  const started = Date.now();
  const boot = JSON.parse(lua.runFile(join(bridgeDir, "bridge.lua"))) as { version?: string };
  send({ ready: true, bootMs: Date.now() - started, version: boot.version });

  port.on("message", (e) => {
    const req = e.data as Request;
    try {
      const out = lua.run(luaCall(req.fn, req.args ?? []));
      send({ id: req.id, result: JSON.parse(out) });
    } catch (err) {
      send({ id: req.id, error: err instanceof Error ? err.message : String(err) });
    }
  });
} catch (err) {
  send({ fatal: err instanceof Error ? err.message : String(err) });
  setTimeout(() => process.exit(1), 100);
}
