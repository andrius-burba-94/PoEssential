/**
 * Builds the bundled PoE2 filters (resources/filters-poe2/) from NeverSink's filters as
 * FilterBlade serves them, in every colour style.
 *
 * Why not just copy NeverSink's GitHub files: FilterBlade's builds are newer (economy tiers) and,
 * from Semi-strict up, hide low-level normal (and from Strict, magic) gear while levelling. The
 * GitHub files have those hiders switched off at every strictness, so a "Semi-strict" base filter
 * acted like Regular in the campaign.
 *
 * FilterBlade downloads come in one colour style at a time, so this takes:
 *   1. a folder with FilterBlade's seven strictnesses in ONE style (e.g. "1.0 Release_2_Semi-Strict.filter"),
 *      which decides what is shown and hidden, and
 *   2. a clone of https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2, whose style folders
 *      give each style's colours, sounds, beams and minimap icons.
 * Both list the same blocks in the same order (checked: the script stops if they don't), so each
 * output block is FilterBlade's block (Show/Hide, conditions, on/off) with the style's look.
 * The FilterBlade download's own style is rebuilt too and must come out byte-identical (checked).
 *
 *   node scripts/build-poe2-filters.mjs "<FilterBlade folder>" "<NeverSink-Filter-for-PoE2 clone>"
 *
 * Then rebuild filter-bases.json (importer: npx tsx scripts/build-filter-bases.ts --game poe2).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [fbDir, repoDir] = process.argv.slice(2);
if (!fbDir || !repoDir) throw new Error('Usage: node scripts/build-poe2-filters.mjs "<FilterBlade folder>" "<NeverSink-Filter-for-PoE2 clone>"');
const OUT = join(import.meta.dirname, "..", "resources", "filters-poe2");

/** Strictness number, our file name, and how NeverSink's repo names it. */
const LEVELS = [
  [0, "NeverSink-0-SOFT.filter", "0-SOFT"],
  [1, "NeverSink-1-REGULAR.filter", "1-REGULAR"],
  [2, "NeverSink-2-SEMI-STRICT.filter", "2-SEMI-STRICT"],
  [3, "NeverSink-3-STRICT.filter", "3-STRICT"],
  [4, "NeverSink-4-VERY-STRICT.filter", "4-VERY-STRICT"],
  [5, "NeverSink-5-UBER-STRICT.filter", "5-UBER-STRICT"],
  [6, "NeverSink-6-UBER-PLUS-STRICT.filter", "6-UBER-PLUS-STRICT"],
];
/** Our style ids (FILTER_STYLES in src/main/lootFilter.ts); "default" is the repo's top folder. */
const STYLES = ["default", "aura", "cobalt", "darkmode", "mythic", "nebula", "sunprism", "vaal", "zen"];
/** Lines that set how an item looks or sounds; everything else in a block is a condition. */
const LOOK = /^(SetFontSize|SetTextColor|SetBorderColor|SetBackgroundColor|PlayAlertSound|PlayAlertSoundPositional|CustomAlertSound|CustomAlertSoundOptional|DisableDropSound|EnableDropSound|DisableDropSoundIfAlertSound|EnableDropSoundIfAlertSound|MinimapIcon|PlayEffect)\b/;
const HEAD = /^#?(Show|Hide|Minimal)\b/;

const read = (file) => readFileSync(file, "utf8").replace(/^﻿/, "");

