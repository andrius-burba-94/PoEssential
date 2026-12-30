import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { game } from "../game.js";
import type { EngineEntry } from "./engineList.js";

/**
 * Downloads and maintains the managed Path of Building engine: PoB Community's own files for a
 * given release, taken from its GitHub repository the same way PoB's updater does it
 * (manifest.xml lists every file with its SHA-1). Only what headless calculations need is
 * fetched: no images, fonts, GUI libraries or the large timeless-jewel tables (PoB's headless
 * mode can't decompress those anyway). Older passive tree versions are fetched when a build
 * needs one.
 */

/** Path of Building's repository for the game PoEssential runs for (PoE1 or PoE2). */
export const pobRepo = (): string => game().pobRepo;
const raw = () => `https://raw.githubusercontent.com/${pobRepo()}`;

export interface ManifestFile {
  /** Path inside the install folder, forward slashes. */
  name: string;
  part: string;
  sha1: string;
}

export interface Manifest {
  version: string;
  files: ManifestFile[];
}

/** Saved next to the engine files once a version is complete. */
export interface EngineInfo {
  pob: string;
  tag: string;
  /** The commit it was downloaded from (see EngineEntry). */
  commit?: string;
  manifestSha256: string;
  /** Passive tree versions downloaded so far. */
  trees: string[];
  installedAt: string;
}

/** A relative path that stays inside the engine folder. */
function safeName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length < 300 &&
    !name.startsWith("/") &&
    !/[\\:*?"<>|\x00-\x1f]/.test(name) &&
    !name.split("/").some((seg) => seg === "" || seg === "." || seg === "..")
  );
}

/** Reads PoB's manifest.xml (Windows files only). */
export function parseManifest(xml: string): Manifest {
  const version = /<Version\b[^>]*\bnumber="([^"]+)"/.exec(xml)?.[1];
  if (!version) throw new Error("PoB's manifest has no version.");
  const files: ManifestFile[] = [];
  for (const m of xml.matchAll(/<File\b([^>]*)\/>/g)) {
    const attrs: Record<string, string> = {};
    for (const a of m[1]!.matchAll(/(\w+)="([^"]*)"/g)) attrs[a[1]!] = a[2]!;
    const name = (attrs.name ?? "").replace(/\{space\}/g, " ");
    if (!attrs.part || !/^[0-9a-f]{40}$/.test(attrs.sha1 ?? "") || !safeName(name)) continue;
    if ((attrs.runtime && attrs.runtime !== "win32") || (attrs.platform && attrs.platform !== "win32")) continue;
    files.push({ name, part: attrs.part, sha1: attrs.sha1! });
  }
  return { version, files };
}

/** The repository path a manifest file is served from, at a commit or tag (see manifest.xml's <Source> lines). */
export function sourceUrl(ref: string, f: ManifestFile): string {
  const prefix = f.part === "runtime" ? "runtime/" : f.part === "program" || f.part === "tree" ? "src/" : "";
  const path = `${prefix}${f.name}`.split("/").map(encodeURIComponent).join("/");
  return `${raw()}/${encodeURIComponent(ref)}/${path}`;
}

/** treeVersionList from GameVersions.lua, oldest first. */
export function treeVersionsFrom(gameVersionsLua: string): string[] {
  const body = /treeVersionList\s*=\s*\{([^}]*)\}/.exec(gameVersionsLua)?.[1] ?? "";
  return [...body.matchAll(/"([\w]+)"/g)].map((m) => m[1]!);
}

/** The current tree and its variants (ruthless, alternate): downloaded with the engine. */
export function latestTrees(versions: string[]): string[] {
  const last = versions[versions.length - 1];
  if (!last) return [];
  const base = last.replace(/_(ruthless|alternate).*$/, "");
  return versions.filter((v) => v.replace(/_(ruthless|alternate).*$/, "") === base);
}

