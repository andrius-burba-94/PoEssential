/**
 * What changed in one definition, in plain words, for the patch impact report
 * (docs/spec-patch-impact.md). Unique and passive lines are already the game's own words, so they
 * are shown as "was → now". Skills and item bases are Path of Building's Lua tables: each kind of
 * line they have is read into a short sentence, and what isn't recognised is counted. The raw lines
 * stay in the report for anyone who wants them.
 */

export type DescribeKind = "skill" | "base" | "unique" | "passive";

/** One change: a line that became another (was/now), one that went or came, or a sentence. */
export interface ChangePoint {
  was?: string;
  now?: string;
  note?: string;
}

const MAX_POINTS = 6;

/** "base_skill_effect_duration" -> "skill effect duration"; GGG's "+%" is "% increased". */
export function statWords(id: string): string {
  return id
    .replace(/_\+%/g, " % increased")
    .replace(/_%/g, " %")
    .replace(/_/g, " ")
    .replace(/^(base|skill) /, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** "additionalAttackTime" -> "additional attack time", "MeleeSingleTarget" -> "melee single target". */
export function camelWords(id: string): string {
  return id
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .trim();
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim().replace(/,\s*$/, ""))
    .filter((l) => l && l !== "{" && l !== "}" && l !== "},");

/** The game's text without PoB's markers ("{variant:3}", "{tags:attack}"). */
const plain = (l: string) => l.replace(/^(\{[^}]*\})+/, "").trim();
/** A line with its numbers taken out, to pair "(25-50)% increased X" with "50% increased X". */
const shape = (l: string) => l.replace(/\(?[-+]?\d+(\.\d+)?(-\d+(\.\d+)?)?\)?/g, "#");

/** Unique mods and passive stats: the same line with new numbers, or lines that went or came. */
function describeText(gone: string[], added: string[]): ChangePoint[] {
  const out: ChangePoint[] = [];
  const left = added.map(plain).filter(Boolean);
  for (const g of gone.map(plain).filter(Boolean)) {
    const i = left.findIndex((a) => shape(a) === shape(g));
    if (i >= 0) {
      out.push({ was: g, now: left[i]! });
      left.splice(i, 1);
    } else out.push({ was: g });
  }
  for (const a of left) out.push({ now: a });
  return out;
}

/** `{ "stat_id", 0.5, … }` (a skill's constant stat) or a bare `"stat_id"` flag. */
function statLine(l: string): { id: string; value?: string } | undefined {
  const m = /^\{\s*"([^"]+)"\s*(?:,\s*(-?[\d.]+))?/.exec(l);
  if (m) return { id: m[1]!, ...(m[2] !== undefined ? { value: m[2] } : {}) };
  const f = /^"([a-z0-9_+%]+)"$/.exec(l);
  return f ? { id: f[1]! } : undefined;
}

/** `[12] = { … }`: a gem level's row (numbers in order, then named ones). */
function levelLine(l: string): { level: number; named: Map<string, string>; values: string[] } | undefined {
  const m = /^\[(\d+)\]\s*=\s*\{(.*)\}$/.exec(l);
  if (!m) return undefined;
  const named = new Map<string, string>();
  let body = m[2]!;
  // Named numbers, nested ones too (cost = { Mana = 5 } gives "Mana").
  for (const x of body.matchAll(/([A-Za-z_]\w*)\s*=\s*(-?[\d.]+)/g)) named.set(x[1]!, x[2]!);
  body = body.replace(/[A-Za-z_]\w*\s*=\s*\{[^}]*\}/g, "").replace(/[A-Za-z_]\w*\s*=\s*[^,]+/g, "");
  const values = [...body.matchAll(/-?\d+(\.\d+)?/g)].map((x) => x[0]);
  return { level: Number(m[1]), named, values };
}

/** `key = value`: a field of the definition. */
function fieldLine(l: string): { key: string; value: string } | undefined {
  const m = /^([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(l);
  return m ? { key: m[1]!, value: m[2]! } : undefined;
}

/** The names in a set-like field: skill types, tags, a variant list. */
function setOf(key: string, value: string): string[] | undefined {
  if (key === "skillTypes" || key === "addSkillTypes" || key === "excludeSkillTypes" || key === "requireSkillTypes")
    return [...value.matchAll(/SkillType\.(\w+)/g)].map((x) => camelWords(x[1]!));
  if (key === "tags") return [...value.matchAll(/(\w+)\s*=\s*true/g)].map((x) => x[1]!.replace(/_/g, " "));
  if (key === "variantList") return [...value.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1]!);
  return undefined;
}

const FIELD_NAMES: Record<string, string> = {
  skillTypes: "Skill types",
  addSkillTypes: "Skill types it adds",
  excludeSkillTypes: "Skills it can't support",
  requireSkillTypes: "Skills it can support",
  tags: "Tags",
  variantList: "Variants",
  description: "Its description",
  implicit: "Its implicit",
  name: "Its name",
  baseTypeName: "Its name",
  castTime: "Cast time",
  baseEffectiveness: "Base effectiveness",
  incrementalEffectiveness: "Effectiveness per level",
  statDescriptionScope: "How its stats are worded",
  color: "Its colour",
  req: "Its requirements",
};
const fieldName = (key: string) => FIELD_NAMES[key] ?? camelWords(key).replace(/^./, (c) => c.toUpperCase());
const list = (xs: string[]) => (xs.length > 4 ? `${xs.slice(0, 4).join(", ")} and ${xs.length - 4} more` : xs.join(", "));
const num = /^-?[\d.]+$/;

/** `{ PhysicalMin = 10, AttackRateBase = 1.2 }` against its new version: ": physical min 10 → 12, …". */
function tableDiff(a: string, b: string): string | undefined {
  const named = (v: string) => new Map([...v.matchAll(/([A-Za-z_]\w*)\s*=\s*(-?[\d.]+)/g)].map((x) => [x[1]!, x[2]!]));
  const A = named(a), B = named(b);
  if (!A.size && !B.size) return undefined;
  const bits: string[] = [];
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const x = A.get(k), y = B.get(k);
    if (x !== y) bits.push(`${camelWords(k)} ${x ?? "none"} → ${y ?? "none"}`);
  }
  return bits.length ? `: ${list(bits)}` : undefined;
}

