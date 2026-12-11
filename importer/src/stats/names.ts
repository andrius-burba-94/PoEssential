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
  // "+#% to X" -> X. The prefix and an optional "to" are cut off separately (one regex for all of it
  // backtracks badly on long runs of spaces).
  const lead = /^([+-]?)#(%?)\s+/.exec(t);
  if (lead) {
    let rest = t.slice(lead[0].length);
    const to = /^to\s+/i.exec(rest);
    if (to && rest.length > to[0].length) rest = rest.slice(to[0].length);
    // (The old pattern left multi-line templates as they were; so does this.)
    if (rest && !rest.includes("\n")) return { name: cap(rest.replace(/^total to /i, "total ")), unit: lead[2] === "%" ? "%" : "" };
  }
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
