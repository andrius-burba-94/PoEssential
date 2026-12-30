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
import { RARITIES } from "./filterReader.js";
import { restyleFilter, type StyleTable } from "./filterStyles.js";

export interface BaseInfo {
  /** Item class, e.g. "Body Armour". */
  c: string;
  /** Tags, e.g. ["int_armour", "body_armour", ...]. */
  t: string[];
  /** Requirements: [level, str, dex, int]. */
  r?: [number, number, number, number];
  /** Base defence ranges: armour, evasion, energy shield, ward. */
  p?: { ar?: [number, number]; ev?: [number, number]; es?: [number, number]; wd?: [number, number] };
  /** The item level the base starts dropping at. */
  d?: number;
  /** Weapons: [physical min, physical max, attack time in ms, critical chance in 1/100 %]. */
  w?: [number, number, number, number];
  /** Shields: chance to block, in %. */
  bl?: number;
  /** The implicits' text. */
  i?: string[];
  /** Versions that share the name (Two-Stone Ring): the implicits only that one has, [] for none. */
  o?: string[][];
}

/** How far "similar bases" reach: tiers of lower-level bases, and of higher-level ones. */
export interface Tiers {
  below: number;
  above: number;
}

/** Bases the player switched on or off by hand, on top of what the build gives. */
export interface BasePicks {
  /** Highlighted like the build's own bases. */
  extra?: readonly string[];
  /** Never highlighted, even if the build uses them or they are similar. */
  skipped?: readonly string[];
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
  /** The ones in `exact` that the player added by hand. */
  picked: string[];
  /** The ones in `exact` that are PoE2 charms: never rare, so they get a rule of their own. */
  charms: string[];
  /** Bases the build would highlight that the player switched off. */
  skipped: string[];
}

// "Shield" in PoE1; PoE2 1.0 splits shields into Tower Shields, Targes and Crest Shields.
const ARMOUR = new Set(["Helmet", "Body Armour", "Gloves", "Boots", "Shield", "TowerShield", "Targe", "CrestShield", "Buckler", "Focus"]);
/** Everything that goes in the off hand and isn't a weapon: a group of its own in the base picker. */
const OFF_HAND = new Set(["Shield", "TowerShield", "Targe", "CrestShield", "Buckler", "Focus", "Quiver"]);
const WEAPONS = new Set([
  "Claw", "Dagger", "Rune Dagger", "Wand", "One Hand Sword", "Thrusting One Hand Sword", "One Hand Axe", "One Hand Mace",
  "Sceptre", "Bow", "Staff", "Warstaff", "Two Hand Sword", "Two Hand Axe", "Two Hand Mace", "Fishing Rod",
  // PoE2
  "Spear", "Flail", "Crossbow", "Talisman", "TrapTool",
]);
/** Item classes where rare/crafting highlights help; jewels and flasks only get unique highlights. */
const GEAR = new Set([...ARMOUR, ...WEAPONS, "Ring", "Amulet", "Belt", "Quiver"]);
/** PoE2's charms. They share a class id with PoE1's utility flasks, which aren't offered; a name the data doesn't have yet counts too. */
const isCharm = (name: string, b: BaseInfo | undefined) => / Charm$/.test(name) && (!b || b.c === "UtilityFlask");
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

/**
 * The filter file against what would be written now: not there, out of date, up to date, or
 * "unknown" (made by a version that didn't keep a fingerprint).
 */
export type FileState = "none" | "changed" | "current" | "unknown";
export function fileState(saved: { file?: string; exists: boolean; print?: string }, now: { file: string; print: string }): FileState {
  if (!saved.file || !saved.exists) return "none";
  if (saved.file !== now.file) return "changed";
  if (!saved.print) return "unknown";
  return saved.print === now.print ? "current" : "changed";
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

/** The item level a base starts dropping at (its level requirement where the data has no drop level). */
export function baseLevel(b: BaseInfo | undefined): number {
  return b?.d ?? b?.r?.[0] ?? 0;
}

/** A number of tiers both ways, or one each way, as whole numbers from 0 to MAX_TIERS. */
export function tiersOf(t: number | Tiers): Tiers {
  const n = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(MAX_TIERS, Math.trunc(v))) : 0);
  return typeof t === "number" ? { below: n(t), above: n(t) } : { below: n(t.below), above: n(t.above) };
}

