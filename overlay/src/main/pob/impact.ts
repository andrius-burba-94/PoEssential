import { game } from "../game.js";
import type { PobCompare, PobStats } from "./engine.js";

/**
 * Turns PoB's before/after numbers into the "Your character" section: only what changes,
 * one line for what doesn't, and warnings that name their cause (notes, section 3.7).
 * Pure, so it's tested without PoB.
 */
export interface ImpactRow {
  key: string;
  label: string;
  before: string;
  after: string;
  delta: string;
  /** +1 better, -1 worse, 0 unchanged. */
  dir: 1 | -1 | 0;
}

export interface ResChange {
  name: string;
  before: number;
  after: number;
  dir: 1 | -1;
}

export interface ImpactWarning {
  text: string;
  bad: boolean;
  /** Not a problem with the item itself: something the player can craft (e.g. more links). */
  fix?: boolean;
  /** Neutral note (neither a problem nor a confirmation). */
  info?: boolean;
  /** A resistance falling below its cap: which one, and where it ends up. */
  res?: { name: string; before: number; after: number };
}

export interface Impact {
  slot: string;
  replacing?: string;
  /** Changed stats only, headline DPS first. */
  rows: ImpactRow[];
  /** Labels of the main stats that don't change ("Life", "EHP"…). */
  unchanged: string[];
  /** Resistances that change, each with its own direction. */
  resistances: ResChange[];
  warnings: ImpactWarning[];
  /** Short summary for "Other slots", e.g. "DPS −2.1%, Life +4". */
  summary: string;
  /** The skill has no damage with or without the item, so its DPS says nothing. */
  noDps?: true;
  /** Numbers the verdict uses. */
  metrics: { dpsLabel: string; dpsPct: number | null; ehpPct: number | null; lifeDelta: number };
}

export interface SocketInfo {
  /** Socket string of the new item, e.g. "G-G-R B". */
  sockets?: string;
  /** Gem groups the character has socketed in that slot (gem counts and a label). */
  groups: { gems: number; label: string }[];
  /** Corrupted or mirrored items can't have their sockets changed. */
  locked?: boolean;
  itemLevel?: number;
  itemClass?: string;
  baseType?: string;
}

const TWO_HAND_RE = /^(Bow|Staff|Warstaff|Two Hand \w+)$/;
const ONE_HAND_RE = /^(Claw|Dagger|Rune Dagger|Wand|Sceptre|One Hand \w+|Thrusting One Hand Sword|Shield)$/;

/** Most sockets an item can ever have: by item class, capped by item level. */
export function maxSockets(info: Pick<SocketInfo, "itemClass" | "itemLevel" | "baseType">): number {
  return socketCaps(info).cap;
}

function socketCaps(info: Pick<SocketInfo, "itemClass" | "itemLevel" | "baseType">): { cap: number; byLevel: boolean } {
  const c = info.itemClass ?? "";
  let byClass = 6;
  if (c === "Body Armour" || TWO_HAND_RE.test(c)) byClass = 6;
  else if (["Helmet", "Gloves", "Boots"].includes(c)) byClass = 4;
  else if (ONE_HAND_RE.test(c)) byClass = 3;
  else if (c === "Ring") byClass = info.baseType === "Unset Ring" ? 1 : 0;
  else if (["Amulet", "Belt", "Quiver"].includes(c) || /Flask|Jewel/.test(c)) byClass = 0;
  const lvl = info.itemLevel;
  const byLevel = lvl === undefined ? 6 : lvl <= 1 ? 2 : lvl <= 24 ? 3 : lvl <= 34 ? 4 : lvl <= 49 ? 5 : 6;
  return { cap: Math.min(byClass, byLevel), byLevel: byLevel < byClass };
}

/**
 * Do the character's gems for this slot fit the item's sockets? Socket and link counts can be
 * rerolled with currency, so a shortfall is only a problem when it can't be fixed: the item is
 * corrupted or mirrored, or its class / item level can't have that many sockets.
 */
