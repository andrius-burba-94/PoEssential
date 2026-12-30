import { BuildImportError } from "../errors.js";
import { gameData } from "../stats/data.js";
import { statTexts } from "../stats/statText.js";
import { findClass, guideData, optionsOf } from "./data.js";
import { noteBlocks, noteSection, type NoteBlock, type NoteSection } from "./notes.js";
import { splitWeaponSets, WEAPON_SETS, type GuideBuild, type GuideItem, type GuideSkill, type GuideVariant } from "./model.js";
import { arr, embeddedJson, isObj, text, type Obj } from "./pageData.js";

/**
 * Maxroll PoE2 guides: a build guide page (maxroll.gg/poe2/build-guides/<slug>) links its PoE2
 * planner (maxroll.gg/poe2/planner/<id>), whose page embeds the planner for its own scripts in
 * window.__remixContext. Passive ids are PoB's numeric ones; items carry mod ids and values,
 * turned into mod text with RePoE's PoE2 mod texts. Approach from guide2pob
 * (github.com/maxrenke/guide2pob, MIT).
 */

export const MAXROLL_GUIDE_URL = /^https:\/\/(?:www\.)?maxroll\.gg\/poe2\/build-guides\/[\w-]+\/?$/i;
export const MAXROLL_PLANNER_URL = /^https:\/\/(?:www\.)?maxroll\.gg\/poe2\/planner\/([\w-]+)\/?$/i;

/** The planner a guide page links to. */
export function maxrollPlannerId(guideHtml: string): string | undefined {
  return /maxroll\.gg\/poe2\/planner\/([A-Za-z0-9_-]+)/.exec(guideHtml)?.[1];
}

const SLOTS: Record<string, string> = {
  Weapon: "Weapon 1", Weapon2: "Weapon 1 Swap", Offhand: "Weapon 2", Offhand2: "Weapon 2 Swap",
  Weapon3: "Weapon 1 Set 3", Offhand3: "Weapon 2 Set 3",
  Helm: "Helmet", BodyArmour: "Body Armour", Gloves: "Gloves", Boots: "Boots", Amulet: "Amulet",
  Ring: "Ring 1", Ring2: "Ring 2", Ring3: "Ring 3", Belt: "Belt", Flask1: "Flask 1", Flask2: "Flask 2",
  Charm1: "Charm 1", Charm2: "Charm 2", Charm3: "Charm 3",
};

/**
 * An object's first entries, looked up once per object: real mods have a handful of stats and items a
 * handful of mods, but a planner can hold an item of megabytes and use it in every slot of every
 * stage (security scan 2026-12-30).
 */
const MAX_ENTRIES = 60;
const seen = new WeakMap<object, [string, unknown][]>();
function entriesOf(o: Obj): [string, unknown][] {
  let list = seen.get(o);
  if (!list) seen.set(o, (list = Object.entries(o).slice(0, MAX_ENTRIES)));
  return list;
}

/** The most stages read from a planner, and of one stage: gem groups, a group's gems. */
const MAX_VARIANTS = 60;
const MAX_SKILLS = 60;
const MAX_GEMS = 12;
/** Passives read from a tree's history: no character has more than a few hundred. */
const MAX_PASSIVES = 2000;

/** How many raw units make one shown unit: Maxroll gives the game's raw values (765 for "7.65%"). */
const RAW_SCALES = [1, 100, 60, 10, 1000];

/** The value as the text shows it: scaled and signed so that it's inside the mod's own range, else as given. */
function shownValue(raw: number, a: number, b: number): number {
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
  for (const scale of RAW_SCALES) {
    // "(30-20)% reduced Slowing Potency" is stored as -30.
    for (const v of [raw / scale, -raw / scale]) if (v >= lo - 0.005 && v <= hi + 0.005) return v;
  }
  return lo >= 0 ? Math.abs(raw) : raw;
}

