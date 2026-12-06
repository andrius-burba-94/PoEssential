import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync, type Dirent } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { getLoadout, importBuild, itemContext, parseBuildXml, parseItemText, skillsInSlot, type PobBuild } from "@poe-build-checker/importer";
import { appConfig } from "./config.js";
import { paths } from "./paths.js";
import { findPobInstall, PobEngine, type EngineStatus } from "./pob/engine.js";
import { EngineManager, type ManagedState } from "./pob/engineManager.js";
import { impactFor, pickSlot, type Impact } from "./pob/impact.js";
import { localFolder, type SettingsStore, type StoredCharacter } from "./store.js";

/** Which Path of Building does the calculations: PoEssential's own copy, or the player's install. */
export type EngineSource = "managed" | "install";

/** The "Your character · if equipped" part of the overlay. */
export interface PobSection {
  state: "loading" | "ready" | "error" | "none";
  message?: string;
  character?: string;
  impact?: Impact;
  others?: { slot: string; summary: string }[];
}

export interface CharacterState {
  /** The PoB folder in use and its version. */
  pobDir?: string;
  pobVersion?: string;
  engineSource: EngineSource;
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
  characters: { id: string; label: string; source: string; importedAt: string; synced: boolean; auto: boolean }[];
  builds: { name: string; file: string; modified: string }[];
  buildsDir: string;
}

/** PoB's default folder for saved builds. */
export function pobBuildsDir(): string {
  return join(homedir(), "Documents", "Path of Building", "Builds");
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

  constructor(
    private readonly store: SettingsStore,
    private readonly log: (event: string, detail?: unknown) => void,
    private readonly onChange: () => void,
    options: { autoPick?: boolean; enginesDir?: string } = {},
  ) {
    this.manager = new EngineManager({
      enginesDir: options.enginesDir ?? paths.enginesDir(),
      builtinListPath: paths.builtinEngines(),
      ...(appConfig().engineListUrl ? { remoteListUrl: appConfig().engineListUrl } : {}),
      log,
      onChange: () => this.onChange(),
      onSwitch: () => this.retarget(),
      smokeTest: (dir) => this.smokeTest(dir),
    });
    this.retarget(false);
    this.migrate();
    if (!this.list().length && options.autoPick !== false) this.autoPick();
    if (this.active()) void this.load();
  }

  // ---- Which Path of Building runs the numbers ----

  source(): EngineSource {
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
    if (reload && this.active()) void this.load();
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

  /** No character yet: use the most recently saved build in PoB's default folder. */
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
    const existing = list.find((c) => (extra.file && c.file === extra.file) || c.hash === hash);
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
    this.store.update({ characters: next, activeCharacterId: s.activeCharacterId === id ? next[0]?.id : s.activeCharacterId });
    this.builds.delete(id);
    this.onChange();
    if (this.active()) void this.load();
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

  private async load(): Promise<void> {
    const c = this.active();
    const engine = this.getEngine();
    if (!c || !engine) return;
    try {
      await engine.loadCharacter(c.xml, c.hash, c.sourceLabel);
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
    return {
      pobDir: this.pob?.dir,
      pobVersion: this.engine?.version ?? this.pob?.version,
      engineSource: this.source(),
      managed: this.manager.state(),
      ...(install ? { install } : {}),
      engine: this.engineStatus,
      activeId: active?.id,
      ...(active ? { active: { label: active.sourceLabel, className: ab?.meta.className, ascendancy: ab?.meta.ascendClassName, level: ab?.meta.level } } : {}),
      ...(this.lastRemoved ? { lastRemoved: this.lastRemoved.entry.sourceLabel } : {}),
      characters: this.list().map((c) => ({
        id: c.id,
        label: c.sourceLabel,
        source: c.file ? basename(c.file) : c.input || "pasted PoB code",
        importedAt: c.importedAt,
        synced: !!c.file,
        auto: !!c.auto,
      })),
      builds: listBuilds(pobBuildsDir())
        .slice(0, 200)
        .map(({ name, file, modified }) => ({ name, file, modified })),
      buildsDir: pobBuildsDir(),
    };
  }

  /** Placeholder shown with the guide check while PoB calculates (or why it can't). */
  initialSection(): PobSection | undefined {
    if (!this.active()) return undefined;
    if (!this.pob) {
      if (this.source() === "install") return { state: "none", message: "Path of Building wasn't found. Locate it in Settings, or let PoEssential use its own copy." };
      const m = this.manager.state();
      return {
        state: "none",
        message:
          m.state === "downloading"
            ? `Setting up Path of Building${m.target ? ` ${m.target}` : ""} (${Math.round((m.progress ?? 0) * 100)}%). DPS / life / EHP changes appear once it's ready.`
            : m.message ?? "Path of Building is being set up. DPS / life / EHP changes appear once it's ready.",
      };
    }
    if (this.engineStatus.state === "error") return { state: "error", message: this.engineStatus.reason };
    return { state: "loading", message: this.engineStatus.state === "ready" ? "Calculating with Path of Building…" : "Path of Building is starting…" };
  }

  /** What equipping the item would do to the active character, according to PoB. */
  async compare(itemText: string, preferredSlot?: string): Promise<PobSection> {
    this.syncFromFile();
    const c = this.active();
    const engine = this.getEngine();
    if (!c || !engine) return { state: "none" };
    try {
      await engine.loadCharacter(c.xml, c.hash, c.sourceLabel);
      const cmp = await engine.compare(itemText);
      if (!cmp.ok) return { state: "error", character: c.sourceLabel, message: friendlyPobError(cmp.error ?? "") };
      const chosen = pickSlot(cmp, preferredSlot);
      if (!chosen) return { state: "error", character: c.sourceLabel, message: "Your character has no slot for this item." };
      const impact = impactFor(cmp.base, chosen, this.socketInfo(c, itemText, chosen.slot));
      const others = cmp.results.filter((r) => r !== chosen).map((r) => ({ slot: r.slot, summary: impactFor(cmp.base, r).summary }));
      return { state: "ready", character: c.sourceLabel, impact, others };
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      this.log("pob-compare-failed", raw);
      return { state: "error", character: c.sourceLabel, message: friendlyPobError(raw) };
    }
  }

  private socketInfo(c: StoredCharacter, itemText: string, slot: string) {
    const build = this.buildOf(c);
    if (!build) return undefined;
    const loadout = getLoadout(build);
    if (!loadout) return undefined;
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
