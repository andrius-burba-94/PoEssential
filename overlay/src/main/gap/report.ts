import type { ConfigMeta, GapGem, GapGroup, GapItem, GapNodeGroups, GapSnapshot, GemOp, PobStats, WhatIf, WhatIfResult } from "../pob/engine.js";
import { headlineDps } from "../pob/impact.js";
import { gemView, type GemView } from "../gemCards.js";

/**
 * The guide gap report (docs/spec-guide-gap.md): what the guide stage has that the character
 * hasn't, each difference measured by adding it to the character on its own, and ranked.
 *
 * Pure, so it's tested without PoB: planGap / planSettings turn two build snapshots into
 * what-ifs, and assembleGap turns PoB's answers into the report.
 */

export type GapKind = "gear" | "jewel" | "flask" | "skill" | "newSkill" | "passives" | "ascendancy" | "smallPassives";

/** A change against a baseline: DPS, life and EHP as % of the baseline, life also in points. */
export interface GapDelta {
  dpsPct: number;
  lifePct: number;
  life: number;
  ehpPct: number;
}

/** A piece of a line, shown on hover: one missing mod, one gem difference. */
export interface GapPart {
  id: string;
  label: string;
  delta?: GapDelta;
  note?: string;
}

export interface GapLine {
  /** Stable across reports (closed gaps and skipped lines are kept by id). */
  id: string;
  kind: GapKind;
  title: string;
  subtitle?: string;
  slot?: string;
  nodeId?: number;
  delta: GapDelta;
  before: PobStats;
  after: PobStats;
  parts: GapPart[];
  notes: string[];
  /** For line actions: the guide's item, and its mods the character's item lacks. */
  guideItem?: { name?: string; base?: string; rarity?: string; raw: string };
  missingMods?: string[];
  /** PoE1: a missing guide stat the bench can add to the character's item (see actions.ts). */
  craft?: { label: string; name: string; affix: "prefix" | "suffix"; replacesCraft: boolean };
  /** The Item targets editor has this slot: the line can open it. */
  editSlot?: string;
  /** The trade site can search for the guide's item here (see actions.ts tradeQuery). */
  trade?: boolean;
  /** "Hunt this" can mark the slot (see actions.ts huntFor). */
  huntable?: boolean;
  /** Its picture (poess-art path, see itemArt.ts): the guide's item, or the skill's gem. */
  art?: string;
  /** The gems a skill line names (the guide's, then yours the guide doesn't use), for their hover cards. */
  gems?: GemView[];
}

export interface GapSetting {
  key: string;
  label: string;
  guide: string;
  yours: string;
  /** How much of the guide's own numbers this option is worth. */
  dpsPct: number;
  ehpPct: number;
}

export interface GapReport {
  ok: true;
  /** The DPS number the report ranks by (PoB output key) and its name. */
  dpsKey: string;
  dpsLabel: string;
  character: { label: string; level?: number; className?: string; ascendancy?: string; mainSkill?: string };
  guide: { label: string; level?: number; ascendancy?: string; mainSkill?: string };
  /** Yours, the guide with your settings (the fair target), and the guide as its author set it. */
  totals: { yours: PobStats; guide: PobStats; guideOwn: PobStats };
  /** The whole gap, guide (your settings) against yours. */
  total: GapDelta;
  settings: GapSetting[];
  /** Options that differ but are worth under 1%. */
  smallSettings: number;
  damage: GapLine[];
  defence: GapLine[];
  /** The part of the total the lines don't explain (changes interact). */
  other: { dpsPct: number; ehpPct: number };
  /** Passives the character has and the guide doesn't. */
  extraPassives: number;
  notes: string[];
  /** The two builds' main skills, which the notes name. */
  noteGems?: GemView[];
  errors: string[];
}

/** Lines and settings worth less than this (%) are left out. */
export const MIN_PCT = 1;
/** At most this many mods or gems are measured one by one per line. */
const MAX_PARTS = 8;