export function socketWarning(s: SocketInfo): ImpactWarning | undefined {
  if (!s.groups.length) return undefined;
  const links = linkGroups(s.sockets);
  const biggestLink = Math.max(0, ...links);
  const totalSockets = links.reduce((a, n) => a + n, 0);
  const group = s.groups.reduce((m, g) => (g.gems > m.gems ? g : m), s.groups[0]!);
  const totalGems = s.groups.reduce((a, g) => a + g.gems, 0);
  const { cap, byLevel } = socketCaps(s);
  const what = s.itemClass ? s.itemClass.toLowerCase() : "item";

  if (group.gems <= biggestLink && totalGems <= totalSockets) {
    return { text: `Sockets fit your gems (${s.sockets}). Check the colours.`, bad: false };
  }
  if (cap === 0) return { text: `This ${what} can't have sockets, and your ${group.label} gems are in this slot.`, bad: true };
  if (group.gems > cap) {
    const why = byLevel ? ` at item level ${s.itemLevel}` : "";
    return { text: `Your ${group.label} needs ${group.gems} linked sockets; this ${what} can have at most ${cap}${why}.`, bad: true };
  }
  // The copy had no "Sockets:" line (every socketable item has at least one in game).
  if (!s.sockets) return { text: `Couldn't see this item's sockets. Your ${group.label} needs ${group.gems} linked.`, bad: false, info: true };
  const has = biggestLink ? `has a ${biggestLink}-link` : "has no sockets";
  if (s.locked) return { text: `Corrupted: its sockets can't change. Your ${group.label} needs ${group.gems} linked; it ${has}.`, bad: true };
  const tool = biggestLink < group.gems && totalSockets >= group.gems ? "Orbs of Fusing (or the bench)" : "Jeweller's Orbs and Orbs of Fusing (or the bench)";
  return { text: `Needs ${group.gems} linked sockets for your ${group.label}; it ${has}. Fixable with ${tool}.`, bad: false, fix: true };
}

const MINUS = "−";

export function compact(n: number): string {
  if (n < 0) return `${MINUS}${compact(-n)}`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  if (n >= 100) return Math.round(n).toLocaleString("en-US");
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

const sign = (n: number) => (n > 0 ? "+" : n < 0 ? MINUS : "");
const pct = (b: number, a: number): number | null => (b === 0 ? (a === 0 ? 0 : null) : ((a - b) / Math.abs(b)) * 100);
const fmtPct = (p: number | null) => {
  if (p === null) return "new";
  if (Math.abs(p) < 0.05) return "0%";
  return `${sign(p)}${Math.abs(p) >= 10 ? Math.abs(p).toFixed(0) : Math.abs(p).toFixed(1)}%`;
};
const absDelta = (b: number, a: number, unit = "") => {
  const d = a - b;
  if (Math.abs(d) < 0.5) return "0";
  return `${sign(d)}${compact(Math.abs(d))}${unit}`;
};
const dirOf = (b: number, a: number): 1 | -1 | 0 => {
  if (Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b))) return 0;
  return a > b ? 1 : -1;
};
const changed = (b = 0, a = 0) => b !== a && Math.abs(a - b) >= Math.max(0.5, Math.abs(b) * 0.001);

/** The DPS number to lead with: Full DPS when the build uses it, else Combined DPS (+ minions). */
export function headlineDps(s: PobStats): { key: string; label: string; value: number } {
  if ((s.FullDPS ?? 0) > 0) return { key: "FullDPS", label: "Full DPS", value: s.FullDPS! };
  const minion = s.MinionCombinedDPS ?? 0;
  if (minion > (s.CombinedDPS ?? 0)) return { key: "MinionCombinedDPS", label: "Minion DPS", value: minion };
  return { key: "CombinedDPS", label: "DPS", value: s.CombinedDPS ?? 0 };
}

