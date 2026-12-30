import { readFileSync } from "node:fs";
import { join } from "node:path";
import { currentGame, dataFolderName, onGameChange } from "./game.js";
import { gameDataDirOverride } from "./stats/data.js";

/**
 * Which game picture an item or gem uses: a path under Art/2DItems/ without the extension
 * ("Rings/Ring6"), or for a PoE2 gem with no picture of its own its skill icon's full path
 * ("Art/2DArt/SkillIcons/VesselofWrath"), from data/generated(-poe2)/art.json (scripts/build-art.ts). The app turns it
 * into a picture it downloads once and caches; this package never downloads anything.
 */
interface ArtIndex {
  b: Record<string, string>;
  u: Record<string, string>;
  /** PoE2 gems by the skill they grant (Path of Building's skillId). */
  s?: Record<string, string>;
}

let cached: ArtIndex | undefined;
onGameChange(() => {
  cached = undefined;
});

function index(): ArtIndex {
  if (cached) return cached;
  try {
    const dir = gameDataDirOverride();
    const file = dir ? join(dir, "art.json") : new URL(`../data/${dataFolderName(currentGame())}/art.json`, import.meta.url);
    const raw = JSON.parse(readFileSync(file, "utf8")) as ArtIndex;
    cached = { b: lookup(raw.b), u: lookup(raw.u), s: raw.s && lookup(raw.s) };
  } catch {
    cached = { b: lookup(), u: lookup() }; // no index shipped: items just have no picture
  }
  return cached;
}

/**
 * The names looked up here come from shared guides: without a prototype, "constructor" or
 * "toString" find nothing instead of a built-in function the app can't send to its windows.
 */
function lookup(from: Record<string, string> = {}): Record<string, string> {
  return Object.assign(Object.create(null) as Record<string, string>, from);
}

/** Every path in the index (the only pictures the app may download). */
export function knownArtPaths(): Set<string> {
  const i = index();
  return new Set([...Object.values(i.b), ...Object.values(i.u), ...Object.values(i.s ?? {})]);
}

/** A worn item's picture: the unique's own art, else its base's. */
export function itemArtPath(item: { name?: string; baseType?: string; rarity?: string }): string | undefined {
  const i = index();
  const unique = item.rarity === "UNIQUE" || item.rarity === "RELIC";
  if (unique && item.name && i.u[item.name]) return i.u[item.name];
  if (item.baseType && i.b[item.baseType]) return i.b[item.baseType];
  // Path of Building tells some bases apart by a suffix ("Two-Toned Boots (Armour/Evasion)").
  const plain = withoutSuffix(item.baseType);
  if (plain && i.b[plain]) return i.b[plain];
  // Normal items are named by their base; magic names wrap it in affixes ("Seething Divine Life
  // Flask of Staunching"): the longest base name inside the name.
  if (item.name) {
    if (i.b[item.name]) return i.b[item.name];
    if (item.rarity === "MAGIC") {
      let best: string | undefined;
      for (const base of Object.keys(i.b)) if (base.length > (best?.length ?? 0) && item.name.includes(base)) best = base;
      if (best) return i.b[best];
    }
  }
  return undefined;
}

/** "Two-Toned Boots (Armour/Evasion)" -> "Two-Toned Boots" (no regex: linear on any input). */
function withoutSuffix(base: string | undefined): string | undefined {
  if (!base?.endsWith(")")) return base;
  const open = base.lastIndexOf(" (");
  return open > 0 && !base.slice(open + 2, -1).includes(")") ? base.slice(0, open) : base;
}

/**
 * A gem's picture, by the name Path of Building shows ("Ice Shot", "Added Fire Damage"), else by
 * the skill it grants: builds saved by an older Path of Building keep names it has since changed
 * ("Living Lightning", now "Living Lightning I"); a gem's first tier also by its name without the "I".
 */
export function gemArtPath(name: string, skillId?: string): string | undefined {
  if (name.length > 200) return undefined; // no gem's name; looking up every "… of" of it would take minutes
  const i = index();
  const own = i.b[name] ?? i.b[`${name} Support`] ?? (skillId ? i.s?.[skillId] : undefined) ?? i.b[`${name} I`];
  if (own) return own;
  // A transfigured gem ("Fireball of Radiation") is its base gem's item, with its picture.
  for (let at = name.indexOf(" of "); at > 0; at = name.indexOf(" of ", at + 1)) {
    const base = i.b[name.slice(0, at)];
    if (base?.startsWith("Gems/")) return base;
  }
  return undefined;
}
