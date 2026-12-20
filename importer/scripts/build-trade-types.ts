/**
 * Which kinds of item line each stat can be searched as on the trade site (explicit, implicit,
 * fractured, crafted, enchant), so a search finds a stat whichever line gives it.
 *   npx tsx scripts/build-trade-types.ts                PoE1: from RePoE's trade ids
 *                                                       (downloads data/repoe/stat_translations.min.json if missing)
 *   npx tsx scripts/build-trade-types.ts --game poe2    PoE2: RePoE's PoE2 export has no trade ids, so
 *                                                       explicit, plus implicit for stats that base or
 *                                                       corruption implicits use (data/repoe-poe2/)
 * Output: data/generated(-poe2)/trade-types.json, { t: { "stat_3299347043": "eifc" } } for the
 * stats in stats.json that are more than explicit-only. Letters: see TYPES.
 *
 * The app never downloads game data at runtime, and never calls the trade site's API.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const gameArg = process.argv[process.argv.indexOf("--game") + 1];
const POE2 = process.argv.includes("--game") && gameArg === "poe2";
if (process.argv.includes("--game") && gameArg !== "poe1" && gameArg !== "poe2") throw new Error("--game must be poe1 or poe2");

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, "data", POE2 ? "repoe-poe2" : "repoe");
const OUT = join(ROOT, "data", POE2 ? "generated-poe2" : "generated");

/** The trade site's stat types a search may use, and their letter in trade-types.json (order kept). */
export const TYPES: Record<string, string> = { explicit: "e", implicit: "i", fractured: "f", crafted: "c", enchant: "n" };

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const { stats } = readJson<{ stats: { k: string; ids: string[] }[] }>(join(OUT, "stats.json"));
const keys = new Set(stats.map((s) => s.k));
const kinds = new Map<string, Set<string>>();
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
  // Every stat in stats.json is an explicit one; implicits are the stats base items and
  // corruption implicits use.
  for (const k of keys) add(k, "explicit");
  const mods = readJson<Record<string, { domain: string; generation_type: string; stats: { id: string }[] }>>(join(RAW, "mods.min.json"));
  const bases = readJson<Record<string, { implicits?: string[] }>>(join(RAW, "base_items.min.json"));
  const implicitMods = new Set<string>();
  for (const b of Object.values(bases)) for (const id of b.implicits ?? []) implicitMods.add(id);
  for (const [id, m] of Object.entries(mods)) if (m.domain === "item" && m.generation_type === "corrupted") implicitMods.add(id);
  const keyByStatId = new Map<string, string>();
  for (const s of stats) for (const id of s.ids) if (!keyByStatId.has(id)) keyByStatId.set(id, s.k);
  for (const id of implicitMods) {
    for (const s of mods[id]?.stats ?? []) {
      const key = keyByStatId.get(s.id);
      if (key) add(key, "implicit");
    }
  }
}

const order = Object.keys(TYPES);
const t: Record<string, string> = {};
for (const [key, set] of [...kinds].sort(([a], [b]) => a.localeCompare(b))) {
  const letters = order.filter((x) => set.has(x)).map((x) => TYPES[x]).join("");
  if (letters !== "e") t[key] = letters;
}
const meta = { source: POE2 ? "https://repoe-fork.github.io/poe2/ (PoE2: explicit + implicit from mods)" : "https://repoe-fork.github.io/ (PoE1 trade ids)", game: POE2 ? "poe2" : "poe1", built: new Date().toISOString().slice(0, 10) };
writeFileSync(join(OUT, "trade-types.json"), JSON.stringify({ meta, t }));
const counts: Record<string, number> = {};
for (const v of Object.values(t)) for (const c of v) counts[c] = (counts[c] ?? 0) + 1;
console.log(`${Object.keys(t).length} of ${keys.size} stats are more than explicit-only`, counts);
