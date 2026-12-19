import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Path of Building's game data as text, for the patch impact report (docs/spec-patch-impact.md):
 * each skill, item base and unique's definition in a PoB folder, so two versions can be compared
 * line by line. Comparing text, not PoB's tables in memory, matters: PoB renumbers its skill types
 * between versions, which would make every skill look changed.
 */

export interface Definition {
  /** The key PoB uses: skill id, base key (name in PoE1, metadata id in PoE2), unique name. */
  id: string;
  /** Display name (bases and skills). */
  name?: string;
  /** Data file it comes from, relative to the PoB folder ("Data/Skills/act_dex.lua"). */
  file: string;
  /** The definition's text, line endings normalised. */
  text: string;
}

export interface GameData {
  skills: Map<string, Definition>;
  /** By display name (a name can have several bases in PoE2: the first one PoB would pick is kept). */
  bases: Map<string, Definition>;
  /** By unique name. */
  uniques: Map<string, Definition>;
}

const lf = (s: string) => s.replace(/\r\n/g, "\n");

/** Top-level `table["key"] = {` … blocks of a PoB data file, each up to the next one. */
export function blocks(text: string, table: "skills" | "itemBases"): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  const head = `\n${table}["`;
  const src = `\n${lf(text)}`;
  let at = src.indexOf(head);
  while (at >= 0) {
    const keyStart = at + head.length;
    const keyEnd = src.indexOf('"]', keyStart);
    if (keyEnd < 0) break;
    const next = src.indexOf(head, keyEnd);
    // The last block runs to the file's closing "end".
    let body = src.slice(at + 1, next < 0 ? src.length : next);
    if (next < 0) body = body.replace(/\n\s*end\s*$/, "\n");
    out.push({ key: src.slice(keyStart, keyEnd), text: body.trimEnd() });
    at = next;
  }
  return out;
}

/** The `name = "…"` field of a block, if it has one. */
const nameField = (text: string) => /\n\s*name\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1];

/** The `[[…]]` texts of a unique list file, keyed by their first line (the unique's name). */
export function uniqueTexts(text: string): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const m of lf(text).matchAll(/\[\[\n([^\]]*)\]\]/g)) {
    const body = m[1]!.replace(/\n+$/, "");
    const name = body.split("\n", 1)[0]!.trim();
    if (name) out.push({ name, text: body });
  }
  return out;
}

const luaFiles = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".lua")).sort() : []);

/** Every skill, base and unique definition in a PoB folder. */
export function readGameData(pobDir: string): GameData {
  const skills = new Map<string, Definition>();
  for (const f of luaFiles(join(pobDir, "Data", "Skills"))) {
    const file = `Data/Skills/${f}`;
    for (const b of blocks(readFileSync(join(pobDir, file), "utf8"), "skills")) {
      const name = nameField(b.text);
      skills.set(b.key, { id: b.key, ...(name ? { name } : {}), file, text: b.text });
    }
  }
  const bases = new Map<string, Definition>();
  for (const f of luaFiles(join(pobDir, "Data", "Bases"))) {
    const file = `Data/Bases/${f}`;
    for (const b of blocks(readFileSync(join(pobDir, file), "utf8"), "itemBases")) {
      // PoE1 keys bases by name; PoE2 by metadata id, with the name as a field.
      const name = nameField(b.text) ?? b.key;
      if (!bases.has(name)) bases.set(name, { id: b.key, name, file, text: b.text });
    }
  }
  const uniques = new Map<string, Definition>();
  for (const f of luaFiles(join(pobDir, "Data", "Uniques"))) {
    const file = `Data/Uniques/${f}`;
    for (const u of uniqueTexts(readFileSync(join(pobDir, file), "utf8"))) {
      if (!uniques.has(u.name)) uniques.set(u.name, { id: u.name, name: u.name, file, text: u.text });
    }
  }
  return { skills, bases, uniques };
}

export type ChangeKind = "skill" | "base" | "unique";

export interface DataChange {
  kind: ChangeKind;
  id: string;
  name: string;
  /** The old version's definition (to put back), and its file in the old PoB folder. */
  old: Definition;
  new: Definition;
  /** Changed lines, for the hover: old and new side by side (at most a handful). */
  lines: { old?: string; new?: string }[];
}

/** Lines that differ between two definitions (a simple line diff, enough to show what moved). */
export function changedLines(a: string, b: string, max = 8): { old?: string; new?: string }[] {
  const A = a.split("\n").map((l) => l.trim());
  const B = b.split("\n").map((l) => l.trim());
  const inB = new Set(B);
  const inA = new Set(A);
  const gone = A.filter((l) => l && !inB.has(l));
  const added = B.filter((l) => l && !inA.has(l));
  const out: { old?: string; new?: string }[] = [];
  for (let i = 0; i < Math.max(gone.length, added.length) && out.length < max; i++) {
    out.push({ ...(gone[i] !== undefined ? { old: gone[i] } : {}), ...(added[i] !== undefined ? { new: added[i] } : {}) });
  }
  return out;
}

/** What a build uses, by key, to look up in the data. */
export interface UsedData {
  skills: string[];
  bases: string[];
  uniques: string[];
}

/** The definitions a build uses that differ between two PoB versions. */
export function changedData(oldData: GameData, newData: GameData, used: UsedData): DataChange[] {
  const out: DataChange[] = [];
  const check = (kind: ChangeKind, ids: string[], from: Map<string, Definition>, to: Map<string, Definition>) => {
    for (const id of [...new Set(ids)]) {
      const a = from.get(id);
      const b = to.get(id);
      if (!a || !b || a.text === b.text) continue;
      out.push({ kind, id, name: b.name ?? a.name ?? id, old: a, new: b, lines: changedLines(a.text, b.text) });
    }
  };
  check("skill", used.skills, oldData.skills, newData.skills);
  check("base", used.bases, oldData.bases, newData.bases);
  check("unique", used.uniques, oldData.uniques, newData.uniques);
  return out;
}
