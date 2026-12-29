/**
 * Builds the PoE2 data that guide imports need (in-game .build files, Mobalytics and Maxroll
 * guides), on top of build-data.ts --game poe2. Run after it, once per league:
 *   npx tsx scripts/build-guide-data.ts            (downloads missing sources into data/repoe-poe2/)
 *   npx tsx scripts/build-guide-data.ts --refresh  (downloads them again)
 *   ... --tree-tag 1.0.0                           (a different tree export release, see below)
 *   ... --pob-tag v0.26.0                          (a Path of Building other than the newest approved)
 *
 * Sources:
 *  - GGG's PoE2 passive tree export (https://github.com/grindinggear/poe2-skilltree-export):
 *    the .build files name passives by string id ("evasion11"); Path of Building uses the numeric
 *    "skill" id. Also the jewel sockets and which ascendancy a node belongs to. Taken from the
 *    newest release tag for PoB's tree version (PoB tree "0_5" -> tag "0.5.5"), never from main:
 *    GGG pushes the next game version there (a preview) before the approved PoB knows its tree.
 *  - Path of Building (PoE2) at the approved version (overlay/pob/engines-poe2.json): its class
 *    table (classId / ascendancy ids as PoB reads them), gems (game ids, names, skill ids) and
 *    unique items (name -> base type, and their stats), the full text of radius jewel mods and what runes give.
 *  - RePoE's PoE2 mods and base items (already downloaded by build-data.ts): mod texts for
 *    Maxroll's mod ids, base metadata paths and their implicit mods.
 *
 * Output: data/generated-poe2/guide-data.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPobUnique, readRenamedUniques } from "./pobUniques.js";

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, "data", "repoe-poe2");
const OUT = join(ROOT, "data", "generated-poe2");
const refresh = process.argv.includes("--refresh");

const engines = JSON.parse(readFileSync(join(ROOT, "..", "overlay", "pob", "engines-poe2.json"), "utf8")) as { engines: { pob: string; tag: string }[] };
// The newest approved version (numeric order: 0.24.0 > 0.9.0).
const num = (t: string) => t.replace(/^v/, "").split(".").map(Number);
const newer = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); return false; };
const pobTagArg = process.argv.includes("--pob-tag") ? process.argv[process.argv.indexOf("--pob-tag") + 1] : undefined;
if (process.argv.includes("--pob-tag") && !engines.engines.some((e) => e.tag === pobTagArg)) throw new Error("--pob-tag needs an approved version, such as v0.26.0");
const TAG = pobTagArg ?? engines.engines.map((e) => e.tag).reduce((best, t) => (newer(num(t), num(best)) ? t : best));
const POB = `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/${TAG}`;
const TREE_REPO = "grindinggear/poe2-skilltree-export";
const treeTagArg = process.argv.includes("--tree-tag") ? process.argv[process.argv.indexOf("--tree-tag") + 1] : undefined;
if (process.argv.includes("--tree-tag") && !/^[\w.-]+$/.test(treeTagArg ?? "")) throw new Error("--tree-tag needs a release tag such as 1.0.0");

async function cached(name: string, url: string): Promise<string> {
  const file = join(RAW, name);
  if (existsSync(file) && !refresh) return readFileSync(file, "utf8");
  console.log(`Downloading ${url}`);
  const res = await fetch(url, { headers: { "User-Agent": "PoEssential (data build)" } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const text = await res.text();
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
  return text;
}

// ---- Path of Building (PoE2): its newest tree version decides which tree export to use.
const gameVersions = await cached(`pob-${TAG}/GameVersions.lua`, `${POB}/src/GameVersions.lua`);
const treeVersions = [...(/treeVersionList\s*=\s*\{([^}]*)\}/.exec(gameVersions)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]!);
const treeVersion = treeVersions.at(-1)!;

/** The newest tree export release for PoB's tree version: "0_5" -> "0.5.5" (or --tree-tag). */
async function treeExportTag(): Promise<string> {
  if (treeTagArg) return treeTagArg;
  const prefix = `${treeVersion.replace("_", ".")}.`;
  const tags = (JSON.parse(await cached("poe2-skilltree-export-tags.json", `https://api.github.com/repos/${TREE_REPO}/tags?per_page=100`)) as { name: string }[])
    .map((t) => t.name)
    .filter((n) => n.startsWith(prefix) || n === prefix.slice(0, -1));
  if (!tags.length) throw new Error(`${TREE_REPO} has no release for PoB's tree ${treeVersion}; pass --tree-tag <tag>.`);
  return tags.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1)!;
}
const TREE_TAG = await treeExportTag();
const TREE_EXPORT = `https://raw.githubusercontent.com/${TREE_REPO}/${TREE_TAG}/data.json`;