// ---- Items ----

/** "{crafted}{range:0.5}+20 to maximum Life" -> "+20 to maximum Life". */
const cleanMod = (line: string) => line.replace(/^(\{[^}]*\})+/, "").trim();
/** The mod with its numbers taken out, to find the same mod with other rolls. */
export const modTemplate = (line: string) => cleanMod(line).replace(/[+-]?\d+(\.\d+)?/g, "#").toLowerCase();

const FLAG_LINES = /^(Corrupted|Mirrored|Split|Unidentified|Fractured Item|Synthesised Item|Shaper Item|Elder Item|Crusader Item|Redeemer Item|Hunter Item|Warlord Item|Searing Exarch Item|Eater of Worlds Item)$/;

/** The explicit mod lines of an item in PoB's text form (after "Implicits: N" and its N lines). */
export function explicitMods(raw: string): string[] {
  const lines = raw.split(/\r?\n/).map((l) => l.trim());
  const at = lines.findIndex((l) => /^Implicits:\s*\d+$/.test(l));
  if (at < 0) return [];
  const n = Number(lines[at]!.split(":")[1]);
  return lines.slice(at + 1 + n).filter((l) => l && !FLAG_LINES.test(l));
}

/** The guide's mod lines the character's item doesn't have (same mod with lower rolls counts as missing). */
export function missingMods(guideRaw: string, charRaw?: string): string[] {
  const have = new Set((charRaw ? explicitMods(charRaw) : []).map(cleanMod));
  return explicitMods(guideRaw).filter((l) => !have.has(cleanMod(l)));
}

/**
 * The character's item with one guide mod added: replaces the character's line for the same mod
 * (a better roll), else adds the line.
 */
export function withMod(charRaw: string, guideLine: string): string {
  const lines = charRaw.split(/\r?\n/);
  const explicit = new Set(explicitMods(charRaw));
  const tpl = modTemplate(guideLine);
  const i = lines.findIndex((l) => explicit.has(l.trim()) && modTemplate(l) === tpl);
  if (i >= 0) lines[i] = cleanMod(guideLine);
  else lines.push(cleanMod(guideLine));
  return lines.join("\n");
}

const sameItem = (a: GapItem, b: GapItem) => {
  if (a.rarity === "UNIQUE" && b.rarity === "UNIQUE" && a.name && a.name === b.name) return true;
  const norm = (raw: string) => raw.split(/\r?\n/).filter((l) => !/^(Unique ID|Item Level|LevelReq):/.test(l.trim())).join("\n").trim();
  return norm(a.raw) === norm(b.raw);
};

/** PoB names unnamed crafted items "New Item": the base says more. */
const itemName = (i: GapItem) => (i.name && !/^New Item/.test(i.name) ? i.name : i.base ?? i.name);

const isFlaskSlot = (slot: string) => /^(Flask|Charm) \d/.test(slot);
const isRareOrMagic = (r?: string) => r === "RARE" || r === "MAGIC";

// ---- Gems ----

const gemKey = (g: Partial<GapGem>) => (g.gemId || g.name || g.nameSpec || "").toLowerCase();
const gemName = (g: Partial<GapGem>) => g.name || g.nameSpec || "a gem";

function matchGroup(guide: GapGroup, groups: GapGroup[]): GapGroup | undefined {
  const lead = guide.actives[0];
  return groups.find((g) => !g.fromItem && lead && g.actives.includes(lead))
    ?? groups.find((g) => !g.fromItem && g.actives.some((a) => guide.actives.includes(a)));
}

// ---- Plans ----

export interface PartPlan {
  id: string;
  label: string;
  whatIf: WhatIf;
  note?: string;
}

