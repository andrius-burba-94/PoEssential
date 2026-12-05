import { decodeBuildCode } from "./codec.js";
import { BuildImportError } from "./errors.js";
import type { PobBuild } from "./model.js";
import { parseBuildXml } from "./parseBuild.js";
import { BUILD_SITES, looksLikeUrl, resolveBuildSite } from "./sites.js";

export type BuildSource =
  | { kind: "url"; site: string; url: string; rawUrl: string }
  | { kind: "code" }
  | { kind: "xml" };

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

export const DEFAULT_USER_AGENT = "PoEBuildChecker/0.1.0 (build importer)";

type InputKind = "xml" | "url" | "code";

export function detectInputKind(input: string): InputKind {
  const t = input.trim().replace(/^﻿/, "");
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

/** Imports from a build-site link, a PoB code or build XML. */
export async function importBuild(input: string, options: ImportOptions = {}): Promise<ImportResult> {
  const t = input.trim();
  if (!t) throw new BuildImportError("EMPTY_INPUT", "Paste a PoB code, a build link or build XML.");
  if (detectInputKind(t) !== "url") return importBuildFromText(t);

  const resolved = resolveBuildSite(t);
  if (!resolved) {
    const names = BUILD_SITES.map((s) => s.name).join(", ");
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

async function download(url: string, siteName: string, options: ImportOptions): Promise<string> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
  try {
    const res = await doFetch(url, {
      headers: { "User-Agent": options.userAgent ?? DEFAULT_USER_AGENT, Accept: "text/plain, */*" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!res.ok) {
      const hint = res.status === 404 ? " The build may have been deleted or the link is wrong." : "";
      throw new BuildImportError("DOWNLOAD_FAILED", `${siteName} answered ${res.status} ${res.statusText}.${hint}`);
    }
    return await res.text();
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

async function finish(xml: string, source: BuildSource): Promise<ImportResult> {
  const build = parseBuildXml(xml);
  return { build, source, xml, hash: await sha256Hex(xml) };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
