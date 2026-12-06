/**
 * Runs Path of Building headless, in an Electron utility process started by PobEngine
 * (utilityProcess.fork). Its working directory is the PoB engine folder (the managed copy or
 * the player's own install). Messages: { id, fn, args } -> { id, result } | { id, error }.
 */
import { join } from "node:path";
import { LuaHost, luaCall } from "./luaHost.js";

interface Request {
  id: number;
  fn: "bridge.load" | "bridge.setSets" | "bridge.compare" | "bridge.ping";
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

try {
  if (!port) throw new Error("hostProcess must run as an Electron utility process.");
  if (!pobDir || !bridgeDir) throw new Error("POB_DIR and BRIDGE_DIR must be set.");
  process.chdir(pobDir);
  const lua = new LuaHost(pobDir);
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
