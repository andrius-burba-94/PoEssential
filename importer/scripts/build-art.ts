/**
 * Builds the item picture index the app ships with: which game art file each base item, unique
 * and gem uses, from RePoE's exports (https://repoe-fork.github.io/ for PoE1, .../poe2/ for PoE2).
 * Only paths are stored; the pictures themselves are downloaded by the app on first use and
 * cached on the player's PC (see overlay/src/main/itemArt.ts). Run with build-data.ts:
 *   npx tsx scripts/build-art.ts                 PoE1 (downloads missing RePoE files into data/repoe/)
 *   npx tsx scripts/build-art.ts --game poe2     PoE2 (data/repoe-poe2/)
 *   ... --refresh                                downloads them again
 * Output: data/generated(-poe2)/art.json: { b: { "Sapphire Ring": "Rings/Ring6" }, u: {...}, s: {...} }
 * (paths relative to Art/2DItems/, without the .dds extension; a gem's skill icon keeps its full
 * path, "Art/2DArt/SkillIcons/VesselofWrath"). PoE2's s finds a gem by Path of Building's
 * skillId, which outlives renames ("Living Lightning" became "Living Lightning I" in PoB 0.26).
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
interface RawSkillGem {
  grants_skills?: string[];
  icon_dds_file?: string;
}
interface RawUnique {
  name: string;
  is_alternate_art?: boolean;
  visual_identity?: { dds_file?: string };
}

/**
 * What a build can wear or socket (gear, flasks, charms, jewels and gems), and the three orbs
 * prices are shown in (exalted, chaos, divine).
 */
const KEEP = /^Art\/2DItems\/((Armours|Weapons|Rings|Amulets|Belts|Flasks|Jewels|Gems|Quivers|Offhand|Charms|Trinkets|Relics)\/|Currency\/Currency(AddModToRare|RerollRare|ModValues)\.dds$)/i;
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

/** The game's placeholder pictures (a plain grey or coloured gem), not any gem's own. */
const PLACEHOLDER = /^Art\/2DItems\/Gems\/New\/(NewSupport\/)?Blank\w*Gem\.dds$/i;
/** Skill and buff icons a PoE2 gem shows when its item has only the placeholder. */
const ICON = /^Art\/2DArt\/(SkillIcons|BuffIcons)\//i;

/** "Art/2DArt/SkillIcons/4k/VesselofWrath.dds" -> "Art/2DArt/SkillIcons/VesselofWrath" (poe2db serves them without the 4k folder). */
function iconPath(dds: string | undefined): string | undefined {
  if (!dds || !ICON.test(dds)) return undefined;
  const p = dds.replace(/\/4k\//i, "/").replace(/\.dds$/i, "");
  return PATH_OK.test(p) ? p : undefined;
}

/** "Art/2DItems/Rings/Ring6.dds" -> "Rings/Ring6"; undefined for anything else. */
function artPath(dds: string | undefined): string | undefined {
  if (!dds || !KEEP.test(dds)) return undefined;
  const p = dds.replace(/^Art\/2DItems\//i, "").replace(/\.dds$/i, "");
  return PATH_OK.test(p) ? p : undefined;
}

const refresh = process.argv.includes("--refresh");
const baseById = await raw<Record<string, RawBase>>("base_items", refresh);
const bases = Object.values(baseById);
const uniques = Object.values(await raw<Record<string, RawUnique>>("uniques", refresh));
// Many PoE2 gems added since 0.3 have only the placeholder item picture; the game shows their
// skill icon instead, and so do we. PoE1's gems all have pictures of their own.
const skillGems = POE2 ? await raw<Record<string, RawSkillGem>>("skill_gems", refresh) : {};
const iconOf = new Map<RawBase, string>();
for (const [id, g] of Object.entries(skillGems)) {
  const x = baseById[id];
  const dds = x?.visual_identity?.dds_file;
  const icon = iconPath(g.icon_dds_file);
  if (x && icon && (!dds || PLACEHOLDER.test(dds))) iconOf.set(x, icon);
}
const gemArt = (x: RawBase) => iconOf.get(x) ?? artPath(x.visual_identity?.dds_file);

/** "Oisín's Oath" -> "Oisin's Oath": Path of Building spells some names without the accents. */
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

const released = (x: RawBase) => !x.release_state || x.release_state === "released";
// Released items first; then gems RePoE lists as legacy or unreleased that Path of Building
// still has ("Item Quantity", PoE1's "Blade Trap"), only where no released item has the name.
const gem = (x: RawBase) => /Gem/.test(x.item_class);
const b: Record<string, string> = {};
for (const x of [...bases.filter(released), ...bases.filter((x) => !released(x) && gem(x))]) {
  const p = gemArt(x);
  if (!p || !x.name) continue;
  const names = [x.name];
  // Path of Building names support gems without the word ("Added Fire Damage").
  if (/Support/.test(x.item_class) && / Support$/.test(x.name)) names.push(x.name.replace(/ Support$/, ""));
  for (const n of names) {
    b[n] ??= p;
    b[plain(n)] ??= p;
  }
}

// Gems PoE2 1.0 merged or renamed and that kept no skill id, as builds from Path of Building
// 0.25 and older still name them: the game item they became (same item id), and its picture.
const RENAMED: Record<string, string> = POE2
  ? {
      "Fire Penetration I": "Elemental Penetration",
      "Cold Penetration": "Elemental Penetration",
      "Lightning Penetration": "Elemental Penetration",
      "Galvanic Shards": "Shockburst Shards",
      "Shockburst Rounds": "Galvanic Rounds",
    }
  : {};
for (const [old, now] of Object.entries(RENAMED)) {
  if (!b[now]) throw new Error(`renamed gem ${old}: no "${now}" in RePoE`);
  b[old] ??= b[now];
}

// Each skill a gem grants -> the gem's picture, released gems first as above.
const s: Record<string, string> = {};
const gemsByRelease = Object.entries(skillGems).sort(([a], [z]) => Number(!baseById[a] || !released(baseById[a])) - Number(!baseById[z] || !released(baseById[z])));
for (const [id, g] of gemsByRelease) {
  const x = baseById[id];
  const p = x && gemArt(x);
  if (p) for (const skill of g.grants_skills ?? []) s[skill] ??= p;
}

const u: Record<string, string> = {};
for (const x of uniques) {
  if (x.is_alternate_art) continue;
  const p = artPath(x.visual_identity?.dds_file);
  if (p && x.name) u[x.name] ??= p;
}

mkdirSync(OUT, { recursive: true });
const sorted = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort(([a], [z]) => a.localeCompare(z)));
writeFileSync(join(OUT, "art.json"), JSON.stringify({ b: sorted(b), u: sorted(u), ...(POE2 ? { s: sorted(s) } : {}) }));
console.log(`${POE2 ? "PoE2" : "PoE1"}: ${Object.keys(b).length} bases and gems, ${Object.keys(u).length} uniques, ${Object.keys(s).length} gem skills -> ${join(OUT, "art.json")}`);
const placeholders = Object.keys(b).filter((n) => PLACEHOLDER.test(`Art/2DItems/${b[n]}.dds`));
if (placeholders.length) console.log(`  ${placeholders.length} still have only the placeholder picture: ${placeholders.join(", ")}`);
