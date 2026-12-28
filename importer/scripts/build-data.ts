/**
 * Builds the compact stat data the app ships with, from RePoE's exports
 * (https://repoe-fork.github.io/ for PoE1, https://repoe-fork.github.io/poe2/ for PoE2).
 * Run once per league:
 *   npx tsx scripts/build-data.ts                    PoE1 (downloads missing RePoE files into data/repoe/)
 *   npx tsx scripts/build-data.ts --game poe2        PoE2 (data/repoe-poe2/)
 *   ... --refresh                                    downloads them again
 *   ... --out <dir>                                  writes there instead (compare before replacing)
 *   ... --keep-stats                                 keeps the current stats.json and writes the rest
 *                                                    (when RePoE's stat texts are broken, see below)
 *   ... --allow-fewer                                writes even when a file loses entries
 *   ... --bases-only                                 only rewrites bases.json and exchange-ids.json, from
 *                                                    the files already in data/repoe(-poe2)/ (no download;
 *                                                    implicit lines need mods.min.json there)
 * Output: data/generated/ (PoE1) or data/generated-poe2/ (PoE2): {stats,mods,bases,item-classes,exchange-ids}.json
 *
 * Nothing is written when an export looks broken: no English stat texts or no trade ids (RePoE's
 * PoE2 1.0.0.2.4 export had neither, repoe-fork/repoe-fork#83), or a file with over 10% fewer
 * stats, mods, bases or base implicit lines than the committed one.
 *
 * The app never downloads game data at runtime.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const gameArg = process.argv[process.argv.indexOf("--game") + 1];
const GAME: "poe1" | "poe2" = process.argv.includes("--game") && gameArg === "poe2" ? "poe2" : "poe1";
if (process.argv.includes("--game") && gameArg !== "poe1" && gameArg !== "poe2") throw new Error("--game must be poe1 or poe2");
const POE2 = GAME === "poe2";

const ROOT = join(import.meta.dirname, "..");
const RAW = join(ROOT, "data", POE2 ? "repoe-poe2" : "repoe");
/** The committed output, which a new build is checked against. */
const COMMITTED = join(ROOT, "data", POE2 ? "generated-poe2" : "generated");
/** --out <dir> writes elsewhere (a dry run to compare with the committed data). */
const outArg = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : undefined;
if (process.argv.includes("--out") && !outArg) throw new Error("--out needs a folder");
const OUT = outArg ?? COMMITTED;
/** A file may lose up to this share of its entries before the build refuses to write (see checkShrink). */
const MAX_SHRINK = 0.1;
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
  /** The item level the base starts dropping at. */
  drop_level?: number;
  requirements?: { level: number; strength: number; dexterity: number; intelligence: number } | null;
  properties?: Record<string, unknown>;
  visual_identity?: { dds_file?: string };
}
interface OutBase {
  c: string;
  t: string[];
  r?: number[];
  p?: Record<string, [number, number]>;
  d?: number;
  w?: [number, number, number, number];
  bl?: number;
  g?: number;
  i?: string[];
  o?: string[][];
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
/** Weapon numbers: [physical min, physical max, attack time in ms, critical chance in 1/100 %]. */
function weaponNumbers(props: Record<string, unknown> | undefined): [number, number, number, number] | undefined {
  const n = (k: string) => (typeof props?.[k] === "number" ? (props[k] as number) : undefined);
  const [min, max, time, crit] = [n("physical_damage_min"), n("physical_damage_max"), n("attack_time"), n("critical_strike_chance")];
  return min !== undefined && max !== undefined && time ? [min, max, time, crit ?? 0] : undefined;
}

/**
 * bases.json: every released base with its class, tags, requirements, drop level, defences,
 * weapon numbers and range, block chance and the text of its implicits (those the game shows).
 *
 * The game has bases that share a name. One it no longer drops (PoE1's old quivers) gives way to the
 * current one. Versions that differ only in their implicits (Two-Stone Ring's three pairs of
 * resistances) are one entry: `i` has the lines they all have, `o` each version's own lines.
 */
function buildBases(bases: Record<string, RawBase>, knownClass: (id: string) => boolean, mods: Record<string, RawMod> | undefined): Record<string, OutBase> {
  const outBases: Record<string, OutBase> = {};
  const byName = new Map<string, { b: RawBase; old: boolean }[]>();
  for (const [id, b] of Object.entries(bases)) {
    if (b.domain !== "item" && b.domain !== "flask" && b.domain !== "abyss_jewel" && b.domain !== "misc") continue;
    if (b.release_state !== "released" || !b.name) continue;
    if (!knownClass(b.item_class)) continue;
    // Royale's bases (a removed mode) are only told apart by their id.
    const old = b.tags.includes("trade_market_legacy_item") || /Royale/.test(id);
    byName.set(b.name, [...(byName.get(b.name) ?? []), { b, old }]);
  }
  // Hidden implicits (a weapon's built-in damage type, a granted skill) have no text.
  const linesOf = (b: RawBase) => (b.implicits ?? []).flatMap((id) => (mods?.[id]?.text ? stripMarkup(mods[id]!.text!).split("\n") : [])).filter((l) => l.trim());
  for (const [name, all] of byName) {
    const current = all.some((x) => !x.old) ? all.filter((x) => !x.old) : all;
    const b = current[0]!.b;
    const r = b.requirements;
    const p = defenceRanges(b.properties);
    const w = weaponNumbers(b.properties);
    const block = b.properties?.block;
    const range = b.properties?.range;
    const versions = current.filter((x) => x.b.item_class === b.item_class).map((x) => linesOf(x.b));
    const implicits = versions[0]!.filter((l) => versions.every((v) => v.includes(l)));
    const own = [...new Map(versions.map((v) => v.filter((l) => !implicits.includes(l))).map((v) => [v.join("\n"), v])).values()];
    outBases[name] = {
      c: b.item_class,
      t: b.tags,
      ...(r ? { r: [r.level, r.strength, r.dexterity, r.intelligence] } : {}),
      ...(p ? { p } : {}),
      ...(typeof b.drop_level === "number" && b.drop_level > 0 ? { d: b.drop_level } : {}),
      ...(w ? { w } : {}),
      ...(typeof block === "number" && block > 0 ? { bl: block } : {}),
      // Melee weapons only: the exports give ranged weapons 120 or so, which no tooltip shows.
      ...(w && typeof range === "number" && range > 0 && range < 60 ? { g: range } : {}),
      ...(implicits.length ? { i: implicits } : {}),
      ...(own.length > 1 ? { o: own } : {}),
    };
  }
  return outBases;
}

/** What the in-game Currency Exchange can hold, never gear: the classes seen in its hourly data. */
const EXCHANGE_CLASSES = new Set([
  "StackableCurrency", "MapFragment", "VaultKey", "DivinationCard", "DelveStackableSocketableCurrency",
  // PoE2
  "UncutSkillGemStackable", "UncutSupportGemStackable", "UncutReservationGemStackable", "SoulCore", "Omen", "Breachstone",
  "Expedition2Logbooks", "PinnacleKeyStackable", "PinnacleKey_OLD", "AtlasCurrency", "IncubatorStackable",
]);

/** exchange-ids.json: name -> the ids the exchange's hourly data may use for it (a name can have several). */
function buildExchangeIds(bases: Record<string, RawBase>): Record<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [id, b] of Object.entries(bases)) {
    // PoE2's lineage supports are the only gems traded there.
    const lineage = b.item_class === "Support Skill Gem" && /\/Lineage\//.test(b.visual_identity?.dds_file ?? "");
    if (b.release_state !== "released" || !b.name || !(lineage || EXCHANGE_CLASSES.has(b.item_class))) continue;
    out.set(b.name, [...(out.get(b.name) ?? []), id]);
  }
  return Object.fromEntries([...out].sort(([a], [z]) => a.localeCompare(z)));
}

