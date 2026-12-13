import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { compareVersions, mergeLists, pickPreview, validList, verifySignedList, type EngineEntry, type EngineList, type PreviewEntry } from "./engineList.js";
import { engineDir, ensureTrees, fetchBytes, installEngine, pobRepo, previewDirName, type EngineInfo, type FetchFn } from "./managed.js";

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
  /**
   * The preview (PoB's development branch at a checked commit), when one applies: approved and
   * no release newer than the one it builds on. `on`: the player chose it; `inUse`: running now.
   */
  preview?: { base: string; commit: string; approvedAt?: string; on: boolean; inUse: boolean };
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
  /** Whether the player wants the preview engine when there is one. */
  previewWanted?: () => boolean;
  /** Where a preview's manifest is published, by commit (next to the online list). */
  previewManifestUrl?: (commit: string) => string;
  /** The preview manifest shipped with the app, for the built-in list's preview. */
  builtinPreviewPath?: string;
}

/** What to run: a release, or a preview. `key` names it in the "bad" list and in logs. */
interface Target {
  key: string;
  entry: EngineEntry;
  label: string;
  preview?: PreviewEntry;
}

const releaseTarget = (e: EngineEntry): Target => ({ key: e.pob, entry: e, label: e.pob });
const previewTarget = (p: PreviewEntry): Target => ({
  key: previewDirName(p.commit),
  entry: { pob: p.base, tag: p.commit, manifestSha256: p.manifestSha256 },
  label: `${p.base} preview (${p.commit.slice(0, 7)})`,
  preview: p,
});

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

interface LocalState {
  /** Versions (or previews, by folder name) that failed the start-up test here (not retried until their entry changes). */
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
  private inUse?: { dir: string; version: string; key: string; preview: boolean };
  private local: LocalState = { bad: {} };
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(private readonly o: ManagerOptions) {
    this.local = this.readLocal();
    const want = this.desired();
    this.inUse = (want && this.installed(want)) ?? this.newestInstalled();
    if (this.inUse) this.st = { state: "ready", version: this.inUse.version };
  }

  state(): ManagedState {
    const p = this.applicablePreview();
    return {
      ...this.st,
      ...(p
        ? { preview: { base: p.base, commit: p.commit, ...(p.approvedAt ? { approvedAt: p.approvedAt } : {}), on: this.previewWanted(), inUse: this.inUse?.key === previewDirName(p.commit) } }
        : {}),
    };
  }

  /** The engine folder to use now, if one is installed. `preview`: PoB's development branch. */
  current(): { dir: string; version: string; preview: boolean } | undefined {
    return this.inUse && { dir: this.inUse.dir, version: this.inUse.version, preview: this.inUse.preview };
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
    return ensureTrees(dir, xml, this.o.fetch).then((added) => {
      if (added.length) this.o.log("pob-engine-trees", { added });
    });
  }

  /** One update check (concurrent calls share it). */
  check(): Promise<void> {
    this.running ??= this.runCheck().finally(() => (this.running = undefined));
    return this.running;
  }

