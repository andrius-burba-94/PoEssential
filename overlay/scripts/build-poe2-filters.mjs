/**
 * Builds the bundled PoE2 filters (resources/filters-poe2/) from NeverSink's filters as
 * FilterBlade serves them, plus a table per colour style that the app applies when it writes
 * the filter (src/main/filterStyles.ts).
 *
 * Why not just copy NeverSink's GitHub files: FilterBlade's builds are newer (economy tiers) and,
 * from Semi-strict up, hide low-level normal (and from Strict, magic) gear while levelling. The
 * GitHub files have those hiders switched off at every strictness, so a "Semi-strict" base filter
 * acted like Regular in the campaign.
 *
 * Takes:
 *   1. a folder with FilterBlade's seven strictnesses in ONE style (e.g. "1.0 Release_2_Semi-Strict.filter"),
 *      copied as they are to resources/filters-poe2/NeverSink-<n>-<NAME>.filter, and
 *   2. a clone of https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2, whose style files
 *      give each style's colours, sounds, beams and minimap icons: resources/filters-poe2/styles/<id>.json.
 * Checks, for every style and strictness, that the app's restyling gives the same file as
 * taking the looks straight from that style's file, and that FilterBlade's own style comes out
 * byte-identical to the download.
 *
 *   npm run build      (the script uses dist/main/filterStyles.js)
 *   node scripts/build-poe2-filters.mjs "<FilterBlade folder>" "<NeverSink-Filter-for-PoE2 clone>"
 *
 * Then rebuild filter-bases.json (importer: npx tsx scripts/build-filter-bases.ts --game poe2).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeStyleTable, restyleFilter } from "../dist/main/filterStyles.js";

const [fbDir, repoDir] = process.argv.slice(2);
if (!fbDir || !repoDir) throw new Error('Usage: node scripts/build-poe2-filters.mjs "<FilterBlade folder>" "<NeverSink-Filter-for-PoE2 clone>"');
const OUT = join(import.meta.dirname, "..", "resources", "filters-poe2");

/** Our file names by strictness (index), and how NeverSink's repo names them. */
const LEVELS = [
  ["NeverSink-0-SOFT.filter", "0-SOFT"],
  ["NeverSink-1-REGULAR.filter", "1-REGULAR"],
  ["NeverSink-2-SEMI-STRICT.filter", "2-SEMI-STRICT"],
  ["NeverSink-3-STRICT.filter", "3-STRICT"],
  ["NeverSink-4-VERY-STRICT.filter", "4-VERY-STRICT"],
  ["NeverSink-5-UBER-STRICT.filter", "5-UBER-STRICT"],
  ["NeverSink-6-UBER-PLUS-STRICT.filter", "6-UBER-PLUS-STRICT"],
];
/** Our style ids (FILTER_STYLES in src/main/lootFilter.ts); "default" is the repo's top folder. */
const STYLES = ["default", "aura", "cobalt", "darkmode", "mythic", "nebula", "sunprism", "vaal", "zen"];

const read = (file) => readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).join("\n");
function fbFile(level) {
  const f = readdirSync(fbDir).find((n) => n.endsWith(".filter") && n.includes(`_${level}_`));
  if (!f) throw new Error(`No FilterBlade file for strictness ${level} in ${fbDir}`);
  return join(fbDir, f);
}
function repoFile(style, name) {
  return style === "default"
    ? join(repoDir, `NeverSink's filter 2 - ${name}.filter`)
    : join(repoDir, `(STYLE) ${style.toUpperCase()}`, `NeverSink's filter 2 - ${name} (${style}) .filter`);
}

const fb = LEVELS.map((_, level) => read(fbFile(level)));
const fbStyle = /^# STYLE:\s*(\S+)/m.exec(fb[2])?.[1]?.toLowerCase();
if (!STYLES.includes(fbStyle)) throw new Error(`The FilterBlade files are in style "${fbStyle}", which isn't one of ${STYLES.join(", ")}`);

// The strictness files, as FilterBlade made them.
mkdirSync(OUT, { recursive: true });
LEVELS.forEach(([file], level) => writeFileSync(join(OUT, file), fb[level]));
// Before 0.6.16 each style had a folder with full copies.
for (const style of STYLES) if (style !== "default" && existsSync(join(OUT, style))) rmSync(join(OUT, style), { recursive: true });

mkdirSync(join(OUT, "styles"), { recursive: true });
for (const style of STYLES) {
  const files = LEVELS.map(([, name]) => read(repoFile(style, name)));
  const table = makeStyleTable(files);
  LEVELS.forEach(([file], level) => {
    const styled = restyleFilter(fb[level], table, level);
    const direct = restyleFilter(fb[level], makeStyleTable([files[level]]), 0);
    if (styled !== direct) throw new Error(`${style} ${file}: the table gives a different filter than the style file`);
    if (style === fbStyle && styled !== fb[level]) throw new Error(`${file}: restyling FilterBlade's own style (${style}) didn't give the same file`);
  });
  // One block per line, so an update's diff shows which blocks changed.
  const json = `{"styleLine":${JSON.stringify(table.styleLine)},"blocks":[\n${table.blocks.map((b) => JSON.stringify(b)).join(",\n")}\n]}\n`;
  writeFileSync(join(OUT, "styles", `${style}.json`), json);
  console.log(`styles/${style}.json: ${table.blocks.length} blocks, ${table.blocks.filter((b) => b.by).length} differ by strictness`);
}