/** "+(10-19) to maximum Life" with values [15] -> "+15 to maximum Life". */
export function formatMod(template: string, values: number[]): string {
  let i = 0;
  return template.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (m, a: string, b: string) => {
    const raw = values[i++];
    if (typeof raw !== "number" || !Number.isFinite(raw)) return m;
    const v = shownValue(raw, Number(a), Number(b));
    return String(Number.isInteger(v) ? v : Math.round(v * 100) / 100);
  });
}

/** A mod's stat id, by which the planner ranks stats: "minimum" and "maximum" added damage are one stat. */
type Wanted = (statId: string) => boolean;

/** The planner's grouped stats ("pseudo.pseudo_total_life", "filters.armour_filters.ev") -> the stat ids they cover. */
const STAT_GROUPS: [RegExp, RegExp][] = [
  [/^pseudo\..*total_life/, /^base_maximum_life$/],
  [/^pseudo\..*total_mana/, /^base_maximum_mana$/],
  [/^pseudo\..*total_.*resist/, /resist/],
  [/^filters\.weapon_filters\.(?:pdps|dps)$/, /^local_.*physical_damage|^local_attack_speed/],
  [/^filters\.weapon_filters\.(?:edps|dps)$/, /^local_.*added_(?:fire|cold|lightning)_damage|^local_attack_speed/],
  [/^filters\.armour_filters\.ev$/, /^local_.*evasion/],
  [/^filters\.armour_filters\.ar$/, /^local_.*(?:armour|physical_damage_reduction)/],
  [/^filters\.armour_filters\.es$/, /^local_.*energy_shield/],
];

/**
 * The stats the author ranks for a slot: the "required" ones, or the "optional" list when nothing
 * is required (most planners only fill that one). Undefined when the slot has no ranking.
 */
export function rankedStats(priority: unknown): Wanted | undefined {
  if (!isObj(priority)) return undefined;
  const ids = (list: unknown) => arr(list).slice(0, 40).filter(isObj).map((x) => text(x.id, 120)).filter((x): x is string => !!x);
  const required = ids(priority.required);
  const ranked = required.length ? required : ids(priority.optional);
  if (!ranked.length) return undefined;
  const one = (id: string) => id.replace(/_(?:minimum|maximum)_added_/, "_added_");
  const exact = new Set(ranked.map(one));
  const groups = STAT_GROUPS.filter(([id]) => ranked.some((r) => id.test(r))).map(([, stats]) => stats);
  return (id) => exact.has(one(id)) || groups.some((g) => g.test(id));
}

/** The mods of these sections that the author doesn't rank; none when the item has no ranked stat at all. */
function unranked(sections: unknown[], wanted: Wanted): string[] {
  const yes: string[] = [];
  const no: string[] = [];
  for (const section of sections.filter(isObj)) {
    for (const [mod, stats] of entriesOf(section).slice(0, 30)) (isObj(stats) && entriesOf(stats).some(([id]) => wanted(id)) ? yes : no).push(...modLines({ [mod]: stats }));
  }
  return yes.length ? no.filter((l) => !yes.includes(l)) : [];
}

function modLines(section: unknown): string[] {
  const texts = guideData().modTexts;
  const out: string[] = [];
  if (!isObj(section)) return out;
  for (const [modId, stats] of entriesOf(section).slice(0, 30)) {
    const tpl = Object.hasOwn(texts, modId) ? texts[modId] : undefined;
    if (!tpl) continue; // unknown mod: PoB couldn't read it either
    const values = isObj(stats) ? entriesOf(stats).map(([, v]) => v).filter((v): v is number => typeof v === "number") : [];
    // A mod can have several lines ("+# to Armour\n#% increased Armour").
    out.push(...formatMod(tpl, values).split(/\n/).map((l) => l.trim()).filter(Boolean));
  }
  return out;
}

/** An amulet's anointed notable, which Maxroll stores by its passive id. */
function anointLines(section: unknown): string[] {
  const granted = isObj(section) && isObj(section.GrantedPassive) ? section.GrantedPassive.mod_granted_passive_hash : undefined;
  const name = guideData().anoints?.[String(granted)];
  return name ? [`Allocates ${name}`] : [];
}

/**
 * A unique's mods come from Path of Building's list, with their ranges. One the list doesn't have
 * yet (newer than the approved Path of Building) keeps the mods the planner gives.
 */
