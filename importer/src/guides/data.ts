import { readFileSync } from "node:fs";
import { join } from "node:path";
import { currentGame } from "../game.js";
import { gameDataDirOverride } from "../stats/data.js";

/** data/generated-poe2/guide-data.json, built by scripts/build-guide-data.ts. */
export interface GuideData {
  treeVersion: string;
  passiveIds: Record<string, number>;
  ascendancyNodes: Record<string, string>;
  /** "+5 to any Attribute" passives, and each class's main attribute (for guides that don't choose). */
  attributeNodes: number[];
  mainAttribute: Record<string, "str" | "dex" | "int">;
  /**
   * Passives that offer several options, one of which is picked (Deadeye's Projectile Proximity
   * Specialisation: Far Shot or Point Blank): node -> the options' effect ids, in the game's order.
   */
  passiveOptions?: Record<string, number[]>;
  jewelSlots: number[];
  classes: { classId: number; name: string; integerId: number; ascendancies: { ascendClassId: number; internalId: string; name: string }[] }[];
  gems: { key: string; gameId: string; name: string; skillId: string; support?: 1 }[];
  uniqueBases: Record<string, string>;
  /** A unique's own stats, [implicits, explicits], PoB's text with ranges, its newest variant. */
  uniqueMods?: Record<string, [string[], string[]]>;
  /** Uniques the game renamed: old name -> the name they have now ("Infernoclasp" -> "Molten Tenet"). */
  renamedUniques?: Record<string, string>;
  /** The game's unique ids ("FourUniqueRing1") -> names ("Blackheart"): Maxroll often stores only the id. */
  uniqueIds?: Record<string, string>;
  modTexts: Record<string, string>;
  baseIds: Record<string, string>;
  /** What each rune, soul core and idol gives, by the kind of item it's in ("weapon", "body armour"…). */
  runeMods?: Record<string, Record<string, string[]>>;
  implicits: Record<string, string[]>;
  /** Notables (and a jewel socket) an amulet can be anointed with: the tree's numeric id -> name. */
  anoints?: Record<string, string>;
}

/** The options of a passive that offers several, as effect ids in the game's order; none for other passives. */
export function optionsOf(node: number): number[] {
  const all = guideData().passiveOptions ?? {};
  return Object.hasOwn(all, String(node)) ? all[String(node)]! : [];
}

/**
 * The options picked in a list of passives that names each one next to its passive (Mobalytics:
 * "42416, 41875" is Projectile Proximity Specialisation with Point Blank): node -> effect id.
 * An option isn't a passive itself: Path of Building has no node with its id.
 */
export function listedOptions(ids: Iterable<number>): Map<number, number> {
  const list = new Set(ids);
  const out = new Map<number, number>();
  for (const n of list) {
    const picked = optionsOf(n).find((o) => list.has(o));
    if (picked !== undefined) out.set(n, picked);
  }
  return out;
}

/** The name a unique has in the game now: builds from before a rename still have the old one (PoE2). */
export function currentUniqueName(name: string): string {
  if (currentGame() !== "poe2") return name;
  const now = guideData().renamedUniques ?? {};
  return Object.hasOwn(now, name) ? now[name]! : name;
}

