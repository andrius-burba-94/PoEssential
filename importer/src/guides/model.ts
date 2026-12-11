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
  /** Augment sockets (PoE2 runes / soul cores). */
  sockets?: number;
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
}

export interface GuideVariant {
  title: string;
  /** Allocated passives (Path of Building's numeric ids), weapon-set ones included. */
  passives: number[];
  /** Passives that belong to weapon set 1 or 2 only. */
  weaponSet1?: number[];
  weaponSet2?: number[];
  /** Attribute passives set to a fixed attribute (Mobalytics, Maxroll). */
  attributes?: { str: number[]; dex: number[]; int: number[] };
  items: GuideItem[];
  skills: GuideSkill[];
  /** Jewels in passive tree sockets: node id -> item. */
  jewels?: { node: number; item: GuideItem }[];
  /** Character level the variant is meant for, when the guide says. */
  level?: number;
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
