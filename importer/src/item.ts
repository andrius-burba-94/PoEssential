import { LIMITS } from "./limits.js";
import type { DefenceKind, ModLine, ParsedItem } from "./model.js";

/**
 * Light item-text parser for both formats the tool sees:
 *  - PoB's internal format (stored in build XML): "Rarity:", name, base, spec lines,
 *    "Implicits: N", then mod lines with {brace} markers.
 *  - The in-game clipboard format (Ctrl+C / Ctrl+Alt+C): "--------" sections, "(implicit)"
 *    suffixes and, for advanced copy, "{ Prefix Modifier ... }" headers.
 * It extracts structure (rarity, names, sockets, requirements, mod lines). Mapping mod text
 * to stat ids is a later step (bundled RePoE data).
 * Behaviour follows PoB's ItemClass:ParseRaw where it matters (src/Classes/Item.lua).
 */

const INFLUENCES: Record<string, string> = {
  "Shaper Item": "shaper",
  "Elder Item": "elder",
  "Crusader Item": "crusader",
  "Redeemer Item": "redeemer",
  "Hunter Item": "hunter",
  "Warlord Item": "warlord",
  "Searing Exarch Item": "exarch",
  "Eater of Worlds Item": "eater",
};

/** Spec names PoB understands (anything else with a colon after the header is a mod). */
const KNOWN_SPECS = new Set([
  "Unique ID", "Item Level", "Memory Strands", "Requires Class", "Class:", "Quality", "Sockets", "Radius",
  "Limited to", "Version", "Variant", "Talisman Tier", "Armour", "Evasion Rating", "Evasion", "Energy Shield",
  "Ward", "Requires Level", "Level", "LevelReq", "Has Alt Variant", "Has Alt Variant Two", "Has Alt Variant Three",
  "Has Alt Variant Four", "Has Alt Variant Five", "Selected Version", "Selected Variant Group", "Selected Variant",
  "Selected Alt Variant", "Selected Alt Variant Two", "Selected Alt Variant Three", "Selected Alt Variant Four",
  "Selected Alt Variant Five", "Base Variant", "Selected Base Variant", "Base Type Id", "Allow Duplicate Variants", "Has Variants", "Selected Variants", "League", "Crafted",
  "Scourge", "Crucible", "Implicit", "Prefix", "Suffix", "Implicits", "Unreleased", "Upgrade", "Source",
  "Cluster Jewel Skill", "Cluster Jewel Node Count", "Catalyst", "CatalystQuality", "Intangibility", "Note",
  "Str", "Strength", "Dex", "Dexterity", "Int", "Intelligence", "Critical Strike Range", "Attacks per Second",
  "Weapon Range", "Critical Strike Chance", "Physical Damage", "Elemental Damage", "Chaos Damage",
  "Chance to Block", "Block chance", "Item Class", "Rarity", "Map Tier", "Stack Size",
  // PoE2
  "Rune", "Requires", "Grants Skill", "Spirit", "Critical Hit Chance", "Reload Time", "Reservation", "Waystone Tier",
]);

const FLAG_LINES: Record<string, keyof ParsedItem> = {
  Corrupted: "corrupted",
  Mirrored: "mirrored",
  "Fractured Item": "fractured",
  "Synthesised Item": "synthesised",
  Unidentified: "unidentified",
  // PoE2: a sanctified item can't be modified any more, like a corrupted one.
  Sanctified: "corrupted",
  // PoE2: some uniques can never be changed.
  Unmodifiable: "corrupted",
};

