import { utilityProcess, type UtilityProcess } from "electron";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { game, pobGameOf } from "../game.js";
import { paths } from "../paths.js";
import { localFolder } from "../store.js";
import { isNetworkDrive } from "../platform/index.js";
import { FlatpakHost, flatpakLaunch, isFlatpakPobDir } from "./flatpak.js";
import { isPobFolder, staysLocal } from "./pobFolder.js";

/** Stats PoB returns (keys of build.calcsTab output, see pob/bridge.lua). */
export type PobStats = Record<string, number>;

export interface PobCompare {
  ok: boolean;
  error?: string;
  item?: string;
  /** PoB's item type, e.g. "Dagger", "One Handed Sword" (PoE1) or "One Hand Sword" (PoE2). */
  itemType?: string;
  /** The skill PoB calculates DPS for, e.g. "Cyclone". */
  mainSkill?: string;
  base: PobStats;
  results: {
    slot: string;
    replacing?: string;
    /** PoB's type of the item in the slot now; none for an empty slot. */
    replacingType?: string;
    replacingRarity?: string;
    /** Its base type, e.g. "Mail Breaker". */
    replacingBase?: string;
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
  mainSkill?: string;
  stats?: PobStats;
}

export type EngineStatus =
  | { state: "off"; reason: string }
  | { state: "starting" }
  | { state: "loading" }
  | { state: "ready"; character?: string }
  | { state: "error"; reason: string };

export { isPobFolder } from "./pobFolder.js";

/** What PobEngine starts: an Electron utility process (Windows) or a Flatpak sandbox (Linux). */
export interface EngineChild {
  postMessage(msg: { id: number; fn: string; args: unknown[] }): void;
  kill(): boolean;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- "message" carries the host's replies, "exit" the exit code
  on(event: "message" | "exit", cb: (arg: any) => void): unknown;
}

/** Starts the process that runs PoB's Lua for this folder. */
function launchEngine(pobDir: string): EngineChild {
  // Linux, the Path of Building Flatpak: its own LuaJIT, in its sandbox (flatpak.ts).
  if (process.platform === "linux" && isFlatpakPobDir(pobDir)) {
    return new FlatpakHost(flatpakLaunch(pobDir, paths.bridgeDir(), paths.luaRuntimeDir()));
  }
  // Everything else (PoEssential's own copy, or a PoB folder on Windows): an Electron utility
  // process (not child_process with ELECTRON_RUN_AS_NODE), so the installed app can switch the
  // RunAsNode fuse off. On Linux it runs PoEssential's own LuaJIT (LUA_RUNTIME).
  const runtime = paths.luaRuntimeDir();
  if (process.platform !== "win32" && !existsSync(join(runtime, "libluajit-5.1.so.2"))) {
    throw new Error(`PoEssential's Lua runtime is missing (${runtime}). Build it with: npm run build:lua-runtime`);
  }
  const child: UtilityProcess = utilityProcess.fork(paths.hostScript(), [], {
    cwd: pobDir,
    env: { ...process.env, POB_DIR: pobDir, BRIDGE_DIR: paths.bridgeDir(), ...(process.platform === "win32" ? {} : { LUA_RUNTIME: runtime }) },
    stdio: "pipe",
    serviceName: "Path of Building engine",
  });
  // Electron types each event separately; PobEngine only listens to "message" and "exit".
  return child as unknown as EngineChild;
}

/** Finds a Path of Building install for the current game (the folder with lua51.dll and Launch.lua). */
export function findPobInstall(preferred?: string): { dir: string; version?: string } | undefined {
  // PoE1 and PoE2 each have their own Path of Building.
  const defaults = process.platform === "win32" ? game().pobInstallDirs() : game().pobInstallDirsLinux();
  const candidates = [preferred, ...defaults].filter((d): d is string => !!d);
  for (const raw of candidates) {
    // The folder decides which lua51.dll is loaded: local drives only (no UNC paths, no
    // network shares mapped to a letter, including redirected AppData folders).
    const dir = localFolder(raw);
    if (!dir || isNetworkDrive(dir) || !staysLocal(dir)) continue;
    if (isPobFolder(dir)) {
      let version: string | undefined;
      let manifest = "";
      try {
        manifest = readFileSync(join(dir, "manifest.xml"), "utf8");
        version = /<Version[^>]*number="([^"]+)"/.exec(manifest)?.[1];
      } catch {
        /* no manifest */
      }
      // The other game's Path of Building can't read this game's builds or items.
      const forGame = pobGameOf(manifest);
      if (forGame && forGame !== game().id) continue;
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
  private child?: EngineChild;
  /** The PoB version that's running (from its own Launch.lua). */
  version?: string;
  private ready?: Promise<void>;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private loadedHash?: string;
  /** The DPS choice applied to the loaded build, and PoB's answer. */
  private dps?: { key: string; res: PobDps };
  /** Set when the child was stopped because a request hung. */
  private restarting = false;
  status: EngineStatus = { state: "off", reason: "No character imported yet." };

  constructor(
    readonly pobDir: string,
    private readonly log: (event: string, detail?: unknown) => void,
    private readonly onStatus: (s: EngineStatus) => void,
    private readonly prepareBuild?: (xml: string) => Promise<void>,
  ) {}

  private setStatus(s: EngineStatus): void {
    this.status = s;
    this.onStatus(s);
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.setStatus({ state: "starting" });
    this.ready = new Promise<void>((resolve, reject) => {
      let child: EngineChild;
      try {
        child = launchEngine(this.pobDir);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
        // Nothing started: let the next request try again (e.g. once lua-utf8.so is built).
        queueMicrotask(() => (this.ready = undefined));
        return;
      }
      this.child = child;
      let stderr = "";
      child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
      child.stdout?.on("data", () => undefined); // PoB's own console output
      const bootTimer = setTimeout(() => reject(new Error("Path of Building took too long to start.")), 90_000);
      child.on("message", (msg: { ready?: boolean; bootMs?: number; version?: string; fatal?: string; id?: number; result?: unknown; error?: string }) => {
        if (msg.ready) {
          clearTimeout(bootTimer);
          this.version = msg.version;
          this.log("pob-ready", { bootMs: msg.bootMs, version: msg.version, dir: this.pobDir });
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
        this.dps = undefined;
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
      child.postMessage({ id, fn, args });
    });
  }

  /**
   * Which DPS comparisons use (see bridge.setDps): all skills (Full DPS) or one by name. Kept
   * until the next build loads; asking again for the same choice costs nothing.
   */
  async applyDps(focus: DpsFocus): Promise<PobDps> {
    const key = `${this.loadedHash}|${focus.mode}|${focus.skill ?? ""}`;
    if (this.dps?.key === key) return this.dps.res;
    const res = await this.request<PobDps>("bridge.setDps", [focus.mode, focus.skill ?? ""], 60_000);
    if (res.ok) this.dps = { key, res };
    return res;
  }

  /** Loads the character's build (skips the work if this exact build is already loaded). */
  async loadCharacter(xml: string, hash: string, label: string, sets?: number[]): Promise<PobLoad> {
    if (this.loadedHash === hash && this.status.state === "ready") return { ok: true };
    this.setStatus({ state: "loading" });
    this.dps = undefined;
    try {
      // The managed engine fetches any older passive tree version the build uses first.
      await this.prepareBuild?.(xml);
      let res = await this.request<PobLoad>("bridge.load", [xml], 120_000);
      if (!res.ok) {
        // PoB can't load another build after one failed (see bridge.load): the next request starts a fresh one.
        this.log("pob-load-failed", { label, error: res.error });
        this.stop();
        throw new Error(res.error ?? "Path of Building couldn't load this build.");
      }
      // A guide loadout: switch to its tree, items, skills and config (like picking it in PoB).
      if (sets?.length) {
        const after = await this.request<{ ok: boolean; mainSkill?: string; stats?: PobStats }>("bridge.setSets", sets, 60_000);
        res = { ...res, ...(after.mainSkill ? { mainSkill: after.mainSkill } : {}), ...(after.stats ? { stats: after.stats } : {}) };
      }
      this.loadedHash = hash;
      this.setStatus({ state: "ready", character: label });
      this.log("pob-character-loaded", { label, level: res.level, ascendancy: res.ascendancy });
      return res;
    } catch (err) {
      this.setStatus({ state: "error", reason: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  }

  /**
   * PoB XML for a character from the Path of Exile account API (the JSON PoB saves when it imports
   * one), made by this PoB's own importer, so skills only this PoB knows come through. It replaces
   * the loaded build: the next loadCharacter loads again.
   */
  async importAccount(json: string): Promise<string> {
    this.loadedHash = undefined;
    this.dps = undefined;
    const res = await this.request<{ ok: boolean; xml?: string; error?: string }>("bridge.importAccountJson", [json], 120_000);
    if (!res.ok || !res.xml) throw new Error(res.error ?? "Path of Building couldn't import the character.");
    return res.xml;
  }

  /** What the loaded build has: items, skills, passives (checks and troubleshooting). */
  async describe(): Promise<Record<string, unknown>> {
    return this.request("bridge.describe", [], 30_000);
  }

  /** Starts PoB and checks it answers (used to test a freshly downloaded engine). */
  async ping(): Promise<{ ok: boolean; version?: string }> {
    return this.request("bridge.ping", [], 30_000);
  }

  /** Ways out of the bridge's Lua sandbox that are open (none expected; for the engine check). */
  async sandbox(): Promise<{ ok: boolean; open: string[] }> {
    return this.request("bridge.sandbox", [], 30_000);
  }

  async compare(itemText: string): Promise<PobCompare> {
    return this.request<PobCompare>("bridge.compare", [itemText], 20_000);
  }

  // ---- Passive tree (see bridge.lua) ----

  treeData(): Promise<TreeData> {
    return this.request<TreeData>("bridge.treeData", [], 60_000);
  }

  treeSpec(): Promise<TreeSpec> {
    return this.request<TreeSpec>("bridge.treeSpec", [], 30_000);
  }

  /** set (PoE2): 0 normal points, 1-3 into weapon set I-III. */
  treeToggle(nodeId: number, set = 0): Promise<TreeSpec> {
    return this.request<TreeSpec>("bridge.treeToggle", [nodeId, set], 30_000);
  }

  treeReset(): Promise<TreeSpec> {
    return this.request<TreeSpec>("bridge.treeReset", [], 30_000);
  }

  treeHover(nodeId: number, set = 0): Promise<TreeHover> {
    return this.request<TreeHover>("bridge.treeHover", [nodeId, set], 20_000);
  }

  /** Stats with exactly these passives (a JSON list, so any length passes as one argument). */
  /** sets (PoE2): the other tree's weapon set passives, node id -> set 1-3; options: the options it picked, node id -> effect id. */
  treeWhatIf(ids: number[], sets?: Record<string, number>, options?: Record<string, number>): Promise<{ ok: boolean; error?: string; base?: PobStats; stats?: PobStats }> {
    return this.request("bridge.treeWhatIfJson", [JSON.stringify(sets || options ? { ids, sets, options } : ids)], 30_000);
  }

  /** Which weapon set PoB calculates with (PoE2): 1-3, or 0 for the build's own. */
  treeWeaponSet(set: number): Promise<TreeSpec> {
    return this.request<TreeSpec>("bridge.treeWeaponSet", [set], 30_000);
  }

  /** What PoB's own gem tooltips say, in the order asked (false: a gem this PoB doesn't know). */
  gemCards(gems: GemAsk[]): Promise<{ ok: boolean; noBuild?: boolean; error?: string; cards?: (GemCard | false)[]; failed?: string }> {
    return this.request("bridge.gemCards", [JSON.stringify(gems)], 30_000);
  }

  // ---- Guide gap report (see bridge.lua and docs/spec-guide-gap.md) ----

  /** What the loaded build is made of: items, skill groups, passives, config, numbers. */
  gapSnapshot(): Promise<GapSnapshot> {
    return this.request<GapSnapshot>("bridge.gapSnapshot", [], 30_000);
  }

  /** The other build's passives this one lacks, grouped by notable (ids: the other build's). */
  gapNodeGroups(ids: number[]): Promise<GapNodeGroups> {
    return this.request<GapNodeGroups>("bridge.gapNodeGroups", [JSON.stringify(ids)], 30_000);
  }

  // ---- Patch impact report (see bridge.lua and docs/spec-patch-impact.md) ----

  /** Each older definition put back on its own; the build is unchanged afterwards. */
  putBack(list: PutBack[]): Promise<PutBackBatch> {
    return this.request<PutBackBatch>("bridge.putBack", [JSON.stringify(list)], 60_000 + list.length * 5_000);
  }

  /** Passives' stat lines on the loaded build's tree. */
  nodeStats(ids: number[]): Promise<{ ok: boolean; nodes: Record<string, { name?: string; sd: string[] }> }> {
    return this.request("bridge.nodeStats", [JSON.stringify(ids)], 30_000);
  }

  /** Many what-ifs in one round trip; the build is unchanged afterwards. */
  whatIfBatch(list: WhatIf[]): Promise<WhatIfBatch> {
    return this.request<WhatIfBatch>("bridge.whatIfBatch", [JSON.stringify(list)], 60_000 + list.length * 5_000);
  }

  stop(): void {
    this.child?.kill();
  }
}

/** A passive as the tree view draws it (see bridge.treeData). */
export interface TreeNode {
  id: number;
  x: number;
  y: number;
  /** n normal, N notable, K keystone, M mastery, J jewel socket, C class start, A ascendancy start, I group emblem (a picture, not a passive) */
  t: string;
  n?: string;
  s: string[];
  l: number[];
  a?: 1;
  attr?: 1;
  /** PoE2: the options it offers, one of which is picked (TreeSpec.options): effect id, name, stats, picture. */
  opts?: { e: number; n?: string; s: string[]; ic?: string }[];
  /** Links drawn as arcs (PoE2): other id -> the arc's radius, signed by the side it bends to as seen from this node. */
  c?: Record<string, number>;
  /** Its picture: the icon's art path ("Art/2DArt/SkillIcons/passives/Life"), or a group emblem's pattern. */
  ic?: string;
  g?: number;
  o?: number;
  gx?: number;
  gy?: number;
  r?: number;
  start?: 1;
}

export interface TreeSpec {
  ok: boolean;
  error?: string;
  treeVersion?: string;
  className?: string;
  ascendancy?: string;
  allocated?: number[];
  /**
   * PoB's count. PoE2 adds the weapon set passives per set (I, II, III), the normal points
   * (used minus those), the weapon set points the build has and how many sets it can use.
   */
  points?: { used?: number; ascendancy?: number; normal?: number; weaponSets?: number[]; weaponSetMax?: number; weaponSetCount?: number };
  /** PoE2: the allocated weapon set passives, by set ("1", "2", "3"). */
  weaponSets?: Record<string, number[]>;
  /** PoE2's PoB: passives can go into weapon sets. */
  weaponSetsOn?: boolean;
  /** The weapon set PoB calculates with (its weapons and its weapon set passives). */
  activeWeaponSet?: number;
  /** PoE2: the attribute each allocated "+5 to any Attribute" passive gives (the tree colours them). */
  attributes?: { str?: number[]; dex?: number[]; int?: number[] };
  /** PoE2: the option picked on each allocated passive that offers several: node id -> effect id. */
  options?: Record<string, number>;
  mainSkill?: string;
  stats?: PobStats;
}

export interface TreeData extends TreeSpec {
  nodes?: TreeNode[];
}

export interface TreeHover {
  ok: boolean;
  error?: string;
  alloc?: boolean;
  /** PoE2, allocated: 0 a normal point, 1-3 weapon set I-III. */
  allocMode?: number;
  /** Why it can't be allocated (or removed) with the chosen set, as PoB's tree says it. */
  blocked?: string;
  /** The option (effect id) allocating it picks, when it offers several. */
  option?: number;
  reachable?: boolean;
  pathLength?: number;
  /** The passives on the way to it, or (allocated) those that come off with it. */
  pathIds?: number[];
  base?: PobStats;
  node?: PobStats;
  path?: PobStats;
}

/** What comparisons count as DPS: every skill (PoB's Full DPS), or one skill by name. */
export interface DpsFocus {
  mode: "full" | "skill";
  skill?: string;
}

export interface PobDps {
  ok: boolean;
  error?: string;
  mode?: "full" | "skill";
  /** mode "skill": whether the build (this loadout) has that skill. */
  found?: boolean;
  mainSkill?: string;
  /** The active skills of the build's enabled skill groups, in PoB's order. */
  skills?: string[];
  /** Full DPS: skills left out because PoB's numbers for them aren't finite. */
  stats?: PobStats;
}

// ---- Guide gap report (bridge.gapSnapshot, gapNodeGroups, whatIfBatch) ----

export interface GapItem {
  slot: string;
  /** Jewel sockets: the passive the socket is on. */
  nodeId?: number;
  weaponSet?: number;
  inactive?: boolean;
  /** A unique the load filled in from PoB's own list (its text is the list's). */
  fromList?: boolean;
  name?: string;
  rarity?: string;
  base?: string;
  /** The item's text as PoB saves it. */
  raw: string;
}

export interface GapGem {
  name: string;
  nameSpec?: string;
  /** PoB's gem id: names the same gem in every build of one PoB version. */
  gemId?: string;
  /** The skill it grants, as PoB's data names it ("IceShotPlayer"). */
  effectId?: string;
  skillId?: string;
  level?: number;
  quality?: number;
  qualityId?: string;
  enabled: boolean;
  support: boolean;
}

export interface GapGroup {
  /** Position in PoB's skill group list (1-based), as gem ops name it. */
  index: number;
  label?: string;
  /** The item slot its gems socket into (PoE1). */
  slot?: string;
  enabled: boolean;
  /** Granted by an item rather than socketed gems. */
  fromItem?: boolean;
  /** The active skills the group makes. */
  actives: string[];
  gems: GapGem[];
}

/** A gem to describe: the skill it grants names it best, then PoB's gem id, then its name. */
export interface GemAsk {
  name: string;
  skillId?: string;
  gemId?: string;
  level?: number;
  quality?: number;
}

/** One gem as the game's tooltip shows it (see bridge.gemCards), at its level and quality. */
export interface GemCard {
  name: string;
  /** PoE2: "Spell", "Support"… */
  type?: string;
  tags?: string;
  support: boolean;
  /** The gem itself, then each further part of the skill with its name ("Projectile Damage"). */
  sections: { title?: string; /** [label, value]; no label for a line of its own. */ props: [string, string][]; desc: string[]; stats: string[] }[];
  /** "Legacy Gem"… */
  notes: string[];
  flavour: string[];
}

export interface GapSnapshot {
  ok: boolean;
  error?: string;
  className?: string;
  ascendancy?: string;
  level?: number;
  treeVersion?: string;
  mainSkill?: string;
  mainGroup?: number;
  /** PoE2: the weapon set PoB calculates with (1-3). */
  weaponSet?: number;
  stats?: PobStats;
  items: GapItem[];
  groups: GapGroup[];
  /** Allocated passives; set (PoE2): weapon set 1-3. */
  /** Allocated passives; option: the one picked (effect id) on a passive that offers several. */
  nodes: { id: number; set?: number; option?: number }[];
  /** The active config set's options. */
  config: Record<string, boolean | number | string>;
  /** How PoB's Configuration tab names each option (and a list option's value). */
  configMeta?: Record<string, ConfigMeta>;
}

export interface ConfigMeta {
  label?: string;
  /** check, count, list, integer, float… */
  type?: string;
  /** A list option: the value's name, e.g. "Act 10 (-60%)". */
  value?: string;
}

export interface GapNodeGroup {
  /** The notable, keystone, jewel socket or ascendancy notable. */
  head: number;
  name?: string;
  /** TreeNode type letter (N notable, K keystone, J jewel socket…). */
  type?: string;
  ascendancy?: string;
  /** The missing passives to allocate for it: the head and those on the way. */
  nodes: number[];
  /** false: no way in through the other build's passives (only the head is counted). */
  reached: boolean;
}

export interface GapNodeGroups {
  ok: boolean;
  error?: string;
  groups: GapNodeGroup[];
  /** Missing passives on no group's way. */
  rest: number[];
  /** Missing masteries (their effect is picked in PoB, so not calculated). */
  masteries: { id: number; name?: string }[];
  /** Passives this build has and the other hasn't. */
  extra: number[];
  points?: { used: number; ascendancy?: number };
}

export type GemOp =
  | { op: "set"; group: number; gem: number; level?: number; quality?: number; qualityId?: string }
  | { op: "add"; group: number; gem: Partial<GapGem> }
  | { op: "remove"; group: number; gem: number }
  | { op: "replaceGroup"; group: number; gems: Partial<GapGem>[] }
  | { op: "addGroup"; label?: string; gems: Partial<GapGem>[] };

/** One what-if for bridge.whatIfBatch; the parts combine. */
export interface WhatIf {
  id: string;
  item?: { slot: string; raw: string };
  nodes?: { ids: number[]; sets?: Record<string, number>; options?: Record<string, number>; remove?: number[] };
  gems?: GemOp[];
  config?: { replace?: Record<string, unknown>; set?: Record<string, unknown>; unset?: string[] };
}

export interface WhatIfResult {
  id?: string;
  ok: boolean;
  error?: string;
  stats?: PobStats;
  /** Item and passive what-ifs: the numbers PoB's calculator gives without the change. */
  base?: PobStats;
  /** Gems PoB didn't recognise (left out of the numbers). */
  unknownGems?: string[];
}

/** One older definition to put back (bridge.putBack). */
export type PutBack = { id: string } & (
  | { kind: "skill"; skillId: string; file: string }
  | { kind: "base"; name: string; key: string; file: string }
  | { kind: "unique"; name: string; text: string }
  | { kind: "node"; node: number; sd: string[] }
  | { kind: "misc"; file: string }
);

export interface PutBackBatch {
  ok: boolean;
  error?: string;
  results: { id?: string; ok: boolean; error?: string; stats?: PobStats }[];
}

export interface WhatIfBatch {
  ok: boolean;
  error?: string;
  results: WhatIfResult[];
}