export interface LinePlan {
  gems?: GemView[];
  id: string;
  kind: GapKind;
  title: string;
  subtitle?: string;
  slot?: string;
  nodeId?: number;
  whatIf: WhatIf;
  parts: PartPlan[];
  notes: string[];
  guideItem?: GapLine["guideItem"];
  missingMods?: string[];
}

export interface GapPlan {
  lines: LinePlan[];
  notes: string[];
  /** Passives the character has and the guide doesn't. */
  extraPassives: number;
}

/** Every what-if to run on the character's PoB for a plan (lines first, then their parts). */
export function planWhatIfs(plan: GapPlan): WhatIf[] {
  return [...plan.lines.map((l) => l.whatIf), ...plan.lines.flatMap((l) => l.parts.map((p) => p.whatIf))];
}

function planItems(c: GapSnapshot, g: GapSnapshot, lines: LinePlan[], jewelsBySocket: Map<number, GapItem>): void {
  const mine = new Map(c.items.map((i) => [i.slot, i]));
  const allocated = new Set(c.nodes.map((n) => n.id));
  for (const gi of g.items) {
    if (gi.inactive) continue;
    // PoE2: only the weapon set the guide calculates with.
    if (gi.weaponSet && g.weaponSet && gi.weaponSet !== g.weaponSet) continue;
    const ci = mine.get(gi.slot);
    if (ci && sameItem(ci, gi)) continue;
    if (gi.nodeId) {
      // A jewel in a socket the character hasn't taken goes with that socket's passive group.
      if (!allocated.has(gi.nodeId)) {
        jewelsBySocket.set(gi.nodeId, gi);
        continue;
      }
    }
    const kind: GapKind = gi.nodeId ? "jewel" : isFlaskSlot(gi.slot) ? "flask" : "gear";
    const id = `${kind}:${gi.slot}`;
    const missing = isRareOrMagic(gi.rarity) ? missingMods(gi.raw, ci?.raw) : [];
    const parts: PartPlan[] = [];
    if (ci && isRareOrMagic(ci.rarity) && isRareOrMagic(gi.rarity)) {
      for (const [n, line] of missing.slice(0, MAX_PARTS).entries()) {
        parts.push({ id: `${id}#mod${n}`, label: cleanMod(line), whatIf: { id: `${id}#mod${n}`, item: { slot: gi.slot, raw: withMod(ci.raw, line) } } });
      }
    }
    lines.push({
      id, kind,
      title: gi.nodeId ? "Jewel" : gi.slot,
      subtitle: itemName(gi),
      slot: gi.slot,
      ...(gi.nodeId ? { nodeId: gi.nodeId } : {}),
      whatIf: { id, item: { slot: gi.slot, raw: gi.raw } },
      parts,
      notes: ci ? [] : ["You have nothing in this slot."],
      guideItem: { ...(itemName(gi) ? { name: itemName(gi) } : {}), ...(gi.base ? { base: gi.base } : {}), ...(gi.rarity ? { rarity: gi.rarity } : {}), raw: gi.raw },
      ...(missing.length ? { missingMods: missing.map(cleanMod) } : {}),
    });
  }
}

