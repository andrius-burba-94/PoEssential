import { BuildImportError } from "../errors.js";
import { guideData } from "./data.js";
import { splitWeaponSets, WEAPON_SETS, type GuideBuild, type GuideItem, type GuideSkill, type GuideVariant } from "./model.js";

/**
 * PoE2's in-game Build Planner files (Documents\My Games\Path of Exile 2\BuildPlanner\*.build):
 * JSON documented at https://www.pathofexile.com/developer/docs/game. Guide sites (Mobalytics,
 * Maxroll…) export them. One file is one variant of a guide ("Early", "Uber Endgame"…); files
 * that share the guide's link (or author and name) are grouped into one guide.
 */

export const MAX_BUILD_FILE_CHARS = 2 * 1024 * 1024;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.slice(0, max) : undefined);
const range = (v: unknown): GuideItem["levelRange"] => {
  if (!Array.isArray(v)) return undefined;
  const [min, max] = v.map((n) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n) : undefined));
  return min !== undefined || max !== undefined ? { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) } : undefined;
};

export interface BuildFile {
  /** The file's own name for the build (also shown in game). */
  name: string;
  author?: string;
  link?: string;
  ascendancy?: string;
  variant: GuideVariant;
  /** Passive ids the game data doesn't know (a newer game version). */
  unknownPassives: number;
}

/** The .build inventory ids, in order, mapped to Path of Building's slots. Flasks and charms are numbered in file order. */
function slotFor(id: string, counters: { flask: number; charm: number }): string | undefined {
  const s = id.replace(/\s+/g, "");
  if (/^Weapon1?$/i.test(s)) return "Weapon 1";
  if (/^Weapon2$/i.test(s)) return "Weapon 1 Swap";
  if (/^Offhand1?$/i.test(s)) return "Weapon 2";
  if (/^Offhand2$/i.test(s)) return "Weapon 2 Swap";
  // PoE2 1.0's third weapon set (the game's Weapon3/Offhand3 inventories).
  if (/^Weapon3$/i.test(s)) return "Weapon 1 Set 3";
  if (/^Offhand3$/i.test(s)) return "Weapon 2 Set 3";
  if (/^Helm\d?$/i.test(s)) return "Helmet";
  if (/^BodyArmour\d?$/i.test(s)) return "Body Armour";
  if (/^Gloves\d?$/i.test(s)) return "Gloves";
  if (/^Boots\d?$/i.test(s)) return "Boots";
  if (/^Amulet\d?$/i.test(s)) return "Amulet";
  if (/^Belt\d?$/i.test(s)) return "Belt";
  if (/^Ring1?$/i.test(s)) return "Ring 1";
  if (/^Ring2$/i.test(s)) return "Ring 2";
  // A third ring slot, from a passive such as the Ritualist's Unfurled Finger.
  if (/^Ring3$/i.test(s)) return "Ring 3";
  // Guide sites write every flask as "Flask1" and every charm as "Charm1": count them instead.
  if (/^Flask\d?$/i.test(s)) return counters.flask < 2 ? `Flask ${++counters.flask}` : undefined;
  if (/^Charm\d?$/i.test(s)) return counters.charm < 3 ? `Charm ${++counters.charm}` : undefined;
  return undefined;
}

/**
 * In-game markup off ("<b>{…}", "<rgb(162, 207, 251)>{…}"), nested ones too. Real notes nest two or
 * three deep: after a few passes, whatever markup characters are left go too (a crafted note nested
 * thousands deep made this quadratic, security audit 2026-12-19).
 */
function stripMarkup(line: string): string {
  let out = line;
  for (let pass = 0; pass < 8; pass++) {
    const next = out.replace(/<[^<>{}]*>\{|\}/g, "");
    if (next === out) return out;
    out = next;
  }
  return out.replace(/[<>{}]/g, "");
}

/**
 * A slot's note: the base on the first line, then the guide's mods, most important first. Guide
 * sites write either plain lines or a "Stat Priority" list in the game's markup:
 *
 *   Ascetic Garb (Dex/Int Base)
 *   <b>{<m>{Stat Priority}}
 *   -------------------
 *   <s>{1. # to maximum Life
 *   2. #% to Fire Resistance (local)}
 *
 * Bold lines after the base are headings and dashes are rules: both are left out.
 */
export function itemNote(text: string): { base: string; explicits: string[] } | undefined {
  // Suffixes go without a leading \s* in the pattern: that is quadratic on a long run of spaces.
  const without = (l: string, suffix: RegExp) => l.replace(suffix, "").trimEnd();
  const [base, ...mods] = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l, i) => i === 0 || !/^<b>\{.*\}$/.test(l))
    .map((l) => stripMarkup(l).trim())
    .filter((l) => l && !/^-{3,}$/.test(l));
  if (!base) return undefined;
  const explicits = mods.map((l) => l.replace(/^\d+[.)]\s*/, "")).map((l) => without(l, /\(local\)$/i)).filter(Boolean).slice(0, 12);
  return { base: without(base, /\([^()]*\bbase\)$/i), explicits };
}

