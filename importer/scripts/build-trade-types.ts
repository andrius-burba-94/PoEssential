/**
 * Which kinds of item line each stat can be searched as on the trade site (explicit, implicit,
 * fractured, crafted, enchant), so a search finds a stat whichever line gives it.
 *   npx tsx scripts/build-trade-types.ts                PoE1: from RePoE's trade ids
 *                                                       (downloads data/repoe/stat_translations.min.json if missing)
 *   npx tsx scripts/build-trade-types.ts --game poe2    PoE2: RePoE's PoE2 export has no trade ids, so
 *                                                       from Exiled Exchange 2's stat list (MIT, see
 *                                                       NOTICE.md; downloaded to data/trade-poe2/)
 * Output: data/generated(-poe2)/trade-types.json, { t: { "stat_3299347043": "eifc" } } for the
 * stats in stats.json that are more than explicit-only. Letters: see TYPES. PoE2's file also has
 * `all` (it lists every stat: one that isn't there can't be searched) and `a`: other keys the site has
 * the same line under, such as Evasion on armour ("local") next to Evasion elsewhere; `w`: which of
 * them goes with which kind of item; `x`: lines stats.json doesn't know, by their text.
 *
 * The app never downloads game data at runtime.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const gameArg = process.argv[process.argv.indexOf("--game") + 1];
const POE2 = process.argv.includes("--game") && gameArg === "poe2";
if (process.argv.includes("--game") && gameArg !== "poe1" && gameArg !== "poe2") throw new Error("--game must be poe1 or poe2");

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, "data", POE2 ? "repoe-poe2" : "repoe");
const OUT = join(ROOT, "data", POE2 ? "generated-poe2" : "generated");

/** The trade site's stat types a search may use, and their letter in trade-types.json (order kept). */
export const TYPES: Record<string, string> = { explicit: "e", implicit: "i", fractured: "f", crafted: "c", enchant: "n", rune: "r", desecrated: "d" };
/** Exiled Exchange 2's list of the trade site's stats, at a fixed version. */
const EE2_STATS = "https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/153d8ecf23a97d9e053d5af62962456b66f603e9/renderer/public/data/en/stats.ndjson";
/** The caster weapons' "more Spell Damage" lines read the same on each, under a stat of its own. */
const casterLine = (id: string) => (/^(wand|staff|foci)_mod_/.test(id) ? ["wand", "staff", "foci"].map((w) => id.replace(/^[a-z]+/, w)) : undefined);

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const { stats } = readJson<{ stats: { k: string; ids: string[] }[] }>(join(OUT, "stats.json"));
const keys = new Set(stats.map((s) => s.k));
const kinds = new Map<string, Set<string>>();
const also: Record<string, string[]> = {};
const where: Record<string, [kind: string, key: string][]> = {};
const byText: Record<string, string> = {};
const add = (key: string, type: string) => {
  if (!keys.has(key) || !(type in TYPES)) return;
  let set = kinds.get(key);
  if (!set) kinds.set(key, (set = new Set()));
  set.add(type);
};

