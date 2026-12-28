import type { ImportWarning } from "./errors.js";
import type { NoteSection } from "./guides/notes.js";

export type Rarity = "NORMAL" | "MAGIC" | "RARE" | "UNIQUE" | "RELIC" | "GEM" | "CURRENCY" | string;

export interface ModLine {
  /** The mod text with PoB's {brace} modifiers removed. */
  text: string;
  /** "rune": a PoE2 augment (rune or soul core) in one of the item's sockets, not an affix. */
  section: "implicit" | "explicit" | "enchant" | "rune";
  crafted?: boolean;
  fractured?: boolean;
  /** PoE2: a desecrated affix (revealed with an Abyssal bone). */
  desecrated?: boolean;
  /** The guide's author doesn't count this stat among the ones that matter: nice to have, not required. */
  nice?: boolean;
  /** Roll position 0..1 from {range:x}. */
  range?: number;
  /** Variant ids this line belongs to (uniques with variants). Absent = all variants. */
  variants?: number[];
  /** PoB 0.28+: the versions of the unique this line belongs to ("{version:1,2}"). Absent = all of them. */
  versions?: number[];
  /** PoB 0.28+: the groups its `variants` are options of ("{variant:2}{group:1}"): one option per group applies. */
  groups?: number[];
  tags?: string[];
  /** Other {flag} markers PoB puts on lines (custom, crucible, scourge, mutated, exarch, eater...). */
  flags?: string[];
  /** From in-game advanced copy (Ctrl+Alt+C) headers. */
  affix?: "prefix" | "suffix";
  tier?: number;
  affixName?: string;
  /** Lines under the same advanced-copy header belong to one affix (hybrid mods have two). */
  affixGroup?: number;
}

export interface ParsedItem {
  rarity: Rarity;
  name: string;
  /** Base type for rare/unique; for normal items the name; undefined for magic (needs base data). */
  baseType?: string;
  itemClass?: string;
  itemLevel?: number;
  quality?: number;
  /** Socket string as written, e.g. "R-G-B B" (PoE1) or "S S" (PoE2 augment sockets). */
  sockets?: string;
  /** PoE2: the runes and soul cores in the sockets, when the text names them (PoB: "Rune: Greater Iron Rune"). */
  runes?: string[];
  requirements: { level?: number; str?: number; dex?: number; int?: number };
  mods: ModLine[];
  corrupted: boolean;
  mirrored: boolean;
  fractured: boolean;
  synthesised: boolean;
  unidentified: boolean;
  influences: string[];
  uniqueId?: string;
  /** Names of a unique's variants, in order (1-based ids). */
  variantNames?: string[];
  selectedVariant?: number;
  /** PoB 0.28+: a unique's versions ("Pre 1.0.0", "Current"), in order (1-based ids); variants are then its options. */
  versionNames?: string[];
  selectedVersion?: number;
  /** PoB 0.28+: the option chosen in each group of variants (group id -> variant id). */
  selectedVariantGroups?: Record<number, number>;
  /** Which text format the item came in. */
  format: "pob" | "game";
  /** Defences as shown on the item (game copies: "Evasion Rating: 532 (augmented)"). */
  defences?: Partial<Record<DefenceKind, number>>;
  /** PoB's stored base rolls ("EvasionBasePercentile: 0.94"), 0..1. */
  basePercentile?: Partial<Record<DefenceKind, number>>;
}

export type DefenceKind = "armour" | "evasion" | "energyShield" | "ward";

export interface PobItem {
  id: number;
  raw: string;
  /** Selected variant from the <Item variant> attribute (overrides the raw text). */
  variant?: number;
  variantAlt?: number;
  modRanges: { id: number; range: number }[];
  parsed: ParsedItem | null;
  parseError?: string;
}

export interface PobSlot {
  name: string;
  itemId: number;
  active?: boolean;
  itemPbURL?: string;
}

