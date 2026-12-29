import { gameData, skeletonKey, type GameData, type ModDef } from "./data.js";
import { displayToRaw, type ItemContext, type NormalizedMod } from "./normalize.js";

export interface AffixInfo {
  affix?: "prefix" | "suffix";
  /** 1 = best tier this base can roll for that mod. */
  tier?: number;
  tierCount?: number;
  /** What its tier can roll, in the line's own numbers (the average for "Adds # to #"). */
  range?: { min: number; max: number };
  modId?: string;
  crafted?: boolean;
  hybrid?: boolean;
  /** Roll range of the best tier, for "how good could this be". */
  bestRange?: { min: number; max: number };
}

/** PoE rule: the first spawn tag the base has decides the weight. */
function spawnWeight(mod: ModDef, tags: string[]): number {
  for (const [tag, w] of mod.sw) if (tags.includes(tag)) return w;
  return 0;
}

/** The domain of the mods an item rolls: abyss jewels, jewels and flasks each have their own. */
function modDomain(ctx: ItemContext): string {
  if (ctx.itemClass === "AbyssJewel") return "abyss_jewel";
  if (ctx.category === "Jewel") return "jewel";
  return ctx.category === "Flask" ? "flask" : "item";
}

/**
 * Whether the mod can roll on this item. The tags alone don't say it: every base has "default", so
 * ordinary life mods would spawn on an abyss jewel, and jewel mods on a ring. Other domains
 * (PoE2's desecrated mods) go on several kinds of item, and only the tags count.
 */
export function canRoll(mod: ModDef, ctx: ItemContext): boolean {
  const oneKind = mod.d === "item" || mod.d === "flask" || mod.d === "jewel" || mod.d === "abyss_jewel";
  return (!oneKind || mod.d === modDomain(ctx)) && spawnWeight(mod, ctx.tags) > 0;
}

const within = (raw: number, a: number, b: number) => raw >= Math.min(a, b) - 1e-9 && raw <= Math.max(a, b) + 1e-9;

function fits(mod: ModDef, parts: { statId: string; raw: number }[]): boolean {
  return parts.every((p) => {
    const s = mod.st.find(([id]) => id === p.statId);
    return s ? within(p.raw, s[1], s[2]) : false;
  });
}

const toAffix = (a: "p" | "s") => (a === "p" ? "prefix" : "suffix");

type Parts = NonNullable<NormalizedMod["parts"]>;

/** The mods with all these stats. */
const modsWith = (parts: Parts, data: GameData) =>
  (data.modsByStat.get(parts[0]!.statId) ?? []).filter((m) => parts.every((p) => m.st.some(([s]) => s === p.statId)));

/**
 * The line's stats, as the ones this item can roll. "#% increased Attack Speed" is one stat on
 * weapons and another on gloves, and a line can be matched to the wrong one of two that read the same.
 */
function rollableParts(nm: NormalizedMod, ctx: ItemContext, data: GameData): Parts {
  const parts = nm.parts ?? [];
  const rolls = (p: Parts) => p.length > 0 && modsWith(p, data).some((m) => !m.c && !m.e && canRoll(m, ctx));
  if (parts.length === 0 || rolls(parts)) return parts;
  for (const { stat, variant, re } of data.bySkeleton.get(skeletonKey(nm.text)) ?? []) {
    if (!re.test(nm.text)) continue;
    const same = variant.a.map((arg, i) => ({ statId: stat.ids[arg.i]!, raw: displayToRaw(nm.values[i]!, arg.h) }));
    if (rolls(same)) return same;
  }
  return parts;
}

/** Works out whether an explicit line is a prefix or a suffix, and its tier. */
export function identifyAffix(
  nm: NormalizedMod,
  all: NormalizedMod[],
  ctx: ItemContext,
  data: GameData = gameData(),
): AffixInfo {
  const src = nm.source;
  if (src.section !== "explicit") return {};
  // In-game advanced copy already says it.
  if (src.affix) return { affix: src.affix, ...(src.tier ? { tier: src.tier } : {}), ...(src.crafted ? { crafted: true } : {}) };

  const parts = rollableParts(nm, ctx, data);
  if (parts.length === 0) return {};
  const ids = parts.map((p) => p.statId);
  const candidates = modsWith(parts, data);
  if (candidates.length === 0) return {};

  if (src.crafted) {
    const crafted = candidates.filter((m) => m.c);
    const pick = crafted.find((m) => !!ctx.itemClass && m.bc?.includes(ctx.itemClass)) ?? crafted.find((m) => m.bc) ?? crafted[0];
    return pick ? { affix: toAffix(pick.a), crafted: true, modId: pick.id } : { crafted: true };
  }

  const exact = candidates.filter((m) => !m.c && !m.e && m.st.length === ids.length && canRoll(m, ctx));
  const fit = exact.find((m) => fits(m, parts));
  if (fit) {
    const ladder = exact.filter((m) => m.t === fit.t).sort((a, b) => b.l - a.l);
    const best = ladder[0]!.st.find(([id]) => id === ids[0]);
    // The shown number can be scaled (per second, %…): converted with the line's own ratio.
    const raw = parts.reduce((s, p) => s + p.raw, 0);
    const scale = raw ? (nm.value * parts.length) / raw : 0;
    const ends = [1, 2].map((i) => (scale * ids.reduce((s, id) => s + (fit.st.find(([x]) => x === id)![i] as number), 0)) / ids.length);
    return {
      affix: toAffix(fit.a),
      tier: ladder.indexOf(fit) + 1,
      tierCount: ladder.length,
      ...(scale ? { range: { min: Math.min(...ends), max: Math.max(...ends) } } : {}),
      modId: fit.id,
      ...(best ? { bestRange: { min: Math.min(best[1], best[2]), max: Math.max(best[1], best[2]) } } : {}),
    };
  }

  // Hybrid mods: two lines from one affix (e.g. "+# to Armour" and "+# to maximum Life").
  const allParts = all.flatMap((m) => (m === nm ? parts : (m.parts ?? [])));
  const hybrid = candidates.find(
    (m) => !m.c && m.st.length > ids.length && canRoll(m, ctx) && fits(m, allParts.filter((p) => m.st.some(([s]) => s === p.statId))),
  );
  if (hybrid) return { affix: toAffix(hybrid.a), hybrid: true, modId: hybrid.id };

  // No essence or bone works on a jewel: its own mods aren't all in the data, so nothing is guessed.
  const essence = ctx.category === "Jewel" ? undefined : candidates.find((m) => m.e && fits(m, parts));
  if (essence) return { affix: toAffix(essence.a), modId: essence.id };

  // Last resort: every candidate agrees on the affix type.
  const types = new Set(candidates.filter((m) => !m.c).map((m) => m.a));
  if (types.size === 1) return { affix: toAffix([...types][0]!) };
  return {};
}

