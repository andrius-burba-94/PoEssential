/**
 * Builds the compact stat data the app ships with, from RePoE's exports
 * (https://repoe-fork.github.io/ for PoE1, https://repoe-fork.github.io/poe2/ for PoE2).
 * Run once per league:
 *   npx tsx scripts/build-data.ts                    PoE1 (downloads missing RePoE files into data/repoe/)
 *   npx tsx scripts/build-data.ts --game poe2        PoE2 (data/repoe-poe2/)
 *   ... --refresh                                    downloads them again
 * Output: data/generated/ (PoE1) or data/generated-poe2/ (PoE2): {stats,mods,bases,item-classes}.json
 *
 * The app never downloads game data at runtime, and never calls the trade site's API.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const gameArg = process.argv[process.argv.indexOf("--game") + 1];
const GAME: "poe1" | "poe2" = process.argv.includes("--game") && gameArg === "poe2" ? "poe2" : "poe1";
if (process.argv.includes("--game") && gameArg !== "poe1" && gameArg !== "poe2") throw new Error("--game must be poe1 or poe2");
const POE2 = GAME === "poe2";

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, "data", POE2 ? "repoe-poe2" : "repoe");
const OUT = join(ROOT, "data", POE2 ? "generated-poe2" : "generated");
/** PoE2 has no crafting bench. */
const FILES = POE2
  ? (["stat_translations", "mods", "base_items", "item_classes"] as const)
  : (["stat_translations", "mods", "base_items", "item_classes", "crafting_bench_options"] as const);
/** Where each file is published. PoE2's item stat texts are stat_translations/stat_descriptions. */
const sourceUrl = (f: string) =>
  POE2
    ? `https://repoe-fork.github.io/poe2/${f === "stat_translations" ? "stat_translations/stat_descriptions" : f}.min.json`
    : `https://repoe-fork.github.io/${f}.min.json`;

/** Game text links: "[PlayerItemRarity|Item Rarity]" -> "Item Rarity", "[Poison]" -> "Poison". */
const stripMarkup = (s: string) => s.replace(/\[([^\]|]+)\|([^\]]+)\]/g, "$2").replace(/\[([^\]|]+)\]/g, "$1");

async function ensureRaw(refresh: boolean): Promise<void> {
  mkdirSync(RAW, { recursive: true });
  for (const f of FILES) {
    const path = join(RAW, `${f}.min.json`);
    if (existsSync(path) && !refresh) continue;
    const url = sourceUrl(f);
    console.log(`Downloading ${url}`);
    const res = await fetch(url, { headers: { "User-Agent": "PoEBuildChecker/0.1.0 (data build)" } });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    writeFileSync(path, await res.text());
  }
}

const load = <T>(f: string): T => JSON.parse(readFileSync(join(RAW, `${f}.min.json`), "utf8")) as T;

interface RawVariant {
  condition: { min?: number; max?: number }[];
  format: string[];
  index_handlers: string[][];
  string: string;
}
interface RawTranslation {
  English?: RawVariant[];
  ids: string[];
  trade_stats?: { id: string; text: string; type: string }[] | null;
}
interface RawMod {
  domain: string;
  generation_type: string;
  groups: string[];
  type: string;
  required_level: number;
  is_essence_only: boolean;
  spawn_weights: { tag: string; weight: number }[];
  stats: { id: string; min: number; max: number }[];
  name: string;
  text?: string;
}
interface RawBase {
  domain: string;
  item_class: string;
  name: string;
  tags: string[];
  implicits: string[];
  release_state: string;
  requirements?: { level: number; strength: number; dexterity: number; intelligence: number } | null;
  properties?: Record<string, unknown>;
}