function planSkills(c: GapSnapshot, g: GapSnapshot, lines: LinePlan[], notes: string[]): void {
  const guideMain = g.groups[(g.mainGroup ?? 0) - 1];
  for (const gg of g.groups) {
    if (!gg.enabled || gg.fromItem || !gg.gems.length || !gg.actives.length) continue;
    const cg = matchGroup(gg, c.groups);
    const lead = gg.actives[0]!;
    if (!cg) {
      // The guide's main skill isn't the character's: adding it changes nothing they use.
      if (gg === guideMain) continue;
      const id = `newSkill:${lead}`;
      lines.push({
        id, kind: "newSkill", title: `Add ${lead}`,
        subtitle: gg.gems.map(gemName).join(", "),
        whatIf: { id, gems: [{ op: "addGroup", label: gg.label ?? lead, gems: gg.gems }] },
        gems: gg.gems.map(gemView),
        parts: [], notes: [],
      });
      continue;
    }
    const id = `skill:${lead}`;
    const parts: PartPlan[] = [];
    const theirs = new Map(cg.gems.map((gem, i) => [gemKey(gem), { gem, index: i + 1 }]));
    for (const gem of gg.gems) {
      const have = theirs.get(gemKey(gem));
      let op: GemOp | undefined;
      let label = "";
      if (!have) {
        op = { op: "add", group: cg.index, gem };
        label = `Add ${gemName(gem)}${gem.level ? ` (level ${gem.level})` : ""}`;
      } else {
        const lvl = (gem.level ?? 0) > (have.gem.level ?? 0);
        const q = (gem.quality ?? 0) > (have.gem.quality ?? 0);
        if (lvl || q) {
          op = { op: "set", group: cg.index, gem: have.index, ...(lvl ? { level: gem.level } : {}), ...(q ? { quality: gem.quality } : {}) };
          label = [
            gemName(gem),
            lvl ? `level ${have.gem.level ?? 0} → ${gem.level}` : "",
            q ? `quality ${have.gem.quality ?? 0} → ${gem.quality}` : "",
          ].filter(Boolean).join(", ");
        }
      }
      if (op && parts.length < MAX_PARTS) parts.push({ id: `${id}#${parts.length}`, label, whatIf: { id: `${id}#${parts.length}`, gems: [op] } });
    }
    const guideKeys = new Set(gg.gems.map(gemKey));
    const extraGems = cg.gems.filter((gem) => !guideKeys.has(gemKey(gem)));
    const extra = extraGems.map(gemName);
    if (!parts.length && !extra.length) continue;
    lines.push({
      id, kind: "skill", title: `${lead} setup`,
      subtitle: gg.gems.map(gemName).join(", "),
      whatIf: { id, gems: [{ op: "replaceGroup", group: cg.index, gems: gg.gems }] },
      gems: [...gg.gems, ...extraGems].map(gemView),
      parts,
      notes: extra.length ? [`The guide doesn't use: ${extra.join(", ")}.`] : [],
    });
  }
  const theirSkills = new Set(c.groups.flatMap((x) => x.actives));
  if (g.mainSkill && c.mainSkill && g.mainSkill !== c.mainSkill && !theirSkills.has(g.mainSkill)) {
    notes.push(`Your main skill is ${c.mainSkill}, the guide's is ${g.mainSkill}: damage gaps compare different skills.`);
  }
}

