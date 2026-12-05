/**
 * Player-facing names for stat templates. The value goes in its own column, so a leading
 * number placeholder is dropped: "+#% to Chaos Resistance" -> "Chaos Resistance" (unit "%").
 * Placeholders in the middle of a sentence stay as "#", as on the trade site:
 * "Regenerate # Life per second".
 */
export interface StatName {
  name: string;
  /** "%" when the number is a percentage. */
  unit: "" | "%";
}

export function statName(template: string): StatName {
  const t = template.replace(/ \((Local|Global)\)$/, "").trim();
  const added = /^Adds # to # (.+)$/i.exec(t);
  if (added) return { name: cap(`Added ${added[1]}`), unit: "" };
  const lead = /^([+-]?)#(%?)\s+(?:to\s+)?(.+)$/i.exec(t);
  if (lead) return { name: cap(lead[3]!.replace(/^total to /i, "total ")), unit: lead[2] === "%" ? "%" : "" };
  return { name: cap(t), unit: /#%/.test(t) ? "%" : "" };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** PoB's internal output / spec names that players see as words. */
export const FRIENDLY: Record<string, string> = {
  CombinedDPS: "DPS",
  FullDPS: "Full DPS",
  TotalDPS: "Hit DPS",
  TotalDot: "Damage over time",
  TotalEHP: "Effective HP",
  LifeUnreserved: "Unreserved Life",
  ManaUnreserved: "Unreserved Mana",
  EnergyShield: "Energy Shield",
  EffectiveSpellSuppressionChance: "Spell Suppression",
  EffectiveBlockChance: "Block",
  EffectiveSpellBlockChance: "Spell Block",
  EffectiveMovementSpeedMod: "Movement Speed",
  ArmourBasePercentile: "Armour base roll",
  EvasionBasePercentile: "Evasion base roll",
  EnergyShieldBasePercentile: "Energy Shield base roll",
  WardBasePercentile: "Ward base roll",
};
