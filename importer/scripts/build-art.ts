/**
 * Builds the item picture index the app ships with: which game art file each base item, unique
 * and gem uses, from RePoE's exports (https://repoe-fork.github.io/ for PoE1, .../poe2/ for PoE2).
 * Only paths are stored; the pictures themselves are downloaded by the app on first use and
 * cached on the player's PC (see overlay/src/main/itemArt.ts). Run with build-data.ts:
 *   npx tsx scripts/build-art.ts                 PoE1 (downloads missing RePoE files into data/repoe/)
 *   npx tsx scripts/build-art.ts --game poe2     PoE2 (data/repoe-poe2/)
 *   ... --refresh                                downloads them again
 * Output: data/generated(-poe2)/art.json: { b: { "Sapphire Ring": "Rings/Ring6" }, u: {...} }
 * (paths relative to Art/2DItems/, without the .dds extension).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const gameArg = process.argv[process.argv.indexOf("--game") + 1];
if (process.argv.includes("--game") && gameArg !== "poe1" && gameArg !== "poe2") throw new Error("--game must be poe1 or poe2");
const POE2 = process.argv.includes("--game") && gameArg === "poe2";
const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, "data", POE2 ? "repoe-poe2" : "repoe");
const OUT = join(ROOT, "data", POE2 ? "generated-poe2" : "generated");
const url = (f: string) => (POE2 ? `https://repoe-fork.github.io/poe2/${f}.min.json` : `https://repoe-fork.github.io/${f}.min.json`);

interface RawBase {
  name: string;
  item_class: string;
  release_state?: string;
  visual_identity?: { dds_file?: string };
}
interface RawUnique {
  name: string;
  is_alternate_art?: boolean;
  visual_identity?: { dds_file?: string };
}

/** Only what a build can wear or socket: gear, flasks, charms, jewels and gems. */
const KEEP = /^Art\/2DItems\/(Armours|Weapons|Rings|Amulets|Belts|Flasks|Jewels|Gems|Quivers|Offhand|Charms|Trinkets|Relics)\//i;
const PATH_OK = /^[A-Za-z0-9_\-/ ']+$/;

async function raw<T>(file: string, refresh: boolean): Promise<T> {
  mkdirSync(RAW, { recursive: true });
  const path = join(RAW, `${file}.min.json`);
  if (!existsSync(path) || refresh) {
    const res = await fetch(url(file));
    if (!res.ok) throw new Error(`${url(file)}: HTTP ${res.status}`);
    writeFileSync(path, await res.text());
  }
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** "Art/2DItems/Rings/Ring6.dds" -> "Rings/Ring6"; undefined for anything else. */
function artPath(dds: string | undefined): string | undefined {
  if (!dds || !KEEP.test(dds)) return undefined;
  const p = dds.replace(/^Art\/2DItems\//i, "").replace(/\.dds$/i, "");
  return PATH_OK.test(p) ? p : undefined;
}

const refresh = process.argv.includes("--refresh");
const bases = Object.values(await raw<Record<string, RawBase>>("base_items", refresh));
const uniques = Object.values(await raw<Record<string, RawUnique>>("uniques", refresh));

const b: Record<string, string> = {};
for (const x of bases) {
  if (x.release_state && x.release_state !== "released") continue;
  const p = artPath(x.visual_identity?.dds_file);
  if (!p || !x.name) continue;
  b[x.name] ??= p;
  // Path of Building names support gems without the word ("Added Fire Damage").
  if (/Support/.test(x.item_class) && / Support$/.test(x.name)) b[x.name.replace(/ Support$/, "")] ??= p;
}
// PoE2 1.0 gems that RePoE's PoE2 export (still 0.5.5.10) doesn't have yet. Paths as poe2db.tw,
// which reads the 1.0 game files, shows them on each gem's page (e.g. poe2db.tw/us/Freezing_Trap).
// They replace RePoE's entry: Shroud was an unreleased gem with other art before 1.0.
// Drop an entry once RePoE has the gem with the same path.
const POE2_1_0_GEMS: Record<string, string> = {
  "Cluster Trap": "Gems/New/ShadowClusterTrapSkillGem",
  Conceal: "Gems/New/NewSupport/GainDarknessStealthSupportGem",
  "Concussive Trap": "Gems/New/ShadowConcussiveTrapSkillGem",
  Detonate: "Gems/New/ShadowMachinationsSkillGem",
  "Electrocution Trap": "Gems/New/ShadowParalysisTrapSkillGem",
  "Ethereal Knives": "Gems/New/ShadowEtherealKnivesSkillGem",
  "Freezing Trap": "Gems/New/ShadowFreezingTrapSkillGem",
  "Null Trap": "Gems/New/ShadowNullTrapSkillGem",
  "Scrap Collector": "Gems/New/ShadowPartsScavengerSkillGem",
  Shroud: "Gems/New/ShadowSmokeBombSkillGem",
  "Viper Strike": "Gems/New/ShadowVirulentStrikeSkillGem",
};
if (POE2) for (const [name, p] of Object.entries(POE2_1_0_GEMS)) b[name] = p;

const u: Record<string, string> = {};
for (const x of uniques) {
  if (x.is_alternate_art) continue;
  const p = artPath(x.visual_identity?.dds_file);
  if (p && x.name) u[x.name] ??= p;
}

mkdirSync(OUT, { recursive: true });
const sorted = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort(([a], [z]) => a.localeCompare(z)));
writeFileSync(join(OUT, "art.json"), JSON.stringify({ b: sorted(b), u: sorted(u) }));
console.log(`${POE2 ? "PoE2" : "PoE1"}: ${Object.keys(b).length} bases and gems, ${Object.keys(u).length} uniques -> ${join(OUT, "art.json")}`);
