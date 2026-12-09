/**
 * Builds the PoE2 data that guide imports need (in-game .build files, Mobalytics and Maxroll
 * guides), on top of build-data.ts --game poe2. Run after it, once per league:
 *   npx tsx scripts/build-guide-data.ts            (downloads missing sources into data/repoe-poe2/)
 *   npx tsx scripts/build-guide-data.ts --refresh  (downloads them again)
 *
 * Sources:
 *  - GGG's PoE2 passive tree export (https://github.com/grindinggear/poe2-skilltree-export):
 *    the .build files name passives by string id ("evasion11"); Path of Building uses the numeric
 *    "skill" id. Also the jewel sockets and which ascendancy a node belongs to.
 *  - Path of Building (PoE2) at the approved version (overlay/pob/engines-poe2.json): its class
 *    table (classId / ascendancy ids as PoB reads them), gems (game ids, names, skill ids) and
 *    unique items (name -> base type).
 *  - RePoE's PoE2 mods and base items (already downloaded by build-data.ts): mod texts for
 *    Maxroll's mod ids, base metadata paths and their implicit mods.
 *
 * Output: data/generated-poe2/guide-data.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, "data", "repoe-poe2");
const OUT = join(ROOT, "data", "generated-poe2");
const refresh = process.argv.includes("--refresh");

const engines = JSON.parse(readFileSync(join(ROOT, "..", "overlay", "pob", "engines-poe2.json"), "utf8")) as { engines: { pob: string; tag: string }[] };
// The newest approved version (numeric order: 0.24.0 > 0.9.0).
const num = (t: string) => t.replace(/^v/, "").split(".").map(Number);
const newer = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); return false; };
const TAG = engines.engines.map((e) => e.tag).reduce((best, t) => (newer(num(t), num(best)) ? t : best));
const POB = `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/${TAG}`;
const TREE_EXPORT = "https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/main/data.json";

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

// ---- Passive tree: string id -> numeric id, jewel sockets, ascendancy nodes.
interface ExportNode {
  id?: string;
  skill?: number;
  ascendancyId?: string;
  isGenericAttribute?: boolean;
}
const treeExport = JSON.parse(await cached("poe2-skilltree-export.json", TREE_EXPORT)) as {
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
for (const n of Object.values(treeExport.nodes)) {
  if (typeof n.skill !== "number") continue;
  if (n.id) passiveIds[n.id] = n.skill;
  if (n.ascendancyId) ascendancyNodes[String(n.skill)] = n.ascendancyId;
  if (n.isGenericAttribute) attributeNodes.push(n.skill);
}

// ---- Path of Building (PoE2): classes, tree version, gems, uniques.
const gameVersions = await cached(`pob-${TAG}/GameVersions.lua`, `${POB}/src/GameVersions.lua`);
const treeVersions = [...(/treeVersionList\s*=\s*\{([^}]*)\}/.exec(gameVersions)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]!);
const treeVersion = treeVersions.at(-1)!;
const treeLua = await cached(`pob-${TAG}/tree-${treeVersion}.lua`, `${POB}/src/TreeData/${treeVersion}/tree.lua`);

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
for (const f of uniqueFiles) {
  const text = await cached(`pob-${TAG}/${f.replace(/\//g, "_")}`, `${POB}/src/${f}`);
  for (const m of text.matchAll(/\[\[\r?\n([^\r\n]+)\r?\n([^\r\n]+)/g)) {
    const name = m[1]!.trim();
    const base = m[2]!.trim();
    if (!uniqueBases[name] && !/^(Variant|League|Source|Implicits|Requires)/.test(base)) uniqueBases[name] = base;
  }
}

// ---- RePoE: mod texts (Maxroll stores mod ids), base metadata paths and implicits.
const stripMarkup = (s: string) => s.replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2").replace(/\[([^\]|]+)\]/g, "$1");
const mods = JSON.parse(readFileSync(join(RAW, "mods.min.json"), "utf8")) as Record<string, { domain: string; text?: string }>;
const modTexts: Record<string, string> = {};
for (const [id, m] of Object.entries(mods)) {
  if (!m.text || !["item", "flask", "crafted", "desecrated", "misc"].includes(m.domain)) continue;
  modTexts[id] = stripMarkup(m.text);
}
const baseItems = JSON.parse(readFileSync(join(RAW, "base_items.min.json"), "utf8")) as Record<string, { name: string; release_state: string; implicits: string[]; domain?: string }>;
const baseIds: Record<string, string> = {};
const implicits: Record<string, string[]> = {};
for (const [path, b] of Object.entries(baseItems)) {
  if (!b.name || b.release_state !== "released") continue;
  baseIds[path] = b.name;
  const texts = (b.implicits ?? []).map((id) => mods[id]?.text).filter((t): t is string => !!t).map(stripMarkup);
  if (texts.length && !implicits[b.name]) implicits[b.name] = texts;
}

mkdirSync(OUT, { recursive: true });
const out = {
  meta: { pob: TAG, treeVersion, tree: TREE_EXPORT, built: new Date().toISOString().slice(0, 10) },
  treeVersion,
  passiveIds,
  ascendancyNodes,
  attributeNodes,
  mainAttribute,
  jewelSlots: treeExport.jewelSlots ?? [],
  classes,
  gems,
  uniqueBases,
  modTexts,
  baseIds,
  implicits,
};
const text = JSON.stringify(out);
writeFileSync(join(OUT, "guide-data.json"), text);
console.log(
  `guide-data.json ${(text.length / 1024).toFixed(0)} KB: ${Object.keys(passiveIds).length} passives, ${classes.length} classes, ${gems.length} gems, ` +
    `${Object.keys(uniqueBases).length} uniques, ${Object.keys(modTexts).length} mod texts, ${Object.keys(baseIds).length} bases (tree ${treeVersion}, PoB ${TAG})`,
);
