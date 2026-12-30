import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { knownArtPaths } from "@poe-build-checker/importer";
import { readBytes } from "./price/fetch.js";

/**
 * Item pictures for the settings window, served on the private scheme "poess-art:"
 * (poess-art://item/Rings/Ring6), and the passive tree's icons (poess-art://passive/Art/2DArt/…). Each picture is downloaded once and kept on disk, so the app
 * ships none of GGG's art (the tour's videos show a few, as recordings of this window): PoE1's from Grinding Gear Games' public image server, PoE2's from
 * poe2db.tw (GGG's server only has PoE2 art behind per-file hashed links, not by path).
 *
 * Only paths in the bundled index (importer data art.json) are ever fetched, only from the one
 * image host, at most two at a time, with a timeout. A missing picture (404) isn't asked for
 * again for a week; a failed or slow one is retried next time. Pure enough to test with a fake
 * fetch (see itemArt.test.ts).
 */
export const ART_SCHEME = "poess-art";

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** "Rings/Ring6" -> "Art/2DItems/Rings/Ring6"; a PoE2 gem's skill icon already has its full path ("Art/2DArt/SkillIcons/…"). */
const artFile = (path: string) => (path.startsWith("Art/") ? path : `Art/2DItems/${path}`);

/** Where each game's pictures come from (same Art/ layout; PoE2's as WebP). */
export const ART_SOURCES: Record<"poe1" | "poe2", ((path: string) => string) | undefined> = {
  poe1: (path) => `https://web.poecdn.com/image/${encodePath(artFile(path))}.png`,
  poe2: (path) => `https://cdn.poe2db.tw/image/${encodePath(artFile(path))}.webp`,
};

/** The passive tree's icons and group emblems, by their full art path. GGG's server doesn't offer them by name, so both games' come from poedb's sites. */
export const PASSIVE_ART_SOURCES: Record<"poe1" | "poe2", (path: string) => string> = {
  poe1: (path) => `https://cdn.poedb.tw/image/${encodePath(path)}.webp`,
  poe2: (path) => `https://cdn.poe2db.tw/image/${encodePath(path)}.webp`,
};

/** Who serves each game's passive icons, as the Settings hint names them. */
export const PASSIVE_ART_HOSTS: Record<"poe1" | "poe2", string> = {
  poe1: "poedb.tw, a fan site",
  poe2: "poe2db.tw",
};

/** Who serves each game's pictures, as the Settings hint names them. */
export const ART_HOSTS: Record<"poe1" | "poe2", string> = {
  poe1: "Grinding Gear Games' image server",
  poe2: "poe2db.tw, a fan site (Grinding Gear Games' server doesn't offer PoE2 pictures by name)",
};

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MISSING_RETRY_MS = 7 * 24 * 3600 * 1000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