interface RawItemClass {
  category?: string | null;
  category_id?: string | null;
  name: string;
  influence_tags?: string[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NUM = "([+-]?\\d+(?:\\.\\d+)?)";

/**
 * PoE2: the caster weapons' "more Spell Damage" lines, whose text RePoE's export leaves out. Text and
 * trade ids from Exiled Exchange 2 (MIT, see NOTICE.md). Wands, staves and foci each have their own
 * stat for the same line: the first is listed here, the others in trade-types.json.
 */
const CASTER_LINES: [key: string, id: string, text: string][] = [
  ["stat_1545988421", "wand_mod_cold_spell_damage_+%_final", "#% more Spell Cold Damage"],
  ["stat_3353271318", "staff_mod_physical_spell_damage_+%_final", "#% more Spell Physical Damage"],
  ["stat_586295982", "wand_mod_all_spell_damage_+%_final", "#% more Spell Damage"],
  ["stat_1727490735", "wand_mod_fire_spell_damage_+%_final", "#% more Spell Fire Damage"],
];
const casterStats = () =>
  CASTER_LINES.map(([k, id, tpl]) => ({ k, ids: [id], tpl, item: 1, v: [{ s: tpl, re: `^${escapeRe(tpl).replace("#", NUM)}$`, a: [{ i: 0 }] }] }));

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
  const stats: object[] = POE2 ? casterStats() : [];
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
    // Mods of the removed Royale mode: only the id tells them from the real ones (same domain,
    // group and spawn weights), and their wide ranges hide the real tiers.
    if (/Royale_*$/.test(id)) continue;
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
  const outBases = buildBases(bases, (id) => !!itemClasses[id], mods);

  // ---- item-classes.json ----
  const outClasses: Record<string, { n: string; cat?: string; inf?: string[] }> = {};
  for (const [id, c] of Object.entries(itemClasses)) {
    outClasses[id] = {
      n: c.name,
      ...(c.category_id ? { cat: c.category_id } : {}),
      ...(c.influence_tags?.length ? { inf: c.influence_tags } : {}),
    };
  }

  // ---- Refuse to write a broken export over good data ----
  const keepStats = process.argv.includes("--keep-stats");
  const problems: string[] = [];
  if (!keepStats) {
    const withText = translations.filter((t) => t.English?.length).length;
    const withTrade = translations.filter((t) => t.trade_stats?.some((x) => x.type !== "pseudo")).length;
    if (withText === 0) problems.push(`none of RePoE's ${translations.length} stat translations has English text (an upstream export bug, e.g. repoe-fork/repoe-fork#83), so stats.json would be empty`);
    else if (withTrade === 0) problems.push("none of RePoE's stat translations has trade ids, so stats.json would be empty");
    else if (stats.length === 0) problems.push("stats.json would be empty");
  }
  const previous = committedCounts();
  const fresh = { stats: stats.length, mods: outMods.length, bases: Object.keys(outBases).length, implicitLines: Object.values(outBases).filter((b) => b.i || b.o).length };
  for (const [what, n] of Object.entries(fresh) as [keyof typeof fresh, number][]) {
    if (what === "stats" && keepStats) continue;
    const was = previous?.[what];
    if (was && n < was * (1 - MAX_SHRINK)) problems.push(`${what}: ${n}, down from ${was} in the committed data`);
  }
  if (problems.length && !process.argv.includes("--allow-fewer")) {
    throw new Error(
      `Not writing ${OUT}: the export looks broken.\n  - ${problems.join("\n  - ")}\n` +
        "Wait for a fixed RePoE export, or rebuild the rest with --keep-stats (or bases.json alone with --bases-only). " +
        "--allow-fewer writes anyway, for a real removal.",
    );
  }

  mkdirSync(OUT, { recursive: true });
  const write = (name: string, data: unknown) => {
    const text = JSON.stringify(data);
    writeFileSync(join(OUT, name), text);
    console.log(`${name.padEnd(20)} ${(text.length / 1024).toFixed(0).padStart(6)} KB`);
  };
  const meta = { source: POE2 ? "https://repoe-fork.github.io/poe2/ (PoE2)" : "https://repoe-fork.github.io/ (PoE1)", game: GAME, built: new Date().toISOString().slice(0, 10) };
  if (keepStats) {
    if (!existsSync(join(OUT, "stats.json"))) throw new Error(`--keep-stats: there is no ${join(OUT, "stats.json")} to keep`);
    console.log("stats.json           kept (--keep-stats)");
  } else write("stats.json", { meta, stats });
  write("mods.json", { meta, mods: outMods });
  write("bases.json", { meta, bases: outBases });
  write("item-classes.json", { meta, classes: outClasses });
  write("exchange-ids.json", { meta, ids: buildExchangeIds(bases) });
  console.log(`${keepStats ? "stats kept" : `${stats.length} stats`}, ${outMods.length} mods, ${Object.keys(outBases).length} bases`);
}

/** How many entries the committed data has, to catch an export that lost some. */
function committedCounts(): { stats: number; mods: number; bases: number; implicitLines: number } | undefined {
  const file = (name: string) => join(COMMITTED, name);
  if (!["stats.json", "mods.json", "bases.json"].every((f) => existsSync(file(f)))) return undefined;
  const read = <T>(name: string) => JSON.parse(readFileSync(file(name), "utf8")) as T;
  const bases = Object.values(read<{ bases: Record<string, OutBase> }>("bases.json").bases);
  return {
    stats: read<{ stats: unknown[] }>("stats.json").stats.length,
    mods: read<{ mods: unknown[] }>("mods.json").mods.length,
    bases: bases.length,
    implicitLines: bases.filter((b) => b.i || b.o).length,
  };
}

/** Only bases.json and exchange-ids.json, from the raw files already on disk and the item classes already built. */
function basesOnly(): void {
  const raw = (f: string) => join(RAW, `${f}.min.json`);
  if (!existsSync(raw("base_items"))) throw new Error(`${raw("base_items")} is missing: run without --bases-only once`);
  const { classes } = JSON.parse(readFileSync(join(OUT, "item-classes.json"), "utf8")) as { classes: Record<string, unknown> };
  const mods = existsSync(raw("mods")) ? load<Record<string, RawMod>>("mods") : undefined;
  if (!mods) console.log(`No ${raw("mods")}: bases.json gets no implicit lines`);
  const bases = load<Record<string, RawBase>>("base_items");
  const outBases = buildBases(bases, (id) => !!classes[id], mods);
  const meta = { source: POE2 ? "https://repoe-fork.github.io/poe2/ (PoE2)" : "https://repoe-fork.github.io/ (PoE1)", game: GAME, built: new Date().toISOString().slice(0, 10) };
  writeFileSync(join(OUT, "bases.json"), JSON.stringify({ meta, bases: outBases }));
  const ids = buildExchangeIds(bases);
  writeFileSync(join(OUT, "exchange-ids.json"), JSON.stringify({ meta, ids }));
  console.log(`bases.json: ${Object.keys(outBases).length} bases, exchange-ids.json: ${Object.keys(ids).length} names`);
}

if (process.argv.includes("--bases-only")) {
  basesOnly();
  process.exit(0);
}
await ensureRaw(process.argv.includes("--refresh"));
main();
