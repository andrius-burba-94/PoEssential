import { currentUniqueName } from "../guides/data.js";
import { currentGame } from "../game.js";
import { parseItemText } from "../item.js";
import type { Loadout, ParsedItem, PobBuild } from "../model.js";
import { craftableAs, identifyAffix, statAffix, summarizeAffixes, textAffix, type AffixInfo, type AffixSummary } from "../stats/affixes.js";
import { gameData, type GameData } from "../stats/data.js";
import { mainWeaponSlot, weaponSetOf } from "../slots.js";
import { SHIELDS, isOneHand, isTwoHand, normalizeItem, statDefByKey, type NormalizedItem, type NormalizedMod } from "../stats/normalize.js";
import { PSEUDO_STATS, isPseudoKey, statValue } from "../stats/pseudo.js";
import { baseRolls, type BaseRoll } from "../stats/baseRoll.js";
import { PSEUDO_SHARE_PER_TIER, tierAllowance } from "../stats/tiers.js";
import { isWeapon, weaponHands } from "./hands.js";
import { effectiveTargets, named, targetSetFromLoadout, type SlotTarget, type StatRequirement, type TargetOptions } from "./targets.js";

export type RowStatus = "match" | "partial" | "missing";

export interface CheckRow {
  requirement: StatRequirement;
  status: RowStatus;
  value?: number;
  tier?: number;
  tierCount?: number;
  /** The rolled line's, or for a stat it lacks what the stat is on this kind of item. */
  affix?: "prefix" | "suffix";
  /** For a missing stat: the bench can add it, as this affix type. */
  craftable?: "prefix" | "suffix";
  /** For unique rolls: 0 = worst, 1 = best. */
  rollQuality?: number;
  /** Below the guide's value but within the allowed tiers, so it counts as a match. */
  near?: { min: number; guideTier?: number; tiers: number };
}

export interface CheckOptions {
  /** How many tiers below the guide's roll still count as a match (0 = the guide's value or better). */
  tierSlack?: number;
}

export type VerdictLevel = "strong" | "usable" | "weak" | "unique" | "other-item";