if (!POE2) {
  const path = join(RAW, "stat_translations.min.json");
  if (!existsSync(path)) {
    const url = "https://repoe-fork.github.io/stat_translations.min.json";
    console.log(`Downloading ${url}`);
    const res = await fetch(url, { headers: { "User-Agent": "PoEBuildChecker/0.1.0 (data build)" } });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    writeFileSync(path, await res.text());
  }
  for (const t of readJson<{ trade_stats?: { id: string; type: string }[] | null }[]>(path)) {
    for (const s of t.trade_stats ?? []) {
      const [type, key] = s.id.split(".", 2);
      if (type && key) add(key, type);
    }
  }
} else {
  const path = join(ROOT, "data", "trade-poe2", "ee2-stats.ndjson");
  if (!existsSync(path)) {
    console.log(`Downloading ${EE2_STATS}`);
    const res = await fetch(EE2_STATS, { headers: { "User-Agent": "PoEBuildChecker/0.1.0 (data build)" } });
    if (!res.ok) throw new Error(`${EE2_STATS}: ${res.status}`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, await res.text());
  }
  type SiteStat = { id?: string; matchers?: { string: string; negate?: boolean; value?: number }[]; trade?: { ids?: Record<string, string[]> } };
  const keyOf = new Map<string, string>();
  const site = new Map<string, Set<string>>();
  const keyIn = (s: SiteStat) => Object.values(s.trade?.ids ?? {}).flat().map((id) => /^([a-z]+)\.(stat_\d+)$/.exec(id)).find((m) => m && m[1]! in TYPES)?.[2];
  const entries: { all: SiteStat[]; test?: (string | null)[] }[] = [];
  for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
    const entry = JSON.parse(line) as SiteStat & { stats?: SiteStat[]; resolve?: { strat: string; test?: (string | null)[] } };
    entries.push({ all: entry.stats ?? [entry], ...(entry.resolve?.strat === "select" && entry.resolve.test ? { test: entry.resolve.test } : {}) });
    for (const s of entry.stats ?? [entry]) {
      for (const id of Object.values(s.trade?.ids ?? {}).flat()) {
        const m = /^([a-z]+)\.(stat_\d+)$/.exec(id);
        if (!m || !(m[1]! in TYPES)) continue;
        site.set(m[2]!, (site.get(m[2]!) ?? new Set()).add(m[1]!));
        if (s.id) keyOf.set(s.id, m[2]!);
      }
    }
  }
  for (const s of stats) {
    const same = casterLine(s.ids[0]!) ?? [s.ids.join(" "), s.ids[0]!];
    const others = [...new Set(same.flatMap((id) => keyOf.get(id) ?? []))].filter((k) => k !== s.k);
    if (others.length) also[s.k] = others;
    for (const k of [s.k, ...others]) {
      keys.add(k);
      for (const type of site.get(k) ?? []) add(k, type);
    }
  }
  // Which key goes with which kind of item, for the lines that have several ("" is any other item).
  for (const { all, test } of entries) {
    if (!test) continue;
    const pairs = all.flatMap((x, i): [string, string][] => (keyIn(x) && test[i] !== undefined ? [[test[i] ?? "", keyIn(x)!]] : []));
    if (new Set(pairs.map(([, k]) => k)).size < 2) continue;
    for (const [, k] of pairs) if (keys.has(k)) where[k] = pairs;
  }
  // Lines without a text of our own, as skeletonKey (src/stats/data.ts) writes them.
  const known = new Set(keys);
  for (const { all, test } of entries) {
    const k = all.length === 1 || !test ? keyIn(all[0]!) : undefined;
    if (!k || known.has(k)) continue;
    for (const m of all[0]!.matchers ?? []) {
      if (m.negate || m.value !== undefined) continue;
      const text = m.string.replace(/\+#/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
      if (!Object.hasOwn(byText, text)) byText[text] = k;
    }
    keys.add(k);
    for (const type of site.get(k) ?? []) add(k, type);
  }
}

const order = Object.keys(TYPES);
const t: Record<string, string> = {};
for (const [key, set] of [...kinds].sort(([a], [b]) => a.localeCompare(b))) {
  const letters = order.filter((x) => set.has(x)).map((x) => TYPES[x]).join("");
  if (POE2 || letters !== "e") t[key] = letters;
}
const meta = { source: POE2 ? EE2_STATS : "https://repoe-fork.github.io/ (PoE1 trade ids)", game: POE2 ? "poe2" : "poe1", built: new Date().toISOString().slice(0, 10) };
writeFileSync(join(OUT, "trade-types.json"), JSON.stringify({ meta, ...(POE2 ? { all: true, a: also, w: where, x: byText } : {}), t }));
const counts: Record<string, number> = {};
for (const v of Object.values(t)) for (const c of v) counts[c] = (counts[c] ?? 0) + 1;
console.log(`${Object.keys(t).length} of ${keys.size} stats ${POE2 ? "are on the site" : "are more than explicit-only"}`, counts, POE2 ? `${Object.keys(also).length} with another key, ${Object.keys(where).length} by kind of item, ${Object.keys(byText).length} by text` : "");