/** Real items are a few KB with lines under ~300 characters; anything far larger is not an item. */
export const MAX_ITEM_TEXT = 64 * 1024;
const MAX_LINE = 1000;
/** A PoB line that only some versions or variants of a unique have. */
const SELECTION_TAG = /\{(?:version|variant|group|base):/;

export function parseItemText(raw: string): ParsedItem {
  if (raw.length > MAX_ITEM_TEXT) throw new Error("The item text is too long to be an item.");
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.slice(0, MAX_LINE).trim())
    .filter((l) => l.length > 0);

  let i = 0;
  let itemClass: string | undefined;
  const classLine = lines[i];
  if (classLine?.startsWith("Item Class:")) {
    itemClass = classLine.slice("Item Class:".length).trim();
    i++;
  }
  // PoB treats items without a Rarity line as uniques (wiki format).
  let rarity = "UNIQUE";
  const rarityMatch = /^Rarity: (\w+)/.exec(lines[i] ?? "");
  if (rarityMatch?.[1]) {
    rarity = rarityMatch[1].toUpperCase();
    i++;
  }
  if (lines[i] === "--------") i++;
  const name = lines[i];
  if (!name) throw new Error("The item has no name line.");
  const unidentified = lines.some((l) => /^Unidentified( \(Tier \d+\))?$/.test(l));

  let baseType: string | undefined;
  if (rarity === "NORMAL" || rarity === "MAGIC" || unidentified) {
    baseType = rarity === "NORMAL" || unidentified ? name : undefined;
    i++;
  } else {
    const next = lines[i + 1];
    baseType = next && next !== "--------" ? next : undefined;
    i += baseType ? 2 : 1;
  }

  const item: ParsedItem = {
    rarity,
    name,
    baseType,
    itemClass,
    requirements: {},
    mods: [],
    corrupted: false,
    mirrored: false,
    fractured: false,
    synthesised: false,
    unidentified,
    influences: [],
    format: lines.some((l) => /^Implicits: \d+$/.test(l)) ? "pob" : "game",
  };

  const pob = item.format === "pob";
  let implicitsLeft = 0;
  let sawImplicits = false;
  // PoB: a unique whose base changed lists each one ("{version:1}Rawhide Belt"), before "Implicits:".
  const bases: ModLine[] = pob && baseType && SELECTION_TAG.test(baseType) ? [parseModLine(baseType, "explicit", null)] : [];
  let sawItemLevel = false;
  let inModSections = false;
  // In-game copies: once a section with explicit mods ends, what follows is flavour text,
  // notes or status lines, never mods.
  let explicitSectionDone = false;
  let sectionHasExplicit = false;
  // Advanced-copy header state for the following mod line(s).
  let header: Partial<ModLine> | null = null;
  let headers = 0;

  for (; i < lines.length; i++) {
    const line = lines[i]!;

    if (line === "--------") {
      if (!pob && sawItemLevel) inModSections = true;
      if (!pob && sectionHasExplicit) explicitSectionDone = true;
      sectionHasExplicit = false;
      header = null;
      continue;
    }
    const flag = FLAG_LINES[line] ?? (/^Unidentified \(Tier \d+\)$/.test(line) ? "unidentified" : undefined);
    if (flag) {
      (item as unknown as Record<string, unknown>)[flag] = true;
      continue;
    }
    const influence = INFLUENCES[line];
    if (influence) {
      if (!item.influences.includes(influence)) item.influences.push(influence);
      continue;
    }
    if (line === "Requirements:" || line === "Split") continue;
    // Reminder text, as PoB detects it: "(Word..." or "(25% of ...".
    if (/^\(\p{L}/u.test(line) || /^\(\d+%? of /.test(line)) {
      while (i < lines.length && !lines[i]!.endsWith(")")) i++;
      continue;
    }
    if (line.startsWith("{ ")) {
      header = { ...parseAdvancedHeader(line), affixGroup: ++headers };
      inModSections = true;
      continue;
    }

    const spec = /^([A-Za-z ()]+:?): (.+)$/.exec(line) ?? /^(Requires \w+) (.+)$/.exec(line);
    const specName = spec?.[1];
    const specVal = spec?.[2] ?? "";
    const isSpec =
      specName !== undefined &&
      (KNOWN_SPECS.has(specName) || /^Quality \(/.test(specName) || /BasePercentile$/.test(specName) || (!pob && !inModSections));
    if (isSpec && specName) {
      applySpec(item, specName, specVal, (n) => {
        implicitsLeft = n;
        sawImplicits = true;
      });
      // PoB counts the skill an item grants as one of its implicits.
      if (specName === "Grants Skill" && implicitsLeft > 0) implicitsLeft--;
      if (specName === "Item Level") sawItemLevel = true;
      continue;
    }
    // In-game copies list properties (e.g. "One Handed Sword") before the mod sections.
    if (!pob && (!inModSections || explicitSectionDone)) continue;

    if (pob && !sawImplicits && SELECTION_TAG.test(line)) {
      bases.push(parseModLine(line, "explicit", null));
      continue;
    }

    const mod = parseModLine(line, pob && implicitsLeft > 0 ? "implicit" : "explicit", header);
    item.mods.push(mod);
    if (item.mods.length >= LIMITS.itemLines) break;
    if (mod.section === "explicit") sectionHasExplicit = true;
    if (pob && implicitsLeft > 0) implicitsLeft--;
  }
  // PoB writes a build's items with the chosen base on its own line; its unique list only has the tagged ones.
  if (bases.length && baseType && SELECTION_TAG.test(baseType)) {
    const applies = modFilter(item, item.selectedVariant ?? item.variantNames?.length);
    item.baseType = (bases.find(applies) ?? bases.at(-1)!).text;
  }
  return item;
}

function applySpec(item: ParsedItem, name: string, val: string, setImplicits: (n: number) => void): void {
  const num = (s: string) => {
    const m = /-?\d+(\.\d+)?/.exec(s);
    return m ? Number(m[0]) : undefined;
  };
  switch (name) {
    case "Unique ID":
      item.uniqueId = val;
      break;
    case "Item Level":
      item.itemLevel = num(val);
      break;
    case "Quality":
      item.quality = num(val);
      break;
    case "Sockets":
      item.sockets = val.trim();
      break;
    case "Rune":
      if (val !== "None" && (item.runes?.length ?? 0) < 10) (item.runes ??= []).push(val.trim());
      break;
    case "LevelReq":
    case "Level":
      item.requirements.level = num(val);
      break;
    case "Requires": {
      // PoE2: "Requires: Level 65, 121 (unmet) Str" or "Requires: 78 (unmet) Intelligence".
      const v = val.replace(/ \(unmet\)/g, "");
      const level = /Level (\d+)/.exec(v)?.[1];
      if (level) item.requirements.level = Number(level);
      for (const m of v.matchAll(/(\d+) (Str|Dex|Int)\w*/g)) {
        const key = m[2]!.toLowerCase() as "str" | "dex" | "int";
        item.requirements[key] = Number(m[1]);
      }
      break;
    }
    case "Requires Level": {
      item.requirements.level = num(val);
      for (const m of val.matchAll(/(\d+) (Str|Dex|Int)/g)) {
        const key = m[2]!.toLowerCase() as "str" | "dex" | "int";
        item.requirements[key] = Number(m[1]);
      }
      break;
    }
    case "Str":
    case "Strength":
      item.requirements.str = num(val);
      break;
    case "Dex":
    case "Dexterity":
      item.requirements.dex = num(val);
      break;
    case "Int":
    case "Intelligence":
      item.requirements.int = num(val);
      break;
    case "Implicits":
      setImplicits(num(val) ?? 0);
      break;
    case "Variant": {
      // "{ver}Name" is kept for backwards compatibility in PoB.
      const m = /^\{[\w]+\}(.+)$/.exec(val);
      (item.variantNames ??= []).push(m?.[1] ?? val);
      break;
    }
    case "Selected Variant":
      item.selectedVariant = num(val);
      break;
    case "Version":
      (item.versionNames ??= []).push(val);
      break;
    case "Selected Version":
      item.selectedVersion = num(val);
      break;
    case "Selected Variant Group": {
      const m = /^(\d+)\s*=\s*(\d+)$/.exec(val);
      if (m) (item.selectedVariantGroups ??= {})[Number(m[1])] = Number(m[2]);
      break;
    }
    case "Item Class":
      item.itemClass = val;
      break;
    case "Armour":
    case "Evasion Rating":
    case "Evasion":
    case "Energy Shield":
    case "Ward": {
      const v = num(val);
      if (v !== undefined) (item.defences ??= {})[DEFENCE_SPEC[name]!] = v;
      break;
    }
    default: {
      // PoB: "ArmourBasePercentile: 0.79" (how high the base defence rolled, 0..1).
      const kind = /^(Armour|Evasion|EnergyShield|Ward)BasePercentile$/.exec(name)?.[1];
      const v = num(val);
      if (kind && v !== undefined) (item.basePercentile ??= {})[DEFENCE_SPEC[kind]!] = Math.min(1, Math.max(0, v));
      break;
    }
  }
}

const DEFENCE_SPEC: Record<string, DefenceKind> = {
  Armour: "armour",
  "Evasion Rating": "evasion",
  Evasion: "evasion",
  "Energy Shield": "energyShield",
  EnergyShield: "energyShield",
  Ward: "ward",
};

/** Parses "{ Prefix Modifier "Hale" (Tier: 2) — Life }" style headers from Ctrl+Alt+C. */
function parseAdvancedHeader(line: string): Partial<ModLine> {
  const h: Partial<ModLine> = {};
  // Plain string work, not regexes: the line comes from shared builds (no backtracking).
  let body = line.startsWith("{") ? line.slice(1) : line;
  body = body.trim();
  if (body.endsWith("}")) body = body.slice(0, -1).trimEnd();
  if (/Implicit Modifier/i.test(body)) h.section = "implicit";
  if (/Enchant|Enhancement/i.test(body)) h.section = "enchant";
  if (/Prefix Modifier/i.test(body)) h.affix = "prefix";
  if (/Suffix Modifier/i.test(body)) h.affix = "suffix";
  if (/Master Crafted/i.test(body)) h.crafted = true;
  if (/Fractured/i.test(body)) h.fractured = true;
  if (/Desecrated/i.test(body)) h.desecrated = true;
  const name = /Modifier "([^"]*)"/.exec(body)?.[1];
  if (name) h.affixName = name;
  const tier = /\((?:Tier|Rank): (\d+)\)/.exec(body)?.[1];
  if (tier) h.tier = Number(tier);
  // Tags follow the last dash: "… — Life, Defences".
  const dash = Math.max(body.lastIndexOf("—"), body.lastIndexOf("–"), body.lastIndexOf("-"));
  const tags = dash >= 0 ? body.slice(dash + 1).trim() : "";
  if (tags && /^[A-Za-z, ]+$/.test(tags) && !/Modifier/.test(tags)) h.tags = tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
  return h;
}

const ids = (s: string) => (s.match(/\d+/g) ?? []).map(Number);

function parseModLine(rawLine: string, section: ModLine["section"], header: Partial<ModLine> | null): ModLine {
  const mod: ModLine = { text: "", section, ...(header ?? {}) };
  if (header?.section) mod.section = header.section;
  const flags: string[] = [];
  // "{key:value}" markers. The body can't contain braces, so each scan stops at the next one
  // (linear time); the key/value split runs on that short body.
  let text = rawLine.replace(/\{([^{}]*)\}/g, (_m, inner: string) => {
    const colon = inner.indexOf(":");
    const head = colon >= 0 ? inner.slice(0, colon) : inner;
    const isKey = /^\w*$/.test(head);
    const key = isKey ? head : "";
    const val = isKey ? (colon >= 0 ? inner.slice(colon + 1) : "") : inner;
    switch (key) {
      case "variant":
        mod.variants = ids(val);
        break;
      case "version":
        mod.versions = ids(val);
        break;
      case "group":
        mod.groups = ids(val).slice(0, 20); // a line is in a handful at most
        break;
      case "tags":
        mod.tags = (val.match(/[A-Za-z_]+/g) ?? []).map((t) => t.toLowerCase());
        break;
      case "range":
        mod.range = Number(val);
        break;
      case "crafted":
        mod.crafted = true;
        break;
      case "desecrated":
        mod.desecrated = true;
        break;
      case "fractured":
        mod.fractured = true;
        break;
      case "implicit":
        mod.section = "implicit";
        break;
      case "enchant":
        mod.section = "enchant";
        break;
      // PoB-PoE2 writes what the socketed runes give as "{enchant}{rune}…".
      case "rune":
        mod.section = "rune";
        break;
      case "":
        break;
      default:
        if (val === "") flags.push(key);
        break;
    }
    return "";
  });
  // In-game suffix markers.
  const suffixes: [RegExp, (m: ModLine) => void][] = [
    [/ \(implicit\)$/, (m) => (m.section = "implicit")],
    [/ \(enchant\)$/, (m) => (m.section = "enchant")],
    [/ \(crafted\)$/, (m) => (m.crafted = true)],
    [/ \(fractured\)$/, (m) => (m.fractured = true)],
    // PoE2: augments in the item's sockets, and desecrated affixes.
    [/ \((added )?rune\)$/, (m) => (m.section = "rune")],
    [/ \(desecrated\)$/, (m) => (m.desecrated = true)],
    // PoE2 advanced copy: "Cannot Leech Mana — Unscalable Value" (the value can't be scaled).
    [/ [—–-] Unscalable Value$/, () => undefined],
    [/ \((scourge|crucible)\)$/, () => flags.push("scourge-or-crucible")],
  ];
  for (const [re, apply] of suffixes) {
    if (re.test(text)) {
      apply(mod);
      text = text.replace(re, "");
    }
  }
  mod.text = text.trim();
  if (flags.length) mod.flags = flags;
  return mod;
}

/**
 * The mods that apply for the item's selected version and variant (all mods for items without
 * either). As in PoB, a unique with versions is its selected one, else the last. No item has more
 * than a few dozen: the work on them (and per slot that holds the item) can grow with their square.
 */
export function activeMods(item: ParsedItem, variant = item.selectedVariant): ModLine[] {
  return item.mods.filter(modFilter(item, variant)).slice(0, LIMITS.activeLines);
}

/** Which lines apply: PoB's ItemClass:CheckModLineVariant and NormaliseVariantSelections. */
function modFilter(item: ParsedItem, variant: number | undefined): (m: ModLine) => boolean {
  const versions = item.versionNames?.length ?? 0;
  const variants = item.variantNames?.length ?? 0;
  const version = versions ? Math.min(versions, Math.max(1, item.selectedVersion ?? versions)) : undefined;
  const inVersion = (m: ModLine) => version === undefined || !m.versions || m.versions.includes(version);

  // Each group's options in this version.
  const options = new Map<number, Set<number>>();
  for (const m of item.mods) {
    if (!m.groups || !m.variants) continue;
    for (const g of m.groups) {
      const of = options.get(g) ?? options.set(g, new Set()).get(g)!;
      if (inVersion(m)) for (const v of m.variants) if (v >= 1 && v <= variants) of.add(v);
    }
  }
  if (options.size) {
    // The item's own choices first, then the first free option: no two groups share one.
    const chosen = new Map<number, number>();
    const used = new Set<number>();
    const order = [...options.keys()].sort((a, b) => a - b);
    const choose = (g: number, v: number | undefined) => {
      if (v === undefined || used.has(v) || !options.get(g)!.has(v)) return;
      chosen.set(g, v);
      used.add(v);
    };
    for (const g of order) choose(g, item.selectedVariantGroups?.[g]);
    for (const g of order) if (!chosen.has(g)) choose(g, [...options.get(g)!].sort((a, b) => a - b).find((v) => !used.has(v)));
    return (m) =>
      inVersion(m) && (m.groups ? m.groups.some((g) => chosen.has(g) && !!m.variants?.includes(chosen.get(g)!)) : !m.variants);
  }

  const option = versions && variants ? Math.min(variants, Math.max(1, variant ?? variants)) : variant;
  return (m) => inVersion(m) && (!variants || option === undefined || !m.variants || m.variants.includes(option));
}

export function displayName(item: ParsedItem): string {
  if (item.baseType && item.baseType !== item.name) return `${item.name}, ${item.baseType}`;
  return item.name;
}
