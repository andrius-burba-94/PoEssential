import { arr, isObj, text, type Obj } from "./pageData.js";

/** A piece of a note's line: plain text, or the name of an item, gem or passive the author linked. */
export type NoteRun = string | { name: string };

export interface NoteBlock {
  /** A paragraph, a heading, a point of a list, or a numbered step. */
  kind: "p" | "h" | "li" | "step";
  /** A point under the one before it. */
  sub?: true;
  text: NoteRun[];
}

/** One part of an author's notes on a stage ("Skills", "Gear"). */
export interface NoteSection {
  id: "stage" | "skills" | "gear" | "passives" | "ascendancy";
  title: string;
  blocks: NoteBlock[];
}

export const NOTE_TITLES: Record<NoteSection["id"], string> = { stage: "This stage", skills: "Skills", gear: "Gear", passives: "Passives", ascendancy: "Ascendancy" };

/** Real notes are a few thousand characters a section; anything past this is left out. */
const MAX_BLOCKS = 150;
const MAX_CHARS = 12_000;
const MAX_DEPTH = 8;
/** Pieces of text and names read back for one stage, all its sections together. */
const MAX_RUNS = 5000;

/** One line of text: no control characters, single spaces. */
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f\s]+/g, " ");

/** The words of a node and everything in it; lists inside a list's point are blocks of their own. */
function runsOf(nodes: unknown, depth = 0): NoteRun[] {
  if (depth > MAX_DEPTH) return [];
  return arr(nodes).filter(isObj).flatMap((n): NoteRun[] => {
    if (n.type === "list") return [];
    if (n.type === "linebreak") return [" "];
    // Links to the sites' own databases: Mobalytics' widgets have a label, Maxroll's embeds a text.
    const name = n.type === "static-data-widget" ? text(n.label, 100) : n.type === "embed" ? text(n.text, 100) : undefined;
    if (name) return [{ name: clean(name) }];
    if (typeof n.text === "string") return [clean(n.text)];
    return runsOf(n.children, depth + 1);
  });
}

/** Neighbouring texts joined, the line's ends trimmed; undefined for a line with no words. */
function line(runs: NoteRun[]): NoteRun[] | undefined {
  const out: NoteRun[] = [];
  // Joined once per stretch of text: a note can be cut into tens of thousands of pieces.
  let words: string[] = [];
  const say = () => {
    if (words.length) out.push(clean(words.join("")));
    words = [];
  };
  for (const r of runs) {
    if (typeof r === "string") words.push(r);
    else {
      say();
      out.push(r);
    }
  }
  say();
  if (typeof out[0] === "string") out[0] = out[0].trimStart();
  const end = out.length - 1;
  if (typeof out[end] === "string") out[end] = (out[end] as string).trimEnd();
  const kept = out.filter((r) => r !== "");
  return kept.length ? kept : undefined;
}

function listBlocks(list: Obj, sub: boolean, depth: number): NoteBlock[] {
  if (depth > MAX_DEPTH) return [];
  const kind = list.listType === "number" ? "step" : "li";
  return arr(list.children).filter(isObj).flatMap((item) => {
    const own = line(runsOf(item.children));
    const inner = arr(item.children).filter(isObj).filter((c) => c.type === "list").flatMap((c) => listBlocks(c, sub || !!own, depth + 1));
    return [...(own ? [{ kind, ...(sub ? { sub: true as const } : {}), text: own } satisfies NoteBlock] : []), ...inner];
  });
}

/** Maxroll's skill rotation: the skills in order, each with its author's comment. */
function rotationBlocks(box: Obj): NoteBlock[] {
  const parts = arr(box.children).filter(isObj);
  const said = new Map(parts.filter((c) => c.type === "rotation-description").map((c) => [String(c.id), line(runsOf(c.children))]));
  const title = parts.find((c) => c.type === "rotation-title");
  const heading = line(runsOf(title?.children)) ?? ["Rotation"];
  const data = parts.find((c) => c.type === "rotation")?.data;
  const steps = (list: unknown): NoteBlock[] =>
    arr(list).slice(0, 30).filter(isObj).flatMap((s) => {
      const name = isObj(s.entity) ? text(s.entity.name, 100) : undefined;
      if (!name) return [];
      const why = said.get(String(s.descriptionId));
      return [{ kind: "step", text: [{ name: clean(name) }, ...(why ? [": ", ...why] : [])] } satisfies NoteBlock];
    });
  const opener = isObj(data) ? steps(data.opener) : [];
  const loop = isObj(data) ? steps(data.loop) : [];
  if (!opener.length && !loop.length) return [];
  return [{ kind: "h", text: heading }, ...opener, ...(opener.length && loop.length ? [{ kind: "h", text: ["Then repeat"] } satisfies NoteBlock] : []), ...loop];
}

/** Notes already read: a Maxroll planner's are the same for each of its (up to 60) stages. */
const read = new WeakMap<object, NoteBlock[]>();

/** The rich text both sites save (Lexical's JSON: { root: { children } }) as plain blocks. */
export function noteBlocks(value: unknown): NoteBlock[] {
  const root = isObj(value) && isObj(value.root) ? value.root : value;
  if (!isObj(root)) return [];
  let blocks = read.get(root);
  if (!blocks) read.set(root, (blocks = blocksOf(root)));
  return blocks;
}

function blocksOf(root: Obj): NoteBlock[] {
  const all = arr(root.children).slice(0, 500).filter(isObj).flatMap((n): NoteBlock[] => {
    if (n.type === "list") return listBlocks(n, false, 0);
    if (n.type === "rotation-container") return rotationBlocks(n);
    const own = line(runsOf([n]));
    return own ? [{ kind: n.type === "heading" ? "h" : "p", text: own }] : [];
  });
  let left = MAX_CHARS;
  const out: NoteBlock[] = [];
  for (const b of all.slice(0, MAX_BLOCKS)) {
    left -= noteLength(b);
    if (left < 0) break;
    out.push(b);
  }
  // A heading with nothing under it says nothing.
  while (out.at(-1)?.kind === "h") out.pop();
  return out;
}

export const noteLength = (b: NoteBlock) => b.text.reduce((n, r) => n + (typeof r === "string" ? r.length : r.name.length), 0);

export function noteSection(id: NoteSection["id"], blocks: NoteBlock[]): NoteSection[] {
  return blocks.length ? [{ id, title: NOTE_TITLES[id], blocks }] : [];
}

/** Notes read back from a saved guide: the same shape, or nothing (the file can be edited by hand). */
export function readNotes(json: string): NoteSection[] | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return undefined;
  }
  const run = (r: unknown): NoteRun[] => (typeof r === "string" ? [clean(r)] : isObj(r) && text(r.name, 100) ? [{ name: clean(text(r.name, 100)!) }] : []);
  let left = MAX_RUNS;
  const out = arr(raw).slice(0, 8).filter(isObj).flatMap((s) => {
    const id = s.id as NoteSection["id"];
    if (typeof id !== "string" || !Object.hasOwn(NOTE_TITLES, id)) return [];
    const blocks = arr(s.blocks).slice(0, MAX_BLOCKS).filter(isObj).flatMap((b): NoteBlock[] => {
      const words = arr(b.text).slice(0, Math.min(200, left)).flatMap(run);
      left -= words.length;
      return words.length && (b.kind === "p" || b.kind === "h" || b.kind === "li" || b.kind === "step") ? [{ kind: b.kind, ...(b.sub === true ? { sub: true as const } : {}), text: words }] : [];
    });
    return noteSection(id, blocks);
  });
  return out.length ? out : undefined;
}
