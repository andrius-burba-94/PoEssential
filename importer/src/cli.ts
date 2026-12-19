#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { BuildImportError } from "./errors.js";
import { importBuild } from "./importBuild.js";
import { activeMods, displayName } from "./item.js";
import type { Loadout, PobBuild } from "./model.js";
import { equippedItems, getLoadout } from "./slots.js";

const USAGE = `Usage: pob-import <code | build link | file.xml | file with a code> [options]

Options:
  --loadout <key|name>  Show items for this loadout (default: the build's active one)
  --all                 Show items for every loadout
  --mods                List each item's mods
  --json                Print the parsed build as JSON
  -h, --help            Show this help`;

const STAT_LABELS: [string, string][] = [
  ["FullDPS", "Full DPS"],
  ["CombinedDPS", "Combined DPS"],
  ["TotalDPS", "Hit DPS"],
  ["TotalDot", "DoT DPS"],
  ["Life", "Life"],
  ["EnergyShield", "ES"],
  ["TotalEHP", "EHP"],
  ["FireResist", "Fire"],
  ["ColdResist", "Cold"],
  ["LightningResist", "Light"],
  ["ChaosResist", "Chaos"],
  ["EffectiveSpellSuppressionChance", "Suppress"],
];

function fmt(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toFixed(1);
}

function printLoadoutItems(build: PobBuild, loadout: Loadout, showMods: boolean): void {
  const set = build.itemSets.find((s) => s.id === loadout.itemSetId);
  console.log(`\nItems in "${loadout.label}" (item set "${set?.title ?? "?"}"):`);
  const entries = equippedItems(build, loadout);
  if (entries.length === 0) console.log("  (no items)");
  for (const { slot, item } of entries) {
    const p = item.parsed;
    const label = p ? `${displayName(p)}  [${p.rarity.toLowerCase()}]` : `(unreadable: ${item.parseError})`;
    console.log(`  ${slot.padEnd(28)} ${label}`);
    if (showMods && p) {
      for (const m of activeMods(p)) {
        const tag = m.section !== "explicit" ? ` (${m.section})` : m.crafted ? " (crafted)" : "";
        console.log(`  ${"".padEnd(28)}   · ${m.text}${tag}`);
      }
    }
  }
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
  const all = flag("--all");
  const showMods = flag("--mods");
  const loadoutQuery = option("--loadout");
  let input = args.join(" ");
  let from = "argument";
  if (existsSync(input)) {
    from = input;
    input = readFileSync(input, "utf8");
  }

  const result = await importBuild(input);
  const { build } = result;
  if (json) {
    console.log(JSON.stringify(result.build, null, 2));
    return 0;
  }

  const m = build.meta;
  const src = result.source.kind === "url" ? `${result.source.site} (${result.source.url})` : `${result.source.kind} from ${from}`;
  console.log(`Build:   ${m.ascendClassName ?? "?"} (${m.className ?? "?"}), level ${m.level ?? "?"}, version ${m.targetVersion ?? "?"}`);
  console.log(`Source:  ${src}`);
  console.log(`Sets:    ${build.treeSpecs.length} trees, ${build.itemSets.length} item sets, ${build.skillSets.length} skill sets, ${build.configSets.length} config sets, ${Object.keys(build.items).length} items`);
  const stats = STAT_LABELS.filter(([k]) => build.playerStats[k] !== undefined).map(
    ([k, label]) => `${label} ${fmt(build.playerStats[k]!)}`,
  );
  if (stats.length) console.log(`PoB:     ${stats.join(" · ")}  (saved for the active sets)`);

  console.log(`\nLoadouts (${build.loadouts.length}):`);
  for (const l of build.loadouts) {
    const tree = build.treeSpecs.find((s) => s.index === l.treeSpecIndex)?.title;
    const items = build.itemSets.find((s) => s.id === l.itemSetId)?.title;
    const skills = build.skillSets.find((s) => s.id === l.skillSetId)?.title;
    const config = build.configSets.find((s) => s.id === l.configSetId)?.title;
    const active = l.key === build.activeLoadoutKey ? "  ← active" : "";
    const lv = l.levelRange ? `  [Lv ${l.levelRange.min}${l.levelRange.max ? `–${l.levelRange.max}` : "+"}]` : "";
    console.log(`  ${l.label.padEnd(24)} ${l.kind.padEnd(8)} tree "${tree}" · items "${items}" · skills "${skills}" · config "${config}"${lv}${active}`);
  }

  if (all) {
    for (const l of build.loadouts) printLoadoutItems(build, l, showMods);
  } else {
    const loadout = getLoadout(build, loadoutQuery);
    if (!loadout) {
      console.error(`\nNo loadout matches "${loadoutQuery}".`);
      return 1;
    }
    printLoadoutItems(build, loadout, showMods);
  }

  if (build.warnings.length) {
    console.log(`\nWarnings (${build.warnings.length}):`);
    for (const w of build.warnings) console.log(`  - ${w.message}${w.detail ? ` (${w.detail})` : ""}`);
  }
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