/** "Ruzhan's Trap" -> "ruzhans-trap", "Brutality I" -> "brutality-i": how Mobalytics names gems. */
export function gemSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Mobalytics' gem slugs since PoE2 1.0: lower case words joined by "-" ("brutality-ii", "shroud"). */
export const isGemSlug = (ref: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(ref);

/** A readable name for a gem slug no data knows yet: "freezing-trap" -> "Freezing Trap", "rearm-ii" -> "Rearm II". */
export function nameFromSlug(ref: string): string {
  if (!isGemSlug(ref)) return ref;
  const small = new Set(["of", "the", "and", "on", "in", "to", "with"]);
  return ref
    .split("-")
    .map((w, i) => (/^(i|ii|iii|iv|v)$/.test(w) ? w.toUpperCase() : i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

let cached: (GuideData & { gemIndex: Map<string, GuideData["gems"][number]> }) | undefined;

/** PoE2 guide data (loaded once, about 1.5 MB). */
export function guideData(): GuideData & { gemIndex: Map<string, GuideData["gems"][number]> } {
  if (cached) return cached;
  const dir = gameDataDirOverride();
  const text = readFileSync(dir ? join(dir, "guide-data.json") : new URL("../../data/generated-poe2/guide-data.json", import.meta.url), "utf8");
  const d = JSON.parse(text) as GuideData;
  // Gems by every name a source uses: game id, PoB's key, skill id, display name (case-insensitive)
  // and the display name as a slug ("Brutality I" -> "brutality-i", Mobalytics since PoE2 1.0).
  const gemIndex = new Map<string, GuideData["gems"][number]>();
  for (const g of d.gems) {
    for (const k of [g.gameId, g.key, g.skillId, g.name, gemSlug(g.name)]) {
      const key = k.toLowerCase();
      if (!gemIndex.has(key)) gemIndex.set(key, g);
    }
  }
  // A gem's first tier by its name without the "I", as guides and older Path of Building name
  // it ("living-lightning", "Living Lightning": PoB-PoE2 0.26 calls it "Living Lightning I").
  for (const g of d.gems) {
    if (!g.name.endsWith(" I")) continue;
    for (const k of [g.name.slice(0, -2), gemSlug(g.name.slice(0, -2))]) {
      const key = k.toLowerCase();
      if (!gemIndex.has(key)) gemIndex.set(key, g);
    }
  }
  cached = { ...d, gemIndex };
  return cached;
}

/** Finds a gem by game id ("Metadata/Items/Gem/SkillGemIceShot"), skill id or slug ("iceshotplayer") or name. */
export function findGem(ref: string): GuideData["gems"][number] | undefined {
  const idx = guideData().gemIndex;
  const r = ref.trim().toLowerCase();
  // Older Mobalytics slugs leave out the skill id's ending: "iceshot" for "IceShotPlayer".
  const older = idx.get(`${r}player`);
  return (
    idx.get(r) ??
    idx.get(r.replace("/gem/", "/gems/")) ??
    idx.get(r.replace("/gems/", "/gem/")) ??
    idx.get(gemSlug(r)) ??
    (older?.skillId.toLowerCase() === `${r}player` ? older : undefined)
  );
}

/**
 * A PoE2 unique's own stats from Path of Building's unique list ("+(80-100) to maximum Life"),
 * for guides that name a unique without its mods. Undefined in PoE1 (the data is PoE2's) and for
 * uniques the list doesn't know.
 */
export function uniqueStatLines(name: string): { implicit: string[]; explicit: string[] } | undefined {
  if (currentGame() !== "poe2") return undefined;
  let all;
  try {
    all = guideData().uniqueMods ?? {};
  } catch {
    return undefined; // no guide data shipped
  }
  // Own keys only: the name comes from a shared build, and "constructor" is on every object.
  const mods = Object.hasOwn(all, name) ? all[name] : undefined;
  return mods ? { implicit: mods[0], explicit: mods[1] } : undefined;
}

/** Class and ascendancy ids as Path of Building reads them, from an ascendancy or class name or internal id. */
export function findClass(...names: (string | undefined)[]): { className: string; integerId: number; ascendancy?: { name: string; internalId: string } } | undefined {
  const d = guideData();
  for (const raw of names) {
    const n = raw?.trim().toLowerCase();
    if (!n) continue;
    for (const c of d.classes) {
      const asc = c.ascendancies.find((a) => a.name.toLowerCase() === n || a.internalId.toLowerCase() === n);
      if (asc) return { className: c.name, integerId: c.integerId, ascendancy: { name: asc.name, internalId: asc.internalId } };
      if (c.name.toLowerCase() === n) return { className: c.name, integerId: c.integerId };
    }
  }
  return undefined;
}