/**
 * Bases up to `tiers` steps below and above in the same ladder (a number: that many both ways),
 * ordered by level; only names the game accepts.
 */
export function similarBases(name: string, bases: Record<string, BaseInfo>, tiers: number | Tiers, valid?: ValidBases): string[] {
  const b = bases[name];
  const { below, above } = tiersOf(tiers);
  if (!b || (!below && !above)) return [];
  const key = ladderKey(name, b);
  if (!key) return [];
  const ladder = Object.entries(bases)
    .filter(([n, x]) => (n === name || !valid || valid.all.has(n)) && ladderKey(n, x) === key)
    .sort(([na, a], [nb, b2]) => baseLevel(a) - baseLevel(b2) || na.localeCompare(nb))
    .map(([n]) => n);
  const i = ladder.indexOf(name);
  return ladder.slice(Math.max(0, i - below), i + above + 1).filter((n) => n !== name);
}

/**
 * Works out what to highlight. With `valid`, every name in the plan is one the game accepts;
 * bases the game has that our data doesn't (new in a patch) still get exact highlights if the
 * list files them as gear, just no "similar" ladder.
 * `picks`: bases switched on or off by hand. A base added by hand is highlighted as it is (no
 * similar bases around it); a base switched off drops out, with the similar bases it brought.
 */
