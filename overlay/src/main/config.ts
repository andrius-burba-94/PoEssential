import { readFileSync } from "node:fs";
import { game } from "./game.js";
import { paths } from "./paths.js";

/**
 * Build-time configuration (resources/app-config.json, written by scripts/package.mjs from
 * environment variables). Both parts are optional:
 *  - releasesRepo: a public GitHub repo ("owner/name") whose releases hold the installers.
 *    App updates come from it, and so does the signed online list of approved PoB versions
 *    (release tag "pob-engines", asset "pob-engines.json").
 *  - engineListUrl: overrides where that list is downloaded from.
 */
export interface AppConfig {
  releasesRepo?: string;
  engineListUrl?: string;
}

let cached: AppConfig | undefined;

export function appConfig(): AppConfig {
  if (cached) return cached;
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(readFileSync(paths.appConfig(), "utf8")) as Record<string, unknown>;
  } catch {
    /* none: no online list, no app updates */
  }
  const repo = typeof raw.releasesRepo === "string" && /^[\w.-]+\/[\w.-]+$/.test(raw.releasesRepo) ? raw.releasesRepo : undefined;
  const url = typeof raw.engineListUrl === "string" && /^https:\/\//.test(raw.engineListUrl) ? raw.engineListUrl : undefined;
  cached = {
    ...(repo ? { releasesRepo: repo } : {}),
    ...(url ? { engineListUrl: url } : repo ? { engineListUrl: `https://github.com/${repo}/releases/download/pob-engines/pob-engines.json` } : {}),
  };
  return cached;
}

/**
 * The signed online list of approved PoB versions for the current game. PoE2's Path of Building
 * is a separate program with its own versions: its list sits next to PoE1's, as
 * "pob-engines-poe2.json".
 */
export function engineListUrl(): string | undefined {
  const url = appConfig().engineListUrl;
  if (!url || game().id === "poe1") return url;
  return url.replace(/(\.json)?$/, (ext) => `-poe2${ext || ""}`);
}

/**
 * Where a preview engine's manifest is published: next to the online list, named by game and
 * commit ("pob-preview-poe2-<commit>.xml"). The list pins its SHA-256, so the source needn't be trusted.
 */
export function previewManifestUrl(commit: string): string | undefined {
  const url = appConfig().engineListUrl;
  if (!url) return undefined;
  return url.replace(/[^/]*$/, `pob-preview-${game().id}-${commit}.xml`);
}