export interface CheckResult {
  slot: string;
  target: SlotTarget;
  item: { name: string; baseType?: string; rarity: string; itemClass?: string; itemLevel?: number; corrupted?: boolean };
  /** How high the item's base defences rolled (armour pieces). */
  baseRolls?: BaseRoll[];
  base: "match" | "different" | "any";
  itemLevelOk: boolean;
  uniqueMatch?: boolean;
  rows: CheckRow[];
  /** Explicit lines the target doesn't ask for. */
  extras: { text: string; affix?: "prefix" | "suffix"; tier?: number; crafted?: boolean }[];
  affixes?: AffixSummary;
  matched: number;
  total: number;
  /** 0..1, used to rank slots. */
  score: number;
  verdict: { level: VerdictLevel; label: string; detail: string };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function checkItem(itemOrText: ParsedItem | string, target: SlotTarget, data: GameData = gameData(), options: CheckOptions = {}): CheckResult {
  const item = typeof itemOrText === "string" ? parseItemText(itemOrText) : itemOrText;
  const n = normalizeItem(item, data);
  const isUnique = item.rarity === "UNIQUE" || item.rarity === "RELIC";
  const infos = new Map<NormalizedMod, AffixInfo>();
  if (!isUnique) for (const m of n.mods) infos.set(m, identifyAffix(m, n.mods, n.ctx, data));
  const affixes =
    item.rarity === "RARE" || item.rarity === "MAGIC"
      ? summarizeAffixes([...infos].map(([mod, info]) => ({ mod, info })), item.rarity, n.ctx.category)
      : undefined;

  const base: CheckResult["base"] = !target.baseTypes?.length
    ? "any"
    : n.ctx.baseType && target.baseTypes.includes(n.ctx.baseType)
      ? "match"
      : "different";
  const itemLevelOk = target.minItemLevel === undefined || (item.itemLevel ?? 0) >= target.minItemLevel;
  const summary = {
    name: item.name,
    baseType: n.ctx.baseType,
    rarity: item.rarity,
    itemClass: n.ctx.itemClass,
    itemLevel: item.itemLevel,
    ...(item.corrupted ? { corrupted: true } : {}),
  };
  const defenceRolls = baseRolls(n);

  const used = new Set<NormalizedMod>();
  // Bench crafts only make sense on rare/magic items that aren't corrupted.
  const craftHints = !target.unique && !isUnique && !item.corrupted;
  const slack = Math.max(0, Math.min(3, Math.round(options.tierSlack ?? 0)));
  const rows: CheckRow[] = target.stats.map((req) => evaluate(req.name ? req : named(req), n, infos, used, data, craftHints, slack));

  const extras = n.mods
    .filter((m) => m.source.section === "explicit" && !used.has(m))
    .map((m) => {
      const info = infos.get(m) ?? {};
      return { text: m.text, ...(info.affix ? { affix: info.affix } : {}), ...(info.tier ? { tier: info.tier } : {}), ...(info.crafted ? { crafted: true } : {}) };
    });

  const matched = rows.filter((r) => r.status === "match").length;
  const partial = rows.filter((r) => r.status === "partial").length;
  const missing = rows.filter((r) => r.status === "missing");

  // Unique targets: right item or not, then roll quality.
  if (target.unique) {
    const uniqueMatch = item.name.toLowerCase() === currentUniqueName(target.unique).toLowerCase();
    const rolls = rows.map((r) => r.rollQuality).filter((q): q is number => q !== undefined);
    const quality = rolls.length ? rolls.reduce((a, b) => a + b, 0) / rolls.length : 1;
    return {
      slot: target.slot,
      target,
      item: summary,
      ...(defenceRolls.length ? { baseRolls: defenceRolls } : {}),
      base,
      itemLevelOk,
      uniqueMatch,
      rows,
      extras: uniqueMatch ? [] : extras,
      affixes,
      matched,
      total: rows.length,
      score: uniqueMatch ? 0.5 + quality / 2 : 0,
      verdict: uniqueMatch
        ? {
            level: "unique",
            label: "Guide unique",
            detail: rolls.length ? `The exact item the guide uses. Rolls are ${pct(quality)} of the way to perfect.` : "The exact item the guide uses.",
          }
        : { level: "other-item", label: "Not the guide's item", detail: `The guide uses ${target.unique} here.` },
    };
  }

  const must = rows.filter((r) => r.requirement.priority === "must");
  const nice = rows.filter((r) => r.requirement.priority === "nice");
  const points = (r: CheckRow) => (r.status === "match" ? 1 : r.status === "partial" ? 0.5 : 0);
  const score = rows.length ? rows.reduce((s, r) => s + points(r), 0) / rows.length : 0;
  const mustAll = must.every((r) => r.status === "match");
  const niceOk = nice.filter((r) => r.status === "match").length >= target.niceAtLeast;

  const craftable = missing.filter((r) => {
    if (!r.craftable || !affixes) return false;
    return r.craftable === "prefix" ? affixes.openPrefixes > 0 : affixes.openSuffixes > 0;
  });
  const parts = [matched === 0 ? "None match" : matched === rows.length ? "All match" : `${matched} match`];
  const near = rows.filter((r) => r.near).length;
  if (near) parts[0] += ` (${near} within ${slack} tier${slack === 1 ? "" : "s"} of the guide)`;
  if (partial) parts.push(`${partial} low roll${partial > 1 ? "s" : ""}`);
  if (missing.length) parts.push(`${missing.length} missing`);
  let detail = `${parts.join(", ")}.`;
  if (craftable.length) detail += ` ${craftable.length === 1 ? "One missing stat" : `${craftable.length} missing stats`} can be bench-crafted.`;
  if (base === "different") detail += ` Different base than the guide (${target.baseTypes!.join(" / ")}).`;
  if (!itemLevelOk) detail += ` Item level is below ${target.minItemLevel}.`;

  let verdict: CheckResult["verdict"];
  if (rows.length === 0) verdict = { level: "weak", label: "Nothing to check", detail: "This slot has no stats to compare." };
  else if (mustAll && niceOk && itemLevelOk) verdict = { level: "strong", label: "Strong match", detail };
  else if (score >= 0.6) verdict = { level: "usable", label: craftable.length ? "Usable, needs a craft" : "Usable", detail };
  else verdict = { level: "weak", label: "Weak match", detail };

  return { slot: target.slot, target, item: summary, ...(defenceRolls.length ? { baseRolls: defenceRolls } : {}), base, itemLevelOk, rows, extras, affixes, matched, total: rows.length, score, verdict };
}

function evaluate(
  req: StatRequirement,
  n: NormalizedItem,
  infos: Map<NormalizedMod, AffixInfo>,
  used: Set<NormalizedMod>,
  data: GameData,
  craftHints: boolean,
  slack = 0,
): CheckRow {
  const value = statValue(req.key, n.mods);
  // Which lines supplied the value (for tiers and the "not in guide" list).
  const pseudo = isPseudoKey(req.key) ? PSEUDO_STATS[req.key] : undefined;
  const lines = n.mods.filter((m) =>
    pseudo ? (m.parts ?? []).some((p) => pseudo.parts[p.statId] !== undefined) : m.key === req.key,
  );
  for (const l of lines) used.add(l);

  const usual = () => statAffix(pseudo ? Object.keys(pseudo.parts) : (statDefByKey(req.key, data)?.ids ?? []), n.ctx, data) ?? (pseudo ? undefined : textAffix(req.label, n.ctx, data));
  if (value === undefined) {
    const affix = usual();
    const def = pseudo || !craftHints ? undefined : statDefByKey(req.key, data);
    const craftable = def ? craftableAs(def.ids, n.ctx, data) : undefined;
    return { requirement: req, status: "missing", ...(affix ? { affix } : {}), ...(craftable ? { craftable } : {}) };
  }

  let status: RowStatus = "match";
  let near: CheckRow["near"];
  const explicitLine = lines.find((l) => l.source.section === "explicit");
  if (req.min !== undefined && value < req.min) {
    status = "partial";
    // A tier or two below the guide's roll can still be good enough (the player's choice).
    if (slack > 0 && req.max === undefined && !req.range) {
      const guide = req.guideValue ?? req.min;
      const allow = pseudo
        ? { min: req.min * Math.max(0, 1 - PSEUDO_SHARE_PER_TIER * slack) }
        : explicitLine
          ? tierAllowance(req.key, guide, explicitLine, n.ctx, slack, data)
          : undefined;
      if (allow && value >= allow.min - 1e-9) {
        status = "match";
        near = { min: allow.min, ...("guideTier" in allow && allow.guideTier ? { guideTier: allow.guideTier } : {}), tiers: slack };
      }
    }
  }
  if (req.max !== undefined && value > req.max) status = "partial";

  const row: CheckRow = { requirement: req, status, value, ...(near ? { near } : {}) };
  const info = explicitLine ? infos.get(explicitLine) : undefined;
  if (info?.tier) {
    row.tier = info.tier;
    if (info.tierCount) row.tierCount = info.tierCount;
  }
  const affix = info?.affix ?? usual();
  if (affix) row.affix = affix;
  if (req.range) {
    const span = req.range.max - req.range.min;
    row.rollQuality = span === 0 ? 1 : Math.min(1, Math.max(0, (value - req.range.min) / span));
  }
  return row;
}

// ---- Which slots an item can go in ----

// Every weapon set: main, swap and PoE2 1.0's third set (PoB-PoE2 0.25+: "Weapon 1 Set 3").
const MAIN_HAND_SLOTS = ["Weapon 1", "Weapon 1 Swap", "Weapon 1 Set 3"];
const OFFHAND_SLOTS = ["Weapon 2", "Weapon 2 Swap", "Weapon 2 Set 3"];

const SLOT_BY_CLASS: Record<string, string[]> = {
  Ring: ["Ring 1", "Ring 2", "Ring 3"],
  Amulet: ["Amulet"],
  Belt: ["Belt"],
  Helmet: ["Helmet"],
  "Body Armour": ["Body Armour"],
  Gloves: ["Gloves"],
  Boots: ["Boots"],
  ...Object.fromEntries(SHIELDS.map((c) => [c, OFFHAND_SLOTS])),
  Quiver: OFFHAND_SLOTS,
  Buckler: OFFHAND_SLOTS,
  Focus: OFFHAND_SLOTS,
};

export function slotsForItemClass(itemClass: string | undefined, available: string[]): string[] {
  if (!itemClass) return [];
  if (SLOT_BY_CLASS[itemClass]) return SLOT_BY_CLASS[itemClass]!.filter((s) => available.includes(s));
  if (isOneHand(itemClass)) return ["Weapon 1", "Weapon 2", "Weapon 1 Swap", "Weapon 2 Swap", "Weapon 1 Set 3", "Weapon 2 Set 3"].filter((s) => available.includes(s));
  if (isTwoHand(itemClass)) return MAIN_HAND_SLOTS.filter((s) => available.includes(s));
  // PoE2 charms have the class "UtilityFlask" but go in the charm slots.
  if (itemClass === "UtilityFlask" && available.some((s) => /^Charm \d$/.test(s))) return available.filter((s) => /^Charm \d$/.test(s));
  if (/Flask$/.test(itemClass)) return available.filter((s) => /^Flask \d$/.test(s));
  if (itemClass === "Jewel") return available.filter((s) => /^Jewel \d+$/.test(s));
  if (itemClass === "AbyssJewel") return available.filter((s) => /Abyssal Socket|^Jewel \d+$/.test(s));
  return [];
}

/** The class of weapon (or shield, focus…) a target asks for: the item's own if it's listed; undefined when one-handers and two-handers both do. */
function wantedClass(itemClass: string, target: SlotTarget | undefined, data: GameData): string | undefined {
  const bases = target?.baseTypes?.length ? target.baseTypes : target?.guideItem?.baseType ? [target.guideItem.baseType] : [];
  const classes = [...new Set(bases.map((b) => data.bases[b]?.c))];
  if (classes.includes(itemClass)) return itemClass;
  const kinds = new Set(classes.map((c) => (isOneHand(c) ? "one" : isTwoHand(c) ? "two" : c)));
  return kinds.size === 1 ? classes[0] : undefined;
}

/**
 * The weapon slots to check a weapon against, set by set: both hands where the guide holds a weapon
 * in each, else only the hand it belongs in (a dagger isn't checked against a shield's slot).
 */
function weaponSlots(itemClass: string, targets: Record<string, SlotTarget>, data: GameData): string[] {
  const slots = [...MAIN_HAND_SLOTS, ...OFFHAND_SLOTS].filter((s) => targets[s]);
  return slots.filter((slot) => {
    const set = weaponSetOf(slot);
    const inHand = (hand: string) => wantedClass(itemClass, targets[slots.find((s) => weaponSetOf(s) === set && mainWeaponSlot(s) === hand) ?? ""], data);
    const main = inHand("Weapon 1");
    const off = inHand("Weapon 2");
    const hands = weaponHands(itemClass, { ...(main ? { main } : {}), ...(off ? { off } : {}) });
    return mainWeaponSlot(slot) === "Weapon 1" ? hands.main : hands.off;
  });
}

/** Whether a candidate's class can stand in for the guide item's class in a slot. */
function compatible(candidateClass: string | undefined, guideBase: string | undefined, data: GameData): boolean {
  const guideClass = guideBase ? data.bases[guideBase]?.c : undefined;
  if (!candidateClass || !guideClass) return true;
  if (candidateClass === guideClass) return true;
  if (SHIELDS.includes(candidateClass) && SHIELDS.includes(guideClass)) return true;
  if (/Flask$/.test(candidateClass) && /Flask$/.test(guideClass)) return currentGame() !== "poe2" || (candidateClass === "UtilityFlask") === (guideClass === "UtilityFlask");
  return false;
}

export interface SlotCheck {
  best?: CheckResult;
  /** Every slot the item was checked against, best first. */
  results: CheckResult[];
  itemClass?: string;
}

/** Checks an item against every target slot it could go in. */
export function checkAgainstTargets(
  itemOrText: ParsedItem | string,
  targets: Record<string, SlotTarget>,
  data: GameData = gameData(),
  options: CheckOptions = {},
): SlotCheck {
  const item = typeof itemOrText === "string" ? parseItemText(itemOrText) : itemOrText;
  const n = normalizeItem(item, data);
  const cls = n.ctx.itemClass;
  const slots =
    cls && isWeapon(cls)
      ? weaponSlots(cls, targets, data)
      : slotsForItemClass(cls, Object.keys(targets)).filter((s) => compatible(cls, targets[s]!.guideItem?.baseType, data));
  // On a tie, a slot whose stats were compared says more than "not the guide's unique".
  const otherItem = (r: CheckResult) => Number(r.verdict.level === "other-item");
  const results = slots.map((s) => checkItem(item, targets[s]!, data, options)).sort((a, b) => b.score - a.score || otherItem(a) - otherItem(b));
  return { best: results[0], results, itemClass: n.ctx.itemClass };
}

/** Convenience: guide targets for a loadout, then checkAgainstTargets. */
export function checkAgainstLoadout(
  build: PobBuild,
  loadout: Loadout,
  itemOrText: ParsedItem | string,
  options: TargetOptions & CheckOptions = {},
): SlotCheck {
  const set = targetSetFromLoadout(build, loadout, options);
  return checkAgainstTargets(itemOrText, effectiveTargets(set), gameData(), options);
}
