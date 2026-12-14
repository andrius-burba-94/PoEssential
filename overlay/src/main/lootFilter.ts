/**
 * Loot filter for the build: highlight blocks for the bases and uniques the build uses, put in
 * front of a normal filter (the player's own, or NeverSink's) with PoE's `Import` command, or
 * (PoE2) in front of a copy of it.
 *
 * PoE checks blocks top to bottom and the first match wins, so our blocks come first and
 * everything else is left to the base filter, at its strictness. Our blocks are narrow (exact
 * base names with `==`, rarity, not corrupted) and use the player's highlight colour (default
 * cyan, which no common filter uses).
 * Pure functions: no Electron, no file system (see lootFilterFiles.ts for writing).
 */
import { restyleFilter, type StyleTable } from "./filterStyles.js";

export interface BaseInfo {
  /** Item class, e.g. "Body Armour". */
  c: string;
  /** Tags, e.g. ["int_armour", "body_armour", ...]. */
  t: string[];
  /** Requirements: [level, str, dex, int]. */
  r?: [number, number, number, number];
}

export interface FilterSources {
  /** Rare/magic/normal items the build uses: their bases. */
  bases: string[];
  /** Uniques the build uses, with their bases (filters can't match a unique by name). */
  uniques: { name: string; base: string }[];
}

export interface FilterPlan {
  uniques: { name: string; base: string }[];
  /** The exact bases the build uses (rares, plus crafting bases). */
  exact: string[];
  /** Bases a tier or two above/below, same item class and defence type. */
  similar: string[];
  /** Names that aren't real base types (left out, so nothing matches by accident). */
  unknown: string[];
}

// "Shield" in PoE1; PoE2 1.0 splits shields into Tower Shields, Targes and Crest Shields.
const ARMOUR = new Set(["Helmet", "Body Armour", "Gloves", "Boots", "Shield", "TowerShield", "Targe", "CrestShield", "Buckler", "Focus"]);
const WEAPONS = new Set([
  "Claw", "Dagger", "Rune Dagger", "Wand", "One Hand Sword", "Thrusting One Hand Sword", "One Hand Axe", "One Hand Mace",
  "Sceptre", "Bow", "Staff", "Warstaff", "Two Hand Sword", "Two Hand Axe", "Two Hand Mace", "Fishing Rod",
  // PoE2
  "Spear", "Flail", "Crossbow", "Talisman", "TrapTool",
]);
/** Item classes where rare/crafting highlights help; jewels and flasks only get unique highlights. */
const GEAR = new Set([...ARMOUR, ...WEAPONS, "Ring", "Amulet", "Belt", "Quiver"]);
const DEFENCE_TAGS = ["str_armour", "dex_armour", "int_armour", "str_dex_armour", "str_int_armour", "dex_int_armour", "str_dex_int_armour"];
/** Bases with special implicits or that never drop normally: no "similar" ladder for these. */
const OFF_LADDER = ["atlas_base_type", "demigods"];

/**
 * NeverSink's colour styles bundled with the app (the same presets FilterBlade offers). PoE1 has
 * only the filters' own colours. PoE2 has a table per style in its filters folder
 * (styles/<id>.json, see filterStyles.ts), applied to the strictness file when the filter is
 * written. CustomSounds isn't bundled: it needs sound files next to it.
 */
export const FILTER_STYLES: Record<"poe1" | "poe2", readonly { id: string; label: string }[]> = {
  poe1: [{ id: "default", label: "Default" }],
  poe2: [
    { id: "default", label: "Default" },
    { id: "aura", label: "Aura" },
    { id: "cobalt", label: "Cobalt" },
    { id: "darkmode", label: "Dark mode" },
    { id: "mythic", label: "Mythic" },
    { id: "nebula", label: "Nebula" },
    { id: "sunprism", label: "Sunprism" },
    { id: "vaal", label: "Vaal" },
    { id: "zen", label: "Zen" },
  ],
};