export function planFilter(src: FilterSources, bases: Record<string, BaseInfo>, tiers: number | Tiers, valid?: ValidBases, picks: BasePicks = {}): FilterPlan {
  const unknown = new Set<string>();
  const exact = new Set<string>();
  // The base data has no PoE1 jewels: those only matter for uniques (rares only cover gear).
  const isJewel = (name: string) => /^[A-Za-z' ]+ Jewel$/.test(name);
  const isGear = (n: string) => isCharm(n, bases[n]) || (bases[n] ? GEAR.has(bases[n]!.c) : !!valid?.gear.has(n) && !isJewel(n));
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
  const off = new Set(picks.skipped ?? []);
  const skipped = new Set<string>();
  for (const n of exact) {
    if (!off.has(n)) continue;
    exact.delete(n);
    skipped.add(n);
  }
  const similar = new Set<string>();
  for (const n of exact) {
    for (const s of similarBases(n, bases, tiers, valid)) {
      if (exact.has(s) || skipped.has(s)) continue;
      if (off.has(s)) skipped.add(s);
      else similar.add(s);
    }
  }
  const picked = new Set<string>();
  for (const raw of picks.extra ?? []) {
    const n = gameBaseName(raw, bases, valid);
    if (!n || !isGear(n) || off.has(n) || exact.has(n)) continue;
    exact.add(n);
    picked.add(n);
    similar.delete(n);
  }
  const byName = (a: string, b: string) => a.localeCompare(b);
  return {
    uniques: [...uniques.values()].sort((a, b) => a.name.localeCompare(b.name)),
    exact: [...exact].sort(byName),
    similar: [...similar].sort(byName),
    unknown: [...unknown].sort(byName),
    picked: [...picked].sort(byName),
    charms: [...exact].filter((n) => isCharm(n, bases[n])).sort(byName),
    skipped: [...skipped].sort(byName),
  };
}

/** A row of the base picker: a base the game's filters accept, with what its tooltip shows. */
export interface BaseRow {
  n: string;
  /** Item class id, e.g. "Body Armour". */
  c: string;
  /** The item level it starts dropping at. */
  lv: number;
  /** Set for gear (what the picker offers); flasks and jewels are only listed for their tooltips. */
  gear?: 1;
  /** Armour: its defence type tag, e.g. "str_dex_armour". */
  def?: string;
  r?: BaseInfo["r"];
  p?: BaseInfo["p"];
  w?: BaseInfo["w"];
  bl?: number;
  i?: string[];
  o?: string[][];
  /** With `o`: every version's implicits on one line. */
  say?: string;
}

export interface BaseCatalogue {
  /** Gear classes with at least one base, in the picker's order. */
  classes: { id: string; name: string; group: "Armour" | "Off-hand" | "Weapons" | "Jewellery" | "Other" }[];
  /** Every item class a row has, with its name in game ("Body Armours"). */
  names: Record<string, string>;
  /** Every base, by item level. */
  rows: BaseRow[];
}

/**
 * The implicits of a base with several versions on one line: "+(12-16)% to Fire and Cold, Fire and
 * Lightning or Cold and Lightning Resistances". The words every version starts and ends with are
 * said once, if they have both.
 */
export function versionsText(shared: readonly string[] = [], versions: readonly (readonly string[])[]): string {
  const said = versions.filter((v) => v.length).map((v) => v.join(", "));
  const or = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} or ${list.at(-1)}` : (list[0] ?? ""));
  const words = said.map((s) => s.split(" "));
  const shortest = Math.min(...words.map((x) => x.length));
  const same = (at: (x: string[]) => string | undefined) => words.every((x) => at(x) === at(words[0]!));
  let start = 0;
  while (start < shortest - 1 && same((x) => x[start])) start++;
  let end = 0;
  while (end < shortest - 1 - start && same((x) => x[x.length - 1 - end])) end++;
  const text =
    said.length > 1 && start && end
      ? [...words[0]!.slice(0, start), or(words.map((x) => x.slice(start, x.length - end).join(" "))), ...words[0]!.slice(-end)].join(" ")
      : or(said);
  // Some versions have nothing of their own (or an implicit the data has no text for).
  return [...shared, said.length < versions.length ? `sometimes ${text}` : text].join(", ");
}

/** Every base a filter can name, for the picker and the tooltips. `className`: an item class's name in game. */
export function baseCatalogue(bases: Record<string, BaseInfo>, className: (id: string) => string, valid?: ValidBases): BaseCatalogue {
  const rows: BaseRow[] = [];
  const seen = new Set<string>();
  for (const [n, b] of Object.entries(bases)) {
    if ((valid && !valid.all.has(n)) || /["\r\n]/.test(n)) continue;
    const gear = GEAR.has(b.c) || isCharm(n, b);
    const def = ARMOUR.has(b.c) ? b.t.find((t) => DEFENCE_TAGS.includes(t)) : undefined;
    if (gear) seen.add(b.c);
    rows.push({
      n,
      c: b.c,
      lv: baseLevel(b),
      ...(gear ? { gear: 1 as const } : {}),
      ...(def ? { def } : {}),
      ...(b.r ? { r: b.r } : {}),
      ...(b.p ? { p: b.p } : {}),
      ...(b.w ? { w: b.w } : {}),
      ...(b.bl ? { bl: b.bl } : {}),
      ...(b.i?.length ? { i: b.i } : {}),
      ...(b.o?.length ? { o: b.o, say: versionsText(b.i, b.o) } : {}),
    });
  }
  rows.sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n));
  const group = (id: string) => (OFF_HAND.has(id) ? ("Off-hand" as const) : ARMOUR.has(id) ? ("Armour" as const) : WEAPONS.has(id) ? ("Weapons" as const) : GEAR.has(id) ? ("Jewellery" as const) : ("Other" as const));
  const classes = [...GEAR, "UtilityFlask"].filter((id) => seen.has(id)).map((id) => ({ id, name: className(id), group: group(id) }));
  const names = Object.fromEntries([...new Set(rows.map((b) => b.c))].map((id) => [id, className(id)]));
  return { classes, names, rows };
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

/** The shapes a minimap icon can have, as the filter's MinimapIcon names them. */
export const MINIMAP_SHAPES = ["Circle", "Diamond", "Hexagon", "Square", "Star", "Triangle", "Cross", "Moon", "Raindrop", "Kite", "Pentagon", "UpsideDownHouse"] as const;
export type MinimapShape = (typeof MINIMAP_SHAPES)[number];
/** The game's colour names for beams and minimap icons, with roughly how they look. */
export const GAME_COLOUR_TABLE: readonly (readonly [string, number, number, number])[] = GAME_COLOURS;

/** What a filter can set on a label: SetFontSize takes 1 to 45 (under 18 is unreadable), sounds are numbered 1 to 16, volume goes to 300. */
export const LOOK_LIMITS = { sizeMin: 18, sizeMax: 45, sounds: 16, volumeMax: 300 } as const;

/**
 * The kinds of build drop a filter styles: build uniques, the build's bases and similar bases. "base"
 * and "similar" are their rares; magic and normal items have a look each, which copies the rares'.
 */
export const LOOK_KINDS = ["unique", "base", "baseMagic", "baseNormal", "similar", "similarMagic", "similarNormal"] as const;
export type LookKind = (typeof LOOK_KINDS)[number];

/**
 * The player's own choices for one kind of drop. Anything left out is automatic: the game's rarity
 * colour for the text, the highlight colour for the border, a dark tint of it for the background.
 */
export interface KindLook {
  /** Text colour, "#rrggbb". */
  text?: string;
  /** Border colour, "#rrggbb". */
  border?: string;
  /** Background colour, "#rrggbb", and how solid it is (0 to 255). */
  bg?: string;
  bgAlpha?: number;
  /** Font size, 18 to 45. */
  size?: number;
  /** Beam: none, only as the item drops ("temp"), or for as long as it lies there ("on"). */
  beam?: "off" | "temp" | "on";
  /** The game colour of the beam and the minimap icon; automatic is the closest one to the border. */
  hue?: string;
  icon?: MinimapShape | "none";
  /** Minimap icon size: 0 large, 1 medium, 2 small. */
  iconSize?: 0 | 1 | 2;
  /** Drop sound: 0 none, 1 to 16 the game's alert sounds. */
  sound?: number;
  /** Its volume, 0 to 300. */
  volume?: number;
}
export type Looks = Partial<Record<LookKind, KindLook>>;

/** One label as the filter writes it. */
export interface LabelLook {
  /** Font size. */
  size: number;
  /** "#rrggbb", or undefined to leave the game's own colour. */
  text?: string;
  border: string;
  borderAlpha: number;
  /** Undefined: the game's own background. */
  bg?: string;
  bgAlpha: number;
  icon: MinimapShape | "none";
  iconSize: 0 | 1 | 2;
}

/** A kind's look with every automatic choice filled in. */
export interface ResolvedLook extends LabelLook {
  beam: "off" | "temp" | "on";
  /** The game colour of the beam and the icon, and roughly how it looks. */
  hue: string;
  hueRgb: [number, number, number];
  sound: number;
  volume: number;
}

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const whole = (v: unknown, min: number, max: number): number | undefined => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : undefined);

/**
 * A kind's saved look with `patch` applied: only values a filter accepts get in, and null (or a
 * value that isn't one) takes a choice back to automatic. Also what cleans a look read from disk.
 */
export function mergeLook(cur: KindLook | undefined, patch: unknown): KindLook {
  const next: KindLook = { ...(cur ?? {}) };
  if (!patch || typeof patch !== "object") return next;
  const r = patch as Record<string, unknown>;
  const set = <K extends keyof KindLook>(key: K, value: KindLook[K] | undefined) => {
    if (!(key in r)) return;
    if (value === undefined) delete next[key];
    else next[key] = value;
  };
  for (const key of ["text", "border", "bg"] as const) set(key, isHex(r[key]) ? r[key].toLowerCase() : undefined);
  set("bgAlpha", whole(r.bgAlpha, 0, 255));
  set("size", whole(r.size, LOOK_LIMITS.sizeMin, LOOK_LIMITS.sizeMax));
  set("beam", r.beam === "off" || r.beam === "temp" || r.beam === "on" ? r.beam : undefined);
  set("hue", GAME_COLOURS.find(([name]) => name === r.hue)?.[0]);
  set("icon", r.icon === "none" ? "none" : MINIMAP_SHAPES.find((sh) => sh === r.icon));
  set("iconSize", whole(r.iconSize, 0, 2) as 0 | 1 | 2 | undefined);
  set("sound", whole(r.sound, 0, LOOK_LIMITS.sounds));
  set("volume", whole(r.volume, 0, LOOK_LIMITS.volumeMax));
  return next;
}

/** Saved looks read back: only the known kinds, only values a filter accepts. */
export function cleanLooks(raw: unknown): Looks {
  const out: Looks = {};
  if (!raw || typeof raw !== "object") return out;
  for (const kind of LOOK_KINDS) {
    const look = mergeLook(undefined, (raw as Record<string, unknown>)[kind]);
    if (Object.keys(look).length) out[kind] = look;
  }
  return out;
}

const hexOf = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** What each kind gets when the player changed nothing: the looks PoEssential has always written. */
const KIND_DEFAULTS = {
  unique: { text: "#af6025", borderAlpha: 255, shade: 0.15, bgAlpha: 245, size: 45, beam: "on", icon: "Star", iconSize: 0, sound: 6, volume: 200 },
  base: { text: "#ffff77", borderAlpha: 255, shade: 0.2, bgAlpha: 235, size: 42, beam: "temp", icon: "Diamond", iconSize: 1, sound: 2, volume: 150 },
  similar: { text: "#ffff77", borderAlpha: 170, shade: 0.1, bgAlpha: 220, size: 38, beam: "off", icon: "Triangle", iconSize: 2, sound: 0, volume: 150 },
} as const;

/**
 * Every kind's look as the filter writes it: the player's choices, and for the rest the highlight
 * colour (border), a dark tint of the border (background) and the game colour closest to it (beam
 * and minimap icon). Magic and normal items take what's left out from their base's rares, on a
 * smaller label without a beam or sound.
 */
export function resolveLooks(colour: string | undefined, looks: Looks = {}): Record<LookKind, ResolvedLook> {
  const master = highlightColour(colour);
  const shade = (hex: string, f: number) => {
    const [r, g, b] = rgb(hex);
    return hexOf(r * f, g * f, b * f);
  };
  const hueOf = (name: string) => {
    const [, r, g, b] = GAME_COLOURS.find(([n]) => n === name)!;
    return { hue: name, hueRgb: [r, g, b] as [number, number, number] };
  };
  const one = (kind: "unique" | "base" | "similar"): ResolvedLook => {
    const d = KIND_DEFAULTS[kind];
    const own = looks[kind] ?? {};
    const border = own.border ?? master;
    return {
      size: own.size ?? d.size,
      text: own.text ?? d.text,
      border,
      borderAlpha: own.border ? 255 : d.borderAlpha,
      bg: own.bg ?? shade(border, d.shade),
      bgAlpha: own.bgAlpha ?? d.bgAlpha,
      beam: own.beam ?? d.beam,
      ...hueOf(own.hue ?? gameColourName(border)),
      icon: own.icon ?? d.icon,
      iconSize: own.iconSize ?? d.iconSize,
      sound: own.sound ?? d.sound,
      volume: own.volume ?? d.volume,
    };
  };
  /** Magic or normal items: build bases keep a small icon and a fainter background, similar bases only a border. */
  const plain = (of: "base" | "similar", rare: ResolvedLook, own: KindLook = {}): ResolvedLook => {
    const picked = looks[of] ?? {};
    const isBase = of === "base";
    const border = own.border ?? rare.border;
    const text = own.text ?? picked.text;
    // How solid a background is only shows on one we set.
    const bg = own.bg ?? picked.bg ?? (isBase || own.bgAlpha !== undefined ? shade(border, isBase ? 0.13 : 0.1) : undefined);
    return {
      size: own.size ?? Math.max(LOOK_LIMITS.sizeMin, rare.size - (isBase ? 4 : 3)),
      ...(text ? { text } : {}),
      border,
      borderAlpha: own.border ? 255 : rare.borderAlpha,
      ...(bg ? { bg } : {}),
      bgAlpha: own.bgAlpha ?? picked.bgAlpha ?? 220,
      beam: own.beam ?? "off",
      ...hueOf(own.hue ?? (own.border ? gameColourName(own.border) : rare.hue)),
      icon: own.icon ?? (isBase ? rare.icon : "none"),
      iconSize: own.iconSize ?? 2,
      sound: own.sound ?? 0,
      volume: own.volume ?? rare.volume,
    };
  };
  const base = one("base");
  const similar = one("similar");
  return {
    unique: one("unique"),
    base,
    baseMagic: plain("base", base, looks.baseMagic),
    baseNormal: plain("base", base, looks.baseNormal),
    similar,
    similarMagic: plain("similar", similar, looks.similarMagic),
    similarNormal: plain("similar", similar, looks.similarNormal),
  };
}

/** The file PoEssential writes when the player gave it no name of their own. */
export const DEFAULT_FILTER_NAME = "PoEssential";
/** The prefix of the NeverSink copies PoE1's filter imports: never a name for the filter itself. */
export const BASE_COPY_PREFIX = "PoEssential base - ";

/**
 * A name for the filter file (without ".filter"), or undefined if Windows or the game couldn't
 * take it. A typed ".filter" ending is dropped.
 */
export function filterFileName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const name = raw.trim().replace(/\.filter$/i, "").trim();
  if (!name || name.length > 60) return undefined;
  // Characters Windows refuses in file names, control characters, and a trailing dot or space.
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name) || /[. ]$/.test(name)) return undefined;
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name)) return undefined;
  if (name.toLowerCase().startsWith(BASE_COPY_PREFIX.toLowerCase())) return undefined;
  return name;
}

/**
 * When normal and magic items on the build's own bases are highlighted: "levelling" is while
 * levelling and, in maps, only from item level 82 (crafting bases); "crafting" is only that
 * second part (while levelling the base filter decides, as for any other drop); "always" is at
 * any level.
 */
export const PLAIN_MODES = ["levelling", "crafting", "always"] as const;
export type PlainMode = (typeof PLAIN_MODES)[number];
export const plainMode = (raw: unknown): PlainMode => PLAIN_MODES.find((m) => m === raw) ?? "levelling";

export type Rarity = (typeof RARITIES)[number];
/** The rarities to highlight, as saved or sent: every one unless it's a list (an empty list is none). */
export const highlightRarities = (raw: unknown): Rarity[] => RARITIES.filter((r) => !Array.isArray(raw) || raw.includes(r));

/**
 * Armour bases' defence types (their tags), in the game's words, with which base defences each has
 * ([armour, evasion, energy shield]): filters match them with BaseArmour/BaseEvasion/BaseEnergyShield,
 * which only armour has, in both games. Both games have all seven.
 */
export const DEFENCES = [
  { id: "str_armour", label: "Armour", has: [true, false, false] },
  { id: "dex_armour", label: "Evasion", has: [false, true, false] },
  { id: "int_armour", label: "Energy Shield", has: [false, false, true] },
  { id: "str_dex_armour", label: "Armour + Evasion", has: [true, true, false] },
  { id: "str_int_armour", label: "Armour + Energy Shield", has: [true, false, true] },
  { id: "dex_int_armour", label: "Evasion + Energy Shield", has: [false, true, true] },
  { id: "str_dex_int_armour", label: "Armour + Evasion + Energy Shield", has: [true, true, true] },
] as const;
export type DefenceId = (typeof DEFENCES)[number]["id"];

/** An armour base's defence type; undefined for weapons, jewellery and quivers. */
export function defenceOf(b: BaseInfo | undefined): DefenceId | undefined {
  if (!b || !ARMOUR.has(b.c)) return undefined;
  return DEFENCES.find((d) => b.t.includes(d.id))?.id;
}

/**
 * With "crafting": normal and magic items to hide while levelling. None (the base filter decides),
 * the bases named, or every armour piece of the defence types picked, whatever its base. Rares and
 * uniques are never hidden. ("all", saved by 0.9.21, meant what "none" means now.)
 */
export const HIDE_BY = ["none", "names", "defence"] as const;
export type HideBy = (typeof HIDE_BY)[number];
export interface LevellingHide {
  by: HideBy;
  names: string[];
  defences: DefenceId[];
}

/** A saved or sent hide rule, cleaned: unknown parts dropped, "none" when left out. */
export function levellingHide(raw: unknown): LevellingHide {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const names = Array.isArray(r.names) ? r.names.filter((n): n is string => typeof n === "string" && n.length > 0 && n.length <= 100 && !/["\r\n]/.test(n)) : [];
  const defences = Array.isArray(r.defences) ? DEFENCES.map((d) => d.id).filter((id) => (r.defences as unknown[]).includes(id)) : [];
  return { by: HIDE_BY.find((b) => b === r.by) ?? "none", names: [...new Set(names)].slice(0, 400), defences };
}

/** The bases in `names` (the build's) that a hide rule hides while levelling. */
export function hiddenWhileLevelling(names: readonly string[], bases: Record<string, BaseInfo>, hide: LevellingHide): string[] {
  if (hide.by === "none") return [];
  if (hide.by === "names") {
    const picked = new Set(hide.names);
    return names.filter((n) => picked.has(n));
  }
  const picked = new Set<string>(hide.defences);
  return names.filter((n) => {
    const d = defenceOf(bases[n]);
    return !!d && picked.has(d);
  });
}

export interface RenderOptions {
  source: string;
  importFile?: string;
  generatedAt: string;
  /** How far similar bases reach: a number for that many tiers both ways. */
  tiers: number | Tiers;
  inline?: { name: string; text: string };
  /** Highlight colour, "#rrggbb" (default cyan). */
  colour?: string;
  /** The player's own choices for each kind of drop, on top of the highlight colour. */
  looks?: Looks;
  /** Area level where maps start (PoE1 68, PoE2 65): below it, normal and magic build bases show at any item level. */
  endgameAreaLevel?: number;
  /** The rarities to highlight (default all). The others get no block of ours: the base filter decides, and may hide them. */
  rarities?: readonly Rarity[];
  /** When normal and magic items on the build's own bases show (default "levelling"). Similar bases follow it, except that "always" is "levelling" for them. */
  plain?: PlainMode;
  /** With "crafting": normal and magic items hidden while levelling (see LevellingHide). Left out: none. */
  levellingHide?: LevellingHide;
}

/** The filter's lines for a label: size, colours and minimap icon. */
function labelLines(l: LabelLook): string[] {
  const colour = (hex: string, alpha: number) => `${rgb(hex).join(" ")} ${alpha}`;
  return [
    `SetFontSize ${l.size}`,
    ...(l.text ? [`SetTextColor ${colour(l.text, 255)}`] : []),
    `SetBorderColor ${colour(l.border, l.borderAlpha)}`,
    ...(l.bg ? [`SetBackgroundColor ${colour(l.bg, l.bgAlpha)}`] : []),
  ];
}
const iconLine = (l: LabelLook, hue: string) => (l.icon === "none" ? [] : [`MinimapIcon ${l.iconSize} ${hue} ${l.icon}`]);

/** How a tier setting reads: "2 tiers above and below", "1 tier below, 3 above". */
export function tiersText(t: number | Tiers): string {
  const { below, above } = tiersOf(t);
  const n = (v: number) => `${v} tier${v === 1 ? "" : "s"}`;
  if (below === above) return `${n(below)} above and below`;
  if (!below) return `${n(above)} above`;
  if (!above) return `${n(below)} below`;
  return `${n(below)} below, ${above} above`;
}

/**
 * The filter text: our blocks, then the base filter (`Import` of a file in the same folder, or a
 * copy of it). PoE uses the first block an item matches, so our blocks win over the base filter's
 * own rules, its strictness hiders included: build items always show, in the `rarities` picked.
 *   - Build uniques, and rares on the build's bases: border, beam and minimap icon in the chosen colour.
 *   - Normal and magic items on the build's bases: shown while levelling (any item level, for
 *     upgrades and crafting), and in maps from item level 82 (crafting bases). With `plain:
 *     "crafting"` only the second (while levelling, the base filter decides), for similar bases
 *     too. With `plain: "always"` the build's own bases show at any level instead; similar bases
 *     keep the levelling rule.
 *   - Charms (PoE2): normal and magic, at any item and area level whatever `plain` says. They are
 *     never rare, and most drop below item level 82.
 *   - With "crafting" and `levellingHide`: Hide blocks for normal and magic items while levelling
 *     (the bases named, or armour of the defence types picked), after our blocks and before the
 *     base filter, so they win over its own Show rules.
 *   - Similar bases (the same, a tier or more away): a thinner, dimmer version of the same look.
 * Each kind's look can be changed (`looks`), and that of its magic and normal items apart: text,
 * border and background colours, font size, beam, minimap icon and drop sound.
 */
export function renderFilter(plan: FilterPlan, o: RenderOptions): string {
  const looks = resolveLooks(o.colour, o.looks);
  const maps = o.endgameAreaLevel ?? 68;
  const lines: string[] = [
    FILTER_MARKER,
    `# Build highlights for: ${o.source.replace(/[\r\n]/g, " ")}`,
    `# Created ${o.generatedAt}. Make it again in PoEssential (Settings > Loot filter) after changing the build.`,
    o.inline ? `# Everything below our blocks is a copy of "${o.inline.name.replace(/[\r\n]/g, " ")}".` : "# Everything below our blocks comes from the imported filter.",
    `# Highlight colour ${highlightColour(o.colour)} (beam and minimap icon: ${looks.base.hue}).`,
    "",
  ];
  const block = (comment: string, body: string[]) => lines.push(`# ${comment}`, "Show", ...body.map((l) => `\t${l}`), "");
  /** A kind's look: label, beam, icon and sound. */
  const full = (l: ResolvedLook) => [
    ...labelLines(l),
    ...(l.beam === "off" ? [] : [`PlayEffect ${l.hue}${l.beam === "temp" ? " Temp" : ""}`]),
    ...iconLine(l, l.hue),
    ...(l.sound ? [`PlayAlertSound ${l.sound} ${l.volume}`] : []),
  ];
  const lit = highlightRarities(o.rarities);
  const uniqueBases = [...new Set(plan.uniques.map((u) => u.base))];
  if (uniqueBases.length && lit.includes("Unique")) {
    lines.push(`# Build uniques: ${plan.uniques.map((u) => u.name).join(", ").replace(/[\r\n]/g, " ")}`);
    lines.push("# (filters can't tell uniques apart by name: other uniques on these bases light up too)");
    block("Build uniques", ["Rarity Unique", `BaseType == ${quote(uniqueBases)}`, ...full(looks.unique)]);
  }
  const rares = lit.includes("Rare");
  const mode = plainMode(o.plain);
  /** The normal and magic items picked: together where they look the same, else each with its own look. */
  const plains = lit.filter((r): r is "Normal" | "Magic" => r === "Normal" || r === "Magic");
  const plainLooks = (kind: "base" | "similar") => {
    const each = plains.map((r) => ({ rarity: `Rarity ${r}`, name: r.toLowerCase(), look: full(looks[`${kind}${r}`]) }));
    const [a, b] = each;
    return a && b && a.look.join() === b.look.join() ? [{ rarity: `Rarity ${plains.join(" ")}`, name: `${a.name} and ${b.name}`, look: a.look }] : each;
  };
  const normalMagic = (comment: string, names: string[], kind: "base" | "similar") => {
    for (const { rarity, name, look } of plainLooks(kind)) {
      if (mode !== "crafting") block(`${comment}: ${name}, while levelling (area level below ${maps})`, [rarity, `AreaLevel < ${maps}`, "Mirrored False", `BaseType == ${quote(names)}`, ...look]);
      block(`${comment}: ${name}, in maps from item level 82 (crafting)`, [rarity, "ItemLevel >= 82", "Corrupted False", "Mirrored False", `BaseType == ${quote(names)}`, ...look]);
    }
  };
  const charms = new Set(plan.charms);
  const exact = plan.exact.filter((n) => !charms.has(n));
  /** Normal and magic items at any level. */
  const anyLevel = (comment: string, names: string[]) => {
    for (const { rarity, name, look } of plainLooks("base")) block(`${comment}: ${name}, at any level`, [rarity, "Mirrored False", `BaseType == ${quote(names)}`, ...look]);
  };
  if (exact.length) {
    if (rares) block("Build bases: rares", ["Rarity Rare", "Corrupted False", "Mirrored False", `BaseType == ${quote(exact)}`, ...full(looks.base)]);
    if (mode === "always") anyLevel("Build bases", exact);
    else normalMagic("Build bases", exact, "base");
  }
  if (plan.charms.length) anyLevel("Charms", plan.charms);
  if (plan.similar.length) {
    const tiers = tiersText(o.tiers);
    if (rares) block(`Similar bases (${tiers}): rares`, ["Rarity Rare", "Corrupted False", "Mirrored False", `BaseType == ${quote(plan.similar)}`, ...full(looks.similar)]);
    normalMagic(`Similar bases (${tiers})`, plan.similar, "similar");
  }
  const hide = mode === "crafting" && o.levellingHide ? o.levellingHide : undefined;
  const hideBlock = (comment: string, body: string[]) => lines.push(`# ${comment}`, "Hide", ...body.map((l) => `\t${l}`), "");
  if (hide?.by === "names" && hide.names.length)
    hideBlock(`Hidden while levelling: these bases, normal and magic (area level below ${maps})`, ["Rarity Normal Magic", `AreaLevel < ${maps}`, `BaseType == ${quote(hide.names)}`]);
  if (hide?.by === "defence")
    for (const d of DEFENCES.filter((x) => hide.defences.includes(x.id))) {
      const [ar, ev, es] = d.has.map((on) => (on ? "> 0" : "0"));
      hideBlock(`Hidden while levelling: normal and magic armour pieces, defences ${d.label} (area level below ${maps})`, ["Rarity Normal Magic", `AreaLevel < ${maps}`, `BaseArmour ${ar}`, `BaseEvasion ${ev}`, `BaseEnergyShield ${es}`]);
    }
  if (o.importFile) lines.push("# The rest of the filter", `Import "${o.importFile.replace(/"/g, "")}"`, "");
  // PoE2: the main filter is copied in whole, so there is one file to pick in the game.
  if (o.inline) lines.push(`# The rest of the filter: ${o.inline.name.replace(/[\r\n]/g, " ")}`, o.inline.text.replace(/^\uFEFF/, ""));
  return lines.join("\r\n");
}