/** The picture's type from its first bytes: only PNG and WebP are kept or served. */
export function imageType(body: Buffer): "image/png" | "image/webp" | undefined {
  if (body.subarray(0, 4).equals(PNG)) return "image/png";
  if (body.length >= 12 && body.toString("latin1", 0, 4) === "RIFF" && body.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return undefined;
}

/** The largest side kept: a small file can hold a picture that takes gigabytes once it's drawn. Real ones are under 800. */
const MAX_SIDE = 2048;

/** A PNG's or WebP's width and height from its header, or undefined when it isn't a whole one. */
export function imageSize(body: Buffer): { width: number; height: number } | undefined {
  if (body.length < 30) return undefined;
  if (imageType(body) === "image/png") return body.toString("latin1", 12, 16) === "IHDR" ? { width: body.readUInt32BE(16), height: body.readUInt32BE(20) } : undefined;
  if (imageType(body) !== "image/webp") return undefined;
  switch (body.toString("latin1", 12, 16)) {
    case "VP8X":
      return { width: body.readUIntLE(24, 3) + 1, height: body.readUIntLE(27, 3) + 1 };
    case "VP8L": {
      const bits = body.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8 ":
      return { width: body.readUInt16LE(26) & 0x3fff, height: body.readUInt16LE(28) & 0x3fff };
    default:
      return undefined;
  }
}

/** Whether a file is a picture the pages may draw. */
function drawable(body: Buffer): boolean {
  const size = imageSize(body);
  return !!size && size.width > 0 && size.height > 0 && size.width <= MAX_SIDE && size.height <= MAX_SIDE;
}

type Fetch = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ status: number; body: ReadableStream<Uint8Array> | null }>;

export interface ArtOptions {
  cacheDir: string;
  source: ((path: string) => string) | undefined;
  fetch: Fetch;
  userAgent: string;
  enabled: () => boolean;
  known?: () => Set<string>;
  now?: () => number;
  /** The scheme's host this instance answers: "item" (default) or "passive". */
  host?: string;
  /** Downloads at a time (default 2). */
  concurrency?: number;
}

export class ItemArt {
  private known?: Set<string>;
  private missing: Record<string, number> = {};
  private readonly inFlight = new Map<string, Promise<Buffer | undefined>>();
  private running = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly o: ArtOptions) {
    mkdirSync(o.cacheDir, { recursive: true });
    try {
      this.missing = JSON.parse(readFileSync(join(o.cacheDir, "missing.json"), "utf8")) as Record<string, number>;
    } catch {
      this.missing = {};
    }
  }

  /** Whether pictures can be shown at all (a source exists and the player hasn't turned them off). */
  available(): boolean {
    return !!this.o.source && this.o.enabled();
  }

  /** Answers a poess-art://<host>/<path> request: the PNG, or a 404 the page shows an outline for. */
  async handle(url: string): Promise<{ status: number; body?: Buffer; type?: string }> {
    const path = this.pathOf(url);
    if (!path || !this.available()) return { status: 404 };
    const body = await this.get(path);
    const type = body && imageType(body);
    return body && type ? { status: 200, body, type } : { status: 404 };
  }

  /** "poess-art://item/Rings/Ring6" -> "Rings/Ring6", only for paths in the bundled index (or `known`). */
  pathOf(url: string): string | undefined {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return undefined;
    }
    if (u.protocol !== `${ART_SCHEME}:` || u.hostname !== (this.o.host ?? "item") || u.search || u.hash) return undefined;
    let path: string;
    try {
      path = decodeURIComponent(u.pathname.replace(/^\//, ""));
    } catch {
      return undefined;
    }
    if (!/^[A-Za-z0-9_\-/ ']+$/.test(path) || path.includes("..")) return undefined;
    this.known ??= (this.o.known ?? knownArtPaths)();
    return this.known.has(path) ? path : undefined;
  }

  private file(path: string): string {
    // Named .png for both types (the cache is per game; the type is read from the bytes).
    return join(this.o.cacheDir, `${createHash("sha256").update(path).digest("hex").slice(0, 32)}.png`);
  }

  private async get(path: string): Promise<Buffer | undefined> {
    const file = this.file(path);
    if (existsSync(file)) {
      const saved = readFileSync(file);
      if (drawable(saved)) return saved;
      rmSync(file, { force: true }); // kept by a version that didn't look: downloaded again
    }
    const now = (this.o.now ?? Date.now)();
    if (this.missing[path] && now - this.missing[path]! < MISSING_RETRY_MS) return undefined;
    let p = this.inFlight.get(path);
    if (!p) {
      p = this.limited(() => this.download(path, file)).finally(() => this.inFlight.delete(path));
      this.inFlight.set(path, p);
    }
    return p;
  }

  /** A few downloads at a time (two by default): the image server stalls on bursts. */
  private async limited<T>(fn: () => Promise<T>): Promise<T> {
    if (this.running >= (this.o.concurrency ?? 2)) await new Promise<void>((r) => this.queue.push(r));
    this.running++;
    try {
      return await fn();
    } finally {
      this.running--;
      this.queue.shift()?.();
    }
  }

  private async download(path: string, file: string): Promise<Buffer | undefined> {
    const url = this.o.source?.(path);
    // Asked again here: the player may have turned pictures off while this one waited for its turn.
    if (!url || !this.available()) return undefined;
    try {
      const res = await this.o.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "User-Agent": this.o.userAgent, Accept: "image/png, image/webp" } });
      if (res.status === 404) {
        this.missing[path] = (this.o.now ?? Date.now)();
        this.saveMissing();
        return undefined;
      }
      if (res.status !== 200) return undefined;
      const body = await readBytes(res, MAX_BYTES);
      if (!body || !drawable(body)) return undefined;
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, body);
      renameSync(tmp, file);
      return body;
    } catch {
      return undefined; // timeout or network: shown without a picture, tried again next time
    }
  }

  private saveMissing(): void {
    try {
      writeFileSync(join(this.o.cacheDir, "missing.json"), JSON.stringify(this.missing));
    } catch {
      /* best effort */
    }
  }
}
