/**
 * Child process that runs Path of Building headless (started by PobEngine with
 * child_process.fork; in Electron that runs as plain Node). Its working directory is the
 * PoB install folder. Messages: { id, fn, args } -> { id, result } | { id, error }.
 */
import { join } from "node:path";
import { LuaHost, luaCall } from "./luaHost.js";

interface Request {
  id: number;
  fn: "bridge.load" | "bridge.setSets" | "bridge.compare" | "bridge.ping";
  args: unknown[];
}

const pobDir = process.env.POB_DIR;
const bridgeDir = process.env.BRIDGE_DIR;
const send = (msg: unknown) => process.send?.(msg);

try {
  if (!pobDir || !bridgeDir) throw new Error("POB_DIR and BRIDGE_DIR must be set.");
  process.chdir(pobDir);
  const lua = new LuaHost(pobDir);
  lua.run(`BRIDGE_DIR = ${JSON.stringify(bridgeDir.replace(/\\/g, "/"))}`);
  const started = Date.now();
  lua.runFile(join(bridgeDir, "bridge.lua"));
  send({ ready: true, bootMs: Date.now() - started });

  process.on("message", (raw) => {
    const req = raw as Request;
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