/**
 * NeverSink's strictnesses bundled with the app, per game (ids stay the same across games).
 * PoE1 ships three; PoE2 all seven FilterBlade offers. `copyAs`: the name of the copy in PoE1's
 * folder, which our filter imports.
 */
const STRICTNESS = [
  { id: "neversink-0", label: "NeverSink's filter: Soft", file: "NeverSink-0-SOFT.filter", copyAs: "PoEssential base - NeverSink Soft.filter" },
  { id: "neversink-1", label: "NeverSink's filter: Regular", file: "NeverSink-1-REGULAR.filter", copyAs: "PoEssential base - NeverSink Regular.filter" },
  { id: "neversink-2", label: "NeverSink's filter: Semi-strict", file: "NeverSink-2-SEMI-STRICT.filter", copyAs: "PoEssential base - NeverSink Semi-strict.filter" },
  { id: "neversink-3", label: "NeverSink's filter: Strict", file: "NeverSink-3-STRICT.filter", copyAs: "PoEssential base - NeverSink Strict.filter" },
  { id: "neversink-4", label: "NeverSink's filter: Very strict", file: "NeverSink-4-VERY-STRICT.filter", copyAs: "PoEssential base - NeverSink Very strict.filter" },
  { id: "neversink-5", label: "NeverSink's filter: Uber strict", file: "NeverSink-5-UBER-STRICT.filter", copyAs: "PoEssential base - NeverSink Uber strict.filter" },
  { id: "neversink-6", label: "NeverSink's filter: Uber plus strict", file: "NeverSink-6-UBER-PLUS-STRICT.filter", copyAs: "PoEssential base - NeverSink Uber plus strict.filter" },
] as const;
export type BundledFilter = (typeof STRICTNESS)[number];
export const BUNDLED_FILTERS: Record<"poe1" | "poe2", readonly BundledFilter[]> = {
  poe1: STRICTNESS.slice(1, 4),
  poe2: STRICTNESS,
};

/** How many tiers up and down "similar bases" can reach (the settings offer 0 to this). */
export const MAX_TIERS = 3;

/** The style to use: the saved one if this game bundles it, else "default". */
export function filterStyle(game: "poe1" | "poe2", saved?: string): string {
  return FILTER_STYLES[game].some((s) => s.id === saved) ? saved! : "default";
}

/** NeverSink's strictness number for a bundled filter (0 Soft ... 6 Uber plus strict). */
export function strictnessLevel(b: BundledFilter): number {
  return Number(b.id.slice("neversink-".length));
}

/**
 * A bundled filter's text in a style: `read` gets a file from the game's filters folder (a
 * strictness file, or styles/<id>.json). Without a table for the style (PoE1), the file as it is.
 */
export function bundledFilterText(b: BundledFilter, style: string, read: (file: string) => string | undefined): string {
  const text = read(b.file);
  if (text === undefined) throw new Error(`${b.file} is missing`);
  const table = read(`styles/${style}.json`);
  return table === undefined ? text : restyleFilter(text, JSON.parse(table) as StyleTable, strictnessLevel(b));
}

/**
 * The base names the game's filters accept (importer's filterBaseList). Our base data comes from
 * RePoE, which can lag behind the game (PoE2 1.0 dropped "Steeltoe Boots"), and one unknown name
 * makes the game refuse the whole filter, so nothing goes in a `BaseType` line unless it's here.
 * Without a list, every base in the data counts.
 */
export interface ValidBases {
  /** Accessories, armour, weapons, flasks and jewels. */
  gear: Set<string>;
  /** Every accepted name. */
  all: Set<string>;
}

/**
 * The game's base name for a PoB base name. PoB writes some bases with a suffix the game
 * doesn't use, e.g. "Two-Toned Boots (Armour/Evasion)" for "Two-Toned Boots".
 * Undefined for names a filter can't use: not a base we know, or not one the game accepts.
 */
