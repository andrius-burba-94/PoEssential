import type { NormalizedMod } from "./normalize.js";

/**
 * Pseudo totals: sums across every line on the item (implicit, explicit, crafted, enchant),
 * so "cap your resistances" can be checked whichever mods supply them.
 * Each entry maps stat ids to how much one point counts.
 */
export const PSEUDO_STATS: Record<string, { label: string; parts: Record<string, number>; floor?: boolean }> = {
  "pseudo.total_life": {
    label: "+# total maximum Life",
    floor: true,
    parts: {
      base_maximum_life: 1,
      additional_strength: 0.5,
      additional_strength_and_dexterity: 0.5,
      additional_strength_and_intelligence: 0.5,
      additional_all_attributes: 0.5,
    },
  },
  "pseudo.total_mana": {
    label: "+# total maximum Mana",
    floor: true,
    parts: {
      base_maximum_mana: 1,
      additional_intelligence: 0.5,
      additional_strength_and_intelligence: 0.5,
      additional_dexterity_and_intelligence: 0.5,
      additional_all_attributes: 0.5,
    },
  },
  "pseudo.total_elemental_resistance": {
    label: "+#% total Elemental Resistance",
    parts: {
      "base_fire_damage_resistance_%": 1,
      "base_cold_damage_resistance_%": 1,
      "base_lightning_damage_resistance_%": 1,
      "base_resist_all_elements_%": 3,
      "fire_and_cold_damage_resistance_%": 2,
      "fire_and_lightning_damage_resistance_%": 2,
      "cold_and_lightning_damage_resistance_%": 2,
      "fire_and_chaos_damage_resistance_%": 1,
      "cold_and_chaos_damage_resistance_%": 1,
      "lightning_and_chaos_damage_resistance_%": 1,
    },
  },
  "pseudo.total_resistance": {
    label: "+#% total Resistance",
    parts: {
      "base_fire_damage_resistance_%": 1,
      "base_cold_damage_resistance_%": 1,
      "base_lightning_damage_resistance_%": 1,
      "base_chaos_damage_resistance_%": 1,
      "base_resist_all_elements_%": 3,
      "fire_and_cold_damage_resistance_%": 2,
      "fire_and_lightning_damage_resistance_%": 2,
      "cold_and_lightning_damage_resistance_%": 2,
      "fire_and_chaos_damage_resistance_%": 2,
      "cold_and_chaos_damage_resistance_%": 2,
      "lightning_and_chaos_damage_resistance_%": 2,
    },
  },
  "pseudo.total_fire_resistance": {
    label: "+#% total to Fire Resistance",
    parts: {
      "base_fire_damage_resistance_%": 1,
      "base_resist_all_elements_%": 1,
      "fire_and_cold_damage_resistance_%": 1,
      "fire_and_lightning_damage_resistance_%": 1,
      "fire_and_chaos_damage_resistance_%": 1,
    },
  },
  "pseudo.total_cold_resistance": {
    label: "+#% total to Cold Resistance",
    parts: {
      "base_cold_damage_resistance_%": 1,
      "base_resist_all_elements_%": 1,
      "fire_and_cold_damage_resistance_%": 1,
      "cold_and_lightning_damage_resistance_%": 1,
      "cold_and_chaos_damage_resistance_%": 1,
    },
  },
  "pseudo.total_lightning_resistance": {
    label: "+#% total to Lightning Resistance",
    parts: {
      "base_lightning_damage_resistance_%": 1,
      "base_resist_all_elements_%": 1,
      "fire_and_lightning_damage_resistance_%": 1,
      "cold_and_lightning_damage_resistance_%": 1,
      "lightning_and_chaos_damage_resistance_%": 1,
    },
  },
  "pseudo.total_chaos_resistance": {
    label: "+#% total to Chaos Resistance",
    parts: {
      "base_chaos_damage_resistance_%": 1,
      "fire_and_chaos_damage_resistance_%": 1,
      "cold_and_chaos_damage_resistance_%": 1,
      "lightning_and_chaos_damage_resistance_%": 1,
    },
  },
  "pseudo.total_strength": {
    label: "+# total to Strength",
    parts: { additional_strength: 1, additional_strength_and_dexterity: 1, additional_strength_and_intelligence: 1, additional_all_attributes: 1 },
  },
  "pseudo.total_dexterity": {
    label: "+# total to Dexterity",
    parts: { additional_dexterity: 1, additional_strength_and_dexterity: 1, additional_dexterity_and_intelligence: 1, additional_all_attributes: 1 },
  },
  "pseudo.total_intelligence": {
    label: "+# total to Intelligence",
    parts: { additional_intelligence: 1, additional_strength_and_intelligence: 1, additional_dexterity_and_intelligence: 1, additional_all_attributes: 1 },
  },
  "pseudo.total_attributes": {
    label: "+# total to all Attributes",
    parts: {
      additional_strength: 1,
      additional_dexterity: 1,
      additional_intelligence: 1,
      additional_strength_and_dexterity: 2,
      additional_strength_and_intelligence: 2,
      additional_dexterity_and_intelligence: 2,
      additional_all_attributes: 3,
    },
  },
};

/** Elemental resistance stat ids, for folding a guide item's resistances into one total. */
export const ELEMENTAL_RES_IDS = new Set(
  Object.keys(PSEUDO_STATS["pseudo.total_elemental_resistance"]!.parts).filter((id) => !/chaos/.test(id)),
);

export function isPseudoKey(key: string): boolean {
  return key.startsWith("pseudo.");
}

/** Sums a pseudo stat over the item's mods. Returns undefined when nothing contributes. */
export function pseudoValue(key: string, mods: NormalizedMod[]): number | undefined {
  const def = PSEUDO_STATS[key];
  if (!def) return undefined;
  let total = 0;
  let found = false;
  for (const m of mods) {
    for (const p of m.parts ?? []) {
      const w = def.parts[p.statId];
      if (w !== undefined) {
        total += p.raw * w;
        found = true;
      }
    }
  }
  if (!found) return undefined;
  return def.floor ? Math.floor(total) : total;
}

/** The value of a stat key on an item: a pseudo total, or the sum of lines with that stat. */
export function statValue(key: string, mods: NormalizedMod[]): number | undefined {
  if (isPseudoKey(key)) return pseudoValue(key, mods);
  const lines = mods.filter((m) => m.key === key);
  if (lines.length === 0) return undefined;
  return lines.reduce((sum, m) => sum + m.value, 0);
}
