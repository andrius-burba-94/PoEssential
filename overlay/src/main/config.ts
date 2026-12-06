import { readFileSync } from "node:fs";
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