/** Tree versions a build uses (its <Spec treeVersion="…"> tags; old builds without one use PoB's default). */
export function treesInBuild(xml: string, versions: string[]): string[] {
  const used = new Set<string>();
  // [^<>]: a match stops at the next tag. Text like "<Spec<Spec<Spec" is valid in a comment, and
  // reading on to a ">" from each one took minutes.
  const head = xml.slice(0, 8 * 1024 * 1024);
  let specs = 0;
  for (const m of head.matchAll(/<Spec\b([^<>]{0,4000})>/g)) {
    specs++;
    const v = /\btreeVersion="([\w]+)"/.exec(m[1]!)?.[1];
    if (v) used.add(v);
    else if (versions[1]) used.add(versions[1]); // PoB's defaultTreeVersion
  }
  if (!specs && versions.length) used.add(versions[versions.length - 1]!);
  return [...used].filter((v) => versions.includes(v));
}

// .dds.zst: the PoE2 edition's textures (389 MB in 0.27.0). Without a window, PoB only checks
// whether they exist, to log the missing ones.
const SKIP_EXT = /\.(png|jpe?g|webp|tga|tgf|gif|bmp|ico|exe|ttf|otf|dds\.zst)$/i;
/** GUI and network libraries: headless calculations don't use them (the bridge also blocks the network modules). */
const GUI_DLLS = new Set([
  "SimpleGraphic.dll", "glfw3.dll", "libEGL.dll", "libGLESv2.dll", "d3dcompiler_47.dll", "libwebpdecoder.dll",
  "lcurl.dll", "libcurl.dll", "socket.dll",
]);
const SKIP_FILES = new Set(["changelog.txt", "help.txt"]);

/**
 * Whether the headless engine needs this file (trees: the tree versions wanted now). On Linux no
 * Windows library is needed: PoEssential brings its own LuaJIT and lua-utf8 (build-lua-runtime.sh).
 */
export function needed(f: ManifestFile, trees: ReadonlySet<string>, allTrees: ReadonlySet<string>, platform: NodeJS.Platform = process.platform): boolean {
  if (SKIP_EXT.test(f.name) || GUI_DLLS.has(f.name) || SKIP_FILES.has(f.name)) return false;
  if (platform !== "win32" && /\.dll$/i.test(f.name)) return false;
  if (f.name.startsWith("Assets/") || f.name.startsWith("SimpleGraphic/")) return false;
  if (/^Data\/TimelessJewelData\/.*\.(zip|bin|part\d+)$/i.test(f.name)) return false;
  // Each tree version's tree.lua is ~5 MB: only the ones wanted now. PoB also reads small files
  // from other tree folders at start (e.g. TreeData/3_19/Assets.lua), so those always come.
  const tree = /^TreeData\/([^/]+)\/(.+)$/.exec(f.name);
  if (tree && allTrees.has(tree[1]!) && !trees.has(tree[1]!) && tree[2] === "tree.lua") return false;
  return true;
}

export type FetchFn = typeof fetch;

const sha1 = (b: Buffer | Uint8Array) => createHash("sha1").update(b).digest("hex");
const sha256 = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");

/** "\n" -> "\r\n" on raw bytes (as PoB's updater does with content:gsub("\n", "\r\n")). */
function toCrlf(b: Buffer): Buffer {
  let n = 0;
  for (const byte of b) if (byte === 0x0a) n++;
  if (!n) return b;
  const out = Buffer.allocUnsafe(b.length + n);
  let j = 0;
  for (const byte of b) {
    if (byte === 0x0a) out[j++] = 0x0d;
    out[j++] = byte;
  }
  return out;
}

/**
 * PoB's manifest lists the SHA-1 of each file as checked out on Windows (CRLF line endings),
 * while GitHub serves the repository's LF text. PoB's own updater accepts either
 * (UpdateCheck.lua: sha1(content) or sha1(content:gsub("\n", "\r\n"))); so does this.
 */
export function matchesSha1(data: Buffer, expected: string): boolean {
  return sha1(data) === expected || sha1(toCrlf(data)) === expected;
}

class HttpError extends Error {
  readonly status: number;
  /** The server's Retry-After, in milliseconds. */
  readonly retryAfterMs: number | undefined;
  constructor(res: Response, url: string) {
    super(`${res.status} ${res.statusText} for ${url}`);
    this.status = res.status;
    const seconds = Number(res.headers.get("retry-after") ?? NaN);
    this.retryAfterMs = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
  }
}