/** Skill and base data (Lua): each recognised kind of line as a sentence. */
function describeData(gone: string[], added: string[]): ChangePoint[] {
  const out: ChangePoint[] = [];
  let other = 0;

  // Constant stats and flags, paired by their id.
  const stats = (ls: string[]) => new Map(ls.map(statLine).filter((x): x is NonNullable<typeof x> => !!x).map((x) => [x.id, x.value]));
  const sg = stats(gone), sa = stats(added);
  for (const [id, v] of sg) {
    if (sa.has(id)) {
      const n = sa.get(id);
      if (v !== n) out.push({ note: `${statWords(id)}: ${v ?? "on"} → ${n ?? "on"}` });
    } else out.push({ note: `No longer has ${statWords(id)}${v !== undefined ? ` (${v})` : ""}` });
  }
  for (const [id, v] of sa) if (!sg.has(id)) out.push({ note: `Now has ${statWords(id)}${v !== undefined ? ` (${v})` : ""}` });

  // Gem level rows, paired by level: which numbers moved, over which levels.
  const levels = (ls: string[]) => new Map(ls.map(levelLine).filter((x): x is NonNullable<typeof x> => !!x).map((x) => [x.level, x]));
  const lg = levels(gone), la = levels(added);
  const lvls = [...new Set([...lg.keys(), ...la.keys()])].sort((a, b) => a - b);
  if (lvls.length) {
    const came = new Set<string>(), went = new Set<string>(), moved = new Set<string>();
    let values = false;
    for (const lv of lvls) {
      const a = lg.get(lv), b = la.get(lv);
      if (!a || !b) continue;
      for (const [k, v] of b.named) if (!a.named.has(k)) came.add(camelWords(k));
      else if (a.named.get(k) !== v) moved.add(camelWords(k));
      for (const k of a.named.keys()) if (!b.named.has(k)) went.add(camelWords(k));
      if (a.values.join() !== b.values.join()) values = true;
    }
    const what = [
      ...(values ? ["its stat values"] : []),
      ...[...moved].map((k) => k),
      ...(came.size ? [`new: ${list([...came])}`] : []),
      ...(went.size ? [`removed: ${list([...went])}`] : []),
    ];
    const span = lvls.length === 1 ? `level ${lvls[0]}` : `levels ${lvls[0]}–${lvls[lvls.length - 1]}`;
    out.push({ note: `Numbers per gem level changed (${span})${what.length ? `: ${what.join("; ")}` : ""}` });
  }

  // Fields, paired by name.
  const fields = (ls: string[]) => new Map(ls.filter((l) => !statLine(l) && !levelLine(l)).map(fieldLine).filter((x): x is NonNullable<typeof x> => !!x).map((x) => [x.key, x.value]));
  const fg = fields(gone), fa = fields(added);
  for (const key of new Set([...fg.keys(), ...fa.keys()])) {
    const a = fg.get(key), b = fa.get(key);
    const label = fieldName(key);
    const sa2 = a !== undefined ? setOf(key, a) : undefined, sb = b !== undefined ? setOf(key, b) : undefined;
    if (sa2 || sb) {
      const plus = (sb ?? []).filter((x) => !(sa2 ?? []).includes(x)), minus = (sa2 ?? []).filter((x) => !(sb ?? []).includes(x));
      const bits = [...(plus.length ? [`added ${list(plus)}`] : []), ...(minus.length ? [`removed ${list(minus)}`] : [])];
      out.push({ note: `${label}: ${bits.length ? bits.join("; ") : "reordered"}` });
    } else if (key === "description") out.push({ note: "Its description was reworded" });
    else if (key === "implicit") out.push({ note: "Its implicit text changed" });
    else if (a !== undefined && b !== undefined && num.test(a) && num.test(b)) out.push({ note: `${label}: ${a} → ${b}` });
    else if (a === "true" || b === "true") out.push({ note: b === "true" ? `Now marked as ${camelWords(key)}` : `No longer marked as ${camelWords(key)}` });
    else if (a === undefined) out.push({ note: `${label} added` });
    else if (b === undefined) out.push({ note: `${label} removed` });
    else out.push({ note: `${label}${tableDiff(a, b) ?? " changed"}` });
  }

  for (const l of [...gone, ...added]) if (!statLine(l) && !levelLine(l) && !fieldLine(l)) other++;
  if (other) out.push({ note: `${other} other line${other === 1 ? "" : "s"} of Path of Building's data changed` });
  return out;
}

/** What changed between two versions of a definition, at most MAX_POINTS points (the last says how many more). */
export function describeChange(kind: DescribeKind, oldText: string, newText: string, max = MAX_POINTS): ChangePoint[] {
  const A = lines(oldText), B = lines(newText);
  const inA = new Set(A), inB = new Set(B);
  const gone = A.filter((l) => !inB.has(l));
  const added = B.filter((l) => !inA.has(l));
  if (!gone.length && !added.length) return [];
  const points = kind === "unique" || kind === "passive" ? describeText(gone, added) : describeData(gone, added);
  if (points.length <= max) return points;
  const more = points.length - (max - 1);
  return [...points.slice(0, max - 1), { note: `and ${more} more change${more === 1 ? "" : "s"}` }];
}