/** Base defence ranges ({min, max} in RePoE) as [min, max]. */
function defenceRanges(props: Record<string, unknown> | undefined): Record<string, [number, number]> | undefined {
  if (!props) return undefined;
  const out: Record<string, [number, number]> = {};
  for (const [raw, key] of [["armour", "ar"], ["evasion", "ev"], ["energy_shield", "es"], ["ward", "wd"]] as const) {
    const v = props[raw] as { min?: number; max?: number } | undefined;
    if (v && typeof v.min === "number" && typeof v.max === "number" && v.max > 0) out[key] = [v.min, v.max];
  }
  return Object.keys(out).length ? out : undefined;
}
interface RawItemClass {
  category?: string | null;
  category_id?: string | null;
  name: string;
  influence_tags?: string[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NUM = "([+-]?\\d+(?:\\.\\d+)?)";

function main(): void {
  const translations = load<RawTranslation[]>("stat_translations");
  const mods = load<Record<string, RawMod>>("mods");
  const bases = load<Record<string, RawBase>>("base_items");
  const itemClasses = load<Record<string, RawItemClass>>("item_classes");

  // Stat ids that real item mods use, to prefer item stats when texts collide.
  const itemStatIds = new Set<string>();
  for (const m of Object.values(mods)) {
    if (["item", "crafted", "flask", "jewel", "abyss_jewel", "affliction_jewel", "desecrated"].includes(m.domain)) {
      for (const s of m.stats) itemStatIds.add(s.id);
    }
  }

  // ---- stats.json ----
  const stats = [];
  for (const t of translations) {
    const trade = (t.trade_stats ?? []).filter((x) => x.type !== "pseudo");
    if (trade.length === 0) continue; // not an item stat anyone can search for
    const key = trade[0]!.id.replace(/^\w+\./, "");
    const variants = [];
    for (const v of t.English ?? []) {
      const text = stripMarkup(v.string);
      if (text.includes("\n")) continue; // multi-line stats are matched by text fallback
      let re = escapeRe(text);
      const args: { i: number; neg?: 1; h?: string }[] = [];
      // Placeholders appear in the string as {0}, {1}...; captures are in order of appearance.
      const order = [...text.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
      for (const i of order) {
        re = re.replace(escapeRe(`{${i}}`), NUM);
        const handlers = v.index_handlers[i] ?? [];
        const other = handlers.find((h) => h !== "negate" && h !== "canonical_stat");
        args.push({ i, ...(handlers.includes("negate") ? { neg: 1 as const } : {}), ...(other ? { h: other } : {}) });
      }
      variants.push({ s: text.replace(/\{\d+\}/g, "#"), re: `^${re}$`, a: args });
    }
    if (variants.length === 0) continue;
    stats.push({
      k: key,
      ids: t.ids,
      tpl: trade[0]!.text,
      ...(t.ids.every((id) => id.startsWith("local_")) ? { loc: 1 } : {}),
      ...(t.ids.some((id) => itemStatIds.has(id)) ? { item: 1 } : {}),
      v: variants,
    });
  }

  // Bench crafts: mod id -> item classes it can be crafted on.
  const bench = POE2 ? [] : load<{ actions: { add_explicit_mod?: string }; item_classes: string[] }[]>("crafting_bench_options");
  const benchClasses = new Map<string, Set<string>>();
  for (const opt of bench) {
    const modId = opt.actions.add_explicit_mod;
    if (!modId) continue;
    let set = benchClasses.get(modId);
    if (!set) benchClasses.set(modId, (set = new Set()));
    for (const c of opt.item_classes) set.add(c);
  }

  // ---- mods.json: affixes that can roll (or be crafted) on items ----
  const outMods = [];
  for (const [id, m] of Object.entries(mods)) {
    const affix = m.generation_type === "prefix" ? "p" : m.generation_type === "suffix" ? "s" : null;
    if (!affix) continue;
    const bc = benchClasses.get(id);
    // PoE2 has no bench: its few "crafted" mods come from other sources, so they're kept as
    // special-only affixes (like essences), never offered as bench crafts.
    const crafted = POE2 ? false : m.domain === "crafted" || !!bc;
    // PoE2 desecrated mods (revealed with Abyssal bones) are normal prefixes/suffixes on the item.
    const special = m.is_essence_only || (POE2 && (m.domain === "desecrated" || m.domain === "crafted"));
    if (!crafted && !["item", "flask", "jewel", "abyss_jewel", ...(POE2 ? ["desecrated", "crafted"] : [])].includes(m.domain)) continue;
    if (/^Hellscape/.test(id)) continue; // scourge-style rolls, not normal affixes
    const spawns = m.spawn_weights.filter((w) => w.weight > 0);
    if (!crafted && spawns.length === 0 && !special) continue;
    if (m.stats.length === 0) continue;
    outMods.push({
      id,
      d: m.domain,
      t: m.type,
      a: affix,
      l: m.required_level,
      st: m.stats.map((s) => [s.id, s.min, s.max]),
      // Order matters: the first tag the base has decides the weight.
      sw: m.spawn_weights.map((w) => [w.tag, w.weight]),
      ...(crafted ? { c: 1 } : {}),
      ...(bc ? { bc: [...bc] } : {}),
      ...(special ? { e: 1 } : {}),
      ...(m.name ? { n: m.name } : {}),
    });
  }

  // ---- bases.json ----
  const outBases: Record<string, { c: string; t: string[]; r?: number[]; p?: Record<string, [number, number]> }> = {};
  for (const b of Object.values(bases)) {
    if (b.domain !== "item" && b.domain !== "flask" && b.domain !== "abyss_jewel" && b.domain !== "misc") continue;
    if (b.release_state !== "released" || !b.name || outBases[b.name]) continue;
    if (!itemClasses[b.item_class]) continue;
    const r = b.requirements;
    const p = defenceRanges(b.properties);
    outBases[b.name] = {
      c: b.item_class,
      t: b.tags,
      ...(r ? { r: [r.level, r.strength, r.dexterity, r.intelligence] } : {}),
      ...(p ? { p } : {}),
    };
  }

  // ---- item-classes.json ----
  const outClasses: Record<string, { n: string; cat?: string; inf?: string[] }> = {};
  for (const [id, c] of Object.entries(itemClasses)) {
    outClasses[id] = {
      n: c.name,
      ...(c.category_id ? { cat: c.category_id } : {}),
      ...(c.influence_tags?.length ? { inf: c.influence_tags } : {}),
    };
  }

  mkdirSync(OUT, { recursive: true });
  const write = (name: string, data: unknown) => {
    const text = JSON.stringify(data);
    writeFileSync(join(OUT, name), text);
    console.log(`${name.padEnd(20)} ${(text.length / 1024).toFixed(0).padStart(6)} KB`);
  };
  const meta = { source: POE2 ? "https://repoe-fork.github.io/poe2/ (PoE2)" : "https://repoe-fork.github.io/ (PoE1)", game: GAME, built: new Date().toISOString().slice(0, 10) };
  write("stats.json", { meta, stats });
  write("mods.json", { meta, mods: outMods });
  write("bases.json", { meta, bases: outBases });
  write("item-classes.json", { meta, classes: outClasses });
  console.log(`${stats.length} stats, ${outMods.length} mods, ${Object.keys(outBases).length} bases`);
}

await ensureRaw(process.argv.includes("--refresh"));
main();
