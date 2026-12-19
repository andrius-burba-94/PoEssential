/**
 * NeverSink's colour styles, applied when the filter is written (PoE2).
 *
 * The app ships each strictness once (resources/filters-poe2/NeverSink-*.filter, FilterBlade's
 * build, which decides what shows and hides) and one small table per style
 * (resources/filters-poe2/styles/<id>.json, made by scripts/build-poe2-filters.mjs from
 * NeverSink's style files). A table holds each block's look: font size, colours, sound, beam and
 * minimap icon. Every NeverSink filter lists the same blocks in the same order, so block k of
 * the strictness file takes the look of block k in the table; its Show/Hide line, conditions
 * and on/off state stay as they are.
 * Pure functions: no Electron, no file system.
 */

/** Lines that set how an item looks or sounds; everything else in a block is a condition. */
const LOOK =
  /^(SetFontSize|SetTextColor|SetBorderColor|SetBackgroundColor|PlayAlertSound|PlayAlertSoundPositional|CustomAlertSound|CustomAlertSoundOptional|DisableDropSound|EnableDropSound|DisableDropSoundIfAlertSound|EnableDropSoundIfAlertSound|MinimapIcon|PlayEffect)\b/;
const HEAD = /^#?(Show|Hide|Minimal)\b/;

/** A block's look in one style. `kind`: the style file's Show/Hide for the block. */
export interface StyleLook {
  kind: string;
  looks: string[];
}

export interface StyleTable {
  /** The header's "# STYLE:" line in this style. */
  styleLine: string;
  /** One per block, in filter order. `by`: strictnesses (0-6) where the look differs from the block's own. */
  blocks: (StyleLook & { tag: string; by?: Record<string, StyleLook> })[];
}

/** Each block: [header line index, end index (exclusive)]: a Show/Hide line up to the next blank line. */
export function filterBlocks(lines: readonly string[]): [number, number][] {
  const blocks: [number, number][] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!HEAD.test(lines[i]!)) continue;
    let j = i + 1;
    while (j < lines.length && lines[j]!.trim() !== "") j++;
    blocks.push([i, j]);
    i = j;
  }
  return blocks;
}