/** Lines, and each block as [header index, end index (exclusive)]: a header line up to the next blank line. */
function parse(text) {
  const lines = text.split(/\r?\n/);
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (!HEAD.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() !== "") j++;
    blocks.push([i, j]);
    i = j;
  }
  return { lines, blocks };
}
/** "#Show  # %H5 $type->x $tier->y !z" -> "%H5 $type->x $tier->y !z" */
const tag = (head) => head.replace(/^#?(Show|Hide|Minimal)\s*/, "").replace(/^[#\s]*/, "").trim();
const bare = (line) => line.replace(/^#?\s*/, "");

function fbFile(level) {
  const f = readdirSync(fbDir).find((n) => n.endsWith(".filter") && new RegExp(`_${level}_`).test(n));
  if (!f) throw new Error(`No FilterBlade file for strictness ${level} in ${fbDir}`);
  return join(fbDir, f);
}
function repoFile(style, name) {
  return style === "default"
    ? join(repoDir, `NeverSink's filter 2 - ${name}.filter`)
    : join(repoDir, `(STYLE) ${style.toUpperCase()}`, `NeverSink's filter 2 - ${name} (${style}) .filter`);
}

/** FilterBlade's filter with the look of `styleText` (a repo file at the same strictness). */
function restyle(fbText, styleText, label) {
  const fb = parse(fbText);
  const st = parse(styleText);
  if (fb.blocks.length !== st.blocks.length) throw new Error(`${label}: ${fb.blocks.length} blocks vs ${st.blocks.length} in the style file`);
  const out = [];
  let at = 0;
  fb.blocks.forEach(([h, end], k) => {
    const [sh, send] = st.blocks[k];
    if (tag(fb.lines[h]) !== tag(st.lines[sh])) throw new Error(`${label}: block ${k} is "${tag(fb.lines[h])}" here, "${tag(st.lines[sh])}" in the style file`);
    out.push(...fb.lines.slice(at, h + 1));
    const body = fb.lines.slice(h + 1, end);
    // Each body line's prefix ("\t", "#\t", "" ...) follows the FilterBlade block, so on/off is kept.
    const prefix = (body[0] ?? "\t").match(/^#?\s*/)[0];
    let looks = st.lines.slice(sh + 1, send).map(bare).filter((l) => LOOK.test(l));
    // Where the strictness turned a Show into a Hide, FilterBlade drops the beam, icon and sound:
    // keep only the kinds of look line FilterBlade kept.
    const kind = (l) => /^#?(Show|Hide|Minimal)/.exec(l)[1];
    if (kind(fb.lines[h]) !== kind(st.lines[sh])) {
      const keep = new Set(body.map(bare).filter((l) => LOOK.test(l)).map((l) => l.split(/\s/)[0]));
      looks = looks.filter((l) => keep.has(l.split(/\s/)[0]));
    }
    looks = looks.map((l) => prefix + l);
    // The style's look goes where FilterBlade's was (before a trailing Continue if it had none).
    const first = body.findIndex((l) => LOOK.test(bare(l)));
    const kept = body.filter((l) => !LOOK.test(bare(l)));
    let insertAt = first >= 0 ? body.slice(0, first).filter((l) => !LOOK.test(bare(l))).length : kept.length;
    while (first < 0 && insertAt > 0 && bare(kept[insertAt - 1]) === "Continue") insertAt--;
    out.push(...kept.slice(0, insertAt), ...looks, ...kept.slice(insertAt));
    at = end;
  });
  out.push(...fb.lines.slice(at));
  // The header's style line names the style used.
  const styleLine = st.lines.find((l) => l.startsWith("# STYLE:"));
  return out.map((l) => (l.startsWith("# STYLE:") && styleLine ? styleLine : l)).join("\n");
}

const fbStyle = /^# STYLE:\s*(\S+)/m.exec(read(fbFile(2)))?.[1]?.toLowerCase();
if (!STYLES.includes(fbStyle)) throw new Error(`The FilterBlade files are in style "${fbStyle}", which isn't one of ${STYLES.join(", ")}`);
for (const [level, file, name] of LEVELS) {
  const fbText = read(fbFile(level));
  for (const style of STYLES) {
    const text = restyle(fbText, read(repoFile(style, name)), `${style} ${name}`);
    if (style === fbStyle && text !== fbText.split(/\r?\n/).join("\n")) {
      if (process.env.DUMP) writeFileSync(join(process.env.DUMP, `${name}.filter`), text);
      throw new Error(`${name}: rebuilding FilterBlade's own style (${style}) didn't give the same file`);
    }
    const dir = style === "default" ? OUT : join(OUT, style);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  console.log(`${file}: ${STYLES.length} styles`);
}