function uniqueLines(name: string, mods: Obj): Pick<GuideItem, "implicits" | "explicits"> {
  if (Object.hasOwn(guideData().uniqueMods ?? {}, name)) return { explicits: [] };
  const implicits = modLines(mods.implicit);
  return { ...(implicits.length ? { implicits } : {}), explicits: modLines(mods.explicit) };
}

/** The planner's own starting level for an item its author didn't set one for: no item drops that high. */
const UNSET_ITEM_LEVEL = 100;

/** What applies to any item, uniques too: item level, quality, sockets with their runes, corruption. */
function itemExtras(raw: Obj, base: string | undefined): Partial<GuideItem> {
  const names = guideData().baseIds;
  const ilvl = typeof raw.ilvl === "number" ? Math.round(raw.ilvl) : 0;
  const quality = typeof raw.quality === "number" ? Math.round(raw.quality) : 0;
  const cls = base ? gameData().bases[base]?.c : undefined;
  const sockets = arr(raw.sockets).slice(0, 10);
  const runes = sockets.map((s) => names[text(s, 300) ?? ""]).filter((x): x is string => !!x);
  const rune = isObj(raw.stats) && isObj(raw.stats.rune) ? raw.stats.rune : {};
  const runeMods = statTexts(Object.fromEntries(entriesOf(rune).slice(0, 20).filter((e): e is [string, number] => typeof e[1] === "number")));
  return {
    ...(ilvl > 0 && ilvl < UNSET_ITEM_LEVEL ? { itemLevel: ilvl } : {}),
    // Jewellery only has quality from a catalyst; the planner fills in 20 there as well.
    ...(quality > 0 && quality <= 100 && !/^(Ring|Amulet|Belt|Quiver|Jewel)$/.test(cls ?? "Jewel") ? { quality } : {}),
    ...(sockets.length ? { sockets: sockets.length } : {}),
    ...(runes.length ? { runes } : {}),
    ...(runeMods.length ? { runeMods } : {}),
    ...(typeof raw.flags === "number" && raw.flags & 1 ? { corrupted: true } : {}),
  };
}

function itemFrom(raw: Obj, slot: string, wanted?: Wanted): GuideItem | undefined {
  const d = guideData();
  const path = text(raw.base, 300);
  const base = path ? d.baseIds[path] : undefined;
  const rarity = String(raw.rarity ?? "rare").toLowerCase();
  const mods = isObj(raw.mods) ? raw.mods : {};
  // Maxroll often names a unique only by the game's id ("unique": "FourUniqueRing1" is Blackheart).
  const uniqueId = text(raw.unique, 100);
  const name = text(raw.name, 200) ?? (rarity === "unique" && uniqueId && Object.hasOwn(d.uniqueIds ?? {}, uniqueId) ? d.uniqueIds![uniqueId] : undefined);
  if (rarity === "unique") {
    if (!name) return undefined;
    const enchants = [...anointLines(mods.enchant), ...modLines(mods.enchant)];
    return { slot, rarity: "UNIQUE", name, ...(base ? { base } : {}), ...(enchants.length ? { enchants } : {}), ...uniqueLines(name, mods), ...itemExtras(raw, base) };
  }
  if (!base) return undefined;
  const implicits = modLines(mods.implicit);
  const enchants = [...anointLines(mods.enchant), ...modLines(mods.enchant)];
  const crafted = modLines(mods.crafted);
  const fractured = modLines(mods.fractured);
  const nice = wanted ? unranked([mods.fractured, mods.explicit, mods.crafted], wanted) : [];
  return {
    slot,
    rarity: rarity === "magic" ? "MAGIC" : rarity === "normal" ? "NORMAL" : "RARE",
    base,
    ...(name && rarity === "rare" ? { name } : {}),
    ...(implicits.length ? { implicits } : {}),
    ...(enchants.length ? { enchants } : {}),
    explicits: modLines(mods.explicit),
    ...(crafted.length ? { crafted } : {}),
    ...(fractured.length ? { fractured } : {}),
    ...(nice.length ? { nice } : {}),
    ...itemExtras(raw, base),
  };
}