  /** After a change of mind (preview on/off): a check that starts after any running one. */
  reconsider(): Promise<void> {
    return this.running ? this.running.then(() => this.check()) : this.check();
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
      return validList(JSON.parse(readFileSync(this.o.builtinListPath, "utf8")));
    } catch {
      return undefined;
    }
  }

  private onlineList(): EngineList | undefined {
    return this.local.signedList ? verifySignedList(this.local.signedList) : undefined;
  }

  /** Approved versions, newest first (built-in + the cached signed online list). */
  private approved(): EngineEntry[] {
    return mergeLists(this.onlineList(), this.builtinList()).filter((e) => this.local.bad[e.pob] !== e.manifestSha256);
  }

  private previewWanted(): boolean {
    return this.o.previewWanted?.() === true;
  }

  /**
   * The approved preview, while it still makes sense: no approved release is newer than the one
   * it builds on (once PoB releases, the release replaces it). Ignores whether it's wanted.
   */
  private applicablePreview(): PreviewEntry | undefined {
    const p = pickPreview(this.onlineList(), this.builtinList());
    if (!p || this.local.bad[previewDirName(p.commit)] === p.manifestSha256) return undefined;
    const release = this.approved()[0];
    return !release || compareVersions(p.base, release.pob) >= 0 ? p : undefined;
  }

  /** What should run: the preview when wanted and applicable, else the newest approved release. */
  private desired(): Target | undefined {
    const p = this.previewWanted() ? this.applicablePreview() : undefined;
    if (p) return previewTarget(p);
    const release = this.approved()[0];
    return release && releaseTarget(release);
  }

  /** The target's folder, if it's installed with the same pinned manifest. */
  private installed(t: Target): { dir: string; version: string; key: string; preview: boolean } | undefined {
    const dir = t.preview ? join(this.o.enginesDir, t.key) : engineDir(this.o.enginesDir, t.entry.pob);
    try {
      const info = JSON.parse(readFileSync(join(dir, "engine.json"), "utf8")) as EngineInfo;
      if (info.manifestSha256 !== t.entry.manifestSha256 || (info.preview ?? undefined) !== t.preview?.commit) return undefined;
    } catch {
      return undefined;
    }
    return { dir, version: t.label, key: t.key, preview: !!t.preview };
  }

  /** A preview's manifest: the copy shipped with the app if it's the one pinned, else downloaded. */
  private async previewManifest(p: PreviewEntry): Promise<Buffer> {
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    if (this.o.builtinPreviewPath) {
      try {
        const b = readFileSync(this.o.builtinPreviewPath);
        if (sha(b) === p.manifestSha256) return b;
      } catch {
        /* not shipped */
      }
    }
    const url = this.o.previewManifestUrl?.(p.commit);
    if (!url) throw new Error("The preview's file list isn't available.");
    return fetchBytes(url, this.o.fetch ?? globalThis.fetch, 4 * 1024 * 1024);
  }

  /** The newest installed version that's still approved (same pinned manifest). */
  private newestInstalled(): { dir: string; version: string; key: string; preview: boolean } | undefined {
    const approved = new Map(this.approved().map((e) => [e.pob, e]));
    let best: { dir: string; version: string; key: string; preview: boolean } | undefined;
    let names: string[] = [];
    try {
      names = readdirSync(this.o.enginesDir);
    } catch {
      return undefined;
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
      if (info.preview || !entry || entry.manifestSha256 !== info.manifestSha256) continue;
      if (!best || compareVersions(info.pob, best.version) > 0) best = { dir, version: info.pob, key: info.pob, preview: false };
    }
    return best;
  }

  private async refreshOnlineList(): Promise<void> {
    if (!this.o.remoteListUrl) return;
    try {
      const res = await (this.o.fetch ?? fetch)(this.o.remoteListUrl, { headers: { "User-Agent": "PoEssential" } });
      if (!res.ok) throw new Error(`${res.status}`);
      const text = await res.text();
      if (!verifySignedList(text)) throw new Error("the list's signature doesn't check out");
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
    const release = this.approved()[0];
    const latest = await this.newestRelease();
    const newerPob = latest && (!release || compareVersions(latest, release.pob) > 0) ? latest : undefined;
    this.set({ checkedAt: new Date().toISOString(), newerPob });
    const target = this.desired();
    if (!target) {
      if (!this.inUse) this.set({ state: "error", message: "No approved Path of Building version is available." });
      return;
    }
    if (this.inUse?.key === target.key) return;

    const previousDir = this.inUse?.dir;
    // Back to a release that's still installed (e.g. the preview was turned off): no download.
    const ready = this.installed(target);
    this.set({ state: this.inUse ? "ready" : "downloading", target: ready ? undefined : target.label, progress: 0, message: undefined });
    try {
      this.o.log("pob-engine-install", { version: target.label, from: this.inUse?.version });
      const preview = target.preview;
      const dir = ready?.dir ?? await installEngine({
        entry: target.entry,
        enginesDir: this.o.enginesDir,
        ...(preview ? { preview: { commit: preview.commit, manifest: () => this.previewManifest(preview) } } : {}),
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
        this.local.bad[target.key] = target.entry.manifestSha256;
        await this.saveLocal().catch(() => undefined);
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw err;
      }
      this.inUse = { dir, version: target.label, key: target.key, preview: !!target.preview };
      this.set({ state: "ready", version: target.label, target: undefined, progress: undefined, message: undefined });
      this.o.log("pob-engine-ready", { version: target.label });
      this.o.onSwitch(dir, target.label);
      await this.cleanup(previousDir);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.o.log("pob-engine-install-failed", { version: target.label, message });
      const partial = target.preview ? join(this.o.enginesDir, target.key) : engineDir(this.o.enginesDir, target.entry.pob);
      await rm(`${partial}.partial`, { recursive: true, force: true }).catch(() => undefined);
      this.set(
        this.inUse
          ? { state: "ready", target: undefined, progress: undefined, message: `Couldn't switch to Path of Building ${target.label}; still using ${this.inUse.version}.` }
          : { state: "error", target: undefined, progress: undefined, message: `Couldn't download Path of Building ${target.label}. It retries later. (${message})` },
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
