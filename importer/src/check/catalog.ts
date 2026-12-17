import { currentGame, onGameChange } from "../game.js";
import { gameData, type BaseDef, type GameData, type ModDef, type StatDef } from "../stats/data.js";
import { statName } from "../stats/names.js";
import { ONE_HAND, rawToDisplay, SHIELDS, TWO_HAND } from "../stats/normalize.js";
import { PSEUDO_STATS } from "../stats/pseudo.js";
import { mainWeaponSlot } from "../slots.js";

/**
 * What can go in a slot, for the slot editor: the base types, and every stat that can roll
 * (or be bench-crafted) on those bases, with its best possible value. Built from the bundled
 * RePoE mod data: a mod can roll on a base when the first of its spawn tags that the base has
 * carries a weight above 0.
 */
export interface CatalogStat {
  key: string;
  /** Trade template, e.g. "+# to maximum Life". */
  label: string;
  name: string;
  unit: "" | "%";
  pseudo?: true;
  /** Prefix, suffix, or both (different mods). */
  affix?: "prefix" | "suffix" | "both";
  /** Highest value one mod can give (top tier). */
  best?: number;
  /** How many tiers can roll. */
  tiers?: number;
  /** Only from the crafting bench. */
  craftedOnly?: true;
  /** Only with an influence (Shaper, Elder, Conqueror…). */
  influenceOnly?: true;
}

export interface SlotCatalog {
  slot: string;
  classes: string[];
  /** `def`: the base's own armour / evasion / energy shield / ward, [min, max], when it has any. */
  bases: { name: string; level: number; itemClass: string; def?: NonNullable<BaseDef["p"]> }[];
  stats: CatalogStat[];
}

const FLASKS = ["LifeFlask", "ManaFlask", "HybridFlask", "UtilityFlask"];

/** Item class ids that fit a slot. */
export function classesForSlot(slot: string): string[] {
  const s = mainWeaponSlot(slot);
  const poe2 = currentGame() === "poe2";
  if (/^Ring \d$/.test(s)) return ["Ring"];
  if (/Abyssal Socket/.test(s)) return ["AbyssJewel"];
  // PoE2: jewel sockets in an item ("Ring 1 Jewel Socket 1"), from uniques such as Sekhema's Resolve.
  if (/ Jewel Socket \d+$/.test(s)) return ["Jewel"];
  if (/^Jewel/.test(s)) return ["Jewel", "AbyssJewel"];
  // PoE2: two flask slots (life, mana) and three charm slots (class "UtilityFlask").
  if (/^Flask \d$/.test(s)) return poe2 ? ["LifeFlask", "ManaFlask"] : FLASKS;
  if (/^Charm \d$/.test(s)) return poe2 ? ["UtilityFlask"] : [];
  if (s === "Weapon 1") return [...ONE_HAND, ...TWO_HAND].filter((c) => c !== "FishingRod");
  if (s === "Weapon 2") return [...ONE_HAND, ...SHIELDS, "Quiver", "Buckler", "Focus"];
  if (["Amulet", "Belt", "Helmet", "Body Armour", "Gloves", "Boots"].includes(s)) return [s];
  return [];
}

/** The slots the editor offers, in PoB order (PoE1). */
export const EDITOR_SLOTS = ["Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt", "Flask 1", "Flask 2", "Flask 3", "Flask 4", "Flask 5"];
/** PoE2's: two flasks and three charms. */
export const POE2_EDITOR_SLOTS = ["Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt", "Flask 1", "Flask 2", "Charm 1", "Charm 2", "Charm 3"];

/** The editor's slots for the current game. */
export function editorSlots(): string[] {
  return currentGame() === "poe2" ? POE2_EDITOR_SLOTS : EDITOR_SLOTS;
}

const DOMAIN_FOR_CLASS = (c: string) => (FLASKS.includes(c) ? "flask" : c === "Jewel" ? "jewel" : c === "AbyssJewel" ? "abyss_jewel" : "item");

/** Whether a mod spawns with these base tags (first matching tag decides). */
function spawns(mod: ModDef, tags: Set<string>): boolean {
  for (const [tag, weight] of mod.sw) if (tags.has(tag)) return weight > 0;
  return false;
}

let statIndex: Map<string, StatDef[]> | undefined;
onGameChange(() => {
  statIndex = undefined;
  cache.clear();
});
function statsForId(id: string, data: GameData): StatDef[] {
  if (!statIndex) {
    statIndex = new Map();
    for (const s of data.stats) {
      if (!s.item) continue;
      for (const sid of s.ids) {
        let l = statIndex.get(sid);
        if (!l) statIndex.set(sid, (l = []));
        l.push(s);
      }
    }
  }
  return statIndex.get(id) ?? [];
}

const cache = new Map<string, SlotCatalog>();

