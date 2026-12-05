import type { PobCompare, PobStats } from "./engine.js";

/**
 * Turns PoB's before/after numbers into the "Your character · if equipped" rows and warnings
 * (notes, section 3.7). Pure, so it's tested without PoB.
 */
export interface ImpactRow {
  label: string;
  before: string;
  after: string;
  delta: string;
  /** +1 better, -1 worse, 0 unchanged. */
  dir: 1 | -1 | 0;
}

export interface ImpactWarning {
  text: string;
  bad: boolean;
}

export interface Impact {
  slot: string;
  replacing?: string;
  rows: ImpactRow[];
  warnings: ImpactWarning[];
  /** Short summary for the other slots line, e.g. "DPS −2.1%, Life +4". */
  summary: string;
}

export interface SocketInfo {
  /** Socket string of the new item, e.g. "G-G-R B". */
  sockets?: string;
  /** Gem groups the character has socketed in that slot (gem counts and a label). */
  groups: { gems: number; label: string }[];
}

export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  if (a >= 100) return Math.round(n).toLocaleString("en-US");
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
const pctDelta = (b: number, a: number) => {
  if (b === 0) return a === 0 ? "0" : "new";
  const p = ((a - b) / Math.abs(b)) * 100;
  if (Math.abs(p) < 0.05) return "0%";
  return `${sign(p)}${Math.abs(p) >= 10 ? Math.abs(p).toFixed(0) : Math.abs(p).toFixed(1)}%`;
};
const absDelta = (b: number, a: number, unit = "") => {
  const d = a - b;
  if (Math.abs(d) < 0.5) return "0";
  return `${sign(d)}${compact(Math.abs(d))}${unit}`;
};
const dirOf = (b: number, a: number, lowerIsBetter = false): 1 | -1 | 0 => {
  if (Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b))) return 0;
  return (a > b) !== lowerIsBetter ? 1 : -1;
};
const changed = (b?: number, a?: number) => (b ?? 0) !== (a ?? 0) && Math.abs((a ?? 0) - (b ?? 0)) >= Math.max(0.5, Math.abs(b ?? 0) * 0.001);

/** The DPS number to lead with: Full DPS when the build uses it, else Combined DPS (+ minions). */
export function headlineDps(s: PobStats): { key: string; label: string; value: number } {
  if ((s.FullDPS ?? 0) > 0) return { key: "FullDPS", label: "Full DPS", value: s.FullDPS! };
  const minion = s.MinionCombinedDPS ?? 0;
  if (minion > (s.CombinedDPS ?? 0)) return { key: "MinionCombinedDPS", label: "Minion DPS", value: minion };
  return { key: "CombinedDPS", label: "DPS", value: s.CombinedDPS ?? 0 };
}