/**
 * The planner from a planner page: its profiles (2026+: data.profiles, one per stage such as
 * Campaign, Mapping, Endgame; old layout: the one data.planner) and the active one's index.
 */
function plannerFrom(html: string): { name?: string; profiles: Obj[]; active: number; items: Obj } {
  const ctx = embeddedJson(html, "window.__remixContext");
  const loader = isObj(ctx) && isObj(ctx.state) && isObj((ctx.state as Obj).loaderData) ? ((ctx.state as Obj).loaderData as Obj) : undefined;
  const entry = loader?.["poe2-planner-by-id"];
  const profile = isObj(entry) && isObj(entry.profile) ? (entry.profile as Obj) : undefined;
  const raw = profile ? text(profile.data, 8 * 1024 * 1024) : undefined;
  if (!raw) throw new BuildImportError("NOT_A_BUILD", "That Maxroll page has no planner PoEssential can read (Maxroll may have changed its pages).");
  let outer: unknown;
  try {
    outer = JSON.parse(raw);
  } catch (cause) {
    throw new BuildImportError("NOT_A_BUILD", "Maxroll's planner data couldn't be read.", { cause });
  }
  if (!isObj(outer)) throw new BuildImportError("NOT_A_BUILD", "Maxroll's planner data couldn't be read.");
  const profiles = isObj(outer.planner) ? [outer.planner] : arr(outer.profiles).filter(isObj).slice(0, 20);
  if (!profiles.length) throw new BuildImportError("NOT_A_BUILD", "That Maxroll planner is empty.");
  const active = typeof outer.activeProfile === "number" && profiles[outer.activeProfile] ? outer.activeProfile : 0;
  return { ...(text(profile!.name, 200) ? { name: text(profile!.name, 200)! } : {}), profiles, active, items: isObj(outer.items) ? outer.items : {} };
}

/**
 * The planner's passive history, in order. Steps are an id or { id, set } (allocates), or
 * { remove: [ids], add: [ids or { id, set }] } (2026 planners; a respec takes passives off).
 * `set` is the weapon set (1, 2, or 3 since PoE2 1.0); without one the passive is in the main tree.
 * Returns each allocated passive with the sets it was taken in (0: the main tree), in order.
 */
export const nodeList = (history: unknown): Map<number, Set<number>> => {
  const modes = new Map<number, Set<number>>();
  const id = (v: unknown) => {
    const n = Number(isObj(v) ? v.id : v);
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };
  const add = (e: unknown) => {
    const n = id(e);
    if (n === undefined || (modes.size >= MAX_PASSIVES && !modes.has(n))) return;
    const set = isObj(e) && (WEAPON_SETS as readonly unknown[]).includes(e.set) ? (e.set as number) : 0;
    let s = modes.get(n);
    if (!s) modes.set(n, (s = new Set()));
    s.add(set);
  };
  for (const e of arr(history).slice(0, 1000)) {
    if (isObj(e) && (Array.isArray(e.add) || Array.isArray(e.remove))) {
      for (const r of arr(e.remove).slice(0, 1000)) {
        const n = id(r);
        if (n !== undefined) modes.delete(n);
      }
      for (const a of arr(e.add).slice(0, 1000)) add(a);
      continue;
    }
    add(e);
  }
  return modes;
};

/**
 * Maxroll's attribute picks: { passive id: option } with options in the tree's order (0 Str, 1 Dex,
 * 2 Int). Picks on passives that offer other options are in the same list (see optionPicks).
 */
const ATTRIBUTE_OPTIONS = ["str", "dex", "int"] as const;
export function attributePicks(raw: unknown, allocated: number[]): GuideVariant["attributes"] {
  if (!isObj(raw)) return undefined;
  const taken = new Set(allocated);
  const picks = { str: [] as number[], dex: [] as number[], int: [] as number[] };
  for (const [node, option] of Object.entries(raw).slice(0, 2000)) {
    const id = Number(node);
    const k = typeof option === "number" ? ATTRIBUTE_OPTIONS[option] : undefined;
    if (k && taken.has(id) && !optionsOf(id).length) picks[k].push(id);
  }
  return picks.str.length + picks.dex.length + picks.int.length ? picks : undefined;
}