const ELEMENTS = [
  ["Fire", "FireResist"],
  ["Cold", "ColdResist"],
  ["Lightning", "LightningResist"],
  ["Chaos", "ChaosResist"],
] as const;

function linkGroups(sockets?: string): number[] {
  if (!sockets) return [];
  return sockets
    .trim()
    .split(/\s+/)
    .map((g) => g.split("-").filter(Boolean).length);
}

export function impactFor(base: PobStats, result: PobCompare["results"][number], sockets?: SocketInfo): Impact {
  const after = result.stats;
  const rows: ImpactRow[] = [];
  const unchanged: string[] = [];
  const add = (key: string, label: string, b: number, a: number, kind: "pct" | "abs", unit = "") => {
    const dir = dirOf(b, a);
    if (dir === 0) return false;
    rows.push({
      key,
      label,
      before: `${compact(b)}${unit}`,
      after: `${compact(a)}${unit}`,
      delta: kind === "pct" ? fmtPct(pct(b, a)) : absDelta(b, a, unit),
      dir,
    });
    return true;
  };

  // Offence: one headline row; DoT / hit only when they move differently from it.
  const hb = headlineDps(base);
  const ha = after[hb.key] ?? 0;
  const dpsPct = pct(hb.value, ha);
  if (!add(hb.key, hb.label, hb.value, ha, "pct")) unchanged.push(hb.label);
  const diverges = (key: string) => {
    const p = pct(base[key] ?? 0, after[key] ?? 0);
    return (base[key] ?? 0) > 0 && changed(base[key], after[key]) && Math.abs((p ?? 0) - (dpsPct ?? 0)) > 3;
  };
  if (hb.key !== "TotalDot" && diverges("TotalDot")) add("TotalDot", "DoT DPS", base.TotalDot ?? 0, after.TotalDot ?? 0, "pct");
  if (hb.key !== "TotalDPS" && diverges("TotalDPS")) add("TotalDPS", "Hit DPS", base.TotalDPS ?? 0, after.TotalDPS ?? 0, "pct");

  // Defence.
  if ((base.Life ?? 0) > 1 && !add("Life", "Life", base.Life ?? 0, after.Life ?? 0, "abs")) unchanged.push("Life");
  if ((base.EnergyShield ?? 0) > 50 || (after.EnergyShield ?? 0) > 50) {
    if (!add("EnergyShield", "Energy Shield", base.EnergyShield ?? 0, after.EnergyShield ?? 0, "abs")) unchanged.push("Energy Shield");
  }
  if (changed(base.Mana, after.Mana)) add("Mana", "Mana", base.Mana ?? 0, after.Mana ?? 0, "abs");
  // PoE2: Spirit pays for persistent skills and minions.
  if (changed(base.Spirit, after.Spirit)) add("Spirit", "Spirit", base.Spirit ?? 0, after.Spirit ?? 0, "abs");
  if (!add("TotalEHP", "EHP", base.TotalEHP ?? 0, after.TotalEHP ?? 0, "pct")) unchanged.push("EHP");

  const resistances: ResChange[] = ELEMENTS.flatMap(([name, key]) => {
    const b = base[key] ?? 0;
    const a = after[key] ?? 0;
    return a === b ? [] : [{ name, before: b, after: a, dir: a > b ? (1 as const) : (-1 as const) }];
  });
  if (!resistances.length) unchanged.push("Resistances");

  // Spell Suppression is PoE1 only (PoE2's PoB still reports a legacy value).
  const poe1 = game().poe1Mechanics;
  if (poe1 && ((base.EffectiveSpellSuppressionChance ?? 0) > 0 || (after.EffectiveSpellSuppressionChance ?? 0) > 0)) {
    if (!add("Suppression", "Spell Suppression", base.EffectiveSpellSuppressionChance ?? 0, after.EffectiveSpellSuppressionChance ?? 0, "abs", "%")) unchanged.push("Suppression");
  }
  if (changed(base.EffectiveBlockChance, after.EffectiveBlockChance)) add("Block", "Block", base.EffectiveBlockChance ?? 0, after.EffectiveBlockChance ?? 0, "abs", "%");
  if (changed(base.EffectiveSpellBlockChance, after.EffectiveSpellBlockChance)) add("SpellBlock", "Spell Block", base.EffectiveSpellBlockChance ?? 0, after.EffectiveSpellBlockChance ?? 0, "abs", "%");
  if (changed(base.Armour, after.Armour)) add("Armour", "Armour", base.Armour ?? 0, after.Armour ?? 0, "abs");
  if (changed(base.Evasion, after.Evasion)) add("Evasion", "Evasion", base.Evasion ?? 0, after.Evasion ?? 0, "abs");
  if (changed(base.DeflectChance, after.DeflectChance)) add("Deflect", "Deflect Chance", base.DeflectChance ?? 0, after.DeflectChance ?? 0, "abs", "%");
  if (changed(base.EffectiveMovementSpeedMod, after.EffectiveMovementSpeedMod)) {
    const b = Math.round(((base.EffectiveMovementSpeedMod ?? 1) - 1) * 100);
    const a = Math.round(((after.EffectiveMovementSpeedMod ?? 1) - 1) * 100);
    add("Movement", "Movement Speed", b, a, "abs", "%");
  }

  // ---- Warnings: thresholds matter more than percentages, and each names its cause.
  const warnings: ImpactWarning[] = [];
  if (hb.value > 0 && ha <= 0) {
    warnings.push({ text: "Your DPS drops to 0: your main skill can't be used with this item (it may need a different weapon type).", bad: true });
  }
  // A skill without damage of its own (an aura, a mark) was picked to compare.
  const noDps = hb.value <= 0 && ha <= 0;
  if (noDps) warnings.push({ text: "This skill has no damage of its own, so DPS can't be compared. Pick another under DPS to compare in Settings.", bad: false, info: true });
  for (const r of result.unmetRequirements ?? []) {
    const name = { Str: "Strength", Dex: "Dexterity", Int: "Intelligence" }[r.attr];
    warnings.push({ text: `Not enough ${name}: ${Math.round(r.have)} of ${Math.round(r.need)}${r.from ? ` (for ${r.from})` : ""}.`, bad: true });
  }
  for (const [name, key] of ELEMENTS) {
    const b = base[key] ?? 0;
    const a = after[key] ?? 0;
    const overB = base[`${key}OverCap`] ?? 0;
    const capped = overB > 0 || (name !== "Chaos" && b >= 75);
    if (capped && a < b) warnings.push({ text: `${name} resistance drops below the cap: ${b}% → ${compact(a)}%.`, bad: true, res: { name, before: b, after: a } });
  }
  const supB = base.EffectiveSpellSuppressionChance ?? 0;
  const supA = after.EffectiveSpellSuppressionChance ?? 0;
  if (poe1 && supB >= 100 && supA < 100) warnings.push({ text: `Spell Suppression drops below 100%: ${supA}%.`, bad: true });
  if ((after.SpiritUnreserved ?? 0) < 0 && (base.SpiritUnreserved ?? 0) >= 0) {
    warnings.push({ text: `Not enough Spirit: your reservations would need ${compact(-(after.SpiritUnreserved ?? 0))} more, so a persistent skill or minion turns off.`, bad: true });
  }
  if ((after.LifeUnreserved ?? 1) <= 0 && (base.LifeUnreserved ?? 1) > 0) warnings.push({ text: "Your unreserved Life would drop below 1.", bad: true });
  if ((after.ManaUnreserved ?? 0) < 0 && (base.ManaUnreserved ?? 0) >= 0) warnings.push({ text: "Your mana reservation would go over 100%.", bad: true });

  const sw = sockets ? socketWarning(sockets) : undefined;
  if (sw) warnings.push(sw);
  if (!warnings.some((w) => w.bad)) warnings.unshift({ text: "All requirements still met.", bad: false });

  const lifeRow = rows.find((r) => r.key === "Life");
  const headRow = rows.find((r) => r.key === hb.key);
  const summary = [`${hb.label} ${headRow ? headRow.delta : "0%"}`, lifeRow ? `Life ${lifeRow.delta}` : ""].filter(Boolean).join(", ");
  return {
    slot: result.slot,
    replacing: result.replacing,
    rows,
    unchanged,
    resistances,
    warnings,
    summary,
    ...(noDps ? { noDps } : {}),
    metrics: {
      dpsLabel: hb.label,
      dpsPct,
      ehpPct: pct(base.TotalEHP ?? 0, after.TotalEHP ?? 0),
      lifeDelta: (after.Life ?? 0) - (base.Life ?? 0),
    },
  };
}

