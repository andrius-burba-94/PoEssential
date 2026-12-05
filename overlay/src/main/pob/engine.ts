import { fork, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Stats PoB returns (keys of build.calcsTab output, see pob/bridge.lua). */
export type PobStats = Record<string, number>;

export interface PobCompare {
  ok: boolean;
  error?: string;
  item?: string;
  base: PobStats;
  results: {
    slot: string;
    replacing?: string;
    stats: PobStats;
    unmetRequirements: { attr: "Str" | "Dex" | "Int"; need: number; have: number; from?: string }[];
  }[];
}

export interface PobLoad {
  ok: boolean;
  error?: string;
  className?: string;
  ascendancy?: string;
  level?: number;
  stats?: PobStats;
}

export type EngineStatus =
  | { state: "off"; reason: string }
  | { state: "starting" }
  | { state: "loading" }
  | { state: "ready"; character?: string }
  | { state: "error"; reason: string };

const here = dirname(fileURLToPath(import.meta.url));
const HOST = join(here, "hostProcess.js");
const BRIDGE_DIR = join(here, "..", "..", "..", "pob");

/** Finds a PoB Community install (the folder with lua51.dll and Launch.lua). */
export function findPobInstall(preferred?: string): { dir: string; version?: string } | undefined {
  const candidates = [
    preferred,
    process.env.APPDATA && join(process.env.APPDATA, "Path of Building Community"),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs", "Path of Building Community"),
    "C:\\Program Files\\Path of Building Community",
    "C:\\Program Files (x86)\\Path of Building Community",
  ].filter((d): d is string => !!d);
  for (const dir of candidates) {
    if (existsSync(join(dir, "lua51.dll")) && existsSync(join(dir, "Launch.lua")) && existsSync(join(dir, "Modules", "Main.lua"))) {
      let version: string | undefined;
      try {
        version = /<Version[^>]*number="([^"]+)"/.exec(readFileSync(join(dir, "manifest.xml"), "utf8"))?.[1];
      } catch {
        /* no manifest */
      }
      return { dir, version };
    }
  }
  return undefined;
}

/**
 * Runs Path of Building headless in a child process and talks to it. Starting PoB takes a few
 * seconds and loading a build a few more; after that each item comparison is fast (~100 ms).
 */
export class PobEngine {
  private child?: ChildProcess;
  private ready?: Promise<void>;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private loadedHash?: string;
  /** Set when the child was stopped because a request hung. */
  private restarting = false;
  status: EngineStatus = { state: "off", reason: "No character imported yet." };

  constructor(
    private readonly pobDir: string,
    private readonly log: (event: string, detail?: unknown) => void,
    private readonly onStatus: (s: EngineStatus) => void,
  ) {}

  private setStatus(s: EngineStatus): void {
    this.status = s;
    this.onStatus(s);
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.setStatus({ state: "starting" });
    this.ready = new Promise<void>((resolve, reject) => {
      const child = fork(HOST, [], {
        cwd: this.pobDir,
        env: { ...process.env, POB_DIR: this.pobDir, BRIDGE_DIR, ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      this.child = child;
      let stderr = "";
      child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
      child.stdout?.on("data", () => undefined); // PoB's own console output
      const bootTimer = setTimeout(() => reject(new Error("Path of Building took too long to start.")), 90_000);
      child.on("message", (msg: { ready?: boolean; bootMs?: number; fatal?: string; id?: number; result?: unknown; error?: string }) => {
        if (msg.ready) {
          clearTimeout(bootTimer);
          this.log("pob-ready", { bootMs: msg.bootMs });
          resolve();
          return;
        }
        if (msg.fatal) {
          clearTimeout(bootTimer);
          reject(new Error(msg.fatal));
          return;
        }
        const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
        if (!p) return;
        this.pending.delete(msg.id!);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(msg.error));
        else p.resolve(msg.result);
      });
      child.on("exit", (code) => {
        clearTimeout(bootTimer);
        this.log("pob-exit", { code, stderr: stderr.slice(-500) });
        for (const p of this.pending.values()) p.reject(new Error("Path of Building stopped."));
        this.pending.clear();
        this.child = undefined;
        this.ready = undefined;
        this.loadedHash = undefined;
        reject(new Error(`Path of Building stopped (code ${code}). ${stderr.slice(-300)}`));
        // Stopped on purpose after a stuck request: not an error, the next item starts it again.
        if (this.restarting) {
          this.restarting = false;
          this.setStatus({ state: "off", reason: "Path of Building is restarting." });
        }
      });
    });
    this.ready.catch((err: Error) => this.setStatus({ state: "error", reason: err.message }));
    return this.ready;
  }

  private async request<T>(fn: string, args: unknown[], timeoutMs: number): Promise<T> {
    await this.start();
    const child = this.child;
    if (!child) throw new Error("Path of Building isn't running.");
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Path of Building didn't answer in ${Math.round(timeoutMs / 1000)} s.`));
        // It's stuck (Lua runs one request at a time, so every later one would wait too):
        // stop it; the next request starts a fresh one and reloads the character.
        this.log("pob-timeout", { fn, timeoutMs });
        if (this.child === child) {
          this.restarting = true;
          child.kill();
        }
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      child.send({ id, fn, args });
    });
  }

  /** Loads the character's build (skips the work if this exact build is already loaded). */
  async loadCharacter(xml: string, hash: string, label: string, sets?: number[]): Promise<PobLoad> {
    if (this.loadedHash === hash && this.status.state === "ready") return { ok: true };
    this.setStatus({ state: "loading" });
    try {
      const res = await this.request<PobLoad>("bridge.load", [xml], 120_000);
      if (!res.ok) throw new Error(res.error ?? "The build didn't load.");
      if (sets?.length) await this.request("bridge.setSets", sets, 60_000);
      this.loadedHash = hash;
      this.setStatus({ state: "ready", character: label });
      this.log("pob-character-loaded", { label, level: res.level, ascendancy: res.ascendancy });
      return res;
    } catch (err) {
      this.setStatus({ state: "error", reason: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  }

  async compare(itemText: string): Promise<PobCompare> {
    return this.request<PobCompare>("bridge.compare", [itemText], 20_000);
  }

  stop(): void {
    this.child?.kill();
  }
}
