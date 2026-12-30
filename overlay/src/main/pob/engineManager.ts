import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { game } from "../game.js";
import { approvedIn, compareVersions, newestList, olderList, validList, verifySignedList, type EngineEntry, type EngineList } from "./engineList.js";
import { engineDir, ensureTrees, installEngine, pobRepo, type EngineInfo, type FetchFn } from "./managed.js";

/** What Settings shows about the managed engine. */
export interface ManagedState {
  state: "idle" | "downloading" | "ready" | "error";
  /** The version in use. */
  version?: string;
  /** The version being downloaded, and how far along (0..1). */
  target?: string;
  progress?: number;
  message?: string;
  /** Newest PoB release on GitHub, when it's newer than every approved version. */
  newerPob?: string;
  checkedAt?: string;
}

export interface ManagerOptions {
  enginesDir: string;
  builtinListPath: string;
  /** Signed online list (optional; see engineList.ts). */
  remoteListUrl?: string;
  fetch?: FetchFn;
  log: (event: string, detail?: unknown) => void;
  onChange: () => void;
  /** A new version is installed and tested: start using this folder. */
  onSwitch: (dir: string, version: string) => void;
  /** Starts PoB in the folder and checks it answers; throws if not. */
  smokeTest: (dir: string) => Promise<void>;
}

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

interface LocalState {
  /** Versions that failed the start-up test here (not retried until their entry changes). */
  bad: Record<string, string>;
  /** The signed online list, as downloaded (re-verified on every start). */
  signedList?: string;
}

/**
 * Keeps the managed PoB engine current: the newest approved version is downloaded in the
 * background, tested, and only then used. The version in use keeps working meanwhile, and the
 * previous one is kept so a bad update can't leave the app without calculations.
 */
export class EngineManager {
  private st: ManagedState = { state: "idle" };
  private inUse?: { dir: string; version: string };
  private local: LocalState = { bad: {} };
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(private readonly o: ManagerOptions) {
    this.local = this.readLocal();
    this.inUse = this.newestInstalled();
    if (this.inUse) this.st = { state: "ready", version: this.inUse.version };
  }

  state(): ManagedState {
    return { ...this.st };
  }

  /** The engine folder to use now, if one is installed. */
  current(): { dir: string; version: string } | undefined {
    return this.inUse;
  }

  /** Checks for updates now and every few hours. */
  start(): void {
    void this.check();
    this.timer ??= setInterval(() => void this.check(), CHECK_EVERY_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  ensureTrees(dir: string, xml: string): Promise<void> {
    const commit = this.approved().find((e) => engineDir(this.o.enginesDir, e.pob) === dir)?.commit;
    return ensureTrees(dir, xml, this.o.fetch, commit).then((added) => {
      if (added.length) this.o.log("pob-engine-trees", { added });
    });
  }

  /** One update check (concurrent calls share it). */
  check(): Promise<void> {
    this.running ??= this.runCheck().finally(() => (this.running = undefined));
    return this.running;
  }

  // ---- internals

  private set(patch: Partial<ManagedState>): void {
    this.st = { ...this.st, ...patch };
    this.o.onChange();
  }

  private localFile(): string {
    return join(this.o.enginesDir, "state.json");
  }

  private readLocal(): LocalState {
    try {
      const raw = JSON.parse(readFileSync(this.localFile(), "utf8")) as Partial<LocalState>;
      return { bad: raw.bad && typeof raw.bad === "object" ? raw.bad : {}, ...(typeof raw.signedList === "string" ? { signedList: raw.signedList } : {}) };
    } catch {
      return { bad: {} };
    }
  }

  private async saveLocal(): Promise<void> {
    await mkdir(this.o.enginesDir, { recursive: true });
    await writeFile(this.localFile(), JSON.stringify(this.local, null, 2));
  }

  private builtinList(): EngineList | undefined {
    try {
      return validList(JSON.parse(readFileSync(this.o.builtinListPath, "utf8")), game().id);
    } catch {
      return undefined;
    }
  }

  /** The approved list in use: the saved signed one or the built-in one, whichever changed last. */
  private list(): EngineList | undefined {
    return newestList(this.local.signedList ? verifySignedList(this.local.signedList, game().id) : undefined, this.builtinList());
  }

  /** Approved versions that run here, newest first. */
  private approved(): EngineEntry[] {
    return approvedIn(this.list()).filter((e) => this.local.bad[e.pob] !== e.manifestSha256);
  }

  /** The newest installed version that's still approved (same pinned manifest). */
  private newestInstalled(): { dir: string; version: string } | undefined {
    return this.installed()[0];
  }

  /** Approved, verified engines on disk, newest first (the patch report compares the top two). */
  installed(): { dir: string; version: string }[] {
    const approved = new Map(this.approved().map((e) => [e.pob, e]));
    const found: { dir: string; version: string }[] = [];
    let names: string[] = [];
    try {
      names = readdirSync(this.o.enginesDir);
    } catch {
      return [];
    }
    for (const name of names) {
      const dir = join(this.o.enginesDir, name);
      let info: EngineInfo | undefined;
      try {
        info = JSON.parse(readFileSync(join(dir, "engine.json"), "utf8")) as EngineInfo;
      } catch {
        continue;
      }
      const entry = approved.get(info.pob);
      if (!entry || entry.manifestSha256 !== info.manifestSha256) continue;
      found.push({ dir, version: info.pob });
    }
    return found.sort((a, b) => compareVersions(b.version, a.version));
  }

  private async refreshOnlineList(): Promise<void> {
    if (!this.o.remoteListUrl) return;
    try {
      const res = await (this.o.fetch ?? fetch)(this.o.remoteListUrl, { headers: { "User-Agent": "PoEssential" } });
      if (!res.ok) throw new Error(`${res.status}`);
      const text = await res.text();
      const list = verifySignedList(text, game().id);
      if (!list) throw new Error("the list's signature doesn't check out");
      // An earlier list is signed too: served again, it would bring back versions dropped since.
      const have = this.list();
      if (have && olderList(list, have)) throw new Error("the list is older than the one here");
      this.local.signedList = text;
      await this.saveLocal();
    } catch (err) {
      this.o.log("pob-engine-list-failed", String(err));
    }
  }

  /** The newest PoB release, to say when one is out but not approved yet. */
  private async newestRelease(): Promise<string | undefined> {
    try {
      const res = await (this.o.fetch ?? fetch)(`https://api.github.com/repos/${pobRepo()}/releases/latest`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "PoEssential" },
      });
      if (!res.ok) return undefined;
      const tag = ((await res.json()) as { tag_name?: unknown }).tag_name;
      return typeof tag === "string" && /^v?\d+(\.\d+)+$/.test(tag) ? tag.replace(/^v/, "") : undefined;
    } catch {
      return undefined;
    }
  }