/**
 * The better of two slots for the same item (left or right ring): no new problem first, then
 * more DPS, then more EHP, then more life. A tie keeps the first.
 */
export function betterImpact(a: Impact, b: Impact): Impact {
  return compareImpacts(a, b) > 0 ? b : a;
}

/** Sort order for slots of the same item: negative when a is better (same rules as betterImpact). */
export function compareImpacts(a: Impact, b: Impact): number {
  const bad = (i: Impact) => i.warnings.some((w) => w.bad);
  if (bad(a) !== bad(b)) return bad(a) ? 1 : -1;
  // null: DPS from nothing to something.
  const dps = (i: Impact) => i.metrics.dpsPct ?? Infinity;
  const ehp = (i: Impact) => i.metrics.ehpPct ?? Infinity;
  const near = (x: number, y: number) => x === y || Math.abs(x - y) < 0.05;
  if (!near(dps(a), dps(b))) return dps(b) > dps(a) ? 1 : -1;
  if (!near(ehp(a), ehp(b))) return ehp(b) > ehp(a) ? 1 : -1;
  return Math.sign(b.metrics.lifeDelta - a.metrics.lifeDelta);
}

/**
 * A ring's slots in this build: left, right, then the third for a build that has it. The bridge
 * leaves "Ring 3" out unless a passive gives the slot (the Ritualist's Unfurled Finger).
 */