/** "#Show  # %H5 $type->x $tier->y !z" -> "%H5 $type->x $tier->y !z": what names a block, on or off. */
export const blockTag = (head: string): string => head.replace(/^#?(Show|Hide|Minimal)\s*/, "").replace(/^[#\s]*/, "").trim();
/** The block kind: Show, Hide or Minimal. */
export const blockKind = (head: string): string => HEAD.exec(head)?.[1] ?? "";
/** A body line without its "#" (switched off) and indent. */
export const bareLine = (line: string): string => line.replace(/^#?\s*/, "");
export const isLookLine = (bare: string): boolean => LOOK.test(bare);

/**
 * `base` (a NeverSink filter at strictness `level`) with the look of `table`'s style.
 * Throws if the two don't list the same blocks (a table made for another filter version).
 */
export function restyleFilter(base: string, table: StyleTable, level: number): string {
  const lines = base.replace(/^﻿/, "").split(/\r?\n/);
  const blocks = filterBlocks(lines);
  if (blocks.length !== table.blocks.length) throw new Error(`The style has ${table.blocks.length} blocks, the filter ${blocks.length}`);
  const out: string[] = [];
  let at = 0;
  blocks.forEach(([h, end], k) => {
    const st = table.blocks[k]!;
    if (blockTag(lines[h]!) !== st.tag) throw new Error(`Block ${k} is "${blockTag(lines[h]!)}" in the filter, "${st.tag}" in the style`);
    const look = st.by?.[String(level)] ?? st;
    out.push(...lines.slice(at, h + 1));
    const body = lines.slice(h + 1, end);
    // Each body line's prefix ("\t", "#\t", "" ...) follows the filter's block, so on/off is kept.
    const prefix = /^#?\s*/.exec(body[0] ?? "\t")![0];
    let looks = look.looks;
    // Where the strictness turned a Show into a Hide, FilterBlade drops the beam, icon and sound:
    // keep only the kinds of look line the filter kept.
    if (blockKind(lines[h]!) !== look.kind) {
      const keep = new Set(body.map(bareLine).filter(isLookLine).map((l) => l.split(/\s/)[0]));
      looks = looks.filter((l) => keep.has(l.split(/\s/)[0]!));
    }
    const styled = looks.map((l) => prefix + l);
    // The style's look goes where the filter's was (before a trailing Continue if it had none).
    const first = body.findIndex((l) => isLookLine(bareLine(l)));
    const kept = body.filter((l) => !isLookLine(bareLine(l)));
    let insertAt = first >= 0 ? body.slice(0, first).filter((l) => !isLookLine(bareLine(l))).length : kept.length;
    while (first < 0 && insertAt > 0 && bareLine(kept[insertAt - 1]!) === "Continue") insertAt--;
    out.push(...kept.slice(0, insertAt), ...styled, ...kept.slice(insertAt));
    at = end;
  });
  out.push(...lines.slice(at));
  return out.map((l) => (l.startsWith("# STYLE:") ? table.styleLine : l)).join("\n");
}

/** Each block's look in a style file (one of NeverSink's filters, any strictness). */
export function styleLooks(text: string): (StyleLook & { tag: string })[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  return filterBlocks(lines).map(([h, end]) => ({
    tag: blockTag(lines[h]!),
    kind: blockKind(lines[h]!),
    looks: lines.slice(h + 1, end).map(bareLine).filter(isLookLine),
  }));
}

/** A style table from the style's file at each strictness (index = strictness); the first is the reference. */
export function makeStyleTable(files: readonly string[]): StyleTable {
  const per = files.map(styleLooks);
  const ref = per[0]!;
  for (const [i, p] of per.entries()) {
    if (p.length !== ref.length) throw new Error(`Strictness ${i} has ${p.length} blocks, strictness 0 has ${ref.length}`);
  }
  const same = (a: StyleLook, b: StyleLook) => a.kind === b.kind && a.looks.join("\n") === b.looks.join("\n");
  const styleLine = files[0]!.split(/\r?\n/).find((l) => l.startsWith("# STYLE:")) ?? "# STYLE:    DEFAULT";
  return {
    styleLine,
    blocks: ref.map((b, k) => {
      const by: Record<string, StyleLook> = {};
      per.forEach((p, level) => {
        if (p[k]!.tag !== b.tag) throw new Error(`Block ${k} is "${p[k]!.tag}" at strictness ${level}, "${b.tag}" at 0`);
        if (!same(p[k]!, b)) by[String(level)] = { kind: p[k]!.kind, looks: p[k]!.looks };
      });
      return { tag: b.tag, kind: b.kind, looks: b.looks, ...(Object.keys(by).length ? { by } : {}) };
    }),
  };
}

/** How one drop looks in a filter: label size and colours (r, g, b, a), and its beam colour if any. */
export interface SampleLook {
  name: string;
  size?: number;
  text?: number[];
  border?: number[];
  bg?: number[];
  beam?: string;
}

const rgbaOf = (parts: string[]): number[] | undefined => {
  const n = parts.map(Number);
  if (n.length < 3 || n.some((x) => !Number.isFinite(x))) return undefined;
  return [n[0]!, n[1]!, n[2]!, n[3] ?? 255];
};

/** A block's look lines read into a SampleLook. */
export function readLook(name: string, looks: readonly string[]): SampleLook {
  const out: SampleLook = { name };
  for (const line of looks) {
    const [cmd, ...rest] = line.trim().split(/\s+/);
    if (cmd === "SetFontSize" && Number.isFinite(Number(rest[0]))) out.size = Number(rest[0]);
    else if (cmd === "SetTextColor") out.text = rgbaOf(rest);
    else if (cmd === "SetBorderColor") out.border = rgbaOf(rest);
    else if (cmd === "SetBackgroundColor") out.bg = rgbaOf(rest);
    else if (cmd === "PlayEffect" && rest[0] && rest[0] !== "None") out.beam = rest[0];
  }
  return out;
}

/**
 * How a few common drops (e.g. "Divine Orb") look with a base filter, in a colour style: the
 * first block that shows the base by name, with the style's look for it (the filter's own look
 * when there's no table). Lets the settings show what a style changes. Names not found are left out.
 */
export function styleSamples(filterText: string, table: StyleTable | undefined, level: number, names: readonly string[]): SampleLook[] {
  const lines = filterText.replace(/^﻿/, "").split(/\r?\n/);
  const blocks = filterBlocks(lines);
  const out: SampleLook[] = [];
  for (const name of names) {
    const quoted = `"${name}"`;
    const k = blocks.findIndex(([h, end]) => blockKind(lines[h]!) === "Show" && !lines[h]!.startsWith("#") && lines.slice(h + 1, end).some((l) => /^\s*BaseType\b/.test(l) && l.includes(quoted)));
    if (k < 0) continue;
    const [h, end] = blocks[k]!;
    const st = table?.blocks[k];
    const looks = st && st.tag === blockTag(lines[h]!) ? (st.by?.[String(level)] ?? st).looks : lines.slice(h + 1, end).map(bareLine).filter(isLookLine);
    out.push(readLook(name, looks));
  }
  return out;
}
