/**
 * Reads a loot filter's text the way the game does: which block a drop matches, whether it shows
 * and how it looks. The Loot filter page uses it for its examples, so what the page says about a
 * filter comes from the filter itself.
 *
 * The game checks blocks from top to bottom and the first match decides; a block with `Continue`
 * only adds its look, and the search goes on. A drop no block matches shows as the game draws it.
 * Conditions this doesn't know (or an `Import`, whose file isn't read) can't be judged: when one of
 * those could decide, the answer is "unsure" and never a guess.
 * Pure functions: no Electron, no file system.
 */
import { isLookLine, readLook, type SampleLook } from "./filterStyles.js";

/** A drop to look up: its names, and what the conditions ask about. Anything left out is 0, no or none. */
export interface Drop {
  /** Base type, e.g. "Gold Ring". */
  base: string;
  /** Item class as filters name it, e.g. "Rings". */
  cls: string;
  rarity: "Normal" | "Magic" | "Rare" | "Unique";
  /** Numbers by condition name: ItemLevel, AreaLevel, StackSize, Width... */
  num?: Readonly<Record<string, number>>;
  /** Yes-or-no conditions this drop has an answer for (the usual ones are no when left out). */
  flags?: Readonly<Record<string, boolean>>;
}

interface Condition {
  key: string;
  op: string;
  values: string[];
}

interface Block {
  /** "Import" stands for blocks that can't be read (another file's). */
  kind: "Show" | "Hide" | "Minimal" | "Import";
  conditions: Condition[];
  looks: string[];
  continues: boolean;
}

export type Fate = { result: "shown" | "hidden"; look: SampleLook } | { result: "unsure" };

export const RARITIES = ["Normal", "Magic", "Rare", "Unique"] as const;
/** Conditions with a number, and what a drop has when it doesn't say. */
const NUMBERS = new Set([
  "AreaLevel", "ItemLevel", "DropLevel", "Quality", "Width", "Height", "StackSize", "GemLevel", "MapTier", "WaystoneTier",
  "UnidentifiedItemTier", "BaseArmour", "BaseEvasion", "BaseEnergyShield", "BaseWard", "LinkedSockets", "Sockets",
  "CorruptedMods", "EnchantmentPassiveNum", "HasSearingExarchImplicit", "HasEaterOfWorldsImplicit", "MemoryStrands",
]);
/** Yes-or-no conditions: a plain drop is none of these. */
const FLAGS = new Set([
  "Identified", "Corrupted", "TwiceCorrupted", "Mirrored", "ElderItem", "ShaperItem", "ShapedMap", "ElderMap", "BlightedMap", "UberBlightedMap",
  "FracturedItem", "SynthesisedItem", "AnyEnchantment", "HasCruciblePassiveTree", "Replica", "Scourged", "AlternateQuality",
  "TransfiguredGem", "ZanaMemory", "Foulborn", "Imbued", "Vestigial", "Fated", "IsVaalUnique", "HasVaalUniqueMod", "AlwaysShow", "MirageMap", "Exceptional",
]);
/** Conditions about a list of names a plain, unidentified drop has none of. */
const NAMED = new Set(["HasExplicitMod", "HasEnchantment", "EnchantmentPassiveNode", "HasInfluence", "ArchnemesisMod", "SocketGroup"]);

/**
 * Splits `BaseType == "Gold Ring" Amulet` into name, operator and values; quotes are optional around
 * single words. One piece after the other: a single pattern for the whole line took hours on a crafted
 * one with a long run of spaces (security scan 2026-12-30).
 */
function parseCondition(line: string): Condition {
  const key = /^[A-Za-z]+/.exec(line)?.[0];
  // Line breaks the game may read in another way than this does: not a condition this can judge.
  if (!key || /[\r\u2028\u2029]/.test(line)) return { key: line, op: "", values: [] };
  const rest = line.slice(key.length).trimStart();
  const op = /^(?:>=|<=|==|!=|=|!|<|>)/.exec(rest)?.[0] ?? "";
  return { key, op, values: [...rest.slice(op.length).matchAll(/"([^"]*)"|([^\s"]+)/g)].map((v) => v[1] ?? v[2]!) };
}

/** Look lines kept of one block: there are about a dozen kinds, and later ones replace earlier ones. */
const MAX_LOOKS = 200;

/** A line's text without a comment at its end (a "#" outside quotes). */
function withoutComment(line: string): string {
  if (!line.includes("#")) return line;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === "#" && !quoted) return line.slice(0, i);
  }
  return line;
}