function planPassives(c: GapSnapshot, g: GapSnapshot, ng: GapNodeGroups, lines: LinePlan[], notes: string[], jewelsBySocket: Map<number, GapItem>): void {
  const sets: Record<string, number> = {};
  for (const n of g.nodes) if (n.set) sets[String(n.id)] = n.set;
  const options: Record<string, number> = {};
  for (const n of g.nodes) if (n.option) options[String(n.id)] = n.option;
  const nodes = (ids: number[]) => ({ ids, ...(Object.keys(sets).length ? { sets } : {}), ...(Object.keys(options).length ? { options } : {}) });
  let otherAscendancy = 0;
  // Each missing passive counts once: in the first (shortest) group whose way takes it. A notable on
  // another notable's way is part of that group.
  const taken = new Set<number>();
  const headName = new Map(ng.groups.map((g) => [g.head, g.name]));
  for (const grp of ng.groups) {
    if (grp.ascendancy && grp.ascendancy !== c.ascendancy) {
      otherAscendancy++;
      continue;
    }
    if (taken.has(grp.head)) continue;
    const own = grp.nodes.filter((id) => !taken.has(id));
    for (const id of own) taken.add(id);
    const kind: GapKind = grp.ascendancy ? "ascendancy" : "passives";
    const id = `${kind}:${grp.head}`;
    const onWay = own.length - 1;
    const jewel = jewelsBySocket.get(grp.head);
    const name = grp.name ?? (grp.type === "J" ? "Jewel socket" : "Passive");
    const lineNotes = [`Needs ${own.length} point${own.length === 1 ? "" : "s"}.`];
    const shared = grp.nodes.length - own.length;
    if (shared > 0) lineNotes.push(`Its way in also goes through ${shared} passive${shared === 1 ? "" : "s"} counted on another line.`);
    const alongTheWay = own.filter((n) => n !== grp.head && headName.has(n)).map((n) => headName.get(n)).filter(Boolean);
    if (alongTheWay.length) lineNotes.push(`On the way: ${alongTheWay.join(", ")}.`);
    if (!grp.reached) lineNotes.push("The guide's passives don't connect it to your tree.");
    lines.push({
      id, kind,
      title: `${name}${jewel ? ` + ${itemName(jewel) ?? "jewel"}` : ""}${onWay > 0 ? ` + ${onWay} on the way` : ""}`,
      nodeId: grp.head,
      whatIf: { id, nodes: nodes(own), ...(jewel ? { item: { slot: jewel.slot, raw: jewel.raw } } : {}) },
      parts: [],
      notes: lineNotes,
    });
  }
  const rest = ng.rest.filter((id) => !taken.has(id));
  if (rest.length) {
    lines.push({
      id: "smallPassives", kind: "smallPassives",
      title: `${rest.length} other small passive${rest.length === 1 ? "" : "s"}`,
      whatIf: { id: "smallPassives", nodes: nodes(rest) },
      parts: [], notes: [],
    });
  }
  if (otherAscendancy && g.ascendancy !== c.ascendancy) {
    notes.push(`The guide is ${g.ascendancy ?? "another ascendancy"} and you're ${c.ascendancy ?? "not ascended"}: its ascendancy passives are left out.`);
  }
  if (ng.masteries.length) {
    notes.push(`${ng.masteries.length} master${ng.masteries.length === 1 ? "y" : "ies"} the guide takes aren't counted: their effect is picked in Path of Building.`);
  }
}

/** What-ifs on the character's PoB: every gear, skill and passive difference, one at a time. */
export function planGap(c: GapSnapshot, g: GapSnapshot, ng: GapNodeGroups): GapPlan {
  const lines: LinePlan[] = [];
  const notes: string[] = [];
  const jewelsBySocket = new Map<number, GapItem>();
  planItems(c, g, lines, jewelsBySocket);
  planSkills(c, g, lines, notes);
  planPassives(c, g, ng, lines, notes, jewelsBySocket);
  return { lines, notes, extraPassives: ng.extra.length };
}

// ---- PoB settings (run on the guide's PoB) ----

export interface SettingPlan {
  key: string;
  label: string;
  guide: string;
  yours: string;
  whatIf: WhatIf;
}

export const FAIR_ID = "guide-with-your-settings";

function describeValue(v: unknown, meta?: ConfigMeta): string {
  if (v === undefined) return meta?.type === "check" ? "Off" : "Not set";
  if (v === true) return "On";
  if (v === false) return "Off";
  return meta?.value ?? String(v);
}

/** The guide with the character's settings (the fair target), and with each option the character sets differently. */
export function planSettings(c: GapSnapshot, g: GapSnapshot): { whatIfs: WhatIf[]; settings: SettingPlan[] } {
  const keys = new Set([...Object.keys(g.config), ...Object.keys(c.config)]);
  const settings: SettingPlan[] = [];
  for (const key of [...keys].sort()) {
    const gv = g.config[key];
    const cv = c.config[key];
    if (gv === cv) continue;
    // An unticked box and a missing one are the same.
    if ((gv === undefined || gv === false) && (cv === undefined || cv === false)) continue;
    const meta = g.configMeta?.[key] ?? c.configMeta?.[key];
    const label = (meta?.label ?? key).replace(/:$/, "");
    const id = `setting:${key}`;
    settings.push({
      key, label,
      guide: describeValue(gv, g.configMeta?.[key] ?? meta),
      yours: describeValue(cv, c.configMeta?.[key] ?? meta),
      whatIf: { id, config: cv === undefined ? { unset: [key] } : { set: { [key]: cv } } },
    });
  }
  return { whatIfs: [{ id: FAIR_ID, config: { replace: c.config } }, ...settings.map((s) => s.whatIf)], settings };
}

