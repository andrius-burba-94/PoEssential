/**
 * Linux: Path of Building as players install it, the "Rusty Path of Building" Flatpak
 * (community.pathofbuilding.PathOfBuilding, both games). Its Rust host can't run PoEssential's
 * bridge, but the Flatpak also ships PoB's LuaJIT as a plain `luajit`. So PoEssential runs
 * pob/host.lua with that `luajit`, inside the Flatpak's own runtime, and talks to it over
 * stdin/stdout (see host.lua for the framing).
 *
 * The sandbox is tighter than the app's own: no network, no IPC, no display or GPU, and only
 * three folders, all read-only: PoB's Lua files, PoEssential's bridge, and the lua-utf8 module.
 * PoB's `userdata` folder (account sign-in tokens in Settings.xml) is never shared with it.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { posix } from "node:path";
import type { Readable } from "node:stream";
import type { EngineChild } from "./engine.js";
import { luaCall } from "./luaHost.js";

// Linux paths, whatever system runs the tests.
const { join, relative, isAbsolute, dirname } = posix;

export const RUSTY_POB_APP = "community.pathofbuilding.PathOfBuilding";

/** The Flatpak's own folder: ~/.var/app/<app id>. */
export function rustyPobHome(home = homedir()): string {
  return join(home, ".var", "app", RUSTY_POB_APP);
}

/** Where Rusty PoB keeps each game's Path of Building (Lua files, kept up to date by PoB's updater). */
export function rustyPobDir(gameId: "poe1" | "poe2", home = homedir()): string {
  return join(rustyPobHome(home), "data", gameId === "poe2" ? "RustyPathOfBuilding2" : "RustyPathOfBuilding1");
}

/** Saved builds of Rusty PoB's Path of Building (PoE1 "Path of Building", PoE2 "Path of Building (PoE2)"). */
export function rustyPobBuildsDir(gameId: "poe1" | "poe2", home = homedir()): string {
  return join(rustyPobDir(gameId, home), "userdata", gameId === "poe2" ? "Path of Building (PoE2)" : "Path of Building", "Builds");
}

/** Whether a PoB folder belongs to the Flatpak (so it has to run through `flatpak run`). */
export function isFlatpakPobDir(dir: string, home = homedir()): boolean {
  const rel = relative(rustyPobHome(home), dir);
  return !!rel && !rel.startsWith("..") && !isAbsolute(rel);
}

export interface FlatpakLaunch {
  pobDir: string;
  bridgeDir: string;
  /** lua-utf8.so built for PoB's LuaJIT (not linked to libluajit: the `luajit` executable provides it). */
  utf8Module: string;
}

/** `flatpak run` arguments. Paths must be absolute and resolved: flatpak refuses ".." in them. */
export function flatpakArgs(l: FlatpakLaunch): string[] {
  const hostLua = join(l.bridgeDir, "host.lua");
  return [
    "run",
    "--sandbox",
    // Stopping `flatpak run` must stop PoB too (a stuck request is stopped this way).
    "--die-with-parent",
    "--unshare=network",
    "--unshare=ipc",
    "--nosocket=x11",
    "--nosocket=fallback-x11",
    "--nosocket=wayland",
    "--nosocket=pulseaudio",
    "--nodevice=dri",
    `--filesystem=${l.pobDir}:ro`,
    `--filesystem=${l.bridgeDir}:ro`,
    `--filesystem=${dirname(l.utf8Module)}:ro`,
    "--command=luajit",
    `--cwd=${l.pobDir}`,
    RUSTY_POB_APP,
    hostLua,
    l.utf8Module,
    l.bridgeDir,
  ];
}

/** One request for host.lua: "<bytes>\n<chunk>". */
export function encodeRequest(chunk: string): Buffer {
  const body = Buffer.from(chunk, "utf8");
  return Buffer.concat([Buffer.from(`${body.length}\n`, "ascii"), body]);
}

export interface Frame {
  ok: boolean;
  text: string;
}

/** Splits host.lua's stdout into replies ("\x1eok <bytes>\n<text>"). Lengths are in bytes. */
export class FrameReader {
  private buf: Buffer = Buffer.alloc(0);