/** The blocks that are switched on, top to bottom. */
export function parseFilter(text: string): Block[] {
  const blocks: Block[] = [];
  let block: Block | undefined;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = withoutComment(raw).trim();
    if (!line) continue;
    const word = /^\S+/.exec(line)![0];
    if (/^(show|hide|minimal|import|continue)$/i.test(word) && !/^(Show|Hide|Minimal|Import|Continue)$/.test(word)) {
      // "hide" in small letters: whether the game takes it as a block isn't known, so from here nothing is.
      blocks.push({ kind: "Import", conditions: [], looks: [], continues: false });
      block = undefined;
    } else if (word === "Show" || word === "Hide" || word === "Minimal") {
      block = { kind: word, conditions: [], looks: [], continues: false };
      blocks.push(block);
    } else if (word === "Import") {
      blocks.push({ kind: "Import", conditions: [], looks: [], continues: false });
      block = undefined;
    } else if (!block) continue;
    else if (word === "Continue") block.continues = true;
    else if (isLookLine(line)) {
      if (block.looks.length < MAX_LOOKS) block.looks.push(line);
    } else block.conditions.push(parseCondition(line));
  }
  return blocks;
}

function compare(a: number, op: string, b: number): boolean {
  switch (op) {
    case ">=": return a >= b;
    case "<=": return a <= b;
    case ">": return a > b;
    case "<": return a < b;
    default: return a === b;
  }
}

/** Whether a drop meets a condition; undefined when this can't tell. */
function meets(c: Condition, d: Drop): boolean | undefined {
  const not = c.op === "!" || c.op === "!=";
  if (!c.values.length) return undefined;
  if (c.key === "BaseType" || c.key === "Class") {
    // Class names work in the singular too ("Ring" for "Rings"), exact ones included.
    const name = c.key === "BaseType" ? d.base : d.cls;
    const hit = c.values.some((v) => (c.op === "==" ? name === v || (c.key === "Class" && name === `${v}s`) : name.includes(v)));
    return not ? !hit : hit;
  }
  if (c.key === "Rarity") {
    const at = RARITIES.indexOf(d.rarity);
    const values = c.values.map((v) => (RARITIES as readonly string[]).indexOf(v));
    if (values.includes(-1)) return undefined;
    if (/^[<>]/.test(c.op)) return compare(at, c.op, values[0]!);
    return not ? !values.includes(at) : values.includes(at);
  }
  if (NUMBERS.has(c.key)) {
    const values = c.values.map(Number);
    // "Sockets 5GGG" and the like: colours aren't something the examples have.
    if (values.some((v) => !Number.isFinite(v))) return c.key === "Sockets" ? not : undefined;
    const have = d.num?.[c.key] ?? 0;
    if (/^[<>]/.test(c.op)) return compare(have, c.op, values[0]!);
    return not ? !values.includes(have) : values.includes(have);
  }
  if (NAMED.has(c.key)) {
    // "HasInfluence None" asks for an item without any.
    const none = c.values.length === 1 && c.values[0] === "None";
    return not ? !none : none;
  }
  const flag = d.flags?.[c.key] ?? (FLAGS.has(c.key) ? false : undefined);
  if (flag !== undefined) {
    const v = c.values[0]!.toLowerCase();
    // Anything but yes or no is a name ("TransfiguredGem "Arc of Surging""), which the drop doesn't have.
    const hit = v === "true" ? flag : v === "false" || v === "none" ? !flag : false;
    return not ? !hit : hit;
  }
  return undefined;
}

/** What a filter does with a drop. Later look lines replace earlier ones of the same kind, as in the game. */
export function fateOf(blocks: readonly Block[], d: Drop): Fate {
  const looks: string[] = [];
  for (const b of blocks) {
    if (b.kind === "Import") return { result: "unsure" };
    let maybe = false;
    let no = false;
    for (const c of b.conditions) {
      const m = meets(c, d);
      if (m === false) {
        no = true;
        break;
      }
      if (m === undefined) maybe = true;
    }
    if (no) continue;
    if (maybe) return { result: "unsure" };
    looks.push(...b.looks);
    if (!b.continues) return { result: b.kind === "Show" ? "shown" : "hidden", look: readLook(d.base, looks) };
  }
  return { result: "shown", look: readLook(d.base, looks) };
}

/** Whether any block matches a drop, `Continue` blocks aside (for our own part of a filter). */
export function catches(blocks: readonly Block[], d: Drop): boolean {
  return blocks.some((b) => b.kind !== "Import" && !b.continues && b.conditions.every((c) => meets(c, d) !== false));
}

/** The version a NeverSink filter says it is ("1.0.1a.2026.351.21"), from its header. */
export function filterVersion(text: string): string | undefined {
  return /^#\s*VERSION:\s*(\S+)/m.exec(text.slice(0, 4000))?.[1];
}
