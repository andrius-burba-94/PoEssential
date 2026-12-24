import type { PobStats } from "../pob/engine.js";
import { headlineDps } from "../pob/impact.js";
import { deltaOf, type GapDelta } from "../gap/report.js";
import type { GemView } from "../gemCards.js";
import type { DataChange } from "./data.js";
import { describeChange, type ChangePoint } from "./describe.js";

/**
 * The patch impact report (docs/spec-patch-impact.md), real numbers: the same build in the old
 * and the new Path of Building gives the total; each changed definition the build uses, put back
 * to its old version inside the new engine, gives its own line. What the lines don't explain
 * (PoB's calculation code, changes that work together) is "Other". Pure, so it's tested without PoB.
 */

export type PatchLineKind = "skill" | "base" | "unique" | "passive" | "misc" | "removed";

export interface PatchLine {
  id: string;
  kind: PatchLineKind;
  name: string;
  /** What changed in its definition, old and new side by side (a few lines). */
  changes: { old?: string; new?: string }[];
  /** The same, in plain words (describe.ts). */
  points: ChangePoint[];
  /** What this change does to the build: positive is a buff. */
  delta: GapDelta;
  /** The build with the old definition put back, and as it is now. */
  before: PobStats;
  after: PobStats;
  /** Its picture (poess-art path): a skill's gem, an item base's or a unique's art. */
  art?: string;
  /** A skill's gem as the build has it, for its hover card. */
  gem?: GemView;
}

export interface PatchReport {
  ok: true;
  game: "poe1" | "poe2";
  oldVersion: string;
  newVersion: string;
  /** Whose build: the player's character or the guide's stage. */
  source: "character" | "guide";
  label: string;
  dpsKey: string;
  dpsLabel: string;
  totals: { before: PobStats; after: PobStats };
  total: GapDelta;
  /** Changes worth at least MIN_PCT on DPS, life or EHP, biggest first. */
  lines: PatchLine[];
  /** Changed definitions this build uses that don't move its numbers, and what changed in them. */
  noEffect: { kind: PatchLineKind; name: string; points: ChangePoint[]; changes: { old?: string; new?: string }[]; gem?: GemView }[];
  /** What the lines don't explain: PoB's own calculation changes and changes that work together. */
  other: { dpsPct: number; lifePct: number; ehpPct: number };
  /** PoB's code files that changed (shown with "Other"). */
  codeFiles: string[];
  errors: string[];
}

/** Lines worth less than this (%) on every number count as "no effect". */
export const MIN_PCT = 0.1;

export interface PassiveChange {
  node: number;
  name: string;
  oldSd: string[];
  newSd: string[];
}

export interface PatchInput {
  game: "poe1" | "poe2";
  oldVersion: string;
  newVersion: string;
  source: "character" | "guide";
  label: string;
  /** The build's numbers in the old and the new PoB. */
  oldStats: PobStats;
  newStats: PobStats;
  dataChanges: DataChange[];
  /** The build's gems by the skill they grant (a data change's id). */
  gems?: Map<string, GemView>;
  passiveChanges: PassiveChange[];
  /** Data/Misc.lua (the game's numbers) changed. */
  miscChanged: boolean;
  /** Put-back results from the new engine, by id (see putBackList). */
  putBack: Map<string, { ok: boolean; error?: string; stats?: PobStats }>;
  /** Passives the build had that the new tree no longer has, and the old build without them. */
  removed?: { names: string[]; without?: PobStats; error?: string };
  codeFiles: string[];
}

/** The ids the report uses for each put-back (and the putBack call's list is built from them). */
export const lineId = {
  data: (c: Pick<DataChange, "kind" | "id">) => `${c.kind}:${c.id}`,
  passive: (node: number) => `passive:${node}`,
  misc: "misc",
};

/** Passives whose stat lines differ between the two trees (allocated in both). */
export function passiveChanges(oldNodes: Record<string, { name?: string; sd: string[] }>, newNodes: Record<string, { name?: string; sd: string[] }>): { changed: PassiveChange[]; removed: { node: number; name: string }[] } {
  const changed: PassiveChange[] = [];
  const removed: { node: number; name: string }[] = [];
  for (const [id, o] of Object.entries(oldNodes)) {
    const n = newNodes[id];
    if (!n) removed.push({ node: Number(id), name: o.name ?? `Passive ${id}` });
    else if (o.sd.join("\n") !== n.sd.join("\n")) changed.push({ node: Number(id), name: n.name ?? o.name ?? `Passive ${id}`, oldSd: o.sd, newSd: n.sd });
  }
  return { changed, removed };
}