  push(data: Buffer): Frame[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, data]) : data;
    const frames: Frame[] = [];
    for (;;) {
      if (!this.buf.length) break;
      if (this.buf[0] !== 0x1e) throw new Error("Path of Building wrote something that isn't a reply.");
      const nl = this.buf.indexOf(0x0a);
      if (nl < 0) break;
      const m = /^(ok|err) (\d{1,10})$/.exec(this.buf.subarray(1, nl).toString("ascii"));
      if (!m) throw new Error("Path of Building sent a broken reply.");
      const end = nl + 1 + Number(m[2]);
      if (this.buf.length < end) break;
      frames.push({ ok: m[1] === "ok", text: this.buf.subarray(nl + 1, end).toString("utf8") });
      this.buf = this.buf.subarray(end);
    }
    return frames;
  }
}

interface Request {
  id: number;
  fn: string;
  args: unknown[];
}

/**
 * The PoB engine as a `flatpak run` child, with the part of Electron's UtilityProcess that
 * PobEngine uses: postMessage({ id, fn, args }), "message" ({ ready, version } | { fatal } |
 * { id, result } | { id, error }), "exit", kill(), stdout and stderr.
 */
export class FlatpakHost extends EventEmitter implements EngineChild {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly reader = new FrameReader();
  /** Ids waiting for a reply, oldest first (host.lua answers one request at a time, in order). */
  private readonly queue: number[] = [];
  private booted = false;
  private exited = false;
  readonly stdout: Readable | null = null;
  readonly stderr: Readable;

  constructor(launch: FlatpakLaunch, spawnFn: typeof spawn = spawn) {
    super();
    const started = Date.now();
    this.child = spawnFn("flatpak", flatpakArgs(launch), { stdio: ["pipe", "pipe", "pipe"] }) as ChildProcessWithoutNullStreams;
    this.stderr = this.child.stderr;
    this.child.stdout.on("data", (d: Buffer) => {
      let frames: Frame[];
      try {
        frames = this.reader.push(d);
      } catch (err) {
        this.fail(err instanceof Error ? err.message : String(err));
        return;
      }
      for (const f of frames) this.onFrame(f, started);
    });
    this.child.stdin.on("error", () => undefined); // the child went away; "exit" says so
    this.child.on("error", (err: NodeJS.ErrnoException) => {
      this.fail(err.code === "ENOENT" ? "Flatpak isn't installed, so the installed Path of Building can't run." : err.message);
    });
    this.child.on("exit", (code, signal) => this.onExit(code ?? (signal ? 1 : 0)));
  }

  private onFrame(f: Frame, started: number): void {
    if (!this.booted) {
      this.booted = true;
      if (!f.ok) {
        this.emit("message", { fatal: f.text });
        return;
      }
      let version: string | undefined;
      try {
        version = (JSON.parse(f.text) as { version?: string }).version;
      } catch {
        /* the start-up result has no version */
      }
      this.emit("message", { ready: true, bootMs: Date.now() - started, version });
      return;
    }
    const id = this.queue.shift();
    if (id === undefined) return;
    if (!f.ok) {
      this.emit("message", { id, error: f.text });
      return;
    }
    try {
      this.emit("message", { id, result: JSON.parse(f.text) as unknown });
    } catch {
      this.emit("message", { id, error: "Path of Building's answer wasn't valid JSON." });
    }
  }

  private fail(message: string): void {
    if (this.exited) return;
    if (!this.booted) {
      this.booted = true;
      this.emit("message", { fatal: message });
    }
    this.kill();
    // spawn errors (no flatpak) come without an "exit" event.
    setTimeout(() => this.onExit(1), 100);
  }

  private onExit(code: number): void {
    if (this.exited) return;
    this.exited = true;
    this.emit("exit", code);
  }

  postMessage(msg: Request): void {
    if (this.exited) return;
    let chunk: string;
    try {
      chunk = luaCall(msg.fn, msg.args ?? []);
    } catch (err) {
      queueMicrotask(() => this.emit("message", { id: msg.id, error: err instanceof Error ? err.message : String(err) }));
      return;
    }
    this.queue.push(msg.id);
    this.child.stdin.write(encodeRequest(chunk));
  }

  kill(): boolean {
    // Closing stdin ends host.lua's loop; the signal covers a request that's stuck.
    this.child.stdin.end();
    return this.child.kill();
  }
}

/** The lua-utf8 module and bridge folder resolved for `flatpak run`, or why they can't be used. */
export function flatpakLaunch(pobDir: string, bridgeDir: string, runtimeDir: string): FlatpakLaunch {
  const utf8 = join(runtimeDir, "lua-utf8.so");
  if (!existsSync(utf8)) throw new Error(`The lua-utf8 module is missing (${utf8}). Build it with: npm run build:lua-runtime`);
  return { pobDir: realpathSync(pobDir), bridgeDir: realpathSync(bridgeDir), utf8Module: realpathSync(utf8) };
}