// ---- The report ----

const ratio = (b: number, a: number) => (b > 0 ? ((a - b) / b) * 100 : a > 0 ? 100 : 0);

export function deltaOf(before: PobStats, after: PobStats, dpsKey: string): GapDelta {
  const life = (s: PobStats) => s.Life ?? 0;
  return {
    dpsPct: ratio(before[dpsKey] ?? 0, after[dpsKey] ?? 0),
    lifePct: ratio(life(before), life(after)),
    life: life(after) - life(before),
    ehpPct: ratio(before.TotalEHP ?? 0, after.TotalEHP ?? 0),
  };
}

/** Defence ranks by EHP: more life with fewer resistances isn't a gain. */
const defenceScore = (d: GapDelta) => d.ehpPct;

export interface AssembleInput {
  character: GapSnapshot;
  guide: GapSnapshot;
  labels: { character: string; guide: string };
  plan: GapPlan;
  settings: SettingPlan[];
  /** The character's PoB answers, by what-if id. */
  charResults: Map<string, WhatIfResult>;
  /** The guide's PoB answers (the fair target and the settings), by what-if id. */
  guideResults: Map<string, WhatIfResult>;
  /** Notes from running (a build that failed to load…). */
  notes?: string[];
}

export function assembleGap(input: AssembleInput): GapReport {
  const { character: c, guide: g, plan } = input;
  const yours = c.stats ?? {};
  const guideOwn = g.stats ?? {};
  const fair = input.guideResults.get(FAIR_ID);
  const guideFair = fair?.ok && fair.stats ? fair.stats : guideOwn;
  const headline = headlineDps(yours).value > 0 ? headlineDps(yours) : headlineDps(guideFair);
  const dpsKey = headline.key;
  const errors: string[] = [];
  if (fair && !fair.ok) errors.push(`The guide with your settings: ${fair.error}`);

  const settings: GapSetting[] = [];
  let smallSettings = 0;
  for (const s of input.settings) {
    const r = input.guideResults.get(s.whatIf.id);
    if (!r?.ok || !r.stats) continue;
    // What the guide's numbers owe to this option: the guide as set, against the option as yours.
    const d = deltaOf(r.stats, guideOwn, dpsKey);
    if (Math.abs(d.dpsPct) < MIN_PCT && Math.abs(d.ehpPct) < MIN_PCT) {
      smallSettings++;
      continue;
    }
    settings.push({ key: s.key, label: s.label, guide: s.guide, yours: s.yours, dpsPct: d.dpsPct, ehpPct: d.ehpPct });
  }
  settings.sort((a, b) => Math.max(Math.abs(b.dpsPct), Math.abs(b.ehpPct)) - Math.max(Math.abs(a.dpsPct), Math.abs(a.ehpPct)));

  const lines: GapLine[] = [];
  for (const lp of plan.lines) {
    const r = input.charResults.get(lp.whatIf.id);
    if (!r?.ok || !r.stats) {
      if (r?.error) errors.push(`${lp.title}: ${r.error}`);
      continue;
    }
    const before = r.base ?? yours;
    const parts: GapPart[] = [];
    for (const pp of lp.parts) {
      const pr = input.charResults.get(pp.whatIf.id);
      if (!pr?.ok || !pr.stats) continue;
      parts.push({ id: pp.id, label: pp.label, delta: deltaOf(pr.base ?? yours, pr.stats, dpsKey), ...(pp.note ? { note: pp.note } : {}) });
    }
    parts.sort((a, b) => (b.delta?.dpsPct ?? 0) + defenceScore(b.delta!) - ((a.delta?.dpsPct ?? 0) + defenceScore(a.delta!)));
    const notes = [...lp.notes];
    if (r.unknownGems?.length) notes.push(`Path of Building doesn't know: ${r.unknownGems.join(", ")}.`);
    lines.push({
      id: lp.id, kind: lp.kind, title: lp.title,
      ...(lp.subtitle ? { subtitle: lp.subtitle } : {}),
      ...(lp.slot ? { slot: lp.slot } : {}),
      ...(lp.nodeId ? { nodeId: lp.nodeId } : {}),
      delta: deltaOf(before, r.stats, dpsKey),
      before, after: r.stats, parts, notes,
      ...(lp.guideItem ? { guideItem: lp.guideItem } : {}),
      ...(lp.missingMods ? { missingMods: lp.missingMods } : {}),
      ...(lp.gems ? { gems: lp.gems } : {}),
    });
  }

  const damage = lines.filter((l) => l.delta.dpsPct >= MIN_PCT).sort((a, b) => b.delta.dpsPct - a.delta.dpsPct);
  const defence = lines.filter((l) => defenceScore(l.delta) >= MIN_PCT).sort((a, b) => b.delta.ehpPct - a.delta.ehpPct || b.delta.life - a.delta.life);
  const total = deltaOf(yours, guideFair, dpsKey);
  const sum = (ls: GapLine[], f: (d: GapDelta) => number) => ls.reduce((a, l) => a + f(l.delta), 0);

  return {
    ok: true,
    dpsKey,
    dpsLabel: headline.label,
    character: { label: input.labels.character, ...pickDefined({ level: c.level, className: c.className, ascendancy: c.ascendancy, mainSkill: c.mainSkill }) },
    guide: { label: input.labels.guide, ...pickDefined({ level: g.level, ascendancy: g.ascendancy, mainSkill: g.mainSkill }) },
    totals: { yours, guide: guideFair, guideOwn },
    total,
    settings, smallSettings,
    damage, defence,
    // Only meaningful when the guide is ahead: then it's what the lines don't explain.
    other: {
      dpsPct: total.dpsPct > 0 ? total.dpsPct - sum(damage, (d) => d.dpsPct) : 0,
      ehpPct: total.ehpPct > 0 ? total.ehpPct - sum(defence, (d) => d.ehpPct) : 0,
    },
    extraPassives: plan.extraPassives,
    notes: [...plan.notes, ...(input.notes ?? [])],
    noteGems: [g, c].flatMap((b) => b.groups.flatMap((x) => x.gems).filter((x) => !x.support && b.mainSkill && gemName(x) === b.mainSkill).slice(0, 1)).map(gemView),
    errors,
  };
}

function pickDefined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---- Closed since last time ----

export interface ClosedGap {
  id: string;
  title: string;
  /** What it was worth in the earlier report. */
  dpsPct: number;
  ehpPct: number;
  closedAt: string;
}

/** Lines that were worth at least MIN_PCT in the earlier report and aren't now. */
export function closedGaps(prev: Pick<GapReport, "damage" | "defence"> | undefined, next: Pick<GapReport, "damage" | "defence">, now: string): ClosedGap[] {
  if (!prev) return [];
  const still = new Set([...next.damage, ...next.defence].map((l) => l.id));
  const seen = new Set<string>();
  const out: ClosedGap[] = [];
  for (const l of [...prev.damage, ...prev.defence]) {
    if (seen.has(l.id) || still.has(l.id)) continue;
    seen.add(l.id);
    out.push({ id: l.id, title: l.title, dpsPct: l.delta.dpsPct, ehpPct: l.delta.ehpPct, closedAt: now });
  }
  return out;
}