/** Lines that differ between two lists of stat lines. */
function sdChanges(a: string[], b: string[]): { old?: string; new?: string }[] {
  const gone = a.filter((l) => !b.includes(l));
  const added = b.filter((l) => !a.includes(l));
  return Array.from({ length: Math.max(gone.length, added.length) }, (_, i) => ({
    ...(gone[i] !== undefined ? { old: gone[i] } : {}),
    ...(added[i] !== undefined ? { new: added[i] } : {}),
  })).slice(0, 8);
}

const worth = (d: GapDelta) => Math.max(Math.abs(d.dpsPct), Math.abs(d.lifePct), Math.abs(d.ehpPct));

export function assemblePatch(input: PatchInput): PatchReport {
  const { oldStats, newStats } = input;
  const headline = headlineDps(newStats).value > 0 ? headlineDps(newStats) : headlineDps(oldStats);
  const dpsKey = headline.key;
  const errors: string[] = [];
  const lines: PatchLine[] = [];
  const noEffect: PatchReport["noEffect"] = [];

  const add = (id: string, kind: PatchLineKind, name: string, changes: PatchLine["changes"], points: ChangePoint[], gem?: GemView) => {
    const r = input.putBack.get(id);
    if (!r) return;
    if (!r.ok || !r.stats) {
      errors.push(`${name}: ${r.error ?? "couldn't be measured"}`);
      return;
    }
    // This change: the build with the old definition, against the build now.
    const delta = deltaOf(r.stats, newStats, dpsKey);
    if (worth(delta) < MIN_PCT) noEffect.push({ kind, name, points, changes, ...(gem ? { gem } : {}) });
    else lines.push({ id, kind, name, changes, points, delta, before: r.stats, after: newStats, ...(gem ? { gem } : {}) });
  };
  for (const c of input.dataChanges) add(lineId.data(c), c.kind, c.name, c.lines, describeChange(c.kind, c.old.text, c.new.text), c.kind === "skill" ? input.gems?.get(c.id) : undefined);
  for (const p of input.passiveChanges) add(lineId.passive(p.node), "passive", p.name, sdChanges(p.oldSd, p.newSd), describeChange("passive", p.oldSd.join("\n"), p.newSd.join("\n")));
  if (input.miscChanged) add(lineId.misc, "misc", "The game's numbers (life per level, monster stats, constants)", [], [{ note: "Base numbers the game uses everywhere: life and mana per level, monster damage and defences, and other constants" }]);

  if (input.removed?.names.length) {
    if (input.removed.without) {
      // What those passives were worth in the old version: losing them is part of the total.
      const delta = deltaOf(oldStats, input.removed.without, dpsKey);
      lines.push({
        id: "removed",
        kind: "removed",
        name: `${input.removed.names.length} passive${input.removed.names.length === 1 ? "" : "s"} no longer exist: refund and reallocate`,
        changes: input.removed.names.slice(0, 12).map((n) => ({ old: n })),
        points: input.removed.names.slice(0, 12).map((n) => ({ was: n })),
        delta,
        before: oldStats,
        after: input.removed.without,
      });
    } else if (input.removed.error) errors.push(`Passives that no longer exist: ${input.removed.error}`);
  }

  lines.sort((a, b) => worth(b.delta) - worth(a.delta));
  const total = deltaOf(oldStats, newStats, dpsKey);
  const sum = (f: (d: GapDelta) => number) => lines.reduce((s, l) => s + f(l.delta), 0);
  return {
    ok: true,
    game: input.game,
    oldVersion: input.oldVersion,
    newVersion: input.newVersion,
    source: input.source,
    label: input.label,
    dpsKey,
    dpsLabel: headline.label,
    totals: { before: oldStats, after: newStats },
    total,
    lines,
    noEffect,
    other: {
      dpsPct: total.dpsPct - sum((d) => d.dpsPct),
      lifePct: total.lifePct - sum((d) => d.lifePct),
      ehpPct: total.ehpPct - sum((d) => d.ehpPct),
    },
    codeFiles: input.codeFiles,
    errors,
  };
}

/** PoB's code files (Modules/, Classes/) that differ between two manifests' file lists. */
export function changedCodeFiles(oldManifest: string, newManifest: string): string[] {
  const read = (m: string) => new Map([...m.matchAll(/<File name="([^"]+)"[^>]*sha1="([0-9a-f]+)"/g)].map((x) => [x[1]!, x[2]!]));
  const a = read(oldManifest);
  const b = read(newManifest);
  return [...b.entries()]
    .filter(([name, sha]) => /^(Modules|Classes)\/[^/]+\.lua$/.test(name) && a.get(name) !== sha)
    .map(([name]) => name.replace(/^(Modules|Classes)\//, "").replace(/\.lua$/, ""))
    .sort();
}
