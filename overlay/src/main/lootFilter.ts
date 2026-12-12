/**
 * Loot filter for the build: highlight blocks for the bases and uniques the build uses, put in
 * front of a normal filter (the player's own, or NeverSink's) with PoE's `Import` command.
 *
 * PoE checks blocks top to bottom and the first match wins, so our blocks come first and
 * everything else is left to the imported filter. Our blocks are narrow (exact base names with
 * `==`, rarity, not corrupted) and use a cyan style that no common filter uses.
 * Pure functions: no Electron, no file system (see lootFilterFiles.ts for writing).
 */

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

const ARMOUR = new Set(["Helmet", "Body Armour", "Gloves", "Boots", "Shield", "Buckler", "Focus"]);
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
 * NeverSink's colour styles bundled with the app (the same presets FilterBlade offers). "default"
 * is the plain filter in the game's filters folder; every other style has a folder named after its
 * id, holding the same file names. CustomSounds isn't bundled: it needs sound files next to it.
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

/** The style to use: the saved one if this game bundles it, else "default". */
export function filterStyle(game: "poe1" | "poe2", saved?: string): string {
  return FILTER_STYLES[game].some((s) => s.id === saved) ? saved! : "default";
}

/** A bundled filter's path inside the game's filters folder, for a style from FILTER_STYLES. */
export function bundledFilterPath(style: string, file: string): string {
  return style === "default" ? file : `${style}/${file}`;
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

/** Which ladder a base belongs to (same class, and same defence type for armour), if any. */
export function ladderKey(name: string, b: BaseInfo): string | undefined {
  if (OFF_LADDER.some((t) => b.t.includes(t))) return undefined;
  if (ARMOUR.has(b.c)) {
    const d = b.t.find((t) => DEFENCE_TAGS.includes(t));
    return d ? `${b.c}|${d}` : undefined;
  }
  if (WEAPONS.has(b.c)) return b.c;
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

/**
 * The filter text: our blocks, then `Import` of the base filter (a file in the same folder).
 * The style: cyan border, beam and minimap icon (cyan isn't used by NeverSink, FilterBlade's
 * defaults or PoE's own colours, so build items stand out from everything else).
 */
export function renderFilter(
  plan: FilterPlan,
  o: { source: string; importFile?: string; generatedAt: string; tiers: number; inline?: { name: string; text: string } },
): string {
  const lines: string[] = [
    FILTER_MARKER,
    `# Build highlights for: ${o.source.replace(/[\r\n]/g, " ")}`,
    `# Created ${o.generatedAt}. Make it again in PoEssential (Settings > Loot filter) after changing the build.`,
    o.inline ? `# Everything below our blocks is a copy of "${o.inline.name.replace(/[\r\n]/g, " ")}".` : "# Everything below our blocks comes from the imported filter.",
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
      "SetBorderColor 0 220 220 255",
      "SetBackgroundColor 20 34 34 245",
      "PlayEffect Cyan",
      "MinimapIcon 0 Cyan Star",
      "PlayAlertSound 6 200",
    ]);
  }
  if (plan.exact.length) {
    block("Build bases: rares", [
      "Rarity Rare",
      "Corrupted False",
      "Mirrored False",
      `BaseType == ${quote(plan.exact)}`,
      "SetFontSize 42",
      "SetTextColor 255 255 119 255",
      "SetBorderColor 0 220 220 255",
      "SetBackgroundColor 0 45 45 235",
      "PlayEffect Cyan Temp",
      "MinimapIcon 1 Cyan Diamond",
      "PlayAlertSound 2 150",
    ]);
    block("Build bases: for crafting (normal and magic, item level 82+)", [
      "Rarity Normal Magic",
      "ItemLevel >= 82",
      "Corrupted False",
      "Mirrored False",
      `BaseType == ${quote(plan.exact)}`,
      "SetFontSize 38",
      "SetBorderColor 0 220 220 255",
      "SetBackgroundColor 0 30 30 220",
      "MinimapIcon 2 Cyan Diamond",
    ]);
  }
  if (plan.similar.length) {
    block(`Similar bases (${o.tiers} tier${o.tiers === 1 ? "" : "s"} above and below): rares`, [
      "Rarity Rare",
      "Corrupted False",
      "Mirrored False",
      `BaseType == ${quote(plan.similar)}`,
      "SetFontSize 38",
      "SetTextColor 255 255 119 255",
      "SetBorderColor 0 170 170 200",
    ]);
  }
  if (o.importFile) lines.push("# The rest of the filter", `Import "${o.importFile.replace(/"/g, "")}"`, "");
  // PoE2: the base filter is copied in whole (Import isn't reliable there).
  if (o.inline) lines.push(`# The rest of the filter: ${o.inline.name.replace(/[\r\n]/g, " ")}`, o.inline.text.replace(/^\uFEFF/, ""));
  return lines.join("\r\n");
}
