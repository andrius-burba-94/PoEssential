import { decodeBuildCode } from "./codec.js";
import { currentGame } from "./game.js";
import { guideFromBuildFiles, parseBuildFile } from "./guides/buildFile.js";
import { MAXROLL_GUIDE_URL, MAXROLL_PLANNER_URL, maxrollFromPlannerHtml, maxrollPlannerId } from "./guides/maxroll.js";
import { MOBALYTICS_URL, mobalyticsFromHtml } from "./guides/mobalytics.js";
import { guideToPobXml } from "./guides/toPob.js";
import { BuildImportError } from "./errors.js";
import type { PobBuild } from "./model.js";
import { parseBuildXml } from "./parseBuild.js";
import { buildSites, looksLikeUrl, resolveBuildSite } from "./sites.js";
import { MAX_XML_CHARS } from "./xmltree.js";

export type BuildSource =
  | { kind: "url"; site: string; url: string; rawUrl: string }
  | { kind: "code" }
  | { kind: "xml" }
  /** A guide page (Mobalytics, Maxroll) rebuilt as a PoB build. */
  | { kind: "guide"; site: string; url: string }
  /** In-game Build Planner files (PoE2), rebuilt as a PoB build. */
  | { kind: "buildFile"; files: string[] };

export interface ImportResult {
  build: PobBuild;
  source: BuildSource;
  /** The decoded build XML. */
  xml: string;
  /** SHA-256 of the XML, to notice when a re-imported guide has changed. */
  hash: string;
}

export interface ImportOptions {
  /** Injected for tests and for the Electron main process. Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Identifiable User-Agent for third-party build sites. */
  userAgent?: string;
  timeoutMs?: number;
}

export const DEFAULT_USER_AGENT = "PoEssential (build importer; +https://github.com/andrius-burba-94/PoEssential)";

type InputKind = "xml" | "url" | "code";

export function detectInputKind(input: string): InputKind {
  const t = input.trim().replace(/^\uFEFF/, "");
  if (t.startsWith("<")) return "xml";
  if (looksLikeUrl(t)) return "url";
  return "code";
}

/** Imports from a code or XML already in hand (no network). */
export async function importBuildFromText(text: string): Promise<ImportResult> {
  const t = text.trim();
  if (!t) throw new BuildImportError("EMPTY_INPUT", "Paste a PoB code, a build link or build XML.");
  const kind = detectInputKind(t);
  if (kind === "url") {
    throw new BuildImportError("UNSUPPORTED_URL", "Links need importBuild(), which can download them.");
  }
  const xml = kind === "xml" ? t : decodeBuildCode(t);
  return finish(xml, kind === "xml" ? { kind: "xml" } : { kind: "code" });
}

/** Largest download accepted from a build site (a PoB code is tens of KB). */
export const MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024;

/** Imports from a build-site link, a PoB code or build XML. */
export async function importBuild(input: string, options: ImportOptions = {}): Promise<ImportResult> {
  if (input.length > MAX_XML_CHARS) throw new BuildImportError("INVALID_CODE", "That's far too long to be a build code, link or build XML.");
  const t = input.trim();
  if (!t) throw new BuildImportError("EMPTY_INPUT", "Paste a PoB code, a build link or build XML.");
  if (detectInputKind(t) !== "url") return importBuildFromText(t);

  const page = await importGuidePage(t, options);
  if (page) return page;
  const resolved = resolveBuildSite(t);
  if (!resolved) {
    const names = buildSites().map((s) => s.name).join(", ");
    throw new BuildImportError("UNSUPPORTED_URL", `That link isn't from a supported build site (${names}).`);
  }
  const body = await download(resolved.rawUrl, resolved.site.name, options);
  const trimmed = body.trim();
  let xml: string;
  if (trimmed.startsWith("<")) {
    xml = trimmed;
  } else {
    try {
      xml = decodeBuildCode(trimmed);
    } catch (cause) {
      throw new BuildImportError(
        "INVALID_CODE",
        `The ${resolved.site.name} link didn't return a PoB build. Check that the link is right and the build is public.`,
        { cause },
      );
    }
  }
  return finish(xml, { kind: "url", site: resolved.site.name, url: t, rawUrl: resolved.rawUrl });
}

/** Largest guide page accepted (the build data is embedded in the page). */
export const MAX_PAGE_BYTES = 24 * 1024 * 1024;

/** A PoB build's class and how many setups it holds (its most tree specs, item sets or skill sets; 0 if it doesn't parse). */
function pobSummary(xml: string): { sets: number; className?: string; ascendancy?: string } {
  try {
    const b = parseBuildXml(xml);
    return { sets: Math.max(b.treeSpecs.length, b.itemSets.length, b.skillSets.length), className: b.meta.className, ascendancy: b.meta.ascendClassName };
  } catch {
    return { sets: 0 };
  }
}

