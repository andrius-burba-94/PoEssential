import { activeMods, parseItemText } from "../src/item.js";

export interface PobUnique {
  name: string;
  base: string;
  implicit: string[];
  explicit: string[];
}

/** "Version: Current", "Requires Level 45": what an item is, as opposed to its base or its mods. */
const HEADER = /^(?:[A-Z][A-Za-z ]+: |Requires [A-Z])/;
const TAGS = /^(?:\{[^{}]*\})+/;

/**
 * One entry of Path of Building's unique list (Data/Uniques/*.lua, the text between [[ and ]]),
 * as it is now: the base and mods of its newest version, ranges included. A unique with options
 * (Byrnabas: lightning or cold) gets the ones Path of Building shows first.
 *
 * The list is looser than a build's item text, which parseItemText reads: the base can follow the
 * header lines (Oaksworn), there is one line per base the unique has had ("{version:1}Rawhide
 * Belt"), and "Implicits: 0" is left out. `isBase` tells a second base from a tagged mod.
 */
export function readPobUnique(entry: string, isBase: (name: string) => boolean): PobUnique | undefined {
  const [name, ...lines] = entry.trim().split(/\r?\n/).map((l) => l.trim());
  const bases: string[] = [];
  const header: string[] = [];
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^Implicits: \d+$/.test(line)) break;
    if (HEADER.test(line)) header.push(line);
    else if (!bases.length || (TAGS.test(line) && isBase(line.replace(TAGS, "")))) bases.push(line);
    else break;
  }
  if (!name || !bases.length) return undefined;
  const mods = lines.slice(i);
  if (!/^Implicits: \d+$/.test(mods[0] ?? "")) mods.unshift("Implicits: 0");
  const item = parseItemText(["Rarity: UNIQUE", name, ...bases, ...header, ...mods].join("\n"));
  const active = activeMods(item, item.selectedVariant ?? item.variantNames?.length);
  const texts = (section: string) => active.filter((m) => m.section === section && m.text).map((m) => m.text);
  return { name: item.name, base: item.baseType!, implicit: texts("implicit"), explicit: texts("explicit") };
}

/** PoB's table of uniques the game renamed (Modules/Data.lua): old name -> new name. */
export function readRenamedUniques(dataLua: string): Record<string, string> {
  const table = /\ndata\.renamedUniques = \{([^}]*)\}/.exec(dataLua)?.[1] ?? "";
  return Object.fromEntries([...table.matchAll(/\["([^"]+)"\] = "([^"]+)"/g)].map((m) => [m[1]!, m[2]!]));
}
