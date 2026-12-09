import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gameDataDirOverride } from "../stats/data.js";

/** data/generated-poe2/guide-data.json, built by scripts/build-guide-data.ts. */
export interface GuideData {
  treeVersion: string;
  passiveIds: Record<string, number>;
  ascendancyNodes: Record<string, string>;
  /** "+5 to any Attribute" passives, and each class's main attribute (for guides that don't choose). */
  attributeNodes: number[];
  mainAttribute: Record<string, "str" | "dex" | "int">;
  jewelSlots: number[];
  classes: { classId: number; name: string; integerId: number; ascendancies: { ascendClassId: number; internalId: string; name: string }[] }[];
  gems: { key: string; gameId: string; name: string; skillId: string; support?: 1 }[];
  uniqueBases: Record<string, string>;
  modTexts: Record<string, string>;
  baseIds: Record<string, string>;
  implicits: Record<string, string[]>;
}

let cached: (GuideData & { gemIndex: Map<string, GuideData["gems"][number]> }) | undefined;

/** PoE2 guide data (loaded once, about 1.5 MB). */
export function guideData(): GuideData & { gemIndex: Map<string, GuideData["gems"][number]> } {
  if (cached) return cached;
  const dir = gameDataDirOverride();
  const text = readFileSync(dir ? join(dir, "guide-data.json") : new URL("../../data/generated-poe2/guide-data.json", import.meta.url), "utf8");
  const d = JSON.parse(text) as GuideData;
  // Gems by every name a source uses: game id, PoB's key, skill id, display name (case-insensitive).
  const gemIndex = new Map<string, GuideData["gems"][number]>();
  for (const g of d.gems) {
    for (const k of [g.gameId, g.key, g.skillId, g.name]) {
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
  return (
    idx.get(r) ??
    idx.get(r.replace("/gem/", "/gems/")) ??
    idx.get(r.replace("/gems/", "/gem/")) ??
    // Mobalytics slugs: "iceshotplayer", "supportunleashplayer"
    [...idx.values()].find((g) => g.skillId.toLowerCase() === r || g.skillId.toLowerCase() === `${r}player`)
  );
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