/** The options picked on passives that offer several, from the same list: { passive id: position }. */
export function optionPicks(raw: unknown, allocated: number[]): GuideVariant["options"] {
  if (!isObj(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const id of allocated) {
    const at = Object.hasOwn(raw, String(id)) ? raw[String(id)] : undefined;
    const option = typeof at === "number" ? optionsOf(id)[at] : undefined;
    if (option !== undefined) out[String(id)] = option;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The game's class codes, which planners without an ascendancy give instead of a name. */
const CLASS_CODES: Record<string, string> = {
  StrFour: "Marauder", DexFour: "Ranger", IntFour: "Witch", StrDexFour: "Duelist", StrIntFour: "Templar", DexIntFour: "Shadow",
  StrFourb: "Warrior", DexFourb: "Huntress", IntFourb: "Sorceress", StrDexFourb: "Mercenary", StrIntFourb: "Druid", DexIntFourb: "Monk",
};

/** The levels a stage covers: from its own first level to just before the next stage's. */
export function stageLevels(stages: Obj[], i: number): GuideVariant["levelRange"] {
  const from = (s: Obj | undefined) => {
    const n = isObj(s?.buildMetadata) ? s.buildMetadata.minLevel : undefined;
    return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 100 ? n : undefined;
  };
  const min = from(stages[i]);
  if (min === undefined) return undefined;
  const next = stages.slice(i + 1).map(from).find((n) => n !== undefined && n > min);
  return { min, ...(next ? { max: next - 1 } : {}) };
}

/** What the author wrote next to the planner: on its skills, gear, passives and ascendancy, and on single slots. */
function stageNotes(planner: Obj, equipment: Obj): NoteSection[] {
  const said = isObj(planner.widgetNotes) ? planner.widgetNotes : {};
  const slots = isObj(equipment.slotMetadata) ? equipment.slotMetadata : {};
  const onSlots = Object.entries(SLOTS).flatMap(([key, slot]): NoteBlock[] => {
    const blocks = isObj(slots[key]) ? noteBlocks((slots[key] as Obj).notes) : [];
    return blocks.length ? [{ kind: "h", text: [slot] }, ...blocks] : [];
  });
  return [
    ...noteSection("skills", noteBlocks(said.skills)),
    ...noteSection("gear", [...noteBlocks(said.equipment), ...onSlots]),
    ...noteSection("passives", noteBlocks(said.passives)),
    ...noteSection("ascendancy", noteBlocks(said.ascendancy)),
  ];
}

/** One profile's variants: its passive trees, gear sets and skill steps, paired by position. */
function profileVariants(planner: Obj, items: Obj, label: string | undefined): GuideVariant[] {
  const pv = arr(isObj(planner.passives) ? planner.passives.variants : undefined).filter(isObj);
  const ev = arr(isObj(planner.equipment) ? planner.equipment.variants : undefined).filter(isObj);
  const sv = arr(isObj(planner.skills) ? planner.skills.steps : undefined).filter(isObj);
  const count = Math.min(Math.max(pv.length, ev.length, sv.length), 30);
  // Names come from the list that has the steps (a profile can hold one tree and nine skill steps).
  const named = [pv, ev, sv].reduce((a, b) => (b.length > a.length ? b : a));
  const variants: GuideVariant[] = [];
  // One tree often goes with many stages.
  const trees = new Map<Obj, ReturnType<typeof splitWeaponSets>>();
  const treeOf = (p: Obj) => {
    let tree = trees.get(p);
    if (!tree) trees.set(p, (tree = splitWeaponSets(nodeList(p.history))));
    return tree;
  };
  for (let i = 0; i < count; i++) {
    const p = pv[i] ?? pv.at(-1) ?? {};
    const e = ev[i] ?? ev.at(-1) ?? {};
    const s = sv[i] ?? sv.at(-1) ?? {};
    const tree = treeOf(p);
    const { passives } = tree;
    // The history is the order the author took the passives in: Maxroll's Leveling Path.
    const levelingOrder = passives.length > 1 ? [...passives] : undefined;
    const attributes = attributePicks(p.attributes, passives);
    const options = optionPicks(p.attributes, passives);

    const gear: GuideItem[] = [];
    const slots = isObj(e.items) ? e.items : {};
    const priority = isObj(e.priority) ? e.priority : {};
    for (const [key, slot] of Object.entries(SLOTS)) {
      const id = slots[key];
      const raw = id !== undefined ? items[String(id)] : undefined;
      if (!isObj(raw)) continue;
      const it = itemFrom(raw, slot, rankedStats(priority[key]));
      if (it) gear.push(it);
    }
    const jewels: GuideVariant["jewels"] = [];
    if (isObj(p.jewels)) {
      for (const [node, id] of entriesOf(p.jewels)) {
        const raw = items[String(id)];
        const it = isObj(raw) ? itemFrom(raw, "Jewel") : undefined;
        if (it && Number.isInteger(Number(node))) jewels.push({ node: Number(node), item: it });
      }
    }
    const skills: GuideSkill[] = arr(s.skills)
      .slice(0, MAX_SKILLS)
      .filter(isObj)
      .map((g) => ({
        gems: arr(g.gems)
          .slice(0, MAX_GEMS)
          .filter(isObj)
          .map((gem) => ({
            ref: text(gem.id, 200) ?? "",
            ...(typeof gem.level === "number" ? { level: gem.level } : {}),
            ...(typeof gem.quality === "number" ? { quality: gem.quality } : {}),
          }))
          .filter((gem) => gem.ref),
      }))
      .filter((g) => g.gems.length);
    const notes = stageNotes(planner, e);
    const levelRange = stageLevels(sv.length >= pv.length ? sv : pv, i);
    // "Campaign · Act 2"; a profile with one variant is named by the profile alone.
    const own = text(named[i]?.name, 80) ?? text(p.name, 80) ?? text(e.name, 80) ?? text(s.name, 80);
    const title = label && (count === 1 || !own || own === label) ? label : label && own ? `${label} · ${own}` : (own ?? `Variant ${i + 1}`);
    variants.push({
      title,
      ...tree,
      ...(levelingOrder ? { levelingOrder } : {}),
      ...(attributes ? { attributes } : {}),
      ...(options ? { options } : {}),
      ...(levelRange ? { levelRange } : {}),
      ...(notes.length ? { notes } : {}),
      items: gear,
      skills,
      ...(jewels.length ? { jewels } : {}),
    });
  }
  return variants;
}

/** Every profile of the planner (Campaign, Mapping, Endgame…), each as one or more loadouts, in the planner's order. */
export function maxrollFromPlannerHtml(html: string, url: string): GuideBuild {
  const { name, profiles, active, items } = plannerFrom(html);
  const variants: GuideVariant[] = [];
  for (const [i, p] of profiles.entries()) {
    if (variants.length < MAX_VARIANTS) variants.push(...profileVariants(p, items, profiles.length > 1 ? (text(p.name, 60) ?? `Profile ${i + 1}`) : undefined));
  }
  variants.splice(MAX_VARIANTS);
  const usable = variants.filter((v) => v.items.length || v.passives.length || v.skills.length);
  if (!usable.length) throw new BuildImportError("NOT_A_BUILD", "That Maxroll planner has no gear, skills or passives PoEssential can read.");
  // The class: the active profile's, else any profile's (they're one character).
  const pick = (k: string) => [profiles[active]!, ...profiles].map((p) => text(p[k], 60)).find(Boolean);
  const asc = pick("ascendancy");
  const code = pick("class");
  const cls = code ? (CLASS_CODES[code] ?? code) : undefined;
  return {
    name: name ?? "Maxroll build",
    link: url,
    source: "Maxroll",
    ...(asc && findClass(asc) ? { ascendancy: asc } : {}),
    ...(cls ? { className: cls } : {}),
    variants: usable,
  };
}
