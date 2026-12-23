/**
 * A few common drops, and what a loot filter does with each: shown (and how it looks) or hidden,
 * in the campaign and in maps. The Loot filter page draws them so players see what their main
 * filter does. The answers come from the filter's own text (filterReader.ts).
 * Pure functions: no Electron, no file system.
 */
import { catches, fateOf, parseFilter, type Drop } from "./filterReader.js";
import type { SampleLook } from "./filterStyles.js";
import type { BaseInfo } from "./lootFilter.js";

/** Where the examples drop: the area level, and the item level gear has there. */
export const EXAMPLE_AREAS = { campaign: 20, maps: 75 } as const;
export type ExampleArea = keyof typeof EXAMPLE_AREAS;

export interface ExampleDrop {
  name: string;
  /** What it is, in words: "Rare ring". */
  cap: string;
  rarity: Drop["rarity"];
}

export interface AreaExamples {
  areaLevel: number;
  shows: (ExampleDrop & { look: SampleLook })[];
  hides: ExampleDrop[];
  /** Drops that depend on something in the filter that can't be read: left out, but counted. */
  unsure: number;
}

export type FilterExamples = Record<ExampleArea, AreaExamples>;

interface Example {
  /** Bases that do for this example, best first: one the build's own rules match is passed over. */
  names: string[];
  cap: string;
  cls: string;
  rarity: Drop["rarity"];
  /** Inventory size, [width, height]. */
  size?: [number, number];
  num?: Record<string, number>;
  flags?: Record<string, boolean>;
  /** Only in these areas; both when left out. */
  only?: ExampleArea;
}

const currency = (name: string): Example => ({ names: [name], cap: "Currency", cls: "Stackable Currency", rarity: "Normal", num: { StackSize: 1 } });
const gear = (rarity: Example["rarity"], what: string, cls: string, size: [number, number], names: string[], only?: ExampleArea): Example => ({
  names,
  cap: `${{ Normal: "White", Magic: "Blue", Rare: "Rare", Unique: "Unique" }[rarity]} ${what}`,
  cls,
  rarity,
  size,
  ...(only ? { only } : {}),
});

const EXAMPLES: Record<"poe1" | "poe2", Example[]> = {
  poe2: [
    ...["Divine Orb", "Chaos Orb", "Exalted Orb", "Regal Orb", "Orb of Transmutation", "Scroll of Wisdom"].map(currency),
    { names: ["Waystone (Tier 15)"], cap: "Rare waystone", cls: "Waystones", rarity: "Rare", num: { WaystoneTier: 15 }, only: "maps" },
    { names: ["Waystone (Tier 5)"], cap: "White waystone", cls: "Waystones", rarity: "Normal", num: { WaystoneTier: 5 }, only: "maps" },
    { names: ["Uncut Skill Gem"], cap: "Level 19", cls: "Uncut Skill Gems", rarity: "Normal", num: { GemLevel: 19 }, only: "maps" },
    { names: ["Ruby", "Emerald", "Sapphire"], cap: "Rare jewel", cls: "Jewels", rarity: "Rare", only: "maps" },
    { names: ["Gold"], cap: "A pile of 50", cls: "Stackable Currency", rarity: "Normal", num: { StackSize: 50 } },
    gear("Rare", "ring", "Rings", [1, 1], ["Gold Ring", "Lazuli Ring", "Iron Ring"]),
    gear("Magic", "ring", "Rings", [1, 1], ["Gold Ring", "Lazuli Ring", "Iron Ring"]),
    gear("Rare", "body armour", "Body Armours", [2, 3], ["Full Plate", "Pathfinder Coat", "Silk Robe"]),
    gear("Normal", "body armour", "Body Armours", [2, 3], ["Full Plate", "Pathfinder Coat", "Silk Robe"], "campaign"),
    gear("Rare", "bow", "Bows", [2, 4], ["Crude Bow", "Shortbow", "Warden Bow"], "campaign"),
    gear("Magic", "bow", "Bows", [2, 4], ["Crude Bow", "Shortbow", "Warden Bow"], "campaign"),
    gear("Normal", "bow", "Bows", [2, 4], ["Crude Bow", "Shortbow", "Warden Bow"]),
    gear("Normal", "flask", "Life Flasks", [1, 2], ["Ultimate Life Flask"], "maps"),
    gear("Normal", "flask", "Life Flasks", [1, 2], ["Lesser Life Flask"], "campaign"),
  ],
  poe1: [
    ...["Divine Orb", "Exalted Orb", "Chaos Orb", "Vaal Orb", "Orb of Fusing", "Orb of Alteration", "Scroll of Wisdom"].map(currency),
    { names: ["The Doctor"], cap: "Divination card", cls: "Divination Cards", rarity: "Normal", num: { StackSize: 1 }, only: "maps" },
    { names: ["Rain of Chaos"], cap: "Divination card", cls: "Divination Cards", rarity: "Normal", num: { StackSize: 1 } },
    { names: ["Map (Tier 16)"], cap: "Rare map", cls: "Maps", rarity: "Rare", num: { MapTier: 16 }, flags: { HasImplicitMod: false }, only: "maps" },
    gear("Rare", "jewel", "Jewels", [1, 1], ["Cobalt Jewel", "Crimson Jewel", "Viridian Jewel"], "maps"),
    gear("Rare", "ring", "Rings", [1, 1], ["Amethyst Ring", "Two-Stone Ring", "Gold Ring"]),
    gear("Magic", "ring", "Rings", [1, 1], ["Gold Ring", "Iron Ring", "Two-Stone Ring"]),
    gear("Rare", "body armour", "Body Armours", [2, 3], ["Full Plate", "Plate Vest", "Simple Robe"]),
    gear("Normal", "body armour", "Body Armours", [2, 3], ["Full Plate", "Plate Vest", "Simple Robe"]),
    gear("Normal", "wand", "Wands", [1, 3], ["Driftwood Wand", "Goat's Horn", "Carved Wand"]),
    gear("Normal", "flask", "Life Flasks", [1, 2], ["Divine Life Flask"], "maps"),
    gear("Normal", "flask", "Life Flasks", [1, 2], ["Small Life Flask"], "campaign"),
  ],
};