  private async runCheck(): Promise<void> {
    await this.refreshOnlineList();
    const approved = this.approved();
    const target = approved[0];
    const latest = await this.newestRelease();
    const newerPob = latest && (!target || compareVersions(latest, target.pob) > 0) ? latest : undefined;
    this.set({ checkedAt: new Date().toISOString(), newerPob });
    if (!target) {
      if (!this.inUse) this.set({ state: "error", message: "No approved Path of Building version is available." });
      return;
    }
    if (this.inUse?.version === target.pob) return;

    const previousDir = this.inUse?.dir;
    this.set({ state: this.inUse ? "ready" : "downloading", target: target.pob, progress: 0, message: undefined });
    try {
      this.o.log("pob-engine-install", { version: target.pob, from: this.inUse?.version });
      const dir = await installEngine({
        entry: target,
        enginesDir: this.o.enginesDir,
        ...(previousDir ? { previousDir } : {}),
        ...(this.o.fetch ? { fetch: this.o.fetch } : {}),
        onProgress: (done, total) => {
          const p = total ? done / total : 0;
          // Not every file: progress in 2% steps is plenty for Settings.
          if (Math.floor(p * 50) !== Math.floor((this.st.progress ?? 0) * 50)) this.set({ progress: p });
        },
      });
      try {
        await this.o.smokeTest(dir);
      } catch (err) {
        // Installed but doesn't run on this PC: don't retry this exact version.
        this.local.bad[target.pob] = target.manifestSha256;
        await this.saveLocal().catch(() => undefined);
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }
      this.inUse = { dir, version: target.pob };
      this.set({ state: "ready", version: target.pob, target: undefined, progress: undefined, message: undefined });
      this.o.log("pob-engine-ready", { version: target.pob });
      this.o.onSwitch(dir, target.pob);
      await this.cleanup(previousDir);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.o.log("pob-engine-install-failed", { version: target.pob, message });
      await rm(`${engineDir(this.o.enginesDir, target.pob)}.partial`, { recursive: true, force: true }).catch(() => undefined);
      this.set(
        this.inUse
          ? { state: "ready", target: undefined, progress: undefined, message: `Couldn't update to Path of Building ${target.pob}; still using ${this.inUse.version}.` }
          : { state: "error", target: undefined, progress: undefined, message: `Couldn't download Path of Building ${target.pob}. It retries later. (${message})` },
      );
    }
  }

  /** Keeps the version in use and the one before it; removes older ones and leftovers. */
  private async cleanup(previousDir?: string): Promise<void> {
    let names: string[] = [];
    try {
      names = readdirSync(this.o.enginesDir);
    } catch {
      return;
    }
    const keep = new Set([this.inUse?.dir, previousDir].filter(Boolean));
    for (const name of names) {
      const dir = join(this.o.enginesDir, name);
      if (name === "state.json" || keep.has(dir)) continue;
      if (name.endsWith(".partial") || existsSync(join(dir, "engine.json"))) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
}
