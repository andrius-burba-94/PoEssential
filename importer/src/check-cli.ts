#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { checkAgainstTargets, type CheckResult } from "./check/checkItem.js";
import { effectiveTargets, targetSetFromLoadout } from "./check/targets.js";
import { BuildImportError } from "./errors.js";
import { importBuild } from "./importBuild.js";
import { makeLoadout, setsForLevel } from "./loadouts.js";
import type { Loadout, PobBuild } from "./model.js";
import { getLoadout } from "./slots.js";

const USAGE = `Usage: pob-check <build: code | link | file> --item <item.txt | -> [options]

Checks an item (as copied in game with Ctrl+C or Ctrl+Alt+C, or PoB item text)
against the guide's item for the matching slot.

Options:
  --item <file|->       Item text file, or - to read it from stdin (required)
  --slot <name>         Only this slot (e.g. "Ring 2"); default: every slot it fits, best first
  --loadout <key|name>  Guide loadout (default: the build's active one)
  --level <n>           Pick tree/item/skill sets whose names match this character level
  --tree <n> --items <n> --skills <n> --config <n>
                        Pick sets one by one (for guides that don't link them)
  --json                Print the results as JSON
  -h, --help            Show this help`;

const ICON = { match: "✓", partial: "!", missing: "✗" } as const;

function fmtNum(n: number | undefined): string {
  if (n === undefined) return "";
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function printResult(r: CheckResult, loadout: Loadout, first: boolean): void {
  const t = r.target;
  const guide = t.guideItem ? `${t.guideItem.name}${t.guideItem.baseType && t.guideItem.baseType !== t.guideItem.name ? `, ${t.guideItem.baseType}` : ""} (${t.guideItem.rarity.toLowerCase()})` : "custom targets";
  const score = r.target.unique ? (r.uniqueMatch ? "✓" : "✗") : `${r.matched}/${r.total}`;
  console.log(`${first ? "" : "\n"}── Guide Check · ${r.slot} · loadout "${loadout.label}" ──`);
  console.log(`Guide item:  ${guide}`);
  console.log(`Your item:   ${r.item.name}${r.item.baseType && r.item.baseType !== r.item.name ? `, ${r.item.baseType}` : ""} (${r.item.rarity.toLowerCase()}${r.item.itemLevel ? `, ilvl ${r.item.itemLevel}` : ""})${r.base === "different" ? "  [different base]" : ""}`);
  console.log(`Verdict:     ${score}  ${r.verdict.label}. ${r.verdict.detail}`);
  if (r.rows.length) console.log("");
  for (const row of r.rows) {
    const req = row.requirement;
    const want = req.range
      ? `(${fmtNum(req.range.min)}-${fmtNum(req.range.max)})`
      : req.min !== undefined
        ? `${fmtNum(req.min)}+`
        : "";
    const have = row.value !== undefined ? fmtNum(row.value) : "missing";
    const value = want ? `${have} / ${want}` : have;
    const extra = [
      row.tier ? `T${row.tier}${row.tierCount ? `/${row.tierCount}` : ""}` : "",
      row.affix ?? "",
      row.rollQuality !== undefined ? `roll ${Math.round(row.rollQuality * 100)}%` : "",
      row.craftable ? `bench-craftable (${row.craftable})` : "",
      req.priority === "nice" && !req.range ? "nice-to-have" : "",
    ]
      .filter(Boolean)
      .join(", ");
    console.log(`  ${ICON[row.status]}  ${req.label.padEnd(44)} ${value.padStart(14)}   ${extra}`);
  }
  if (r.extras.length) {
    console.log(`\n  Not in guide:`);
    for (const e of r.extras) console.log(`     ·  ${e.text}${e.affix ? `  (${e.affix}${e.tier ? ` T${e.tier}` : ""}${e.crafted ? ", crafted" : ""})` : ""}`);
  }
  if (r.affixes) {
    const a = r.affixes;
    const open = [a.openPrefixes ? `${a.openPrefixes} open prefix${a.openPrefixes > 1 ? "es" : ""}` : "", a.openSuffixes ? `${a.openSuffixes} open suffix${a.openSuffixes > 1 ? "es" : ""}` : ""].filter(Boolean).join(", ") || "no open affixes";
    console.log(`\n  Affixes: ${a.prefixes}/${a.maxPrefixes} prefixes, ${a.suffixes}/${a.maxSuffixes} suffixes → ${open}${a.unknown ? ` (${a.unknown} line${a.unknown > 1 ? "s" : ""} unknown)` : ""}`);
  }
}

function pickLoadout(build: PobBuild, opt: (n: string) => string | undefined): Loadout | undefined {
  const num = (s: string | undefined) => (s === undefined ? undefined : Number(s));
  const level = num(opt("--level"));
  const manual = { treeSpecIndex: num(opt("--tree")), itemSetId: num(opt("--items")), skillSetId: num(opt("--skills")), configSetId: num(opt("--config")) };
  if (Object.values(manual).some((v) => v !== undefined)) return makeLoadout(build, manual);
  if (level !== undefined) return makeLoadout(build, setsForLevel(build, level));
  return getLoadout(build, opt("--loadout"));
}

async function main(argv: string[]): Promise<number> {
  const args = [...argv];
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    console.log(USAGE);
    return args.length === 0 ? 1 : 0;
  }
  const flag = (name: string) => {
    const i = args.indexOf(name);
    if (i < 0) return false;
    args.splice(i, 1);
    return true;
  };
  const option = (name: string) => {
    const i = args.indexOf(name);
    if (i < 0) return undefined;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const json = flag("--json");
  const itemArg = option("--item");
  const slot = option("--slot");
  const opts = new Map<string, string | undefined>();
  for (const name of ["--loadout", "--level", "--tree", "--items", "--skills", "--config"]) opts.set(name, option(name));
  if (!itemArg) {
    console.error("Missing --item. Give an item text file, or - to read from stdin.");
    return 1;
  }
  const itemText = itemArg === "-" ? readFileSync(0, "utf8") : readFileSync(itemArg, "utf8");

  let input = args.join(" ");
  if (existsSync(input)) input = readFileSync(input, "utf8");
  const { build } = await importBuild(input);
  const loadout = pickLoadout(build, (n) => opts.get(n));
  if (!loadout) {
    console.error(`No loadout matches "${opts.get("--loadout")}". Loadouts: ${build.loadouts.map((l) => l.label).join(", ")}`);
    return 1;
  }

  const targets = effectiveTargets(targetSetFromLoadout(build, loadout));
  const check = checkAgainstTargets(itemText, slot ? Object.fromEntries(Object.entries(targets).filter(([s]) => s === slot)) : targets);

  if (json) {
    console.log(JSON.stringify({ loadout: loadout.key, itemClass: check.itemClass, results: check.results }, null, 2));
    return 0;
  }
  if (check.results.length === 0) {
    const where = slot ? `slot "${slot}"` : "any slot";
    console.log(`No guide item to compare with in ${where} of loadout "${loadout.label}" (item class: ${check.itemClass ?? "unknown"}).`);
    console.log(`Slots with guide items: ${Object.keys(targets).join(", ") || "none"}`);
    return 0;
  }
  check.results.forEach((r, i) => printResult(r, loadout, i === 0));
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    if (err instanceof BuildImportError) console.error(`Import failed (${err.code}): ${err.message}`);
    else console.error(err);
    process.exit(1);
  },
);
