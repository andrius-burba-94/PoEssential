import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { equippedItems, getLoadout, importBuild, itemContext, parseBuildXml, parseItemText, skillsInSlot, type Loadout, type PobBuild } from "@poe-build-checker/importer";
import { ACCOUNT_FILE, missingSkills, readAccountDownload, type AccountDownload } from "./accountImport.js";
import type { FilterSources } from "./lootFilter.js";
import { engineListUrl } from "./config.js";
import type { GemView } from "./gemCards.js";
import { skillGroups } from "./guide.js";
import { game } from "./game.js";
import { paths } from "./paths.js";
import { findPobInstall, PobEngine, type DpsFocus, type EngineStatus } from "./pob/engine.js";
import { rustyPobBuildsDir } from "./pob/flatpak.js";
import { EngineManager, type ManagedState } from "./pob/engineManager.js";
import { compareVersions } from "./pob/engineList.js";
import { betterImpact, impactFor, isTreeSocket, offHandNote, pickHands, pickSlot, rankSockets, type GuideHands, type Impact, type SocketChoice } from "./pob/impact.js";
import { localFolder, type SettingsStore, type StoredCharacter } from "./store.js";

/** Which Path of Building does the calculations: PoEssential's own copy, or the player's install. */
export type EngineSource = "managed" | "install";

/** What items are compared against in PoB: "auto" = the character if there is one, else the guide. */
export type CompareWith = "auto" | "character" | "guide";

/** The guide build as PoB should load it: the guide's XML switched to the picked loadout. */
export interface GuidePobTarget {
  label: string;
  xml: string;
  /** Guide hash + loadout sets, so a different loadout reloads. */
  hash: string;
  /** PoB set ids: tree spec, item set, skill set, config set. */
  sets: number[];
  build: PobBuild;
  loadout: Loadout;
}

export interface PobTarget {
  kind: "character" | "guide";
  label: string;
  xml: string;
  hash: string;
  sets?: number[];
  build?: PobBuild;
  loadout?: Loadout;
}

/** PoB's left and right ring slots (the game's "Ring" and "Ring2"). */
const RING_PAIR = ["Ring 1", "Ring 2"];

/** The "Your character · if equipped" part of the overlay. */
export interface PobSection {
  state: "loading" | "ready" | "error" | "none";
  message?: string;
  /** Whose numbers these are: the player's character or the guide build. */
  comparing?: "character" | "guide";
  /** The skill the DPS is for, e.g. "Cyclone". */
  mainSkill?: string;
  /** What counts as DPS (Settings): all skills, or one skill and whether this build has it. */
  dps?: { mode: "full" | "skill"; skill?: string; found?: boolean };
  character?: string;
  impact?: Impact;
  /**
   * Something that goes in either hand, in each: a ring (Ring 1, then Ring 2), or a weapon for a
   * build with two (main hand, then off hand). `impact` is the better one.
   */
  pair?: [Impact, Impact];
  /** A jewel: each allocated passive tree socket, best first (`impact` is the best when it's a tree socket). */
  sockets?: { label: string; choices: SocketChoice[] };
  others?: { slot: string; summary: string }[];
  /** The build has no slot an item of this kind can go in (e.g. a buckler for a bow and quiver build). */
  noSlot?: boolean;
}

export interface CharacterState {
  /** The PoB folder in use and its version. */
  pobDir?: string;
  pobVersion?: string;
  engineSource: EngineSource;
  /** What items are compared against now, and the player's choice. */
  comparing?: { kind: "character" | "guide"; label: string; mainSkill?: string };
  compareWith: CompareWith;
  /**
   * What item comparisons count as DPS: every skill (Full DPS) or one skill. `skills`: the
   * active skills of the build compared now (from PoB, once it has loaded it); `found`: whether
   * that build has the chosen skill; `gem`: its gem in that build, for its hover card.
   */
  dps: { mode: "full" | "skill"; skill?: string; skills: string[]; found?: boolean; gem?: GemView };
  /** The managed engine's download/update state. */
  managed: ManagedState;
  /** The player's own PoB install, if one was found (for the "use my install" option). */
  install?: { dir: string; version?: string };
  engine: EngineStatus;
  activeId?: string;
  /** The active character's class and level (for "match my level" and mismatch notes). */
  active?: { label: string; className?: string; ascendancy?: string; level?: number };
  /** The character removed last, for Undo. */
  lastRemoved?: string;
  characters: { id: string; label: string; source: string; importedAt: string; synced: boolean; auto: boolean; missingSkills?: string[] }[];
  /**
   * PoE2: the character Path of Building downloaded from the player's account last (its saved
   * answer, see accountImport.ts), which "Add from your account" imports with PoEssential's engine.
   */
  accountDownload?: { name: string; className?: string; level?: number; league?: string; at: string };
  builds: { name: string; file: string; modified: string }[];
  buildsDir: string;
}