// ---- Passive tree: string id -> numeric id, jewel sockets, ascendancy nodes.
interface ExportNode {
  id?: string;
  skill?: number;
  name?: string;
  isNotable?: boolean;
  isJewelSocket?: boolean;
  /** The distilled emotions that anoint it. */
  recipe?: string[];
  ascendancyId?: string;
  isGenericAttribute?: boolean;
}
const treeExport = JSON.parse(await cached(`poe2-skilltree-export-${TREE_TAG}.json`, TREE_EXPORT)) as {
  nodes: Record<string, ExportNode>;
  jewelSlots?: number[];
  classes?: { name: string; base_str: number; base_dex: number; base_int: number }[];
};
// "+5 to any Attribute" passives: guides that don't say which attribute get the class's main one.
const attributeNodes: number[] = [];
const mainAttribute: Record<string, "str" | "dex" | "int"> = {};
for (const c of treeExport.classes ?? []) {
  const best = Math.max(c.base_str, c.base_dex, c.base_int);
  mainAttribute[c.name] = c.base_dex === best ? "dex" : c.base_int === best ? "int" : "str";
}
const passiveIds: Record<string, number> = {};
const ascendancyNodes: Record<string, string> = {};
const anoints: Record<string, string> = {};
for (const n of Object.values(treeExport.nodes)) {
  if (typeof n.skill !== "number") continue;
  if (n.id) passiveIds[n.id] = n.skill;
  if (n.ascendancyId) ascendancyNodes[String(n.skill)] = n.ascendancyId;
  if (n.isGenericAttribute) attributeNodes.push(n.skill);
  // Notables, and the jewel socket an amulet can be anointed with (Zarokh's Gift).
  if ((n.isNotable || n.isJewelSocket) && n.name && n.recipe?.length) anoints[String(n.skill)] = n.name;
}

// ---- Path of Building (PoE2): classes, gems, uniques.
const treeLua = await cached(`pob-${TAG}/tree-${treeVersion}.lua`, `${POB}/src/TreeData/${treeVersion}/tree.lua`);

// Passives that offer several options (Deadeye's Projectile Proximity Specialisation: Far Shot or
// Point Blank): node -> its options' effect ids, in the game's order. From PoB's tree, not GGG's
// export, which also lists choices PoB has as passives of their own (Pathfinder's Path Seeker).
const passiveOptions: Record<string, number[]> = {};
for (const m of treeLua.matchAll(/^\t\t\[(\d+)\]=\{\r?\n([\s\S]*?)^\t\t\}/gm)) {
  if (!/^\t\t\tisMultipleChoiceVariant=true/m.test(m[2]!)) continue;
  const options = /^\t\t\toptions=\{\r?\n([\s\S]*?)^\t\t\t\}/m.exec(m[2]!)?.[1] ?? "";
  passiveOptions[m[1]!] = [...options.matchAll(/^\t{5}effectId=(\d+)/gm)].map((e) => Number(e[1]));
}
if (Object.values(passiveOptions).some((o) => o.length < 2)) throw new Error("A passive with options has fewer than two in tree.lua; its layout changed.");
{
  // Guides list an option's id among the passives: it must not be a passive's id as well.
  const skills = new Set([...treeLua.matchAll(/^\t\t\tskill=(\d+)/gm)].map((m) => Number(m[1])));
  const both = Object.values(passiveOptions).flat().filter((id) => skills.has(id));
  if (both.length) throw new Error(`Option ids that are also passives: ${both.join(", ")}.`);
}

interface ClassDef {
  classId: number;
  name: string;
  integerId: number;
  ascendancies: { ascendClassId: number; internalId: string; name: string }[];
}
const classes: ClassDef[] = [];
{
  // classes={ [1]={ ascendancies={ [1]={ ... internalId="Ranger1", name="Deadeye" }, ... }, ..., integerId=2, name="Ranger" }, [2]=...
  const start = treeLua.indexOf("\tclasses={");
  const body = treeLua.slice(start, treeLua.indexOf("\n\t},", start));
  const blocks = body.split(/\n\t\t\[(\d+)\]=\{/).slice(1);
  for (let i = 0; i < blocks.length; i += 2) {
    const classId = Number(blocks[i]);
    const text = blocks[i + 1]!;
    const asc = [...text.matchAll(/internalId="([^"]+)",\s*name="([^"]+)"/g)].map((m, idx) => ({ ascendClassId: idx + 1, internalId: m[1]!, name: m[2]! }));
    const integerId = Number(/\n\t\t\tintegerId=(\d+)/.exec(text)?.[1]);
    const name = /\n\t\t\tname="([^"]+)"/.exec(text)?.[1];
    if (name && Number.isFinite(integerId)) classes.push({ classId, name, integerId, ascendancies: asc });
  }
  if (classes.length < 8) throw new Error(`Only ${classes.length} classes found in tree.lua; its layout changed.`);
}