export function gameBaseName(name: string, bases: Record<string, BaseInfo>, valid?: ValidBases): string | undefined {
  const known = (n: string) => (valid ? valid.all.has(n) : !!bases[n]);
  if (known(name)) return name;
  const plain = name.replace(/\s*\([^)]*\)\s*$/, "");
  return plain !== name && known(plain) ? plain : undefined;
}

/**
 * Which ladder a base belongs to (same class, and same defence type for armour), if any.
 * PoE2's Runeforged and Runemastered bases (ward on top of their defences) are a ladder of their
 * own: next to a Silk Robe they'd crowd out the plain robes a tier up and down.
 */
export function ladderKey(name: string, b: BaseInfo): string | undefined {
  if (OFF_LADDER.some((t) => b.t.includes(t))) return undefined;
  const rune = b.t.includes("runeforged") ? "|runeforged" : "";
  if (ARMOUR.has(b.c)) {
    const d = b.t.find((t) => DEFENCE_TAGS.includes(t));
    return d ? `${b.c}|${d}${rune}` : undefined;
  }
  if (WEAPONS.has(b.c)) return `${b.c}${rune}`;
  return undefined; // rings, amulets, belts, quivers: no linear ladder (implicits differ)
}

/** Bases up to `tiers` steps below and above in the same ladder, ordered by level; only names the game accepts. */
export function similarBases(name: string, bases: Record<string, BaseInfo>, tiers: number, valid?: ValidBases): string[] {
  const b = bases[name];
  if (!b || tiers <= 0) return [];
  const key = ladderKey(name, b);
  if (!key) return [];
  const ladder = Object.entries(bases)
    .filter(([n, x]) => (n === name || !valid || valid.all.has(n)) && ladderKey(n, x) === key)
    .sort(([na, a], [nb, b2]) => (a.r?.[0] ?? 0) - (b2.r?.[0] ?? 0) || na.localeCompare(nb))
    .map(([n]) => n);
  const i = ladder.indexOf(name);
  return ladder.slice(Math.max(0, i - tiers), i + tiers + 1).filter((n) => n !== name);
}

/**
 * Works out what to highlight. With `valid`, every name in the plan is one the game accepts;
 * bases the game has that our data doesn't (new in a patch) still get exact highlights if the
 * list files them as gear, just no "similar" ladder.
 */