/** PoB's default folder for saved builds (PoE2's Path of Building has its own). */
export function pobBuildsDir(): string {
  // Linux: the Rusty Path of Building Flatpak's own folder (only Builds/: its userdata folder also
  // holds the player's account sign-in).
  if (process.platform !== "win32") {
    const rusty = rustyPobBuildsDir(game().id);
    if (existsSync(rusty)) return rusty;
  }
  return join(homedir(), "Documents", game().pobUserFolder, "Builds");
}

interface BuildFile {
  name: string;
  file: string;
  full: string;
  modified: string;
  mtime: number;
}

function listBuilds(dir: string, depth = 0, base = dir): BuildFile[] {
  const out: BuildFile[] = [];
  let entries: Dirent[] = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory() && depth < 2) out.push(...listBuilds(full, depth + 1, base));
    else if (e.isFile() && e.name.toLowerCase().endsWith(".xml")) {
      try {
        const st = statSync(full);
        out.push({
          name: relative(base, full).replace(/\.xml$/i, "").split(sep).join(" / "),
          file: relative(base, full),
          full,
          modified: st.mtime.toISOString(),
          mtime: st.mtimeMs,
        });
      } catch {
        /* vanished */
      }
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Reads a PoB build file, refusing files far larger than any real build. */
function readBuildFile(path: string): string {
  if (statSync(path).size > 8 * 1024 * 1024) throw new Error("That file is far too large to be a Path of Building build.");
  return readFileSync(path, "utf8");
}

/** Plain-language versions of engine errors (the raw text goes to the log). */
export function friendlyPobError(raw: string): string {
  if (/didn't answer|too long/i.test(raw)) return "Path of Building is taking too long. Try again in a moment.";
  if (/stopped|isn't running/i.test(raw)) return "Path of Building stopped. It restarts on the next item.";
  if (/base type/i.test(raw)) return "Path of Building doesn't know this item's base type yet (new league item?).";
  if (/couldn't read this item/i.test(raw)) return "Path of Building couldn't read this item.";
  return "Path of Building couldn't calculate this item. Details are in the log (Settings → Troubleshooting).";
}

export class Character {
  private engine?: PobEngine;
  private builds = new Map<string, PobBuild>();
  private lastRemoved?: { entry: StoredCharacter; wasActive: boolean };
  /** The PoB folder calculations run in (managed copy or the player's install). */
  private pob: { dir: string; version?: string } | undefined;
  private engineStatus: EngineStatus = { state: "off", reason: "No character yet." };
  private readonly manager: EngineManager;
  private guideSource?: () => GuidePobTarget | undefined;
  /** The main skill of the build loaded in PoB (from the last load or comparison). */
  private mainSkill?: string;
  /** PoB's answer to the DPS choice for the build loaded now (its skills; whether it has the chosen one). */
  private dpsInfo?: { skills: string[]; found?: boolean };
  /** Account re-imports that failed this session (download time + engine), so they aren't retried on every item. */
  private accountFailed = new Set<string>();
  private accountRefresh?: Promise<void>;
  /** The last account download read, by file and time (the settings window asks often). */
  private accountCache?: { file: string; mtime: number; download?: AccountDownload };

  constructor(
    private readonly store: SettingsStore,
    private readonly log: (event: string, detail?: unknown) => void,
    private readonly onChange: () => void,
    options: { autoPick?: boolean; enginesDir?: string } = {},
  ) {
    this.manager = new EngineManager({
      enginesDir: options.enginesDir ?? paths.enginesDir(),
      builtinListPath: paths.builtinEngines(),
      ...(engineListUrl() ? { remoteListUrl: engineListUrl() } : {}),
      log,
      onChange: () => this.onChange(),
      onSwitch: () => this.retarget(),
      smokeTest: (dir) => this.smokeTest(dir),
    });
    this.retarget(false);
    this.migrate();
    // Only on the very first start. Once a guide or the start screen is set up, or the player
    // removed a character, no character means they chose none, and the app opens without one.
    const s = this.store.get();
    if (!this.list().length && !s.setupDone && !s.guide && !s.characterRemoved && options.autoPick !== false) this.autoPick();
    if (this.active()) void this.load();
  }

  // ---- Which Path of Building runs the numbers ----

  source(): EngineSource {
    // PoEssential's own copy unless the player picked their install (Linux: the Path of Building Flatpak).
    return this.store.get().pobEngine ?? "managed";
  }

  /** Starts keeping the managed engine up to date (downloads it on first run). */
  startEngineUpdates(): void {
    if (this.source() === "managed") this.manager.start();
  }

  /** Checks for a newer approved PoB now (Settings button). */
  async checkEngineNow(): Promise<void> {
    if (this.source() === "managed") await this.manager.check();
  }

  setEngineSource(source: EngineSource): void {
    this.store.update({ pobEngine: source });
    this.retarget();
    this.startEngineUpdates();
  }

  private resolveTarget(): { dir: string; version?: string } | undefined {
    if (this.source() === "install") return findPobInstall(this.store.get().pobDir);
    return this.manager.current();
  }

  /** Points calculations at the folder that should run them now; restarts PoB if it changed. */
  private retarget(reload = true): void {
    const next = this.resolveTarget();
    if (next?.dir === this.pob?.dir && next?.version === this.pob?.version) return;
    this.engine?.stop();
    this.engine = undefined;
    this.pob = next;
    this.engineStatus = next
      ? { state: "off", reason: "Not started yet." }
      : { state: "off", reason: this.source() === "install" ? "Path of Building isn't installed (or wasn't found)." : "Path of Building is being set up." };
    this.log("pob-target", { source: this.source(), dir: next?.dir, version: next?.version });
    this.onChange();
    if (reload && this.target()) void this.load();
  }

  /** The active character's gear, for the loot filter: bases of rares/magic/normal items, and uniques. */
  filterSources(): { sources: FilterSources; label: string } | undefined {
    const c = this.active();
    const build = c ? this.buildOf(c) : undefined;
    const loadout = build ? getLoadout(build) : undefined;
    if (!c || !build || !loadout) return undefined;
    const bases: string[] = [];
    const uniques: { name: string; base: string }[] = [];
    for (const { item } of equippedItems(build, loadout, { includeSwap: true })) {
      const p = item.parsed;
      if (!p?.baseType) continue;
      if (p.rarity === "UNIQUE" || p.rarity === "RELIC") uniques.push({ name: p.name, base: p.baseType });
      else bases.push(p.baseType);
    }
    return { sources: { bases, uniques }, label: `your character (${c.sourceLabel})` };
  }

  /** Starts PoB in a freshly downloaded folder and checks it answers. */
  private async smokeTest(dir: string): Promise<void> {
    const e = new PobEngine(dir, this.log, () => undefined);
    try {
      const res = await e.ping();
      if (!res?.ok) throw new Error("Path of Building didn't answer the start-up check.");
    } finally {
      e.stop();
    }
  }

  // ---- Stored characters ----

  list(): StoredCharacter[] {
    return this.store.get().characters ?? [];
  }

  active(): StoredCharacter | undefined {
    const list = this.list();
    return list.find((c) => c.id === this.store.get().activeCharacterId) ?? list[0];
  }

  /** Earlier versions kept one character; move it into the list and find its PoB file. */
  private migrate(): void {
    this.fixNoneLabels();
    const s = this.store.get();
    if (!s.character || s.characters?.length) return;
    const id = randomUUID();
    const match = listBuilds(pobBuildsDir()).find((b) => {
      try {
        return sha256(readBuildFile(b.full)) === s.character!.hash;
      } catch {
        return false;
      }
    });
    const migrated: StoredCharacter = { ...s.character, id, ...(match ? { file: match.full, fileMtime: match.mtime } : {}) };
    this.store.update({ characters: [migrated], activeCharacterId: id, character: undefined });
    this.log("character-migrated", { synced: !!match });
  }

  /** Labels saved before 0.9.12 say "None" for a character with no ascendancy: use the class. */
  private fixNoneLabels(): void {
    const list = this.list();
    if (!list.some((c) => / · None( · |$)/.test(c.sourceLabel))) return;
    const fixed = list.map((c) => {
      if (!/ · None( · |$)/.test(c.sourceLabel)) return c;
      let cls: string | undefined;
      try {
        cls = parseBuildXml(c.xml).meta.className;
      } catch {
        cls = undefined;
      }
      return { ...c, sourceLabel: c.sourceLabel.replace(/ · None( · |$)/, (_m, tail: string) => (cls ? ` · ${cls}${tail}` : tail)) };
    });
    this.store.update({ characters: fixed });
  }

  /** First start, no character yet: use the most recently saved build in PoB's default folder. */
  private autoPick(): void {
    const latest = listBuilds(pobBuildsDir())[0];
    if (!latest) return;
    try {
      this.add(readBuildFile(latest.full), latest.name, "", { file: latest.full, fileMtime: latest.mtime, auto: true });
      this.log("character-auto-picked", { name: latest.name });
    } catch (err) {
      this.log("character-auto-pick-failed", String(err));
    }
  }

  private label(b: PobBuild, name?: string): string {
    const m = b.meta;
    return [name, m.ascendClassName ?? m.className, m.level ? `Lv ${m.level}` : ""].filter(Boolean).join(" · ");
  }

  /** Adds (or updates, for the same file or identical build) a character and makes it active. */
  private add(xml: string, name: string, input: string, extra: Partial<StoredCharacter> = {}): StoredCharacter {
    const build = parseBuildXml(xml);
    const hash = sha256(xml);
    const list = this.list();
    const existing = list.find(
      (c) => (extra.file && c.file === extra.file) || (extra.account && c.account?.file === extra.account.file && c.account.name === extra.account.name) || c.hash === hash,
    );
    const entry: StoredCharacter = {
      ...(existing ?? {}),
      id: existing?.id ?? randomUUID(),
      input,
      sourceLabel: this.label(build, name),
      xml,
      hash,
      importedAt: new Date().toISOString(),
      ...extra,
      auto: extra.auto ?? false,
    };
    const next = existing ? list.map((c) => (c.id === existing.id ? entry : c)) : [...list, entry];
    this.store.update({ characters: next, activeCharacterId: entry.id });
    this.builds.set(entry.id, build);
    this.onChange();
    return entry;
  }

  /** From a PoB code or a build link (also someone else's character). */
  async importFromInput(input: string): Promise<void> {
    const res = await importBuild(input);
    const name = res.source.kind === "url" ? res.source.site : "Imported build";
    this.add(res.xml, name, res.source.kind === "url" ? input.trim() : "");
    await this.load();
  }

  /** From any PoB build file (.xml), e.g. chosen with "Open PoB file…". Kept in sync with the file. */
  async importFromFile(path: string): Promise<void> {
    if (!isAbsolute(path) || !/\.xml$/i.test(path)) throw new Error("Pick a Path of Building build file (.xml).");
    const st = statSync(path);
    this.add(readBuildFile(path), basename(path).replace(/\.xml$/i, ""), "", { file: path, fileMtime: st.mtimeMs });
    await this.load();
  }

  /** From the list of builds saved in PoB's default folder. */
  async importFromPobBuilds(file: string): Promise<void> {
    const dir = pobBuildsDir();
    const full = join(dir, file);
    if (relative(dir, full).startsWith("..")) throw new Error("That file isn't in the PoB builds folder.");
    await this.importFromFile(full);
  }

  /** The character Path of Building downloaded from the player's account last (PoE2), if any. */
  private accountDownload(dir = findPobInstall(this.store.get().pobDir)?.dir): AccountDownload | undefined {
    if (game().id !== "poe2") return undefined;
    if (!dir) return undefined;
    const file = join(dir, ACCOUNT_FILE);
    let mtime: number;
    try {
      mtime = statSync(file).mtimeMs;
    } catch {
      return undefined;
    }
    if (this.accountCache?.file !== file || this.accountCache.mtime !== mtime) this.accountCache = { file, mtime, download: readAccountDownload(dir) };
    return this.accountCache.download;
  }

  /** Which engine turns account downloads into builds: a different one (e.g. a newer PoB) imports again. */
  private engineKey(): string {
    return this.pob ? `${this.pob.dir}|${this.pob.version ?? ""}` : "";
  }

  private async fromAccount(d: AccountDownload): Promise<Partial<StoredCharacter> & { xml: string }> {
    const engine = this.getEngine();
    if (!engine) throw new Error("Path of Building isn't ready yet. Try again once it's set up (Settings › Path of Building).");
    const xml = await engine.importAccount(d.json);
    const missing = missingSkills(d.json, xml);
    return { xml, account: { file: d.file, name: d.name, mtime: d.mtime, engine: this.engineKey() }, missingSkills: missing.length ? missing : undefined };
  }

  /**
   * From the player's account: the character Path of Building downloaded last, imported again by
   * PoEssential's engine, so skills newer than the player's PoB come through. Kept in sync: when
   * PoB downloads that character again, or the engine changes, it's imported again.
   */
  async importFromAccount(): Promise<void> {
    const d = this.accountDownload();
    if (!d) throw new Error("Path of Building hasn't downloaded a character yet. In Path of Building, import your character from your account (Import/Export Build), then try again.");
    const { xml, ...extra } = await this.fromAccount(d);
    this.add(xml, d.name, "", extra);
    this.log("character-account-imported", { missing: extra.missingSkills?.length ?? 0 });
    await this.load();
  }

  /**
   * The active account character, imported again if Path of Building downloaded it again or the
   * engine changed (a newer PoB). Same character only: PoB's saved
   * download is whatever it fetched last.
   */
  private refreshAccount(): Promise<void> {
    this.accountRefresh ??= this.refreshAccountNow().finally(() => (this.accountRefresh = undefined));
    return this.accountRefresh;
  }

  private async refreshAccountNow(): Promise<void> {
    const c = this.active();
    const a = c?.account;
    if (!c || !a || !this.pob) return;
    let mtime: number;
    try {
      mtime = statSync(a.file).mtimeMs;
    } catch {
      return;
    }
    if (mtime <= a.mtime && a.engine === this.engineKey()) return;
    const key = `${mtime}|${this.engineKey()}`;
    if (this.accountFailed.has(key)) return;
    const d = this.accountDownload(dirname(a.file));
    if (!d || d.file !== a.file || d.name !== a.name) return;
    try {
      const { xml, ...extra } = await this.fromAccount(d);
      const build = parseBuildXml(xml);
      const updated: StoredCharacter = { ...c, ...extra, missingSkills: extra.missingSkills, xml, hash: sha256(xml), sourceLabel: this.label(build, d.name), importedAt: new Date().toISOString() };
      if (!updated.missingSkills) delete updated.missingSkills;
      this.store.update({ characters: this.list().map((x) => (x.id === c.id ? updated : x)) });
      this.builds.set(c.id, build);
      this.log("character-account-refreshed", { missing: updated.missingSkills?.length ?? 0 });
      this.onChange();
    } catch (err) {
      this.accountFailed.add(key);
      this.log("character-account-refresh-failed", String(err));
    }
  }

  async select(id: string): Promise<void> {
    if (!this.list().some((c) => c.id === id)) return;
    this.store.update({ activeCharacterId: id });
    this.onChange();
    await this.load();
  }

  remove(id: string): void {
    const entry = this.list().find((c) => c.id === id);
    if (!entry) return;
    const next = this.list().filter((c) => c.id !== id);
    const s = this.store.get();
    this.lastRemoved = { entry, wasActive: this.active()?.id === id };
    this.store.update({ characters: next, activeCharacterId: s.activeCharacterId === id ? next[0]?.id : s.activeCharacterId, characterRemoved: true });
    this.builds.delete(id);
    this.onChange();
    void this.load();
  }

  /** Undo the last removal. */
  async restore(): Promise<void> {
    const r = this.lastRemoved;
    if (!r) return;
    this.lastRemoved = undefined;
    this.store.update({ characters: [...this.list(), r.entry], ...(r.wasActive ? { activeCharacterId: r.entry.id } : {}) });
    this.onChange();
    await this.load();
  }

  /** Re-reads the active character's PoB file if it was saved again (e.g. after re-importing in PoB). */
  private syncFromFile(): void {
    const c = this.active();
    if (!c?.file) return;
    try {
      const st = statSync(c.file);
      if (c.fileMtime && st.mtimeMs <= c.fileMtime) return;
      const xml = readBuildFile(c.file);
      const hash = sha256(xml);
      const build = parseBuildXml(xml);
      const updated: StoredCharacter = { ...c, xml, hash, fileMtime: st.mtimeMs, sourceLabel: this.label(build, basename(c.file).replace(/\.xml$/i, "")), importedAt: new Date().toISOString() };
      this.store.update({ characters: this.list().map((x) => (x.id === c.id ? updated : x)) });
      this.builds.set(c.id, build);
      this.log("character-file-changed", { label: updated.sourceLabel });
      this.onChange();
    } catch (err) {
      this.log("character-file-unreadable", String(err));
    }
  }

  private buildOf(c: StoredCharacter): PobBuild | undefined {
    let b = this.builds.get(c.id);
    if (!b) {
      try {
        b = parseBuildXml(c.xml);
        this.builds.set(c.id, b);
      } catch {
        return undefined;
      }
    }
    return b;
  }

  // ---- Path of Building ----

  private getEngine(): PobEngine | undefined {
    const pob = this.pob;
    if (!pob) return undefined;
    if (!this.engine) {
      const managed = this.source() === "managed";
      this.engine = new PobEngine(
        pob.dir,
        this.log,
        (s) => {
          this.engineStatus = s;
          this.onChange();
        },
        managed ? (xml) => this.manager.ensureTrees(pob.dir, xml) : undefined,
      );
    }
    return this.engine;
  }

  // ---- The Passive tree view: its own PoB process, the guide build and the character ----

  /** A second PoB engine on the same folder (the tree view's, so edits never touch the hotkey's build). */
  newEngine(onStatus: (s: EngineStatus) => void): PobEngine | undefined {
    const pob = this.pob;
    if (!pob) return undefined;
    const managed = this.source() === "managed";
    return new PobEngine(pob.dir, this.log, onStatus, managed ? (xml) => this.manager.ensureTrees(pob.dir, xml) : undefined);
  }

  // ---- The patch impact report: PoEssential's own PoB before and after its last update ----

  /**
   * The engine in use and the newest older one on disk (kept after an update), or why there
   * aren't two: the report needs PoEssential's own Path of Building.
   */
  patchEngines(): { old: { dir: string; version: string }; new: { dir: string; version: string } } | { reason: string } {
    if (this.source() !== "managed") return { reason: "The patch report needs PoEssential's own Path of Building (Settings › Path of Building)." };
    const now = this.manager.current();
    if (!now) return { reason: "Path of Building is being set up." };
    const older = this.manager.installed().find((e) => compareVersions(e.version, now.version) < 0);
    if (!older) return { reason: "There's nothing to compare yet: the report shows up after the next game update, once Path of Building has caught up with it." };
    return { old: older, new: now };
  }

  /** A PoB process on one installed engine folder (the patch report's old or new version). */
  engineAt(dir: string): PobEngine {
    return new PobEngine(dir, this.log, () => undefined, (xml) => this.manager.ensureTrees(dir, xml));
  }

  /** The builds the tree view can show: the guide's (picked loadout) and the active character. */
  treeTargets(): { guide?: PobTarget; character?: PobTarget } {
    this.syncFromFile();
    const g = this.guideSource?.();
    const c = this.active();
    return {
      ...(g ? { guide: { kind: "guide", label: g.label, xml: g.xml, hash: g.hash, sets: g.sets, build: g.build, loadout: g.loadout } } : {}),
      ...(c ? { character: { kind: "character", label: c.sourceLabel, xml: c.xml, hash: c.hash } } : {}),
    };
  }

  /** The folder PoB runs from (changes when the engine source or version changes). */
  pobDir(): string | undefined {
    return this.pob?.dir;
  }

  // ---- What items are compared against: the player's character or the guide build ----

  /** Where the guide build comes from (set by main: the imported guide and the picked loadout). */
  setGuideSource(fn: () => GuidePobTarget | undefined): void {
    this.guideSource = fn;
  }

  compareWith(): CompareWith {
    return this.store.get().pobCompare ?? "auto";
  }

  setCompareWith(v: CompareWith): void {
    this.store.update({ pobCompare: v });
    this.onChange();
    void this.load();
  }

  /** The gem of the skill picked for DPS, in the build items are compared with. */
  dpsGem(t = this.target()): GemView | undefined {
    const { mode, skill } = this.dpsFocus();
    if (mode !== "skill" || !skill || !t?.build || !t.loadout) return undefined;
    return skillGroups(t.build, t.loadout).flatMap((g) => g.gems).find((g) => !g.support && g.name === skill);
  }

  /** What item comparisons count as DPS (default: every skill, PoB's Full DPS). */
  dpsFocus(): DpsFocus {
    return this.store.get().pobDps ?? { mode: "full" };
  }

  setDpsFocus(focus: DpsFocus): void {
    // "One skill" without a name yet: the build's main skill until one is picked.
    const skill = focus.mode === "skill" ? (focus.skill ?? this.dpsFocus().skill ?? this.mainSkill) : this.dpsFocus().skill;
    this.store.update({ pobDps: { mode: focus.mode, ...(skill ? { skill } : {}) } });
    this.onChange();
    void this.load();
  }

  /** Applies the DPS choice to the build PoB has loaded; keeps its skill list for Settings. */
  private async applyDps(engine: PobEngine): Promise<void> {
    const res = await engine.applyDps(this.dpsFocus());
    if (!res.ok) return;
    if (res.mainSkill) this.mainSkill = res.mainSkill;
    const next = { skills: res.skills ?? [], ...(res.found !== undefined ? { found: res.found } : {}) };
    const changed = JSON.stringify(next) !== JSON.stringify(this.dpsInfo);
    this.dpsInfo = next;
    if (changed) this.onChange();
  }

  /** The guide or loadout changed: load the new build in the background if it's what's compared. */
  targetChanged(): void {
    if (this.target()?.kind === "guide") void this.load();
    this.onChange();
  }

  /** Character if there is one (or if chosen), else the guide build. */
  private target(): PobTarget | undefined {
    const pref = this.compareWith();
    const c = this.active();
    const g = this.guideSource?.();
    const asCharacter = (): PobTarget | undefined => {
      if (!c) return undefined;
      const build = this.buildOf(c);
      const loadout = build ? getLoadout(build) : undefined;
      return { kind: "character", label: c.sourceLabel, xml: c.xml, hash: c.hash, build, loadout };
    };
    const asGuide = (): PobTarget | undefined => (g ? { kind: "guide", label: g.label, xml: g.xml, hash: g.hash, sets: g.sets, build: g.build, loadout: g.loadout } : undefined);
    if (pref === "guide") return asGuide() ?? asCharacter();
    if (pref === "character") return asCharacter() ?? asGuide();
    return asCharacter() ?? asGuide();
  }

  private async load(): Promise<void> {
    await this.refreshAccount();
    const t = this.target();
    const engine = this.getEngine();
    if (!t || !engine) return;
    try {
      const res = await engine.loadCharacter(t.xml, t.hash, t.label, t.sets);
      if (res.mainSkill) this.mainSkill = res.mainSkill;
      await this.applyDps(engine);
    } catch (err) {
      this.log("character-load-failed", String(err));
    }
  }

  /** Only local folders: the PoB folder decides which lua51.dll gets loaded. */
  setPobDir(picked: string): boolean {
    const dir = localFolder(picked);
    if (!dir) return false;
    const found = findPobInstall(dir);
    if (!found || found.dir !== dir) return false;
    // Picking an install means "use my own install".
    this.store.update({ pobDir: dir, pobEngine: "install" });
    this.retarget();
    return true;
  }

  state(): CharacterState {
    const active = this.active();
    const ab = active ? this.buildOf(active) : undefined;
    const install = findPobInstall(this.store.get().pobDir);
    const t = this.target();
    const gem = this.dpsGem(t);
    return {
      pobDir: this.pob?.dir,
      pobVersion: this.engine?.version ?? this.pob?.version,
      engineSource: this.source(),
      ...(t ? { comparing: { kind: t.kind, label: t.label, ...(this.mainSkill ? { mainSkill: this.mainSkill } : {}) } } : {}),
      compareWith: this.compareWith(),
      dps: {
        ...this.dpsFocus(),
        skills: this.dpsInfo?.skills ?? [],
        ...(this.dpsInfo?.found !== undefined ? { found: this.dpsInfo.found } : {}),
        ...(gem ? { gem } : {}),
      },
      managed: this.manager.state(),
      ...(install ? { install } : {}),
      engine: this.engineStatus,
      activeId: active?.id,
      ...(active ? { active: { label: active.sourceLabel, className: ab?.meta.className, ascendancy: ab?.meta.ascendClassName, level: ab?.meta.level } } : {}),
      ...(this.lastRemoved ? { lastRemoved: this.lastRemoved.entry.sourceLabel } : {}),
      characters: this.list().map((c) => ({
        id: c.id,
        label: c.sourceLabel,
        source: c.account ? "imported in Path of Building" : c.file ? basename(c.file) : c.input || "pasted PoB code",
        importedAt: c.importedAt,
        synced: !!c.file || !!c.account,
        auto: !!c.auto,
        ...(c.missingSkills?.length ? { missingSkills: c.missingSkills } : {}),
      })),
      ...(() => {
        const d = this.accountDownload();
        return d ? { accountDownload: { name: d.name, ...(d.className ? { className: d.className } : {}), ...(d.level ? { level: d.level } : {}), ...(d.league ? { league: d.league } : {}), at: new Date(d.mtime).toISOString() } } : {};
      })(),
      builds: listBuilds(pobBuildsDir())
        .slice(0, 200)
        .map(({ name, file, modified }) => ({ name, file, modified })),
      buildsDir: pobBuildsDir(),
    };
  }

  /** Placeholder shown with the guide check while PoB calculates (or why it can't). */
  initialSection(): PobSection | undefined {
    const t = this.target();
    if (!t) return undefined;
    const who = { comparing: t.kind, character: t.label } as const;
    if (!this.pob) {
      if (this.source() === "install") return { ...who, state: "none", message: "Path of Building wasn't found. Locate it in Settings, or let PoEssential use its own copy." };
      const m = this.manager.state();
      return {
        ...who,
        state: "none",
        message:
          m.state === "downloading"
            ? `Setting up Path of Building${m.target ? ` ${m.target}` : ""} (${Math.round((m.progress ?? 0) * 100)}%). DPS / life / EHP changes appear once it's ready.`
            : m.message ?? "Path of Building is being set up. DPS / life / EHP changes appear once it's ready.",
      };
    }
    if (this.engineStatus.state === "error") return { ...who, state: "error", message: this.engineStatus.reason };
    return { ...who, state: "loading", message: this.engineStatus.state === "ready" ? "Calculating with Path of Building…" : "Path of Building is starting…" };
  }

  /**
   * What equipping the item would do to the character (or the guide build), according to PoB.
   * `guideHands`: for a weapon, the hands the guide wants it checked for.
   */
  async compare(itemText: string, preferredSlot?: string, guideHands?: GuideHands): Promise<PobSection> {
    this.syncFromFile();
    await this.refreshAccount();
    const t = this.target();
    const engine = this.getEngine();
    if (!t || !engine) return { state: "none" };
    const who = { comparing: t.kind, character: t.label } as const;
    const noSlot = t.kind === "guide" ? "The guide build has no slot for this item." : "Your character has no slot for this item.";
    try {
      const loaded = await engine.loadCharacter(t.xml, t.hash, t.label, t.sets);
      if (loaded.mainSkill) this.mainSkill = loaded.mainSkill;
      await this.applyDps(engine);
      const cmp = await engine.compare(itemText);
      if (cmp.mainSkill) this.mainSkill = cmp.mainSkill;
      const focus = this.dpsFocus();
      const skill = {
        ...(this.mainSkill ? { mainSkill: this.mainSkill } : {}),
        dps: { ...focus, ...(this.dpsInfo?.found !== undefined ? { found: this.dpsInfo.found } : {}) },
      };
      if (!cmp.ok) return { ...who, ...skill, state: "error", message: friendlyPobError(cmp.error ?? "") };
      // A weapon: both hands, or only the one it's for.
      const hands = pickHands(cmp, guideHands);
      const results = hands.results;
      const chosen = pickSlot({ ...cmp, results }, preferredSlot);
      if (!chosen) return { ...who, ...skill, state: "error", message: noSlot, noSlot: true };
      const impactOf = (r: typeof chosen) => impactFor(cmp.base, r, this.socketInfo(t, itemText, r.slot));
      // A ring can go in either hand, and each replaces a different ring: show both. So can a
      // weapon, for a build that holds two.
      const [left, right] = hands.pair ? results : RING_PAIR.map((s) => results.find((r) => r.slot === s));
      const pair: [Impact, Impact] | undefined = left && right ? [impactOf(left), impactOf(right)] : undefined;
      // A jewel can go in any allocated tree socket, each holding a different jewel: list them all,
      // one socket too, so the panel always names the jewel it's compared with. The guide's own
      // socket says nothing about the character's tree, so the best one leads.
      const trees = results.filter((r) => isTreeSocket(r.slot));
      const sockets = trees.length ? rankSockets(trees.map(impactOf)) : undefined;
      const impact = pair ? betterImpact(pair[0], pair[1]) : sockets && isTreeSocket(chosen.slot) ? sockets.best : impactOf(chosen);
      const note = offHandNote(cmp, guideHands);
      if (note) impact.warnings.push(note);
      const others = results
        .filter((r) => r.slot !== impact.slot && !pair?.some((i) => i.slot === r.slot) && !(sockets && isTreeSocket(r.slot)))
        .map((r) => ({ slot: r.slot, summary: impactFor(cmp.base, r).summary }));
      return {
        ...who,
        ...skill,
        state: "ready",
        impact,
        ...(pair ? { pair } : {}),
        ...(sockets ? { sockets: { label: sockets.label, choices: sockets.choices } } : {}),
        others,
      };
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      this.log("pob-compare-failed", raw);
      return { ...who, state: "error", message: friendlyPobError(raw) };
    }
  }

  private socketInfo(t: PobTarget, itemText: string, slot: string) {
    // PoE2 gear has no gem links (supports go in the skill gems themselves).
    if (!game().poe1Mechanics) return undefined;
    const build = t.build;
    const loadout = t.loadout;
    if (!build || !loadout) return undefined;
    const groups = skillsInSlot(build, loadout, slot)
      .filter((s) => s.enabled && !s.source)
      .map((s) => ({ gems: s.gems.filter((g) => g.enabled).length, label: s.label || s.gems[0]?.nameSpec || "gem" }))
      .filter((g) => g.gems > 0);
    if (!groups.length) return undefined;
    try {
      const item = parseItemText(itemText);
      const ctx = itemContext(item);
      return {
        sockets: item.sockets,
        groups,
        locked: item.corrupted || item.mirrored,
        ...(item.itemLevel !== undefined ? { itemLevel: item.itemLevel } : {}),
        ...(ctx.itemClass ? { itemClass: ctx.itemClass } : {}),
        ...(ctx.baseType ? { baseType: ctx.baseType } : {}),
      };
    } catch {
      return { groups };
    }
  }

  stop(): void {
    this.manager.stop();
    this.engine?.stop();
  }
}
