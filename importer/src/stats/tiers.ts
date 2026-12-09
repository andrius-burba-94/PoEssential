import { spawnWeight } from "./affixes.js";
import { gameData, type GameData } from "./data.js";
import { statDefByKey, type ItemContext, type NormalizedMod } from "./normalize.js";

/**
 * "A tier or two below the guide is fine": how low an item's roll may be and still count as a
 * match. Tiers come from the game's mod data for the item's own base (tier 1 = best), so the
 * same rule works for every stat and both games.
 */

export interface TierRange {
  min: number;
  max: number;
}

/** The tiers of one stat that can roll on this base, best first, in raw stat values (one number per tier: the average for "Adds # to #"). */
export function tierLadder(statKey: string, ctx: ItemContext, data: GameData = gameData()): TierRange[] | undefined {
  const def = statDefByKey(statKey, data);
  const ids = def?.ids.filter(Boolean) ?? [];
  if (!ids.length) return undefined;
  const mods = (data.modsByStat.get(ids[0]!) ?? []).filter(
    (m) => !m.c && !m.e && m.st.length === ids.length && ids.every((id) => m.st.some(([s]) => s === id)) && spawnWeight(m, ctx.tags) > 0,
  );
  if (!mods.length) return undefined;
  // One ladder per mod group: the longest is the normal one.
  const groups = new Map<string, typeof mods>();
  for (const m of mods) {
    let g = groups.get(m.t);
    if (!g) groups.set(m.t, (g = []));
    g.push(m);
  }
  const ladder = [...groups.values()].sort((a, b) => b.length - a.length)[0]!.sort((a, b) => b.l - a.l);
  return ladder.map((m) => {
    const vals = ids.map((id) => m.st.find(([s]) => s === id)!);
    const avg = (pick: (v: [string, number, number]) => number) => vals.reduce((s, v) => s + pick(v), 0) / vals.length;
    return { min: avg((v) => Math.min(v[1], v[2])), max: avg((v) => Math.max(v[1], v[2])) };
  });
}

export interface TierAllowance {
  /** The lowest displayed value that still counts. */
  min: number;
  /** The guide's tier on this base (1 = best), when known. */
  guideTier?: number;
}

/**
 * The lowest value that still matches a guide value within `slack` tiers, for the item's line
 * of that stat. Works in raw values (the displayed number can be scaled: per second, %…) and
 * converts back with the line's own displayed/raw ratio. Undefined when it can't tell.
 */
export function tierAllowance(statKey: string, guideValue: number, line: NormalizedMod, ctx: ItemContext, slack: number, data: GameData = gameData()): TierAllowance | undefined {
  if (slack <= 0 || !(guideValue > 0)) return undefined;
  const parts = line.parts ?? [];
  if (!parts.length) return undefined;
  const raw = parts.reduce((s, p) => s + p.raw, 0) / parts.length;
  if (!(raw > 0) || !(line.value > 0)) return undefined;
  const k = line.value / raw;
  const ladder = tierLadder(statKey, ctx, data);
  if (!ladder?.length) return undefined;
  const guideRaw = guideValue / k;
  let guideTier = ladder.findIndex((t) => guideRaw >= t.min - 1e-9) + 1;
  if (guideTier === 0) guideTier = ladder.length; // below every tier: the lowest
  const allowed = Math.min(ladder.length, guideTier + slack);
  return { min: Math.min(guideValue, ladder[allowed - 1]!.min * k), guideTier };
}

/** Stats that add up several lines (total resistance, total life…): no single tier, so a share of the guide's value per tier allowed. */
export const PSEUDO_SHARE_PER_TIER = 0.12;