const gemsLua = await cached(`pob-${TAG}/Gems.lua`, `${POB}/src/Data/Gems.lua`);
const gems: { key: string; gameId: string; name: string; skillId: string; support?: 1 }[] = [];
for (const m of gemsLua.matchAll(/\["(Metadata\/Items\/Gems?\/[^"]+)"\] = \{([\s\S]*?)\n\t\},?/g)) {
  const body = m[2]!;
  const name = /\n\t\tname = "([^"]+)"/.exec(body)?.[1];
  const gameId = /\n\t\tgameId = "([^"]+)"/.exec(body)?.[1] ?? m[1]!;
  const skillId = /\n\t\tgrantedEffectId = "([^"]+)"/.exec(body)?.[1];
  if (!name || !skillId) continue;
  gems.push({ key: m[1]!, gameId, name, skillId, ...(/\n\t\t\tsupport = true/.test(body) ? { support: 1 as const } : {}) });
}

const manifest = await cached(`pob-${TAG}/manifest.xml`, `${POB}/manifest.xml`);
const uniqueFiles = [...manifest.matchAll(/<File name="(Data\/Uniques\/[^"/]+\.lua)"/g)].map((m) => m[1]!);
const uniqueBases: Record<string, string> = {};
/**
 * Each unique's own stats, for guides that name a unique without its mods (Mobalytics, Maxroll):
 * [implicits, explicits] as PoB writes them, ranges included ("+(80-100) to maximum Life"), for
 * its newest version.
 */
const uniqueMods: Record<string, [string[], string[]]> = {};
const baseItems = JSON.parse(readFileSync(join(RAW, "base_items.min.json"), "utf8")) as Record<string, { name: string; release_state: string; implicits: string[]; domain?: string }>;
const baseNames = new Set(Object.values(baseItems).map((b) => b.name));
for (const f of uniqueFiles) {
  const text = await cached(`pob-${TAG}/${f.replace(/\//g, "_")}`, `${POB}/src/${f}`);
  for (const m of text.matchAll(/\[\[\r?\n([\s\S]*?)\]\]/g)) {
    const u = readPobUnique(m[1]!, (name) => baseNames.has(name));
    if (!u || uniqueBases[u.name]) continue;
    if (/[{}:]/.test(u.base)) throw new Error(`${u.name}: "${u.base}" isn't a base; the unique list's layout changed.`);
    uniqueBases[u.name] = u.base;
    if (u.implicit.length || u.explicit.length) uniqueMods[u.name] = [u.implicit, u.explicit];
  }
}
// Guides written before the game renamed a unique still use its old name.
const renamed = readRenamedUniques(await cached(`pob-${TAG}/Data.lua`, `${POB}/src/Modules/Data.lua`));
for (const [old, now] of Object.entries(renamed)) {
  if (uniqueBases[old] || !uniqueBases[now]) continue;
  uniqueBases[old] = uniqueBases[now];
  if (uniqueMods[now]) uniqueMods[old] = uniqueMods[now];
}
if (!Object.keys(renamed).length) throw new Error("No renamed uniques found in Data.lua; its layout changed.");

