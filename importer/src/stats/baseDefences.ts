import { gameData, type BaseDef, type GameData } from "./data.js";

/**
 * A base's own defences, before quality and mods: armour, evasion, energy shield, ward, each as
 * [min, max] (PoE1 bases roll in a range; PoE2 bases have one value, so min = max). Lets the app
 * say what kind of base a name is ("Silk Robe: 64 Energy Shield") to players who don't know it.
 */
export type BaseDefences = NonNullable<BaseDef["p"]>;

/** "Two-Toned Boots (Armour/Evasion)" -> "Two-Toned Boots" (no regex: linear on any input). */
function withoutSuffix(base: string): string {
  if (!base.endsWith(")")) return base;
  const open = base.lastIndexOf(" (");
  return open > 0 && !base.slice(open + 2, -1).includes(")") ? base.slice(0, open) : base;
}

/** A base's defences by its name, or undefined for bases without any (rings, weapons, unknown names). */
export function baseDefences(base: string | undefined, data: GameData = gameData()): BaseDefences | undefined {
  if (!base) return undefined;
  return data.bases[base]?.p ?? data.bases[withoutSuffix(base)]?.p;
}

/**
 * A worn item's base defences: by its base type, else its name (normal items are named by their
 * base; magic names wrap it in affixes, so the longest base name inside the name).
 */
export function itemBaseDefences(item: { name?: string; baseType?: string; rarity?: string }, data: GameData = gameData()): BaseDefences | undefined {
  const found = baseDefences(item.baseType, data) ?? baseDefences(item.name, data);
  if (found || item.rarity !== "MAGIC" || !item.name) return found;
  let best: string | undefined;
  for (const [name, b] of Object.entries(data.bases)) if (b.p && name.length > (best?.length ?? 0) && item.name.includes(name)) best = name;
  return best ? data.bases[best]!.p : undefined;
}