/** The display handler ("divide_by_one_hundred"…) the stat's text applies to its id at `index`. */
function displayHandler(def: StatDef, index: number): string | undefined {
  for (const v of def.v) for (const arg of v.a) if (arg.i === index && arg.h) return arg.h;
  return undefined;
}

export function slotCatalog(slot: string, data: GameData = gameData()): SlotCatalog {
  const hit = cache.get(slot);
  if (hit) return hit;
  const classes = classesForSlot(slot).filter((c) => data.classes[c]);
  const bases = Object.entries(data.bases)
    .filter(([, b]) => classes.includes(b.c))
    .map(([name, b]) => ({ name, level: b.r?.[0] ?? 1, itemClass: b.c, ...(b.p ? { def: b.p } : {}) }))
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));

  // Distinct tag sets per class (bases share most), plus each with one influence tag added.
  const plain: { cls: string; tags: Set<string> }[] = [];
  const influenced: { cls: string; tags: Set<string> }[] = [];
  const seen = new Set<string>();
  for (const [, b] of Object.entries(data.bases)) {
    if (!classes.includes(b.c)) continue;
    const key = `${b.c}|${[...b.t].sort().join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    plain.push({ cls: b.c, tags: new Set(b.t) });
    for (const inf of data.classes[b.c]?.inf ?? []) influenced.push({ cls: b.c, tags: new Set([inf, ...b.t]) });
  }

  const byKey = new Map<string, CatalogStat & { mods: number; rolled: boolean; plain: boolean }>();
  for (const mod of data.mods) {
    const domainOk = classes.some((c) => mod.d === DOMAIN_FOR_CLASS(c) || mod.d === "crafted");
    if (!domainOk) continue;
    const rolls = plain.some((p) => mod.d === DOMAIN_FOR_CLASS(p.cls) && spawns(mod, p.tags));
    const viaInfluence = !rolls && influenced.some((p) => mod.d === DOMAIN_FOR_CLASS(p.cls) && spawns(mod, p.tags));
    const crafted = !!mod.bc?.some((c) => classes.includes(c));
    if (!rolls && !viaInfluence && !crafted) continue;

    const modIds = new Set(mod.st.map(([id]) => id));
    const defs = new Set<StatDef>();
    for (const [id] of mod.st) {
      // Prefer the translation that covers this mod's stats (e.g. "Adds # to #" uses two ids).
      const cands = statsForId(id, data).filter((d) => d.ids.every((x) => modIds.has(x) || !x));
      const pick = cands.find((d) => d.ids.length > 1) ?? cands[0] ?? statsForId(id, data)[0];
      if (pick) defs.add(pick);
    }
    for (const def of defs) {
      const vals = def.ids.map((id) => mod.st.find(([sid]) => sid === id)).filter((x): x is [string, number, number] => !!x);
      if (!vals.length) continue;
      // The best roll as the game shows it: mod data holds raw values (leech 990 means 9.9%).
      const best = vals.reduce((s, [id, , max]) => s + rawToDisplay(max, displayHandler(def, def.ids.indexOf(id))), 0) / vals.length;
      const label = def.tpl.replace(/ \(Local\)$/, "");
      let e = byKey.get(def.k);
      if (!e) {
        const n = statName(def.tpl);
        e = { key: def.k, label, name: n.name, unit: n.unit, mods: 0, rolled: false, plain: false };
        byKey.set(def.k, e);
      }
      e.mods++;
      if (rolls || viaInfluence) {
        e.rolled = true;
        if (rolls && !e.plain) {
          e.plain = true;
          e.best = undefined; // forget influence-only values once a normal roll exists
        }
        const affix = mod.a === "p" ? "prefix" : "suffix";
        e.affix = !e.affix || e.affix === affix ? affix : "both";
        // Tiers and best value count normal rolls; influence-only stats use their own.
        if (rolls) e.tiers = (e.tiers ?? 0) + 1;
        if ((rolls || !e.plain) && (e.best === undefined || Math.abs(best) > Math.abs(e.best))) e.best = best;
      } else if (e.best === undefined) {
        e.best = best;
      }
    }
  }

  const stats: CatalogStat[] = [];
  for (const [key, p] of Object.entries(PSEUDO_STATS)) {
    const n = statName(p.label);
    stats.push({ key, label: p.label, name: n.name, unit: n.unit, pseudo: true });
  }
  const rest = [...byKey.values()]
    .sort((a, b) => b.mods - a.mods || a.name.localeCompare(b.name))
    .map(({ mods: _m, rolled, plain, ...s }) => ({
      ...s,
      ...(rolled ? {} : { craftedOnly: true as const }),
      ...(rolled && !plain ? { influenceOnly: true as const } : {}),
    }));
  stats.push(...rest);
  const out = { slot, classes, bases, stats };
  cache.set(slot, out);
  return out;
}
