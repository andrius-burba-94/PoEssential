import type { Loadout, ParsedItem, PobBuild } from "../model.js";
import { equippedItems } from "../slots.js";
import { gameData, type GameData } from "../stats/data.js";
import { isAnyRoll, lowestRoll, normalizeItem, type NormalizedMod } from "../stats/normalize.js";
import { ELEMENTAL_RES_IDS, PSEUDO_STATS, pseudoValue } from "../stats/pseudo.js";
import { baseRolls, type BaseRoll } from "../stats/baseRoll.js";
import { statName } from "../stats/names.js";

/**
 * What the overlay checks an item against, per slot. Built from a guide's item, or set by the
 * user in the Item Targets editor; both use the same shape (notes section 3.5b).
 */
export interface StatRequirement {
  /** Stat key ("stat_3299347043") or pseudo key ("pseudo.total_elemental_resistance"). */
  key: string;
  /** Trade template ("+#% to Chaos Resistance"). */
  label: string;
  /** Player-facing name ("Chaos Resistance") and unit, see stats/names.ts. */
  name?: string;
  unit?: "" | "%";
  min?: number;
  max?: number;
  priority: "must" | "nice";
  /** The guide item's value, for display. */
  guideValue?: number;
  /** For unique rolls: the possible range, to show roll quality. */
  range?: { min: number; max: number };
}

export interface SlotTarget {
  slot: string;
  source: "guide" | "custom";
  /** Accepted base types; empty or undefined means any. */
  baseTypes?: string[];
  minItemLevel?: number;
  /** A unique wanted by name instead of rare stats. */
  unique?: string;
  stats: StatRequirement[];
  /** Matching needs every "must" and at least this many "nice". */
  niceAtLeast: number;
  /** What the guide had in the slot, for the panel header. */
  guideItem?: { name: string; baseType?: string; rarity: string; baseRolls?: BaseRoll[] };
}

/** Adds the player-facing name and unit to a requirement. */
export function named<T extends { label: string }>(req: T): T & { name: string; unit: "" | "%" } {
  const n = statName(req.label);
  return { ...req, name: n.name, unit: n.unit };
}

export interface TargetSet {
  id: string;
  name: string;
  source: "guide" | "custom";
  guideRef?: { hash?: string; loadoutKey: string };
  slots: Record<string, SlotTarget>;
  /** Per-slot user edits over a guide; kept when the guide is re-imported. */
  overrides?: Record<string, SlotTarget>;
}

export interface TargetOptions {
  /** Fold a guide item's elemental resistance lines into one "total" requirement (default true). */
  combineResistances?: boolean;
  /** Fraction of the guide's value an item needs to count as a match (default 1). */
  tolerance?: number;
}

const roundDown = (n: number) => (Math.abs(n) >= 10 ? Math.floor(n) : Math.floor(n * 10) / 10);

/** Turns a guide item into requirements: its base, and each explicit stat at the guide's value. */
export function targetFromGuideItem(
  slot: string,
  item: ParsedItem,
  options: TargetOptions = {},
  data: GameData = gameData(),
): SlotTarget {
  const n = normalizeItem(item, data);
  const rolls = baseRolls(n);
  const guideItem = { name: item.name, baseType: n.ctx.baseType, rarity: item.rarity, ...(rolls.length ? { baseRolls: rolls } : {}) };

  if (item.rarity === "UNIQUE" || item.rarity === "RELIC") {
    const stats: StatRequirement[] = n.mods
      .filter((m) => m.source.section === "explicit" && m.ranges?.length && !m.key.startsWith("text:"))
      .map((m) =>
        named({
          key: m.key,
          label: m.label,
          priority: "nice" as const,
          guideValue: m.value,
          range: averageRange(m),
        }),
      );
    return { slot, source: "guide", unique: item.name, stats, niceAtLeast: 0, guideItem };
  }

  const combine = options.combineResistances ?? true;
  const tol = options.tolerance ?? 1;
  // Mods the guide gives no number for (Mobalytics' jewels, a base's implicits) count from their lowest roll.
  const mods = n.mods.map((m) => (isAnyRoll(m.source) ? lowestRoll(m.source, n.ctx, data) : m));
  const explicit = mods.filter((m) => m.source.section === "explicit");
  const stats: StatRequirement[] = [];
  const resLines = combine ? explicit.filter((m) => m.parts?.some((p) => ELEMENTAL_RES_IDS.has(p.statId))) : [];
  for (const m of explicit) {
    if (resLines.includes(m)) continue;
    if (stats.some((s) => s.key === m.key)) continue;
    stats.push(
      named({
        key: m.key,
        label: m.label,
        min: roundDown(m.value * tol),
        // Bench crafts are something the player adds, not something the item needs to roll.
        // The same for stats the guide's author doesn't rank (unless another line of the stat is).
        priority: m.source.crafted || explicit.every((x) => x.key !== m.key || x.source.nice) ? "nice" : "must",
        guideValue: m.value,
      }),
    );
  }
  if (resLines.length > 0) {
    // The item's total counts every line (implicits too), so the guide's total does as well. Not its
    // runes: the player sockets those later, so a drop with empty sockets isn't short of them.
    const total = pseudoValue("pseudo.total_elemental_resistance", mods.filter((m) => m.source.section !== "rune")) ?? 0;
    stats.push(
      named({
        key: "pseudo.total_elemental_resistance",
        label: PSEUDO_STATS["pseudo.total_elemental_resistance"]!.label,
        min: roundDown(total * tol),
        priority: resLines.every((m) => m.source.nice) ? "nice" : "must",
        guideValue: total,
      }),
    );
  }
  const baseTypes = n.ctx.baseType ? [n.ctx.baseType] : undefined;
  return { slot, source: "guide", baseTypes, stats, niceAtLeast: 0, guideItem };
}

function averageRange(m: NormalizedMod): { min: number; max: number } | undefined {
  const r = m.ranges;
  if (!r?.length) return undefined;
  return { min: r.reduce((s, x) => s + x.min, 0) / r.length, max: r.reduce((s, x) => s + x.max, 0) / r.length };
}

/** Targets for every slot the loadout fills, built from the guide's items. */
export function targetSetFromLoadout(build: PobBuild, loadout: Loadout, options: TargetOptions = {}): TargetSet {
  const slots: Record<string, SlotTarget> = {};
  // Every weapon set: guides often put a second weapon (a swap dagger, a shield) in set 2.
  for (const { slot, item } of equippedItems(build, loadout, { includeSwap: true })) {
    if (!item.parsed) continue;
    slots[slot] = targetFromGuideItem(slot, item.parsed, options);
  }
  return {
    id: `guide:${loadout.key}`,
    name: loadout.label,
    source: "guide",
    guideRef: { loadoutKey: loadout.key },
    slots,
  };
}

/** The targets in effect: the guide's, with the user's per-slot overrides on top. */
export function effectiveTargets(set: TargetSet): Record<string, SlotTarget> {
  return { ...set.slots, ...(set.overrides ?? {}) };
}

/** Re-imports a guide but keeps the user's overrides. */
export function refreshGuideTargets(old: TargetSet, fresh: TargetSet): TargetSet {
  return { ...fresh, overrides: old.overrides };
}
