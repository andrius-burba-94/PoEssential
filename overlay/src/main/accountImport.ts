import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { findClass } from "@poe-build-checker/importer";

/**
 * Characters from the player's Path of Exile account, through Path of Building.
 *
 * PoE2's Path of Building imports a character with the official account API (signed in with
 * PoB's own OAuth app) and saves the API's answer next to itself as poe_api_response.json. A PoB
 * release drops skills its game data doesn't have yet, so a new skill never reaches the saved
 * build. PoEssential reads that saved answer (nothing is downloaded, and the file is never sent
 * anywhere) and runs PoB's own importer on it with the engine PoEssential calculates with, which
 * can be newer (the preview). See bridge.importAccountJson.
 */

/** The file Path of Building writes each account download to, in its own folder. */
export const ACCOUNT_FILE = "poe_api_response.json";
const MAX_BYTES = 8 * 1024 * 1024;

export interface AccountDownload {
  file: string;
  mtime: number;
  /** The API's answer as saved (handed to PoB as is). */
  json: string;
  name: string;
  className?: string;
  level?: number;
  league?: string;
}

/**
 * The class as players know it. PoE2's account API names an ascended character by its
 * ascendancy's internal id ("Monk3"): that becomes its name ("Acolyte of Chayula"), from the
 * bundled PoE2 game data. Anything it doesn't know is shown as the API wrote it.
 */
export function displayClass(apiClass: string, lookup: typeof findClass = findClass): string {
  try {
    const found = lookup(apiClass);
    return found?.ascendancy?.name ?? found?.className ?? apiClass;
  } catch {
    return apiClass; // no PoE2 game data (e.g. PoE1)
  }
}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max = 100) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/** A character download in this JSON, or undefined (PoB also saves other answers there, like the character list). */
export function parseAccountJson(json: string): Omit<AccountDownload, "file" | "mtime" | "json"> | undefined {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return undefined;
  }
  const c = obj(data) ? data.character : undefined;
  if (!obj(c) || !obj(c.passives) || !Array.isArray(c.equipment)) return undefined;
  const name = text(c.name, 60);
  if (!name) return undefined;
  const apiClass = text(c.class, 40);
  const className = apiClass ? displayClass(apiClass) : undefined;
  const league = text(c.league, 80);
  const level = typeof c.level === "number" && Number.isInteger(c.level) ? c.level : undefined;
  return { name, ...(className ? { className } : {}), ...(level ? { level } : {}), ...(league ? { league } : {}) };
}

/** The character Path of Building downloaded last, from its folder (undefined if there's none). */
export function readAccountDownload(pobDir: string | undefined): AccountDownload | undefined {
  if (!pobDir) return undefined;
  const file = join(pobDir, ACCOUNT_FILE);
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return undefined;
    const json = readFileSync(file, "utf8");
    const info = parseAccountJson(json);
    return info ? { file, mtime: st.mtimeMs, json, ...info } : undefined;
  } catch {
    return undefined;
  }
}

/** The skill and support gems the character has, by name (socketed supports included; activeOnly: skills only). */
export function accountSkillNames(json: string, activeOnly = false): string[] {
  const names = new Set<string>();
  try {
    const c = (JSON.parse(json) as { character?: { skills?: unknown } }).character;
    const walk = (list: unknown, depth: number) => {
      if (!Array.isArray(list) || depth > 2) return;
      for (const s of list.slice(0, 100)) {
        if (!obj(s)) continue;
        const n = text(s.typeLine);
        if (n && !(activeOnly && s.support === true)) names.add(n);
        walk(s.socketedItems, depth + 1);
      }
    };
    walk(c?.skills, 0);
  } catch {
    /* not JSON: no skills */
  }
  return [...names];
}

const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/**
 * Skills the character has that didn't make it into PoB's build: that PoB's game data doesn't know
 * them. Skills only: PoB leaves a skill's supports out with it, though it may know them.
 */
export function missingSkills(json: string, xml: string): string[] {
  const skills = /<Skills[\s\S]*?<\/Skills>/.exec(xml)?.[0] ?? "";
  const have = new Set([...skills.matchAll(/\snameSpec="([^"]*)"/g)].map((m) => unescape(m[1]!).toLowerCase()));
  // PoB names support gems with or without " Support".
  const known = (n: string) => have.has(n.toLowerCase()) || have.has(n.toLowerCase().replace(/ support$/, "")) || have.has(`${n.toLowerCase()} support`);
  return accountSkillNames(json, true).filter((n) => !known(n));
}