export function parseBuildFile(text: string, fileName = "build"): BuildFile {
  if (text.length > MAX_BUILD_FILE_CHARS) throw new BuildImportError("NOT_A_BUILD", `${fileName} is far too large to be a Build Planner file.`);
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (cause) {
    throw new BuildImportError("NOT_A_BUILD", `${fileName} isn't a Build Planner file (it isn't JSON).`, { cause });
  }
  if (!isObj(raw) || (!Array.isArray(raw.inventory_slots) && !Array.isArray(raw.passives) && !Array.isArray(raw.skills))) {
    throw new BuildImportError("NOT_A_BUILD", `${fileName} isn't a Build Planner file (no gear, passives or skills).`);
  }
  const d = guideData();

  const counters = { flask: 0, charm: 0 };
  const items: GuideItem[] = [];
  for (const s of (Array.isArray(raw.inventory_slots) ? raw.inventory_slots : []).slice(0, 60)) {
    if (!isObj(s)) continue;
    const slot = slotFor(str(s.inventory_id, 40) ?? "", counters);
    if (!slot) continue;
    const levelRange = range(s.level_interval);
    const unique = str(s.unique_name, 200)?.trim();
    if (unique) {
      items.push({ slot, rarity: "UNIQUE", name: unique, explicits: [], ...(levelRange ? { levelRange } : {}) });
      continue;
    }
    const note = itemNote(str(s.additional_text, 4000) ?? "");
    if (!note) continue;
    items.push({ slot, rarity: note.explicits.length ? "RARE" : "NORMAL", base: note.base, explicits: note.explicits, ...(levelRange ? { levelRange } : {}) });
  }

  // Each passive once; weapon_set 1, 2 or 3 marks a weapon-set passive. A passive listed for
  // several sets (or once without a set) is a normal one: PoB keeps it whichever weapon set is used.
  const sets = new Map<number, Set<number>>();
  let unknownPassives = 0;
  for (const p of (Array.isArray(raw.passives) ? raw.passives : []).slice(0, 1000)) {
    const id = isObj(p) ? str(p.id, 100) : str(p, 100);
    // Own keys only: "constructor" or "__proto__" from a file must not reach built-in properties.
    const node = id !== undefined && Object.hasOwn(d.passiveIds, id) ? d.passiveIds[id] : undefined;
    if (node === undefined) {
      unknownPassives++;
      continue;
    }
    const set = isObj(p) && (WEAPON_SETS as readonly unknown[]).includes(p.weapon_set) ? (p.weapon_set as number) : 0;
    let s = sets.get(node);
    if (!s) sets.set(node, (s = new Set()));
    s.add(set);
  }
  const skills: GuideSkill[] = [];
  for (const sk of (Array.isArray(raw.skills) ? raw.skills : []).slice(0, 40)) {
    if (!isObj(sk)) continue;
    const id = str(sk.id, 200);
    if (!id) continue;
    const supports = (Array.isArray(sk.support_skills) ? sk.support_skills : [])
      .slice(0, 10)
      .map((x) => (isObj(x) ? str(x.id, 200) : undefined))
      .filter((x): x is string => !!x);
    skills.push({ gems: [{ ref: id }, ...supports.map((ref) => ({ ref }))] });
  }

  const name = str(raw.name, 200)?.trim() || fileName.replace(/\.build$/i, "");
  return {
    name,
    ...(str(raw.author, 100) ? { author: str(raw.author, 100)! } : {}),
    ...(str(raw.link, 500)?.startsWith("https://") ? { link: str(raw.link, 500)! } : {}),
    ...(str(raw.ascendancy, 60) ? { ascendancy: str(raw.ascendancy, 60)! } : {}),
    variant: {
      title: name,
      ...splitWeaponSets(sets),
      items,
      skills,
    },
    unknownPassives,
  };
}

/** What files have in common in their names: "Early - [1.0] Fubgun Ice Shot Deadeye" -> guide "[1.0] Fubgun Ice Shot Deadeye", variant "Early". */
function splitName(name: string): { variant: string; guide: string } {
  const i = name.indexOf(" - ");
  return i > 0 ? { variant: name.slice(0, i).trim(), guide: name.slice(i + 3).trim() } : { variant: name, guide: name };
}

/** Key that groups files of one guide: its link, else author + guide name. */
export function guideKey(f: Pick<BuildFile, "name" | "author" | "link">): string {
  return f.link ? `link:${f.link.toLowerCase()}` : `name:${(f.author ?? "").toLowerCase()}|${splitName(f.name).guide.toLowerCase().slice(0, 25)}`;
}

/** One guide from one or more files of the same guide (each file a variant). */
export function guideFromBuildFiles(files: BuildFile[]): GuideBuild {
  if (!files.length) throw new BuildImportError("NOT_A_BUILD", "No Build Planner files to import.");
  const names = files.map((f) => splitName(f.name));
  // Guide sites cut file names to ~40 characters; the longest guide part is the most complete.
  const guideName = names.map((n) => n.guide).sort((a, b) => b.length - a.length)[0]!;
  const first = files[0]!;
  return {
    name: guideName,
    ...(first.author ? { author: first.author } : {}),
    ...(first.link ? { link: first.link } : {}),
    source: "Build Planner file",
    ...(files.find((f) => f.ascendancy)?.ascendancy ? { ascendancy: files.find((f) => f.ascendancy)!.ascendancy! } : {}),
    variants: files.map((f, i) => ({ ...f.variant, title: files.length > 1 ? names[i]!.variant : f.variant.title })),
  };
}