export function ringSides(results: PobCompare["results"]): PobCompare["results"] {
  return ["Ring 1", "Ring 2", "Ring 3"].flatMap((s) => results.find((r) => r.slot === s) ?? []);
}

/** The hands of one weapon set the guide wants this item checked for. */
export interface GuideHands {
  main: boolean;
  off: boolean;
}

const HAND = /^Weapon ([12])(?: Swap| Set 3)?$/;
const NOT_A_WEAPON = /Shield|Buckler|Focus|Quiver/;

/**
 * The hands to compare a weapon in, of those PoB says it fits. Both when the guide wants it in
 * either, or when the character holds a weapon in each; next to a shield, focus or quiver only the
 * main hand. `guide` is undefined when the guide has no weapon slot for it (or there's no guide).
 */
export function pickHands(cmp: Pick<PobCompare, "itemType" | "results">, guide?: GuideHands, poe2 = !game().poe1Mechanics): { results: PobCompare["results"]; pair: boolean } {
  const [main, off] = ["1", "2"].map((n) => cmp.results.find((r) => HAND.exec(r.slot)?.[1] === n));
  if (!main || !off) return { results: cmp.results, pair: false };
  const only = (r: typeof main) => ({ results: [r], pair: false });
  const both = { results: [main, off], pair: true };
  if (guide?.main && guide.off) return both;
  if (guide?.off) return only(off);
  // PoE2's sceptre is held next to a wand (or another main hand weapon), not instead of it.
  if (!guide && poe2 && cmp.itemType === "Sceptre" && main.replacingType && main.replacingType !== "Sceptre") return only(off);
  if (off.replacingType) return NOT_A_WEAPON.test(off.replacingType) ? only(main) : both;
  // An empty off hand: worth trying, unless the guide leaves it empty or puts something else there.
  return guide ? only(main) : both;
}