export interface PobItemSet {
  id: number;
  title: string;
  /**
   * The weapon set the item set shows: 1, 2 (weapon swap) or 3 (PoE2 1.0's third weapon set,
   * "Weapon 1 Set 3"). PoB-PoE2 0.25+ saves it as weaponSet="N"; older PoB as useSecondWeaponSet.
   */
  weaponSet: 1 | 2 | 3;
  /** weaponSet === 2. */
  useSecondWeaponSet: boolean;
  /** Only filled slots (itemId > 0), keyed by PoB slot name. */
  slots: Record<string, PobSlot>;
}

export interface PobGem {
  nameSpec: string;
  skillId?: string;
  gemId?: string;
  level?: number;
  quality?: number;
  enabled: boolean;
}

export interface PobSkill {
  /** Item slot the gem group is socketed in (e.g. "Weapon 1"). Used for socket/link checks. */
  slot?: string;
  label?: string;
  enabled: boolean;
  includeInFullDPS: boolean;
  mainActiveSkill?: number;
  /** PoE2: the one weapon set it's used with; missing when it works with several. */
  weaponSet?: 1 | 2 | 3;
  /** "Item:<id>:<name>" for skills granted by items. */
  source?: string;
  gems: PobGem[];
}

export interface PobSkillSet {
  id: number;
  title: string;
  skills: PobSkill[];
}

export interface PobTreeSpec {
  /** 1-based position in the spec list (PoB's spec id). */
  index: number;
  title: string;
  treeVersion?: string;
  classId?: number;
  ascendClassId?: number;
  /** PoE2 PoB's newer way to name the class (instead of classId/ascendClassId). */
  classInternalId?: number;
  ascendancyInternalId?: string;
  secondaryAscendClassId?: number;
  nodes: number[];
  /** [masteryNodeId, effectId] pairs. */
  masteryEffects: [number, number][];
  /** Jewel socket node id -> item id. */
  jewels: Record<number, number>;
  /** Legacy tree URL (still written by PoB). */
  url?: string;
  /**
   * The passives in the order a guide takes them while levelling (PoEssential's poessentialOrder,
   * from Maxroll's Leveling Path): allocated ones only, each once. Missing for other builds.
   */
  levelingOrder?: number[];
  /** What the guide's author says about this stage (Mobalytics, Maxroll). */
  guideNotes?: NoteSection[];
  /** The character levels a guide's stage is for, when its source says (Maxroll). */
  levelRange?: { min: number; max?: number };
}

export type ConfigValue = number | string | boolean;

export interface PobConfigSet {
  id: number;
  title: string;
  inputs: Record<string, ConfigValue>;
  placeholders: Record<string, ConfigValue>;
}

export interface Loadout {
  /** Stable key: "tag:<linkId>", "title:<title>" or "itemset:<id>". */
  key: string;
  /** Name without the brace tag. */
  name: string;
  /** What PoB shows in its dropdown ("Endgame {3}" for tagged loadouts). */
  label: string;
  kind: "tag" | "title" | "fallback" | "custom";
  linkId?: string;
  treeSpecIndex: number;
  itemSetId: number;
  skillSetId: number;
  configSetId: number;
  /** Parsed from names like "Lv 1-40" or "Level 70+". */
  levelRange?: { min: number; max?: number };
}

export interface PobBuild {
  meta: {
    level?: number;
    className?: string;
    ascendClassName?: string;
    bandit?: string;
    pantheonMajorGod?: string;
    pantheonMinorGod?: string;
    mainSocketGroup?: number;
    targetVersion?: string;
  };
  /** PoB's calculated numbers for the sets that were active when the build was saved. */
  playerStats: Record<string, number>;
  items: Record<number, PobItem>;
  itemSets: PobItemSet[];
  activeItemSetId: number;
  skillSets: PobSkillSet[];
  activeSkillSetId: number;
  treeSpecs: PobTreeSpec[];
  activeSpecIndex: number;
  configSets: PobConfigSet[];
  activeConfigSetId: number;
  /** Who wrote the guide's notes, when its page says. */
  guideAuthor?: string;
  notes?: string;
  loadouts: Loadout[];
  activeLoadoutKey?: string;
  warnings: ImportWarning[];
}