/**
 * PoE2 guide pages without a PoB export: Mobalytics builds, Maxroll build guides and planners.
 * Returns undefined for other links.
 */
async function importGuidePage(url: string, options: ImportOptions): Promise<ImportResult | undefined> {
  const u = url.trim().replace(/[?#].*$/, "");
  const site = MOBALYTICS_URL.test(u) ? "Mobalytics" : MAXROLL_GUIDE_URL.test(u) || MAXROLL_PLANNER_URL.test(u) ? "Maxroll" : undefined;
  if (!site) return undefined;
  if (currentGame() !== "poe2") {
    throw new BuildImportError("UNSUPPORTED_URL", `${site} guide links work for Path of Exile 2 builds. For PoE1, use the guide's Path of Building link or code.`);
  }
  const page = { ...options, maxBytes: MAX_PAGE_BYTES };
  if (site === "Mobalytics") {
    const res = mobalyticsFromHtml(await download(u, site, page), u);
    if (res.kind === "code") {
      // The guide's own PoB export wins (exact mods, gem levels, config), unless the page has
      // more variants than the export has sets: then the export is only one of them.
      const xml = decodeBuildCode(res.code);
      const pob = pobSummary(xml);
      if (!res.guide || res.guide.variants.length <= pob.sets) return finish(xml, { kind: "guide", site, url: u });
      // The page doesn't name the class; its ascendancy nodes or the export do.
      const guide = { ...res.guide, className: res.guide.className ?? pob.className, ascendancy: res.guide.ascendancy ?? pob.ascendancy };
      return finish(guideToPobXml(guide), { kind: "guide", site, url: u });
    }
    return finish(guideToPobXml(res.guide), { kind: "guide", site, url: u });
  }
  let plannerUrl = u;
  if (MAXROLL_GUIDE_URL.test(u)) {
    const id = maxrollPlannerId(await download(u, site, page));
    if (!id) throw new BuildImportError("NOT_A_BUILD", "That Maxroll guide doesn't link a PoE2 planner PoEssential can read.");
    plannerUrl = `https://maxroll.gg/poe2/planner/${id}`;
  }
  const guide = maxrollFromPlannerHtml(await download(plannerUrl, site, page), u);
  return finish(guideToPobXml(guide), { kind: "guide", site, url: u });
}

/** Imports PoE2 Build Planner (.build) files of one guide: each file is a loadout. */
export async function importBuildFiles(files: { name: string; text: string }[]): Promise<ImportResult> {
  if (currentGame() !== "poe2") throw new BuildImportError("NOT_A_BUILD", "Build Planner files are for Path of Exile 2.");
  const parsed = files.slice(0, 30).map((f) => parseBuildFile(f.text, f.name));
  return finish(guideToPobXml(guideFromBuildFiles(parsed)), { kind: "buildFile", files: files.map((f) => f.name) });
}

async function download(url: string, siteName: string, options: ImportOptions & { maxBytes?: number }): Promise<string> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
  try {
    const res = await doFetch(url, {
      headers: { "User-Agent": options.userAgent ?? DEFAULT_USER_AGENT, Accept: "text/plain, text/html, */*" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) {
      const hint = res.status === 404 ? " The build may have been deleted or the link is wrong." : "";
      throw new BuildImportError("DOWNLOAD_FAILED", `${siteName} answered ${res.status} ${res.statusText}.${hint}`);
    }
    return await readCapped(res, siteName, options.maxBytes ?? MAX_DOWNLOAD_BYTES);
  } catch (err) {
    if (err instanceof BuildImportError) throw err;
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new BuildImportError(
      "DOWNLOAD_FAILED",
      aborted ? `${siteName} didn't answer in time.` : `Couldn't download the build from ${siteName}.`,
      { cause: err },
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Reads a response body, giving up once it passes MAX_DOWNLOAD_BYTES. */
async function readCapped(res: Response, siteName: string, maxBytes: number): Promise<string> {
  const tooLarge = () => new BuildImportError("DOWNLOAD_FAILED", `${siteName} sent far more data than a build, so it wasn't used.`);
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
  if (!res.body) {
    const text = await res.text();
    if (text.length > maxBytes) throw tooLarge();
    return text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(all);
}

async function finish(xml: string, source: BuildSource): Promise<ImportResult> {
  const build = parseBuildXml(xml);
  return { build, source, xml, hash: await sha256Hex(xml) };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