// ---- RePoE: mod texts (Maxroll stores mod ids), base metadata paths and implicits.
const stripMarkup = (s: string) => s.replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2").replace(/\[([^\]|]+)\]/g, "$1");
const mods = JSON.parse(readFileSync(join(RAW, "mods.min.json"), "utf8")) as Record<string, { domain: string; text?: string }>;
const modTexts: Record<string, string> = {};
for (const [id, m] of Object.entries(mods)) {
  if (!m.text || !["item", "flask", "crafted", "desecrated", "misc"].includes(m.domain)) continue;
  modTexts[id] = stripMarkup(m.text);
}
// A Time-Lost jewel's mods work on the passives around it. RePoE gives only what they grant
// ("(1-2)% increased Fire Damage"); PoB has the line as the game shows it ("Small Passive Skills
// in Radius also grant (1-2)% increased Fire Damage").
const jewelLua = await cached(`pob-${TAG}/ModJewel.lua`, `${POB}/src/Data/ModJewel.lua`);
let radiusMods = 0;
for (const m of jewelLua.matchAll(/^\t\["(\w+)"\] = \{(.*)$/gm)) {
  const lines = [...m[2]!.matchAll(/"((?:Small|Notable) Passive Skills in Radius also grant [^"]+)"/g)].map((x) => x[1]!);
  if (!lines.length || !modTexts[m[1]!]) continue;
  modTexts[m[1]!] = [...new Set(lines)].join("\n");
  radiusMods++;
}
if (radiusMods < 100) throw new Error(`Only ${radiusMods} radius jewel mods found in ModJewel.lua; its layout changed.`);
// ---- Path of Building: what runes, soul cores and idols give in each kind of item. Their "bonded"
// effects only work for some characters, so they're left out.
const runeLua = await cached(`pob-${TAG}/ModRunes.lua`, `${POB}/src/Data/ModRunes.lua`);
const runeMods: Record<string, Record<string, string[]>> = {};
{
  let rune: Record<string, string[]> | undefined;
  let lines: string[] | undefined;
  for (const l of runeLua.split(/\r?\n/)) {
    const name = /^\t\["(.+)"\] = \{$/.exec(l)?.[1];
    const type = /^\t\t\["(.+)"\] = \{$/.exec(l)?.[1];
    // An effect is a line of its own at this depth; bonded ones are one level deeper.
    const effect = /^\t\t\t\t"(.+)",$/.exec(l)?.[1];
    if (name) rune = runeMods[name] = {};
    else if (type && rune) lines = rune[type] = [];
    else if (effect && lines) lines.push(effect);
  }
  if (Object.values(runeMods).filter((r) => Object.values(r).some((x) => x.length)).length < 200) throw new Error("Too few runes found in ModRunes.lua; its layout changed.");
}
const baseIds: Record<string, string> = {};
const implicits: Record<string, string[]> = {};
for (const [path, b] of Object.entries(baseItems)) {
  if (!b.name || b.release_state !== "released") continue;
  baseIds[path] = b.name;
  const texts = (b.implicits ?? []).map((id) => mods[id]?.text).filter((t): t is string => !!t).map(stripMarkup);
  if (texts.length && !implicits[b.name]) implicits[b.name] = texts;
}

// ---- RePoE: unique ids -> names. Maxroll often stores a unique by its id ("FourUniqueRing1")
// with no name; the game's id is the unique's visual identity, written with a trailing "_" in
// some entries. Where one id names several uniques (alternate versions), the one PoB knows wins.
const uniquesRaw = JSON.parse(readFileSync(join(RAW, "uniques.min.json"), "utf8")) as Record<string, { name?: string; visual_identity?: { id?: string } }>;
const uniqueIds: Record<string, string> = {};
for (const u of Object.values(uniquesRaw)) {
  const id = u.visual_identity?.id?.replace(/_+$/, "");
  if (!id || !u.name) continue;
  if (!uniqueIds[id] || (!uniqueBases[uniqueIds[id]!] && uniqueBases[u.name])) uniqueIds[id] = u.name;
}

mkdirSync(OUT, { recursive: true });
const out = {
  meta: { pob: TAG, treeVersion, tree: TREE_EXPORT, treeTag: TREE_TAG, built: new Date().toISOString().slice(0, 10) },
  treeVersion,
  passiveIds,
  ascendancyNodes,
  attributeNodes,
  mainAttribute,
  passiveOptions,
  jewelSlots: treeExport.jewelSlots ?? [],
  classes,
  gems,
  uniqueBases,
  uniqueMods,
  renamedUniques: renamed,
  uniqueIds,
  modTexts,
  runeMods,
  baseIds,
  implicits,
  anoints,
};
const text = JSON.stringify(out);
if (text.includes("{version")) throw new Error("Unread {version} tags are left in the data.");
writeFileSync(join(OUT, "guide-data.json"), text);
console.log(
  `guide-data.json ${(text.length / 1024).toFixed(0)} KB: ${Object.keys(passiveIds).length} passives, ${classes.length} classes, ${gems.length} gems, ` +
    `${Object.keys(uniqueBases).length} uniques (${Object.keys(uniqueIds).length} ids), ${Object.keys(modTexts).length} mod texts, ${Object.keys(baseIds).length} bases (tree ${treeVersion}, PoB ${TAG}, tree export ${TREE_TAG})`,
);