const ELEMENTS = [
  ["Fire", "FireResist", "F"],
  ["Cold", "ColdResist", "C"],
  ["Lightning", "LightningResist", "L"],
  ["Chaos", "ChaosResist", "Ch"],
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
  const add = (label: string, b: number, a: number, kind: "pct" | "abs", unit = "", lowerIsBetter = false) =>
    rows.push({
      label,
      before: `${compact(b)}${unit}`,
      after: `${compact(a)}${unit}`,
      delta: kind === "pct" ? pctDelta(b, a) : absDelta(b, a, unit),
      dir: dirOf(b, a, lowerIsBetter),
    });

  const hb = headlineDps(base);
  const ha = after[hb.key] ?? 0;
  add(hb.label, hb.value, ha, "pct");
  if (hb.key !== "CombinedDPS" && changed(base.CombinedDPS, after.CombinedDPS)) add("Main skill DPS", base.CombinedDPS ?? 0, after.CombinedDPS ?? 0, "pct");
  if ((base.TotalDot ?? 0) > 0 && changed(base.TotalDot, after.TotalDot)) add("DoT DPS", base.TotalDot ?? 0, after.TotalDot ?? 0, "pct");
  if ((base.TotalDPS ?? 0) > 0 && changed(base.TotalDPS, after.TotalDPS) && Math.abs((base.TotalDPS ?? 0) - hb.value) > 1) add("Hit DPS", base.TotalDPS ?? 0, after.TotalDPS ?? 0, "pct");
  if ((base.Life ?? 0) > 1) add("Life", base.Life ?? 0, after.Life ?? 0, "abs");
  if ((base.EnergyShield ?? 0) > 50 || (after.EnergyShield ?? 0) > 50) add("Energy Shield", base.EnergyShield ?? 0, after.EnergyShield ?? 0, "abs");
  if (changed(base.Mana, after.Mana)) add("Mana", base.Mana ?? 0, after.Mana ?? 0, "abs");
  add("Effective Hit Pool", base.TotalEHP ?? 0, after.TotalEHP ?? 0, "pct");

  const resB = ELEMENTS.map(([, k]) => base[k] ?? 0);
  const resA = ELEMENTS.map(([, k]) => after[k] ?? 0);
  const resChanged = ELEMENTS.map(([, , short], i) => (resA[i] !== resB[i] ? `${short} ${sign(resA[i]! - resB[i]!)}${Math.abs(resA[i]! - resB[i]!)}` : "")).filter(Boolean);
  const resDir = resA.reduce((s, v, i) => s + (v - resB[i]!), 0);
  rows.push({
    label: "Res F/C/L/Ch",
    before: resB.join(" / "),
    after: resA.join(" / "),
    delta: resChanged.length ? resChanged.join(", ") : "0",
    dir: resDir > 0 ? 1 : resDir < 0 ? -1 : 0,
  });

  if ((base.EffectiveSpellSuppressionChance ?? 0) > 0 || (after.EffectiveSpellSuppressionChance ?? 0) > 0)
    add("Spell Suppression", base.EffectiveSpellSuppressionChance ?? 0, after.EffectiveSpellSuppressionChance ?? 0, "abs", "%");
  if (changed(base.EffectiveBlockChance, after.EffectiveBlockChance)) add("Block", base.EffectiveBlockChance ?? 0, after.EffectiveBlockChance ?? 0, "abs", "%");
  if (changed(base.EffectiveSpellBlockChance, after.EffectiveSpellBlockChance)) add("Spell Block", base.EffectiveSpellBlockChance ?? 0, after.EffectiveSpellBlockChance ?? 0, "abs", "%");
  if (changed(base.Armour, after.Armour)) add("Armour", base.Armour ?? 0, after.Armour ?? 0, "abs");
  if (changed(base.Evasion, after.Evasion)) add("Evasion", base.Evasion ?? 0, after.Evasion ?? 0, "abs");
  if (changed(base.EffectiveMovementSpeedMod, after.EffectiveMovementSpeedMod)) {
    const b = Math.round(((base.EffectiveMovementSpeedMod ?? 1) - 1) * 100);
    const a = Math.round(((after.EffectiveMovementSpeedMod ?? 1) - 1) * 100);
    add("Movement Speed", b, a, "abs", "%");
  }

  // ---- Warnings: thresholds matter more than percentages.
  const warnings: ImpactWarning[] = [];
  for (const r of result.unmetRequirements ?? []) {
    const name = { Str: "Strength", Dex: "Dexterity", Int: "Intelligence" }[r.attr];
    warnings.push({ text: `Not enough ${name}: ${Math.round(r.have)} of ${Math.round(r.need)} needed${r.from ? ` (for ${r.from})` : ""}.`, bad: true });
  }
  for (const [name, key] of ELEMENTS) {
    const b = base[key] ?? 0;
    const a = after[key] ?? 0;
    const overB = base[`${key}OverCap`] ?? 0;
    const capped = overB > 0 || (name !== "Chaos" && b >= 75);
    if (capped && a < b) warnings.push({ text: `${name} resistance drops below the cap: ${b}% → ${a}%.`, bad: true });
  }
  const supB = base.EffectiveSpellSuppressionChance ?? 0;
  const supA = after.EffectiveSpellSuppressionChance ?? 0;
  if (supB >= 100 && supA < 100) warnings.push({ text: `Spell Suppression drops below 100%: ${supA}%.`, bad: true });
  if ((after.LifeUnreserved ?? 1) <= 0 && (base.LifeUnreserved ?? 1) > 0) warnings.push({ text: "Your unreserved Life would drop below 1.", bad: true });
  if ((after.ManaUnreserved ?? 0) < 0 && (base.ManaUnreserved ?? 0) >= 0) warnings.push({ text: "Your mana reservation would go over 100%.", bad: true });

  if (sockets && sockets.groups.length) {
    const links = linkGroups(sockets.sockets);
    const biggestLink = Math.max(0, ...links);
    const totalSockets = links.reduce((s, n) => s + n, 0);
    const biggestGroup = sockets.groups.reduce((m, g) => (g.gems > m.gems ? g : m), sockets.groups[0]!);
    const totalGems = sockets.groups.reduce((s, g) => s + g.gems, 0);
    if (!sockets.sockets) warnings.push({ text: `This item has no sockets; your ${biggestGroup.label} gems are socketed in this slot.`, bad: true });
    else if (biggestGroup.gems > biggestLink)
      warnings.push({ text: `Your ${biggestGroup.label} setup needs ${biggestGroup.gems} linked sockets; this item's biggest link is ${biggestLink}.`, bad: true });
    else if (totalGems > totalSockets) warnings.push({ text: `You have ${totalGems} gems in this slot; this item has ${totalSockets} sockets.`, bad: true });
    else warnings.push({ text: `Sockets fit your gems (${sockets.sockets}). Check the colours.`, bad: false });
  }
  if (!warnings.some((w) => w.bad) && !(result.unmetRequirements ?? []).length) {
    warnings.unshift({ text: "All requirements still met.", bad: false });
  }

  const head = rows[0]!;
  const life = rows.find((r) => r.label === "Life");
  const summary = [`${head.label} ${head.delta}`, life && life.delta !== "0" ? `Life ${life.delta}` : ""].filter(Boolean).join(", ");
  return { slot: result.slot, replacing: result.replacing, rows, warnings, summary };
}

/** Picks the slot to show: the guide check's slot if PoB has it, else the best DPS change. */
export function pickSlot(cmp: PobCompare, preferred?: string): PobCompare["results"][number] | undefined {
  if (!cmp.results.length) return undefined;
  const byName = preferred ? cmp.results.find((r) => r.slot === preferred) : undefined;
  if (byName) return byName;
  const key = headlineDps(cmp.base).key;
  return [...cmp.results].sort((a, b) => (b.stats[key] ?? 0) - (a.stats[key] ?? 0))[0];
}