export function planFilter(src: FilterSources, bases: Record<string, BaseInfo>, tiers: number, valid?: ValidBases): FilterPlan {
  const unknown = new Set<string>();
  const exact = new Set<string>();
  // The base data has no PoE1 jewels: those only matter for uniques (rares only cover gear).
  const isJewel = (name: string) => /^[A-Za-z' ]+ Jewel$/.test(name);
  const isGear = (n: string) => (bases[n] ? GEAR.has(bases[n]!.c) : !!valid?.gear.has(n) && !isJewel(n));
  for (const raw of src.bases) {
    const n = gameBaseName(raw, bases, valid);
    if (n) {
      if (isGear(n)) exact.add(n);
    } else if (!isJewel(raw)) unknown.add(raw);
  }
  const uniques = new Map<string, { name: string; base: string }>();
  for (const u of src.uniques) {
    const n = gameBaseName(u.base, bases, valid) ?? (!valid && isJewel(u.base) ? u.base : undefined);
    if (!n) unknown.add(u.base);
    else uniques.set(`${u.name}|${n}`, { name: u.name, base: n });
  }
  const similar = new Set<string>();
  for (const n of exact) for (const s of similarBases(n, bases, tiers, valid)) if (!exact.has(s)) similar.add(s);
  const byName = (a: string, b: string) => a.localeCompare(b);
  return {
    uniques: [...uniques.values()].sort((a, b) => a.name.localeCompare(b.name)),
    exact: [...exact].sort(byName),
    similar: [...similar].sort(byName),
    unknown: [...unknown].sort(byName),
  };
}

/** Marks files written by PoEssential (never overwrite a filter that doesn't start with it). */
export const FILTER_MARKER = "# Generated by PoEssential";

const quote = (names: string[]) => names.filter((n) => !/["\r\n]/.test(n)).map((n) => `"${n}"`).join(" ");

/** The highlight colour when none is saved: cyan, which NeverSink's styles and PoE's own colours don't use. */
export const DEFAULT_HIGHLIGHT = "#00dcdc";

/**
 * The colours a filter can give beams (PlayEffect) and minimap icons, with roughly how they look
 * in game. Borders and backgrounds take any colour; these two only take a name.
 */
const GAME_COLOURS: readonly [string, number, number, number][] = [
  ["Red", 255, 40, 40],
  ["Green", 60, 210, 60],
  ["Blue", 60, 110, 255],
  ["Brown", 150, 100, 50],
  ["White", 255, 255, 255],
  ["Yellow", 255, 230, 40],
  ["Cyan", 0, 220, 220],
  ["Grey", 140, 140, 140],
  ["Orange", 255, 140, 0],
  ["Pink", 255, 110, 200],
  ["Purple", 160, 70, 230],
];

/** A saved highlight colour ("#rrggbb"), or the default when it isn't one. */
export function highlightColour(saved?: string): string {
  return typeof saved === "string" && /^#[0-9a-f]{6}$/i.test(saved) ? saved.toLowerCase() : DEFAULT_HIGHLIGHT;
}

function rgb(hex: string): [number, number, number] {
  const h = highlightColour(hex);
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

/** The game colour name closest to `hex`, for the beam and minimap icon. */
export function gameColourName(hex: string): string {
  const [r, g, b] = rgb(hex);
  let best = "Cyan";
  let bestD = Infinity;
  for (const [name, R, G, B] of GAME_COLOURS) {
    // Weighted RGB distance: close enough to how people see colour for 11 choices.
    const d = 2 * (r - R) ** 2 + 4 * (g - G) ** 2 + 3 * (b - B) ** 2;
    if (d < bestD) [best, bestD] = [name, d];
  }
  return best;
}

export interface RenderOptions {
  source: string;
  importFile?: string;
  generatedAt: string;
  tiers: number;
  inline?: { name: string; text: string };
  /** Highlight colour, "#rrggbb" (default cyan). */
  colour?: string;
  /** Area level where maps start (PoE1 68, PoE2 65): below it, normal and magic build bases show at any item level. */
  endgameAreaLevel?: number;
}

/**
 * The filter text: our blocks, then the base filter (`Import` of a file in the same folder, or a
 * copy of it). PoE uses the first block an item matches, so our blocks win over the base filter's
 * own rules, its strictness hiders included: build items always show.
 *   - Build uniques, and rares on the build's bases: border, beam and minimap icon in the chosen colour.
 *   - Normal and magic items on the build's bases: shown while levelling (any item level, for
 *     upgrades and crafting), and in maps from item level 82 (crafting bases).
 *   - Similar bases (the same, a tier or more away): a thinner, dimmer version of the same look.
 */
export function renderFilter(plan: FilterPlan, o: RenderOptions): string {
  const [r, g, b] = rgb(o.colour ?? DEFAULT_HIGHLIGHT);
  const name = gameColourName(o.colour ?? DEFAULT_HIGHLIGHT);
  const border = `${r} ${g} ${b} 255`;
  const dimBorder = `${r} ${g} ${b} 170`;
  const shade = (f: number, a: number) => `${Math.round(r * f)} ${Math.round(g * f)} ${Math.round(b * f)} ${a}`;
  const maps = o.endgameAreaLevel ?? 68;
  const lines: string[] = [
    FILTER_MARKER,
    `# Build highlights for: ${o.source.replace(/[\r\n]/g, " ")}`,
    `# Created ${o.generatedAt}. Make it again in PoEssential (Settings > Loot filter) after changing the build.`,
    o.inline ? `# Everything below our blocks is a copy of "${o.inline.name.replace(/[\r\n]/g, " ")}".` : "# Everything below our blocks comes from the imported filter.",
    `# Highlight colour ${highlightColour(o.colour)} (beam and minimap icon: ${name}).`,
    "",
  ];
  const block = (comment: string, body: string[]) => lines.push(`# ${comment}`, "Show", ...body.map((l) => `\t${l}`), "");
  const uniqueBases = [...new Set(plan.uniques.map((u) => u.base))];
  if (uniqueBases.length) {
    lines.push(`# Build uniques: ${plan.uniques.map((u) => u.name).join(", ").replace(/[\r\n]/g, " ")}`);
    lines.push("# (filters can't tell uniques apart by name: other uniques on these bases light up too)");
    block("Build uniques", [
      "Rarity Unique",
      `BaseType == ${quote(uniqueBases)}`,
      "SetFontSize 45",
      "SetTextColor 175 96 37 255",
      `SetBorderColor ${border}`,
      `SetBackgroundColor ${shade(0.15, 245)}`,
      `PlayEffect ${name}`,
      `MinimapIcon 0 ${name} Star`,
      "PlayAlertSound 6 200",
    ]);
  }
  const normalMagic = (comment: string, names: string[], look: string[]) => {
    block(`${comment}: normal and magic, while levelling (area level below ${maps})`, ["Rarity Normal Magic", `AreaLevel < ${maps}`, "Mirrored False", `BaseType == ${quote(names)}`, ...look]);
    block(`${comment}: normal and magic, in maps from item level 82 (crafting)`, ["Rarity Normal Magic", "ItemLevel >= 82", "Corrupted False", "Mirrored False", `BaseType == ${quote(names)}`, ...look]);
  };
  if (plan.exact.length) {
    block("Build bases: rares", [
      "Rarity Rare",
      "Corrupted False",
      "Mirrored False",
      `BaseType == ${quote(plan.exact)}`,
      "SetFontSize 42",
      "SetTextColor 255 255 119 255",
      `SetBorderColor ${border}`,
      `SetBackgroundColor ${shade(0.2, 235)}`,
      `PlayEffect ${name} Temp`,
      `MinimapIcon 1 ${name} Diamond`,
      "PlayAlertSound 2 150",
    ]);
    normalMagic("Build bases", plan.exact, ["SetFontSize 38", `SetBorderColor ${border}`, `SetBackgroundColor ${shade(0.13, 220)}`, `MinimapIcon 2 ${name} Diamond`]);
  }
  if (plan.similar.length) {
    const tiers = `${o.tiers} tier${o.tiers === 1 ? "" : "s"} above and below`;
    block(`Similar bases (${tiers}): rares`, [
      "Rarity Rare",
      "Corrupted False",
      "Mirrored False",
      `BaseType == ${quote(plan.similar)}`,
      "SetFontSize 38",
      "SetTextColor 255 255 119 255",
      `SetBorderColor ${dimBorder}`,
      `SetBackgroundColor ${shade(0.1, 220)}`,
      `MinimapIcon 2 ${name} Triangle`,
    ]);
    normalMagic(`Similar bases (${tiers})`, plan.similar, ["SetFontSize 35", `SetBorderColor ${dimBorder}`]);
  }
  if (o.importFile) lines.push("# The rest of the filter", `Import "${o.importFile.replace(/"/g, "")}"`, "");
  // PoE2: the base filter is copied in whole (Import isn't reliable there).
  if (o.inline) lines.push(`# The rest of the filter: ${o.inline.name.replace(/[\r\n]/g, " ")}`, o.inline.text.replace(/^\uFEFF/, ""));
  return lines.join("\r\n");
}
