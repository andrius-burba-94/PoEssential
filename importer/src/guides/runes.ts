import { gameData } from "../stats/data.js";
import { guideData } from "./data.js";

const CASTER = /^(Wand|Staff|Sceptre)$/;
const ARMOUR = /^(Body Armour|Helmet|Gloves|Boots|TowerShield|Targe|CrestShield|Buckler|Focus)$/;
const NO_SOCKETS = /^(Amulet|Ring|Belt|Quiver|Jewel|FishingRod|HiddenItem|.*Flask)$/;
/** Path of Building's names for the classes it calls something else. */
const POB_TYPE: Record<string, string> = { Warstaff: "quarterstaff", TrapTool: "trap" };

/** The two kinds of item a rune's effects are listed under: "armour" and "body armour" (PoB's GetSocketedAugmentTypes). */
function runeTypes(base: string): string[] {
  const cls = gameData().bases[base]?.c;
  if (!cls || NO_SOCKETS.test(cls)) return [];
  const own = POB_TYPE[cls] ?? cls.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return [CASTER.test(cls) ? "caster" : ARMOUR.test(cls) ? "armour" : "weapon", own];
}

/**
 * What an item's runes, soul cores and idols give it, for guides that only name them. The same
 * stat from two of them is one line, as the game shows it: 18% + 18% = "36% increased Physical Damage".
 */
export function runeEffects(runes: string[], base: string): string[] {
  const all = guideData().runeMods ?? {};
  const types = runeTypes(base);
  const out = new Map<string, string>();
  for (const rune of runes) {
    const effects = Object.hasOwn(all, rune) ? all[rune]! : {};
    for (const line of types.flatMap((t) => (Object.hasOwn(effects, t) ? effects[t]! : []))) {
      const key = line.replace(/\d+(?:\.\d+)?/g, "#");
      const add = [...line.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      const have = out.get(key);
      let i = 0;
      out.set(key, have ? have.replace(/\d+(?:\.\d+)?/g, (n) => String(Math.round((Number(n) + add[i++]!) * 100) / 100)) : line);
    }
  }
  return [...out.values()];
}
