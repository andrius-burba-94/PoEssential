/**
 * Builds the list of base names the game's loot filters accept (`BaseType == "..."`).
 * A filter with one unknown name fails to load as a whole, and RePoE's base list can lag behind
 * the game (PoE2 1.0 renamed and removed bases that RePoE still had), so the loot filter only
 * writes names that a current source shows the game knows:
 *   - the trade site's item list (every tradable base and unique base, straight from the game), if
 *     RePoE has an item of that name too (the list also has internal ids, like "10021"), and
 *   - the exact names (`BaseType == "..."`) in NeverSink's filters bundled with the app, which load
 *     in the game. Names without `==` are only parts of names ("Greater", "Omen "): the game refuses
 *     those after `==`, so they never count.
 * RePoE's items come from build-data.ts's downloads (data/repoe/, data/repoe-poe2/).
 * Run after a game patch, after updating the bundled NeverSink filters, or with build-data.ts:
 *   npx tsx scripts/build-filter-bases.ts                 PoE1 (downloads missing files into data/trade/)
 *   npx tsx scripts/build-filter-bases.ts --game poe2     PoE2 (data/trade-poe2/)
 *   ... --refresh                                         downloads them again
 * Output: data/generated(-poe2)/filter-bases.json: { gear: [...], other: [...] }. "gear" is what
 * the trade site files under accessories, armour, weapons, flasks and jewels.
 *
 * The app never calls the trade site's API: this runs when the data is built.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const gameArg = process.argv[process.argv.indexOf("--game") + 1];
if (process.argv.includes("--game") && gameArg !== "poe1" && gameArg !== "poe2") throw new Error("--game must be poe1 or poe2");
const POE2 = process.argv.includes("--game") && gameArg === "poe2";

const ROOT = join(import.meta.dirname, "..");
const ITEMS = join(ROOT, "data", POE2 ? "repoe-poe2" : "repoe", "base_items.min.json");
const RAW = join(ROOT, "data", POE2 ? "trade-poe2" : "trade");
const OUT = join(ROOT, "data", POE2 ? "generated-poe2" : "generated");
const FILTERS = join(ROOT, "..", "overlay", "resources", POE2 ? "filters-poe2" : "filters");
const TRADE_URL = POE2 ? "https://www.pathofexile.com/api/trade2/data/items" : "https://www.pathofexile.com/api/trade/data/items";
const GEAR_GROUPS = new Set(["accessory", "armour", "weapon", "flask", "jewel"]);

interface TradeItems {
  result: { id: string; entries: { type: string; name?: string }[] }[];
}

async function tradeItems(refresh: boolean): Promise<TradeItems> {
  mkdirSync(RAW, { recursive: true });
  const path = join(RAW, "items.json");
  if (!existsSync(path) || refresh) {
    console.log(`Downloading ${TRADE_URL}`);
    const res = await fetch(TRADE_URL, { headers: { "User-Agent": "PoEssential/0.6 (data build)" } });
    if (!res.ok) throw new Error(`${TRADE_URL}: ${res.status}`);
    writeFileSync(path, await res.text());
  }
  return JSON.parse(readFileSync(path, "utf8")) as TradeItems;
}

/** Every name RePoE has an item for. */
function itemNames(): Set<string> {
  if (!existsSync(ITEMS)) throw new Error(`No ${ITEMS}: run build-data.ts first`);
  return new Set(Object.values(JSON.parse(readFileSync(ITEMS, "utf8")) as Record<string, { name?: string }>).flatMap((i) => (i.name ? [i.name] : [])));
}

/** Every exact name (`BaseType == "..."`) in the bundled filters. */
function filterNames(): Set<string> {
  const names = new Set<string>();
  if (!existsSync(FILTERS)) throw new Error(`No bundled filters in ${FILTERS}`);
  for (const f of readdirSync(FILTERS).filter((f) => f.endsWith(".filter"))) {
    for (const line of readFileSync(join(FILTERS, f), "utf8").split(/\r?\n/)) {
      const m = /^#?\s*BaseType\s*==(.*)$/.exec(line);
      if (m) for (const q of m[1]!.matchAll(/"([^"]+)"/g)) names.add(q[1]!);
    }
  }
  return names;
}

const usable = (n: string) => n.length > 0 && n === n.trim() && !n.startsWith("[") && !/["\r\n]/.test(n) && !/^\d+$/.test(n);

const known = itemNames();
const trade = await tradeItems(process.argv.includes("--refresh"));
const gear = new Set<string>();
const other = new Set<string>();
for (const g of trade.result) for (const e of g.entries) if (usable(e.type) && known.has(e.type)) (GEAR_GROUPS.has(g.id) ? gear : other).add(e.type);
const fromFilters = filterNames();
for (const n of fromFilters) if (usable(n) && !gear.has(n)) other.add(n);
for (const n of gear) other.delete(n);
if (gear.size < 500) throw new Error(`Only ${gear.size} gear bases from the trade site: is the download complete?`);

const byName = (a: string, b: string) => a.localeCompare(b);
const meta = { source: `${TRADE_URL} (names RePoE knows) + the bundled NeverSink filters' exact BaseType names`, game: POE2 ? "poe2" : "poe1", built: new Date().toISOString().slice(0, 10) };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "filter-bases.json"), JSON.stringify({ meta, gear: [...gear].sort(byName), other: [...other].sort(byName) }));
console.log(`filter-bases.json: ${gear.size} gear, ${other.size} other (${fromFilters.size} names in the bundled filters)`);
