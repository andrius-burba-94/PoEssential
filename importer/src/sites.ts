import { currentGame } from "./game.js";

/**
 * Build-sharing sites, mirroring Path of Building's `buildSites.websiteList`
 * (src/Modules/BuildSiteTools.lua). Each site maps a pasted URL to a raw download
 * URL that returns a PoB share code. Kept as data so sites can be added without
 * touching the importer.
 *
 * These are third-party sites, not GGG's API.
 */
export interface BuildSite {
  name: string;
  /** Matches a pasted URL; capture group 1 is the build id. */
  match: RegExp;
  /** Builds the raw download URL from the id. */
  rawUrl: (id: string) => string;
}

export const BUILD_SITES: readonly BuildSite[] = [
  {
    name: "pobb.in",
    match: /^https?:\/\/pobb\.in\/(?:pob\/)?([\w-]+)\/?(?:raw)?$/i,
    rawUrl: (id) => `https://pobb.in/pob/${id}`,
  },
  {
    name: "pob.codes",
    match: /^https?:\/\/pob\.codes\/b\/([\w-]+)\/?$/i,
    rawUrl: (id) => `https://api.pob.codes/${id}/raw`,
  },
  {
    name: "poe.ninja",
    match: /^https?:\/\/poe\.ninja\/(?:poe1\/)?pob\/(?:raw\/)?([\w-]+)\/?$/i,
    rawUrl: (id) => `https://poe.ninja/poe1/pob/raw/${id}`,
  },
  {
    name: "Maxroll",
    match: /^https?:\/\/maxroll\.gg\/poe\/pob\/([\w-]+)\/?$/i,
    rawUrl: (id) => `https://maxroll.gg/poe/api/pob/${id}`,
  },
  {
    name: "Pastebin",
    match: /^https?:\/\/pastebin\.com\/(?:raw\/)?(\w+)\/?$/i,
    rawUrl: (id) => `https://pastebin.com/raw/${id}`,
  },
  {
    name: "PastebinP",
    match: /^https?:\/\/pastebinp\.com\/(?:raw\/)?(\w+)\/?$/i,
    rawUrl: (id) => `https://pastebinp.com/raw/${id}`,
  },
  {
    name: "Rentry",
    match: /^https?:\/\/rentry\.co\/(?:paste\/)?(\w+)(?:\/raw)?\/?$/i,
    rawUrl: (id) => `https://rentry.co/paste/${id}/raw`,
  },
  {
    // PoB matches any poedb.tw URL; the id position is assumed to be /pob/<id>.
    name: "poedb.tw",
    match: /^https?:\/\/poedb\.tw\/(?:[a-z]{2}\/)?pob\/([\w-]+)(?:\/raw)?\/?$/i,
    rawUrl: (id) => `https://poedb.tw/pob/${id}/raw`,
  },
];

/**
 * PoE2 build sites, mirroring Path of Building (PoE2)'s BuildSiteTools.lua (v0.23.1). pobb.in
 * serves both games from one domain; poe.ninja, Maxroll and poe2db have PoE2 paths of their own.
 */
export const POE2_BUILD_SITES: readonly BuildSite[] = [
  {
    name: "pobb.in",
    match: /^https?:\/\/pobb\.in\/(?:pob\/)?([\w-]+)\/?(?:raw)?$/i,
    rawUrl: (id) => `https://pobb.in/pob/${id}`,
  },
  {
    // PoB2: "poe2?%.ninja/?p?o?e?2?/pob/(.+)" -> poe.ninja/poe2/pob/raw/<id> (poe2.ninja moved to poe.ninja/poe2).
    name: "poe.ninja",
    match: /^https?:\/\/poe2?\.ninja\/(?:poe2\/)?pob\/(?:raw\/)?([\w-]+)\/?$/i,
    rawUrl: (id) => `https://poe.ninja/poe2/pob/raw/${id}`,
  },
  {
    name: "Maxroll",
    match: /^https?:\/\/maxroll\.gg\/poe2\/pob\/([\w-]+)\/?$/i,
    rawUrl: (id) => `https://maxroll.gg/poe2/api/pob/${id}`,
  },
  {
    name: "Pastebin",
    match: /^https?:\/\/pastebin\.com\/(?:raw\/)?(\w+)\/?$/i,
    rawUrl: (id) => `https://pastebin.com/raw/${id}`,
  },
  {
    name: "Rentry",
    match: /^https?:\/\/rentry\.co\/(?:paste\/)?(\w+)(?:\/raw)?\/?$/i,
    rawUrl: (id) => `https://rentry.co/paste/${id}/raw`,
  },
  {
    name: "poe2db.tw",
    match: /^https?:\/\/poe2db\.tw\/(?:[a-z]{2}\/)?pob\/([\w-]+)(?:\/raw)?\/?$/i,
    rawUrl: (id) => `https://poe2db.tw/pob/${id}/raw`,
  },
];

/** The build sites for the game the importer works for (see game.ts). */
export function buildSites(): readonly BuildSite[] {
  return currentGame() === "poe2" ? POE2_BUILD_SITES : BUILD_SITES;
}

export interface ResolvedSite {
  site: BuildSite;
  id: string;
  rawUrl: string;
}

/** Returns true if the text looks like a URL (with or without the scheme). */
export function looksLikeUrl(text: string): boolean {
  return /^(https?:\/\/)?[\w-]+(\.[\w-]+)+\/\S*$/i.test(text.trim());
}

export function resolveBuildSite(url: string): ResolvedSite | null {
  let u = url.trim();
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  // Drop query strings and fragments: ids never live there.
  const cut = u.search(/[?#]/);
  if (cut >= 0) u = u.slice(0, cut);
  for (const site of buildSites()) {
    const m = site.match.exec(u);
    if (m?.[1]) return { site, id: m[1], rawUrl: site.rawUrl(m[1]) };
  }
  return null;
}
