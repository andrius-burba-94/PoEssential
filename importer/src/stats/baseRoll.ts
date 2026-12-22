import type { DefenceKind } from "../model.js";
import type { NormalizedItem, NormalizedMod } from "./normalize.js";

/**
 * How high an armour piece's base defence rolled, 0 (worst) to 1 (best) — what PoB calls the
 * "base percentile". PoB stores it in build items; for an item copied from the game it is worked
 * back from the shown value: shown = (base + flat) × (1 + (increased + quality) / 100).
 */
export interface BaseRoll {
  kind: DefenceKind;
  label: string;
  /** 0..1 */
  pct: number;
}

export const DEFENCE_LABEL: Record<DefenceKind, string> = { armour: "Armour", evasion: "Evasion", energyShield: "Energy Shield", ward: "Ward" };
export const DEFENCE_RANGE_KEY = { armour: "ar", evasion: "ev", energyShield: "es", ward: "wd" } as const;

export const DEFENCE_FLAT: Record<DefenceKind, string[]> = {
  armour: ["local_base_physical_damage_reduction_rating"],
  evasion: ["local_base_evasion_rating", "local_evasion_rating_and_energy_shield"],
  energyShield: ["local_energy_shield", "local_evasion_rating_and_energy_shield"],
  ward: ["local_ward"],
};
export const DEFENCE_INC: Record<DefenceKind, string[]> = {
  armour: ["local_physical_damage_reduction_rating_+%", "local_armour_and_energy_shield_+%", "local_armour_and_evasion_+%", "local_armour_and_evasion_and_energy_shield_+%"],
  evasion: ["local_evasion_rating_+%", "local_armour_and_evasion_+%", "local_evasion_and_energy_shield_+%", "local_armour_and_evasion_and_energy_shield_+%"],
  energyShield: ["local_energy_shield_+%", "local_armour_and_energy_shield_+%", "local_evasion_and_energy_shield_+%", "local_armour_and_evasion_and_energy_shield_+%"],
  ward: ["local_ward_+%"],
};

function sum(mods: NormalizedMod[], ids: string[]): number {
  let total = 0;
  for (const m of mods) for (const p of m.parts ?? []) if (ids.includes(p.statId)) total += p.raw;
  return total;
}

export function baseRolls(n: NormalizedItem): BaseRoll[] {
  const { item, ctx } = n;
  const ranges = ctx.base?.p;
  if (!ranges) return [];
  const out: BaseRoll[] = [];
  for (const kind of ["armour", "evasion", "energyShield", "ward"] as const) {
    const r = ranges[DEFENCE_RANGE_KEY[kind]];
    if (!r) continue;
    let pct = item.basePercentile?.[kind];
    const shown = item.defences?.[kind];
    if (pct === undefined && shown !== undefined && item.format === "game" && !item.unidentified) {
      const inc = sum(n.mods, DEFENCE_INC[kind]) + (item.quality ?? 0);
      // +0.5: the game rounds down, so the true value sits half a point above on average.
      const base = (shown + 0.5) / (1 + inc / 100) - sum(n.mods, DEFENCE_FLAT[kind]);
      pct = r[1] === r[0] ? 1 : (base - r[0]) / (r[1] - r[0]);
      // Way outside the base's range means the numbers don't add up (an unknown local mod,
      // a missed property): show nothing rather than a wrong roll.
      if (pct < -0.1 || pct > 1.1) continue;
    }
    if (pct === undefined || !Number.isFinite(pct)) continue;
    out.push({ kind, label: DEFENCE_LABEL[kind], pct: Math.min(1, Math.max(0, pct)) });
  }
  return out;
}