/**
 * What the filter `text` does with the examples of `game`. `ours` is our own part of the filter
 * (it comes first in the file): an example it would catch is the build's, so another base stands in.
 * Undefined when the text holds no blocks at all: it isn't a filter.
 * `bases` gives drop levels and defences.
 */
export function filterExamples(game: "poe1" | "poe2", text: string, ours: string, bases: Record<string, BaseInfo>): FilterExamples | undefined {
  const blocks = parseFilter(text);
  if (!blocks.length) return undefined;
  // Our part ends with an Import of the main filter on PoE1: that isn't a rule of ours.
  const own = parseFilter(ours);
  const at = (area: ExampleArea): AreaExamples => {
    const level = EXAMPLE_AREAS[area];
    const out: AreaExamples = { areaLevel: level, shows: [], hides: [], unsure: 0 };
    for (const e of EXAMPLES[game]) {
      if (e.only && e.only !== area) continue;
      const drops = e.names.map((base): Drop => {
        const info = bases[base];
        const top = (r?: [number, number]) => r?.[1] ?? 0;
        return {
          base,
          cls: e.cls,
          rarity: e.rarity,
          num: {
            AreaLevel: level,
            ItemLevel: level,
            DropLevel: info?.d ?? 1,
            Width: e.size?.[0] ?? 1,
            Height: e.size?.[1] ?? 1,
            StackSize: 1,
            BaseArmour: top(info?.p?.ar),
            BaseEvasion: top(info?.p?.ev),
            BaseEnergyShield: top(info?.p?.es),
            ...e.num,
          },
          ...(e.flags ? { flags: e.flags } : {}),
        };
      });
      const drop = drops.find((d) => !catches(own, d));
      if (!drop) continue;
      const fate = fateOf(blocks, drop);
      const example: ExampleDrop = { name: drop.base, cap: e.cap, rarity: e.rarity };
      if (fate.result === "unsure") out.unsure++;
      else if (fate.result === "hidden") out.hides.push(example);
      else out.shows.push({ ...example, look: fate.look });
    }
    return out;
  };
  return { campaign: at("campaign"), maps: at("maps") };
}