/** GET with a timeout and a size cap; returns the body. */
async function fetchBytes(url: string, fetchFn: FetchFn, maxBytes: number, timeoutMs = 60_000): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: controller.signal, headers: { "User-Agent": "PoEssential (PoB engine)" } });
    if (!res.ok) throw new HttpError(res, url);
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) throw new Error(`Too large: ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(`Too large: ${url}`);
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

export type WaitFn = (ms: number) => Promise<void>;
type Download = (url: string, maxBytes: number) => Promise<Buffer>;

/** GitHub is busy or limiting us (429, 5xx): waits of 2, 4, 8, 16 and 32 s, about a minute in all. */
const BUSY_ATTEMPTS = 6;
const FIRST_WAIT_MS = 2_000;
const MAX_WAIT_MS = 60_000;
/** No answer at all (e.g. offline): a few quick tries, so it fails fast. */
const NETWORK_ATTEMPTS = 3;

/**
 * Downloads with retries. An install is many small files, which GitHub sometimes
 * answers with "429 Too Many Requests": then every download sharing this downloader pauses,
 * for as long as GitHub asks or longer each time. Other answers (e.g. 404) aren't retried.
 */
function downloader(fetchFn: FetchFn, wait: WaitFn = (ms) => new Promise((r) => setTimeout(r, ms))): Download {
  let resumeAt = 0;
  return async (url, maxBytes) => {
    for (let attempt = 1; ; attempt++) {
      const pause = resumeAt - Date.now();
      if (pause > 0) await wait(pause);
      try {
        return await fetchBytes(url, fetchFn, maxBytes);
      } catch (err) {
        if (!(err instanceof HttpError)) {
          if (attempt >= NETWORK_ATTEMPTS) throw err;
          continue;
        }
        const busy = err.status === 429 || err.status >= 500;
        if (!busy || attempt >= BUSY_ATTEMPTS) throw err;
        const ms = Math.min(Math.max(err.retryAfterMs ?? 0, FIRST_WAIT_MS * 2 ** (attempt - 1)), MAX_WAIT_MS);
        resumeAt = Math.max(resumeAt, Date.now() + ms);
      }
    }
  };
}

/** PoB's manifest.xml at a release's commit or tag, as GitHub serves it. */
function downloadManifest(ref: string, download: Download): Promise<Buffer> {
  return download(`${raw()}/${encodeURIComponent(ref)}/manifest.xml`, 4 * 1024 * 1024);
}

export const fetchManifest = (ref: string, fetchFn: FetchFn = globalThis.fetch): Promise<Buffer> => downloadManifest(ref, downloader(fetchFn));

/** Runs tasks with a few in flight at once. */
async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]!);
  });
  await Promise.all(workers);
}

export interface InstallOptions {
  entry: EngineEntry;
  /** Parent folder: each version goes in <enginesDir>/<version>. */
  enginesDir: string;
  /** A complete earlier version to copy unchanged files from. */
  previousDir?: string;
  fetch?: FetchFn;
  /** Waits before a retry (tests pass one that doesn't). */
  wait?: WaitFn;
  onProgress?: (done: number, total: number) => void;
}

export function engineDir(enginesDir: string, pob: string): string {
  return join(enginesDir, pob);
}

export async function readEngineInfo(dir: string): Promise<EngineInfo | undefined> {
  try {
    const info = JSON.parse(await readFile(join(dir, "engine.json"), "utf8")) as EngineInfo;
    return info && typeof info.pob === "string" && Array.isArray(info.trees) ? info : undefined;
  } catch {
    return undefined;
  }
}

/** Downloads (or copies from previousDir) the files listed, checking each SHA-1. */
async function fetchFiles(files: ManifestFile[], ref: string, target: string, opts: { previous?: Map<string, string>; previousDir?: string; download: Download; onProgress?: (d: number, t: number) => void }) {
  let done = 0;
  await pool(files, 8, async (f) => {
    const dest = join(target, ...f.name.split("/"));
    await mkdir(dirname(dest), { recursive: true });
    const reuse = opts.previousDir && opts.previous?.get(f.name) === f.sha1 ? join(opts.previousDir, ...f.name.split("/")) : undefined;
    let copied = false;
    if (reuse && existsSync(reuse)) {
      const data = await readFile(reuse);
      if (matchesSha1(data, f.sha1)) {
        await copyFile(reuse, dest);
        copied = true;
      }
    }
    if (!copied) {
      const data = await opts.download(sourceUrl(ref, f), 64 * 1024 * 1024);
      if (!matchesSha1(data, f.sha1)) throw new Error(`Checksum mismatch for ${f.name}; not using this download.`);
      await writeFile(dest, data);
    }
    opts.onProgress?.(++done, files.length);
  });
}

/**
 * Installs one approved PoB version into <enginesDir>/<version> (atomically: a partial folder
 * is renamed only when every file is in place and verified). Returns the folder.
 */
export async function installEngine(o: InstallOptions): Promise<string> {
  const download = downloader(o.fetch ?? globalThis.fetch, o.wait);
  const dir = engineDir(o.enginesDir, o.entry.pob);
  const existing = await readEngineInfo(dir);
  if (existing && existing.manifestSha256 === o.entry.manifestSha256) return dir;

  // 1. PoB's manifest for the release, pinned by the approved list.
  const ref = o.entry.commit ?? o.entry.tag;
  const manifestBytes = await downloadManifest(ref, download);
  if (sha256(manifestBytes) !== o.entry.manifestSha256) {
    throw new Error(`PoB ${o.entry.pob}'s file list doesn't match the approved one; not installing it.`);
  }
  const manifest = parseManifest(manifestBytes.toString("utf8"));
  if (manifest.version !== o.entry.pob) throw new Error(`Expected PoB ${o.entry.pob}, the manifest says ${manifest.version}.`);

  const partial = `${dir}.partial`;
  await rm(partial, { recursive: true, force: true });
  await mkdir(partial, { recursive: true });

  // Files an earlier version already has (same SHA-1) are copied instead of downloaded.
  let previous: Map<string, string> | undefined;
  if (o.previousDir) {
    try {
      previous = new Map(parseManifest(await readFile(join(o.previousDir, "manifest.xml"), "utf8")).files.map((f) => [f.name, f.sha1]));
    } catch {
      previous = undefined;
    }
  }
  const common = { previous, previousDir: o.previousDir, download };

  // 2. GameVersions.lua first: it says which tree versions exist and which is current.
  const gv = manifest.files.find((f) => f.name === "GameVersions.lua");
  if (!gv) throw new Error("PoB's manifest has no GameVersions.lua.");
  await fetchFiles([gv], ref, partial, common);
  const allTrees = treeVersionsFrom(await readFile(join(partial, "GameVersions.lua"), "utf8"));
  const trees = latestTrees(allTrees);

  // 3. Everything else the headless engine needs.
  const all = new Set(allTrees);
  const want = manifest.files.filter((f) => f !== gv && needed(f, new Set(trees), all));
  await fetchFiles(want, ref, partial, { ...common, onProgress: o.onProgress });

  await writeFile(join(partial, "manifest.xml"), manifestBytes);
  const info: EngineInfo = { pob: o.entry.pob, tag: o.entry.tag, ...(o.entry.commit ? { commit: o.entry.commit } : {}), manifestSha256: o.entry.manifestSha256, trees, installedAt: new Date().toISOString() };
  await writeFile(join(partial, "engine.json"), JSON.stringify(info, null, 2));
  await rm(dir, { recursive: true, force: true });
  await rename(partial, dir);
  return dir;
}

/** Makes sure the tree versions a build uses are present (downloads missing ones, from `commit` when the engine was installed without one). */
export async function ensureTrees(dir: string, buildXml: string, fetchFn: FetchFn = globalThis.fetch, commit?: string): Promise<string[]> {
  const info = await readEngineInfo(dir);
  if (!info) return [];
  const allTrees = treeVersionsFrom(await readFile(join(dir, "GameVersions.lua"), "utf8"));
  const missing = treesInBuild(buildXml, allTrees).filter((v) => !info.trees.includes(v));
  if (!missing.length) return [];
  const manifest = parseManifest(await readFile(join(dir, "manifest.xml"), "utf8"));
  const wanted = new Set(missing);
  const files = manifest.files.filter((f) => {
    const tree = /^TreeData\/([^/]+)\//.exec(f.name)?.[1];
    return tree !== undefined && wanted.has(tree) && needed(f, wanted, new Set(allTrees));
  });
  await fetchFiles(files, info.commit ?? commit ?? info.tag, dir, { download: downloader(fetchFn) });
  info.trees = [...info.trees, ...missing];
  await writeFile(join(dir, "engine.json"), JSON.stringify(info, null, 2));
  return missing;
}