/**
 * Whether a stat is a prefix or a suffix on this kind of item, for stats known without a rolled
 * line (one a guide asks for and the item lacks, a total). The affix most of its mods are here;
 * undefined for a stat that can't roll on it.
 */
export function statAffix(statIds: string[], ctx: ItemContext, data: GameData = gameData()): "prefix" | "suffix" | undefined {
  let votes = 0;
  const seen = new Set<ModDef>();
  // "Adds # to #" is one stat with two ids; a total has the ids of all its parts.
  for (const id of statIds) {
    for (const m of data.modsByStat.get(id) ?? []) {
      if (m.c || (m.e && ctx.category === "Jewel") || seen.has(m) || (!m.e && !canRoll(m, ctx))) continue;
      seen.add(m);
      // A mod of its own says more than being half of a hybrid one.
      votes += (m.a === "p" ? 1 : -1) * (m.st.length === 1 ? 4 : 1) * (m.e ? 0.1 : 1);
    }
  }
  return votes > 0 ? "prefix" : votes < 0 ? "suffix" : undefined;
}

/** The same for a mod's text, or a stat's template: every stat that reads like it (local and global accuracy…). */
export function textAffix(text: string, ctx: ItemContext, data: GameData = gameData()): "prefix" | "suffix" | undefined {
  const plain = text.replace(/ \((Local|Global)\)$/, "").replace(/^([+-]?)#/, "$11").replace(/#/g, "1");
  return statAffix([...new Set((data.bySkeleton.get(skeletonKey(plain)) ?? []).flatMap((c) => c.stat.ids))], ctx, data);
}

export interface AffixSummary {
  prefixes: number;
  suffixes: number;
  maxPrefixes: number;
  maxSuffixes: number;
  /** Explicit lines whose affix type couldn't be worked out. */
  unknown: number;
  openPrefixes: number;
  openSuffixes: number;
}

export function affixLimits(rarity: string, category?: string): { prefixes: number; suffixes: number } {
  if (rarity === "MAGIC") return { prefixes: 1, suffixes: 1 };
  if (rarity === "RARE") return category === "Jewel" ? { prefixes: 2, suffixes: 2 } : { prefixes: 3, suffixes: 3 };
  return { prefixes: 0, suffixes: 0 };
}

export function summarizeAffixes(
  infos: { info: AffixInfo; mod: NormalizedMod }[],
  rarity: string,
  category?: string,
): AffixSummary {
  const seen = new Set<string>();
  let prefixes = 0;
  let suffixes = 0;
  let unknown = 0;
  for (const { info, mod } of infos) {
    if (mod.source.section !== "explicit") continue;
    if (!info.affix) {
      unknown++;
      continue;
    }
    // One affix: the lines under one advanced-copy header, or a known hybrid mod.
    const id = mod.source.affixGroup !== undefined ? `group:${mod.source.affixGroup}` : info.modId && info.hybrid ? info.modId : `${mod.key}:${mod.text}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (info.affix === "prefix") prefixes++;
    else suffixes++;
  }
  const lim = affixLimits(rarity, category);
  return {
    prefixes,
    suffixes,
    maxPrefixes: lim.prefixes,
    maxSuffixes: lim.suffixes,
    unknown,
    openPrefixes: Math.max(0, lim.prefixes - prefixes),
    openSuffixes: Math.max(0, lim.suffixes - suffixes),
  };
}

/** Whether the crafting bench can add this stat to the base, and as which affix. */
export function craftableAs(statIds: string[], ctx: ItemContext, data: GameData = gameData()): "prefix" | "suffix" | undefined {
  if (statIds.length === 0) return undefined;
  const mod = (data.modsByStat.get(statIds[0]!) ?? []).find(
    (m) =>
      m.c &&
      !!ctx.itemClass &&
      m.bc?.includes(ctx.itemClass) &&
      statIds.every((id) => m.st.some(([s]) => s === id)) &&
      m.st.length === statIds.length,
  );
  return mod ? toAffix(mod.a) : undefined;
}