/** The guide wants it in the off hand too, but the character's main hand weapon doesn't allow it (a bow, a two-hander, a wand). */
export function offHandNote(cmp: Pick<PobCompare, "results">, guide?: GuideHands): ImpactWarning | undefined {
  const main = cmp.results.find((r) => HAND.exec(r.slot)?.[1] === "1");
  if (!guide?.off || !main?.replacing || cmp.results.some((r) => HAND.exec(r.slot)?.[1] === "2")) return undefined;
  return { text: `Compared in your main hand only: it can't go in the off hand next to ${main.replacing}.`, bad: false, info: true };
}

/**
 * A guide's rares by base, as Home lists them: their own names are random ("Dusk Bane"), so they
 * say nothing about which of the guide's items is meant. Tree jewels keep theirs: the name is what
 * tells one socket from another.
 */
export function namedByBase(results: PobCompare["results"]): PobCompare["results"] {
  return results.map((r) => (r.replacingBase && (r.replacingRarity === "RARE" || r.replacingRarity === "MAGIC") && !isTreeSocket(r.slot) ? { ...r, replacing: r.replacingBase } : r));
}

/** PoB's passive tree jewel sockets are named by node id: "Jewel 61666". */
export const isTreeSocket = (slot: string): boolean => /^Jewel \d+$/.test(slot);

/** One stat a socket changes, short: { label: "Life", delta: "+12" }, { label: "Fire res", delta: "−7%" }. */
export interface SocketChange {
  label: string;
  delta: string;
  dir: 1 | -1;
}

/** One passive tree socket: what putting the jewel there does, against the jewel in it now. */
export interface SocketChoice {
  slot: string;
  /** The jewel in the socket now; none for an empty socket. */
  replacing?: string;
  /** The headline DPS change, e.g. "+1.4%" ("0%" when it doesn't change). */
  delta: string;
  dir: 1 | -1 | 0;
  /** Everything else it changes, however small: life, EHP, resistances… (headline DPS not included). */
  changes: SocketChange[];
  /** The first problem it causes (resistance below cap, requirements…), if any. */
  problem?: string;
}

/** A jewel in each passive tree socket, best first. */
export function rankSockets(impacts: Impact[]): { label: string; best: Impact; choices: SocketChoice[] } | undefined {
  const ranked = [...impacts].sort(compareImpacts);
  const best = ranked[0];
  if (!best) return undefined;
  const choices = ranked.map((i): SocketChoice => {
    const row = i.rows.find((r) => r.label === i.metrics.dpsLabel);
    const problem = i.warnings.find((w) => w.bad)?.text;
    const changes: SocketChange[] = [
      ...i.rows.filter((r) => r !== row && r.dir !== 0).map((r) => ({ label: r.label, delta: r.delta, dir: r.dir as 1 | -1 })),
      ...i.resistances.map((r) => {
        const d = r.after - r.before;
        return { label: `${r.name} res`, delta: `${d > 0 ? "+" : "−"}${compact(Math.abs(d))}%`, dir: r.dir };
      }),
    ];
    return {
      slot: i.slot,
      ...(i.replacing ? { replacing: i.replacing } : {}),
      delta: row?.delta ?? "0%",
      dir: row?.dir ?? 0,
      changes,
      ...(problem ? { problem } : {}),
    };
  });
  return { label: best.metrics.dpsLabel, best, choices };
}

/** Picks the slot to show: the guide check's slot if PoB has it, else the best DPS change. */
export function pickSlot(cmp: PobCompare, preferred?: string): PobCompare["results"][number] | undefined {
  if (!cmp.results.length) return undefined;
  const byName = preferred ? cmp.results.find((r) => r.slot === preferred) : undefined;
  if (byName) return byName;
  const key = headlineDps(cmp.base).key;
  return [...cmp.results].sort((a, b) => (b.stats[key] ?? 0) - (a.stats[key] ?? 0))[0];
}
