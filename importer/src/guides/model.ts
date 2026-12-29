import type { NoteSection } from "./notes.js";

/**
 * A build guide in a source-neutral shape: what in-game .build files, Mobalytics and Maxroll
 * guides have in common. Each variant (Early, Midgame, Endgame…) becomes one Path of Building
 * loadout when the guide is turned into PoB build XML (see toPob.ts).
 */
export interface GuideItem {
  /** Path of Building slot name: "Weapon 1", "Weapon 2 Swap", "Helmet", "Ring 1", "Charm 3"… */
  slot: string;
  rarity: "NORMAL" | "MAGIC" | "RARE" | "UNIQUE";
  /** Base type (for uniques: looked up from the unique's name when missing). */
  base?: string;
  /** Unique name, or a rare's name. */
  name?: string;
  implicits?: string[];
  explicits: string[];
  enchants?: string[];
  /** Explicit mods added by crafting (PoE2: essences), and fractured ones (they can't change). */
  crafted?: string[];
  fractured?: string[];
  /** Mods added by desecrating the item (PoE2: abyssal bones). */
  desecrated?: string[];
  /** The mods above that the author doesn't rank among the ones that matter (none: all matter alike). */
  nice?: string[];
  /** Augment sockets (PoE2 runes / soul cores), the augments in them, and what those give together. */
  sockets?: number;
  runes?: string[];
  runeMods?: string[];
  quality?: number;
  corrupted?: boolean;
  /** Only when the guide says one. */
  itemLevel?: number;
  /** Character levels the guide uses this item for. */
  levelRange?: { min?: number; max?: number };
}

export interface GuideGem {
  /** Game id ("Metadata/Items/Gem/SkillGemIceShot"), a skill id ("IceShotPlayer") or a name. */
  ref: string;
  /** The guide's own name for the gem, shown when no data knows the ref yet (a new gem). */
  name?: string;
  level?: number;
  quality?: number;
}

export interface GuideSkill {
  label?: string;
  gems: GuideGem[];
  enabled?: boolean;
  /** The one weapon set the skill is used with, when the guide ties it to one. */
  weaponSet?: WeaponSetNumber;
}

export interface GuideVariant {
  title: string;
  /** Allocated passives (Path of Building's numeric ids), weapon-set ones included. */
  passives: number[];
  /** Passives that belong to one weapon set only (PoE2 1.0 added a third set). */
  weaponSet1?: number[];
  weaponSet2?: number[];
  weaponSet3?: number[];
  /**
   * The passives in the order the guide takes them while levelling (Maxroll's Leveling Path),
   * when the source keeps one. Allocated passives only, each once.
   */
  levelingOrder?: number[];
  /** Attribute passives set to a fixed attribute (Mobalytics, Maxroll). */
  attributes?: { str: number[]; dex: number[]; int: number[] };
  /** The option picked on allocated passives that offer several: node id -> the option's effect id. */
  options?: Record<string, number>;
  items: GuideItem[];
  skills: GuideSkill[];
  /** What the author says about this stage. */
  notes?: NoteSection[];
  /** Jewels in passive tree sockets: node id -> item. */
  jewels?: { node: number; item: GuideItem }[];
  /** Character level the variant is meant for, when the guide says. */
  level?: number;
  /** The levels a levelling stage covers; no max for the last one. */
  levelRange?: { min: number; max?: number };
}

export interface GuideBuild {
  name: string;
  author?: string;
  /** The guide's page. */
  link?: string;
  /** Where it came from: "Build Planner file", "Mobalytics", "Maxroll". */
  source: string;
  /** Class or ascendancy, as the source names it ("Deadeye", "Ranger1"). */
  className?: string;
  ascendancy?: string;
  variants: GuideVariant[];
  notes?: string;
}

/** PoE2's weapon sets: 1 and 2 (weapon swap), and 3 since PoE2 1.0. */
export const WEAPON_SETS = [1, 2, 3] as const;
export type WeaponSetNumber = (typeof WEAPON_SETS)[number];

/**
 * A guide's passives from each one's weapon sets (0: the main tree). A passive in one weapon set
 * only belongs to that set; one in the main tree or in more than one set is a normal passive,
 * which Path of Building keeps whichever weapon set is used. Empty lists are left out.
 */
export function splitWeaponSets(modes: Map<number, Set<number>>): Pick<GuideVariant, "passives" | "weaponSet1" | "weaponSet2" | "weaponSet3"> {
  const only = (n: WeaponSetNumber) => [...modes].filter(([, s]) => s.size === 1 && s.has(n)).map(([node]) => node);
  const out: Pick<GuideVariant, "passives" | "weaponSet1" | "weaponSet2" | "weaponSet3"> = { passives: [...modes.keys()] };
  for (const n of WEAPON_SETS) {
    const list = only(n);
    if (list.length) out[`weaponSet${n}`] = list;
  }
  return out;
}

/** A weapon slot in a weapon set: "Weapon 1" -> "Weapon 1 Swap" (set 2) or "Weapon 1 Set 3". */
export function weaponSetSlot(slot: string, set: WeaponSetNumber): string {
  return set === 2 ? `${slot} Swap` : set === 3 ? `${slot} Set 3` : slot;
}
