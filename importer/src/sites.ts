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
  u = u.replace(/[?#].*$/, "");
  for (const site of BUILD_SITES) {
    const m = site.match.exec(u);
    if (m?.[1]) return { site, id: m[1], rawUrl: site.rawUrl(m[1]) };
  }
  return null;
}
