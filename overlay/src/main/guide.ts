import {
  activeMods,
  editorSlots as gameEditorSlots,
  checkAgainstTargets,
  detectInputKind,
  effectiveTargets,
  equippedItems,
  gemArtPath,
  itemArtPath,
  getLoadout,
  identifyAffix,
  importBuild,
  importBuildFiles,
  isAnyRoll,
  itemContext,
  itemFacts,
  lowestRoll,
  mainWeaponSlot,
  makeLoadout,
  normalizeMod,
  noteLength,
  parseBuildXml,
  repairGuideXml,
  resolveRanges,
  setsForLevel,
  statAffix,
  targetSetFromLoadout,
  textAffix,
  uniqueStatLines,
  weaponSetOf,
  type CheckResult,
  type ImportOptions,
  type ItemFacts,
  type Loadout,
  type ModLine,
  type NoteSection,
  type ParsedItem,
  type PobBuild,
  type PobGem,
  type SlotTarget,
} from "@poe-build-checker/importer";
import type { GuidePobTarget, PobSection } from "./character.js";
import { gemKey, type GemView } from "./gemCards.js";
import type { GemAsk } from "./pob/engine.js";
import type { GuideHands } from "./pob/impact.js";
import type { FilterSources } from "./lootFilter.js";
import type { PriceView } from "./price/service.js";
import type { GuideFacts, Verdict } from "./verdict.js";
import { DEFAULT_TIER_SLACK, type Selection, type SettingsStore, type StoredGuide } from "./store.js";
import { applyEdits, editorSlots, sanitizeTarget } from "./targets.js";

/** What the overlay window draws. `pob` is filled in later, when Path of Building answers. */
export type OverlayPayload = (
  | { kind: "result"; loadout: string; guide: string; results: CheckResult[]; hotkey: string; noGuide?: boolean; guideNote?: string }
  | { kind: "message"; title: string; message: string; hotkey: string; /** The price check's key was pressed. */ which?: "price" }
  | { kind: "price"; price: PriceView; hotkey: string }
) & {
  requestId?: number;
  pob?: PobSection;
  verdict?: Verdict;
  item?: { name: string; baseType?: string; rarity: string; itemLevel?: number; quality?: number; sockets?: string; flags?: string[]; facts?: ItemFacts };
  /** Show the key hints (only for the first few uses). */
  showHint?: boolean;
  /** The price check's key, for that line; "" when the player removed it. */
  priceHotkey?: string;
  /** The item is for a slot the player is hunting (Guide gap): how many of the hunted stats it has. */
  hunt?: { title: string; worth: string; matched: number; total: number };
};

/** The hands a weapon was checked for, in the weapon set it fits best; undefined when it's no weapon slot. */
export function checkedHands(results: Pick<CheckResult, "slot">[]): GuideHands | undefined {
  const set = results[0] && weaponSetOf(results[0].slot);
  if (!set) return undefined;
  const has = (hand: string) => results.some((r) => weaponSetOf(r.slot) === set && mainWeaponSlot(r.slot) === hand);
  return { main: has("Weapon 1"), off: has("Weapon 2") };
}

/** The guide facts the combined verdict needs, from the best slot result. */
export function guideFacts(r: CheckResult | undefined): GuideFacts | undefined {
  if (!r) return undefined;
  const rolls = r.rows.map((x) => x.rollQuality).filter((q): q is number => q !== undefined);
  return {
    level: r.verdict.level,
    matched: r.matched,
    total: r.total,
    uniqueMatch: r.uniqueMatch,
    craftable: r.rows.filter((x) => x.status === "missing" && x.craftable && x.requirement.priority === "must").map((x) => x.requirement.label),
    ...(r.target.source === "custom" ? { custom: true } : {}),
    ...(rolls.length ? { rollQuality: rolls.reduce((a, b) => a + b, 0) / rolls.length } : {}),
  };
}

/**
 * Loadout labels without PoB's {id} link tags. Titles come from shared builds, so they're cut
 * to a sane length first and only linear-time patterns run on them.
 */
export const cleanLabel = (s: string) => s.slice(0, 300).replace(/\{[\w,]+\}/g, " ").replace(/\s+/g, " ").trim();

/** One gem group of the guide's skill set, as the settings window draws it. */
export interface SkillGroupView {
  label: string;
  slot?: string;
  /** The one weapon set it's used with. */
  weaponSet?: 1 | 2 | 3;
  /** skillId, gemId and key: which gem it is, for its hover card (gemCards.ts). */
  gems: GemView[];
}

const isSupportGem = (g: { skillId?: string; gemId?: string }) => /^Support/i.test(g.skillId ?? "") || /SupportGem|\/Support/i.test(g.gemId ?? "");

const gemAsk = (g: PobGem): GemAsk => ({
  name: cleanLabel(g.nameSpec).slice(0, 80),
  ...(g.skillId ? { skillId: g.skillId.slice(0, 200) } : {}),
  ...(g.gemId ? { gemId: g.gemId.slice(0, 200) } : {}),
  ...(g.level ? { level: g.level } : {}),
  ...(g.quality ? { quality: g.quality } : {}),
});

/** Gem groups of the loadout's skill set (enabled, not granted by items; at most 12, in PoB's order). */
export function skillGroups(b: PobBuild, l: Loadout): SkillGroupView[] {
  const set = b.skillSets.find((s) => s.id === l.skillSetId) ?? b.skillSets[0];
  return (set?.skills ?? [])
    .filter((s) => s.enabled && !s.source && s.gems.some((g) => g.nameSpec))
    .slice(0, 12)
    .map((s) => {
      const gems = s.gems
        .filter((g) => g.nameSpec)
        .map((g) => ({ g, gem: gemAsk(g) }))
        .map(({ g, gem }) => ({
          ...gem,
          key: gemKey(gem),
          support: isSupportGem(g),
          enabled: g.enabled,
          ...(gemArtPath(cleanLabel(g.nameSpec), g.skillId) ? { art: gemArtPath(cleanLabel(g.nameSpec), g.skillId) } : {}),
        }));
      const main = gems.find((g) => !g.support) ?? gems[0]!;
      return { label: cleanLabel(s.label ?? "").slice(0, 80) || main.name, ...(s.slot ? { slot: s.slot } : {}), ...(s.weaponSet ? { weaponSet: s.weaponSet } : {}), gems };
    });
}

/** A name the author links in a note, matched with the loadout: the slots that hold it, or its gem. */
export interface NoteName {
  name: string;
  art?: string;
  /** Slots of the guide's gear with this item. */
  slots?: string[];
  rarity?: string;
  gem?: GemView;
}

/** The author's notes on the chosen stage, for Home. */
export interface GuideNotesView {
  author?: string;
  stage: string;
  /** Few enough words to show in the strip over the gear, with no panel to open. */
  short: boolean;
  sections: { id: NoteSection["id"]; title: string; blocks: { kind: NoteSection["blocks"][number]["kind"]; sub?: true; text: (string | NoteName)[] }[] }[];
}

/** A note this long still fits the strip (three lines at the usual window size). */
const SHORT_NOTE = 320;

export function guideNotes(b: PobBuild, l: Loadout, slots: { slot: string; item: string; rarity: string; art?: string }[], skills: SkillGroupView[]): GuideNotesView | undefined {
  const notes = b.treeSpecs.find((t) => t.index === l.treeSpecIndex)?.guideNotes;
  if (!notes?.length) return undefined;
  const gems = new Map(skills.flatMap((s) => s.gems).map((g) => [g.name.toLowerCase(), g]));
  // "Goldrim, Leather Cap": a unique by its name, a rare by its base.
  const worn = new Map<string, typeof slots>();
  for (const s of slots) {
    const name = s.item.split(", ")[0]!.toLowerCase();
    worn.set(name, [...(worn.get(name) ?? []), s]);
  }
  const seen = new Map<string, NoteName>();
  const known = (name: string): NoteName => {
    const key = name.toLowerCase();
    let hit = seen.get(key);
    if (hit) return hit;
    const held = worn.get(key) ?? [];
    const gem = gems.get(key) ?? gems.get(`${key} i`);
    const art = held.find((s) => s.art)?.art ?? gem?.art ?? gemArtPath(name) ?? itemArtPath({ name, rarity: "UNIQUE" });
    hit = { name, ...(art ? { art } : {}), ...(held.length ? { slots: held.map((s) => s.slot), rarity: held[0]!.rarity } : gem ? { gem } : {}) };
    seen.set(key, hit);
    return hit;
  };
  const blocks = notes.flatMap((s) => s.blocks);
  return {
    ...(b.guideAuthor ? { author: b.guideAuthor } : {}),
    stage: cleanLabel(l.label),
    short: notes.length === 1 && blocks.every((x) => x.kind === "p") && blocks.length <= 3 && blocks.reduce((n, x) => n + noteLength(x), 0) <= SHORT_NOTE,
    sections: notes.map((s) => ({ id: s.id, title: s.title, blocks: s.blocks.map((x) => ({ ...x, text: x.text.map((r) => (typeof r === "string" ? r : known(r.name))) })) })),
  };
}

/**
 * How a guide item is listed in Settings. Uniques by name ("Goldrim, Leather Cap"); rares and
 * magic items by base, since their names are random or PoB's placeholder "New Item".
 */
export function gearName(p: { name: string; baseType?: string; rarity: string }): string {
  const placeholder = /^New Item\b/i.test(p.name);
  if (p.rarity === "UNIQUE" || p.rarity === "RELIC") return p.baseType && p.baseType !== p.name && !placeholder ? `${p.name}, ${p.baseType}` : p.baseType ?? p.name;
  return p.baseType ?? (placeholder ? "Item" : p.name);
}

const withRanges = (s: string) => s.replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, "($1–$2)").slice(0, 200);
/** A rare or magic item's mod as the card shows it: its roll, or the range when the guide gives none. */
const rolled = (m: ModLine) => (isAnyRoll(m) ? withRanges(m.text) : resolveRanges(m.text, m.range ?? 0.5).text.slice(0, 200));

/**
 * The guide item's own stats for the hover card, as the game's tooltip lists them: implicits,
 * then explicits.
 *  - Uniques: with their roll ranges ("+(60–80) to maximum Life"), for the guide's variant.
 *    Lines the guide's owner added (crafted mods) aren't part of the unique.
 *    Guides from Mobalytics and Maxroll name a unique without its mods: PoE2 uniques then take
 *    them from Path of Building's unique list.
 *  - Rare and magic items: the guide's own rolls ("+72 to maximum Life"), crafted mods included.
 *    A mod the guide gives no roll for shows its range ("(8–12)% increased Ignite Magnitude").
 * Enchants (an anoint, a corruption) and what socketed runes give come separately, when there are any.
 */
export function itemStats(p: ParsedItem): { implicit: string[]; explicit: string[]; enchant?: string[]; rune?: string[] } | undefined {
  const unique = p.rarity === "UNIQUE" || p.rarity === "RELIC";
  const text = (m: ModLine) => (unique ? withRanges(m.text) : rolled(m));
  const mods = activeMods(p).filter((m) => m.text && !(unique && m.crafted));
  let implicit = mods.filter((m) => m.section === "implicit").map(text);
  let explicit = mods.filter((m) => m.section === "explicit").map(text);
  const enchant = mods.filter((m) => m.section === "enchant").map(text).slice(0, 6);
  const rune = mods.filter((m) => m.section === "rune").map(text).slice(0, 12);
  if (unique && !implicit.length && !explicit.length) {
    const known = uniqueStatLines(p.name);
    if (known) {
      implicit = known.implicit.map(withRanges);
      explicit = known.explicit.map(withRanges);
    }
  }
  return implicit.length || explicit.length || enchant.length || rune.length
    ? { implicit: implicit.slice(0, 12), explicit: explicit.slice(0, 20), ...(enchant.length ? { enchant } : {}), ...(rune.length ? { rune } : {}) }
    : undefined;
}

/** One line of the hover card's mod list, and whether items in this slot are checked for it. */
export interface CardLine {
  text: string;
  mark?: "crafted" | "fractured" | "desecrated";
  /** Not on uniques, and not on a mod the data doesn't know. */
  affix?: "prefix" | "suffix";
  want?: "must" | "nice";
  /** The amount asked for, when it isn't the roll shown ("40%+"). */
  need?: string;
}

/** The guide's item in a slot, for the hover card: what it is, its mods, and which of them are checked. */
export interface ItemCard {
  facts: ItemFacts;
  implicit: CardLine[];
  enchant: CardLine[];
  /** Prefixes first, then suffixes, as players read an item. */
  mods: CardLine[];
  rune: CardLine[];
  /** Wanted stats that aren't one line of the item: a resistance total, or what the player added. */
  rest: { text: string; need?: string; want: "must" | "nice" }[];
}

/** What a stat has to be, in a few characters ("40%+", "20–40", "up to 5%"); undefined for "any amount". */
function amount(r: SlotTarget["stats"][number]): string | undefined {
  const unit = r.unit ?? "";
  if (r.min !== undefined && r.max !== undefined) return `${r.min}–${r.max}${unit}`;
  if (r.min !== undefined) return `${r.min}${unit}+`;
  return r.max !== undefined ? `up to ${r.max}${unit}` : undefined;
}

export function itemCard(p: ParsedItem, target?: SlotTarget): ItemCard {
  const stats = itemStats(p) ?? { implicit: [], explicit: [] };
  const listed = p.mods.some((m) => m.section === "explicit");
  const facts = itemFacts(p, listed ? [] : stats.explicit.map((x) => x.replace(/–/g, "-")));
  const ctx = itemContext(p);
  const plain = (list?: string[]): CardLine[] => (list ?? []).map((text) => ({ text }));

  // The same stat from two affixes is one line, as the game shows it: 73% + 22% = "95% increased…".
  const marks = new Map<string, CardLine["mark"]>();
  for (const m of p.mods) {
    const mark = m.crafted ? "crafted" : m.fractured ? "fractured" : m.desecrated ? "desecrated" : undefined;
    if (mark && m.section === "explicit") marks.set(rolled(m), mark);
  }
  const mods: (CardLine & { key: string; value: number })[] = [];
  const one = /^([+-]?)(\d+(?:\.\d+)?)(\D+)$/;
  const unique = p.rarity === "UNIQUE" || p.rarity === "RELIC";
  // A range on a rare item means any roll of the mod: checked from its lowest, as the target is.
  const lines = stats.explicit.map((text) => (unique ? normalizeMod({ text, section: "explicit" }, ctx) : lowestRoll({ text: text.replace(/(\d)–(-?\d)/g, "$1-$2"), section: "explicit" }, ctx)));
  for (const [i, text] of stats.explicit.entries()) {
    const n = lines[i]!;
    const mark = marks.get(text);
    const same = mods.find((x) => x.key === n.key && !x.mark && !mark);
    const [a, b] = [same && one.exec(same.text), one.exec(text)];
    if (same && a && b && a[1] === b[1] && a[3] === b[3]) {
      const sum = Math.round((Number(a[2]) + Number(b[2])) * 100) / 100;
      same.text = `${a[1]}${sum}${a[3]}`;
      same.value += n.value;
    } else {
      const affix = unique ? undefined : (identifyAffix(n, lines, ctx).affix ?? statAffix(n.statIds, ctx) ?? textAffix(text, ctx));
      mods.push({ text, key: n.key, value: n.value, ...(mark ? { mark } : {}), ...(affix ? { affix } : {}) });
    }
  }
  // Mostly unknown (jewels, flasks): plain "Mods" says more than one sorted line and four others.
  if (mods.filter((l) => !l.affix).length * 2 > mods.length) for (const l of mods) delete l.affix;
  const rank = (l: CardLine) => (l.affix === "prefix" ? 0 : l.affix === "suffix" ? 1 : 2);
  mods.sort((a, b) => rank(a) - rank(b));

  const rest: ItemCard["rest"] = [];
  for (const r of target?.unique ? [] : (target?.stats ?? [])) {
    const line = mods.find((x) => x.key === r.key && !x.want);
    const need = amount(r);
    if (!line) {
      rest.push({ text: r.name ?? r.label, want: r.priority, ...(need ? { need } : {}) });
      continue;
    }
    line.want = r.priority;
    // The guide's own targets are its rolls, rounded down: nothing to add to the line.
    const asRolled = r.max === undefined && r.min !== undefined && r.min <= line.value && line.value - r.min < 1;
    if (need && !asRolled) line.need = need;
  }
  return { facts, implicit: plain(stats.implicit), enchant: plain(stats.enchant), mods: mods.map(({ key: _k, value: _v, ...l }) => l), rune: plain(stats.rune), rest };
}

/** What items in a slot are checked against, for the hover card in Settings. */
export interface TargetSummary {
  bases?: string[];
  unique?: string;
  minItemLevel?: number;
  must: string[];
  nice: string[];
  niceAtLeast: number;
  edited: boolean;
  /** Shown for reference only: the player checks items against their own list. */
  reference?: boolean;
}

export function targetSummary(t: SlotTarget, edited: boolean): TargetSummary {
  const line = (r: SlotTarget["stats"][number]) => {
    const name = r.name ?? r.label;
    const need = amount(r);
    if (!need) return name;
    // "Gain # Life per enemy killed": the amount goes where the sentence has it.
    return /#%?/.test(name) ? name.replace(/#%?/, need) : `${name} ${need}`;
  };
  return {
    ...(t.baseTypes?.length ? { bases: t.baseTypes } : {}),
    ...(t.unique ? { unique: t.unique } : {}),
    ...(t.minItemLevel ? { minItemLevel: t.minItemLevel } : {}),
    must: t.stats.filter((s) => s.priority === "must").map(line),
    nice: t.stats.filter((s) => s.priority === "nice").map(line),
    niceAtLeast: t.niceAtLeast,
    edited,
  };
}

/** What Home draws of a loadout: its gear with what's checked, its gems and its author's notes. */
function gearView(b: PobBuild, l: Loadout, guideTargets: Record<string, SlotTarget>, edits: Record<string, SlotTarget | null>, custom: boolean): Pick<NonNullable<SettingsState["guide"]>, "slots" | "skills" | "notes"> {
  // The gear view always shows the guide's items, so its hover cards show the guide's targets
  // (with the player's edits). In "my own list" mode they're marked as reference only.
  const guideSet = applyEdits(guideTargets, edits);
  const slots = equippedItems(b, l, { includeSwap: true }).map(({ slot, item }) => ({
    slot,
    item: item.parsed ? gearName(item.parsed) : "(unreadable)",
    rarity: item.parsed?.rarity ?? "?",
    ...(item.parsed && itemArtPath(item.parsed) ? { art: itemArtPath(item.parsed) } : {}),
    ...(item.parsed ? { card: itemCard(item.parsed, guideSet[slot]) } : {}),
    ...(guideSet[slot] ? { target: { ...targetSummary(guideSet[slot]!, slot in edits), ...(custom ? { reference: true } : {}) } } : {}),
  }));
  const skills = skillGroups(b, l);
  const notes = guideNotes(b, l, slots, skills);
  return { slots, skills, ...(notes ? { notes } : {}) };
}

/** The loadout a choice means, and what its items are checked against. */
function workOut(b: PobBuild, sel: Selection | undefined): { loadout?: Loadout; targets: Record<string, SlotTarget> } {
  const loadout = sel?.kind === "sets" ? makeLoadout(b, sel.choice) : getLoadout(b, sel?.key) ?? getLoadout(b);
  return { ...(loadout ? { loadout } : {}), targets: loadout ? effectiveTargets(targetSetFromLoadout(b, loadout)) : {} };
}

/**
 * Does everything the app does with a guide, before it's saved: one that fails here would fail
 * again at every start, with no window to replace it from.
 */
function tryOut(b: PobBuild, sel: Selection | undefined): void {
  try {
    const { loadout, targets } = workOut(b, sel);
    if (loadout) gearView(b, loadout, targets, {}, false);
  } catch (err) {
    console.error("[guide] this build can't be used:", err);
    throw new Error("PoEssential can't read this build's gear, so your guide wasn't changed.", { cause: err });
  }
}

/**
 * Guide updates. A guide imported from a link (pobb.in, poe.ninja, Maxroll, Mobalytics…) can be
 * downloaded again to pick up the author's changes. The sites aren't ours, so this stays rare:
 * on its own at most every few hours, and by hand at most every few minutes (any download,
 * even a failed one or the import itself, counts). Maxroll and Mobalytics guides are only
 * checked by hand (see manualChecksOnly).
 */
export const GUIDE_AUTO_CHECK_MS = 6 * 60 * 60 * 1000;
export const GUIDE_MANUAL_CHECK_MS = 5 * 60 * 1000;

export type RefetchStatus = "updated" | "unchanged" | "failed" | "wait" | "unavailable" | "busy";
export interface RefetchResult {
  status: RefetchStatus;
  message: string;
}

/** Guides that came from a link: codes, XML and Build Planner files have nothing to download. */
export function refetchable(g: StoredGuide | undefined): g is StoredGuide {
  return !!g?.input && detectInputKind(g.input) === "url";
}

/**
 * Sites whose guides are never downloaded again on their own, only when the player asks.
 * Maxroll's robots.txt asks tools not to fetch its planner pages or scrape without permission,
 * and both sites' guides are ad-supported pages. A check by hand is one download the player
 * asked for; the guide's own page is a click away (GuideUpdateView.page).
 */
const MANUAL_ONLY_HOSTS = ["maxroll.gg", "mobalytics.gg"];

/** The guide's link, when it's a web page the player can open (https only). */
export function guidePage(g: StoredGuide | undefined): string | undefined {
  if (!refetchable(g)) return undefined;
  try {
    const u = new URL(g.input.trim());
    return u.protocol === "https:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * How well PoEssential reads each site's guides: raised when a fix only reaches a guide through a
 * new download (the site's data is read at import, and some fixes need parts the saved XML no
 * longer has). Guides read before it say so, so the player can check for updates.
 * maxroll.gg 1: uniques stored only by the game's id (Blackheart, Mageblood…), 0.9.12.
 * maxroll.gg 2: quality, runes, crafted mods, anoints and corruption; leech and "reduced" values, 0.9.27.
 * maxroll.gg 3, mobalytics.gg 1: the third ring slot, 0.9.35 (Ritualist guides only: `when`).
 * mobalytics.gg 2: jewels were all "Diamond" with no stats; anoints, runes, the bases' own stats,
 * quality, item level and corrupted / fractured / desecrated marks weren't read, 0.9.39.
 * maxroll.gg 4: which stats the author ranks and the stages' levels weren't read, and Time-Lost
 * jewels' mods counted everywhere, not on the passives around the jewel, 0.9.39.
 */
interface ReaderFix {
  version: number;
  missed: string;
  /** Only guides whose build matches this were read wrong; without it, all of the site's. */
  when?: RegExp;
}
const THIRD_RING = { missed: "the third ring was missed before", when: /<Build\b[^<>]*\bascendClassName="Ritualist"/ };
const GUIDE_READER: Record<string, ReaderFix[]> = {
  "maxroll.gg": [
    { version: 2, missed: "quality, runes, anoints and crafted mods were missed before" },
    { version: 3, ...THIRD_RING },
    { version: 4, missed: "which stats matter most and the stages' levels were missed before" },
  ],
  "mobalytics.gg": [
    { version: 1, ...THIRD_RING },
    { version: 2, missed: "jewel stats, anoints, runes and base stats were missed before" },
  ],
};

function fixesFor(input: string): ReaderFix[] {
  try {
    const host = new URL(input.trim()).hostname.toLowerCase();
    return Object.entries(GUIDE_READER).find(([h]) => host === h || host.endsWith(`.${h}`))?.[1] ?? [];
  } catch {
    return [];
  }
}

/** The reader version for a guide's site (0 when no fix needs a new download). */
export const readerFor = (input: string): number => fixesFor(input).at(-1)?.version ?? 0;

/** What a guide read before its site's last reader fix is missing, or undefined when it's current. */
export function readByOlderVersion(g: StoredGuide | undefined): string | undefined {
  if (!refetchable(g)) return undefined;
  return fixesFor(g.input).find((f) => (g.reader ?? 0) < f.version && (!f.when || f.when.test(g.xml)))?.missed;
}

/** The guide comes from a site that's only checked by hand (see MANUAL_ONLY_HOSTS). */
export function manualChecksOnly(g: StoredGuide | undefined): boolean {
  const page = guidePage(g);
  if (!page) return false;
  const host = new URL(page).hostname.toLowerCase();
  return MANUAL_ONLY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** The site a guide came from, for messages ("Maxroll guide" -> "Maxroll"). */
const siteOf = (g: StoredGuide) => g.sourceLabel.replace(/ guide$/, "") || "the site";

/** When the guide was last downloaded: the import itself, or the last check. */
function lastDownload(g: StoredGuide): number {
  const t = [g.importedAt, g.checkedAt].map((x) => (x ? Date.parse(x) : NaN)).filter(Number.isFinite);
  return t.length ? Math.max(...t) : 0;
}

/** What the settings window shows about guide updates. */
export interface GuideUpdateView {
  /** The guide came from a link, so it can be checked. */
  available: boolean;
  auto: boolean;
  /** The guide's site is only checked by hand: no automatic checks, whatever `auto` says. */
  manualOnly: boolean;
  /** The site's name ("Maxroll", "pobb.in"), for the buttons. */
  site: string;
  /** The guide's web page, to open in the browser. */
  page?: string;
  checking: boolean;
  checkedAt?: string;
  updatedAt?: string;
  /** A check by hand isn't allowed before this. */
  nextManualAt?: string;
  last?: { status: RefetchStatus; message: string; at: string };
  /** Read before a fix for its site that only a new download brings in: what it missed (readByOlderVersion). */
  outdated?: string;
}

/** What the settings window shows. */
export interface SettingsState {
  hotkey: string;
  poeActive: boolean;
  level?: number;
  targets: { mode: "guide" | "custom"; customCount: number; editedCount: number };
  setupDone: boolean;
  /** Tiers below the guide's roll that still count as a match. */
  tierSlack: 0 | 1 | 2;
  guide?: {
    title: string;
    className?: string;
    ascendancy?: string;
    source: string;
    importedAt: string;
    loadouts: { key: string; label: string; kind: string; levelRange?: { min: number; max?: number } }[];
    canUndo: boolean;
    previousTitle?: string;
    update: GuideUpdateView;
    sets: {
      trees: { id: number; title: string }[];
      items: { id: number; title: string }[];
      skills: { id: number; title: string }[];
      configs: { id: number; title: string }[];
    };
    selection: Selection;
    current: { key: string; label: string; treeSpecIndex: number; itemSetId: number; skillSetId: number; configSetId: number };
    /** `art`: the item's picture path (see itemArt.ts), when the game data knows it. `def`: its base's own defences. */
    slots: { slot: string; item: string; rarity: string; art?: string; card?: ItemCard; target?: TargetSummary }[];
    /** The loadout's gem groups, drawn under the flasks in the gear view. */
    skills: SkillGroupView[];
    /** What its author says about the chosen stage. */
    notes?: GuideNotesView;
    warnings: string[];
  };
  lastError?: string;
}

export class GuideState {
  build?: PobBuild;
  private targets: Record<string, SlotTarget> = {};
  private guideTargets: Record<string, SlotTarget> = {};
  private loadout?: Loadout;

  // ---- Item targets: guide gear (with edits) or the player's own list

  mode(): "guide" | "custom" {
    const s = this.store.get();
    if (s.targetMode === "custom" || !this.build) return "custom";
    return "guide";
  }

  setMode(mode: "guide" | "custom"): void {
    this.store.update({ targetMode: mode });
    this.refresh();
  }

  private editKey(): string | undefined {
    const g = this.store.get().guide;
    return g && this.loadout ? `${g.hash}:${this.loadout.key}` : undefined;
  }

  private edits(): Record<string, SlotTarget | null> {
    const k = this.editKey();
    return (k && this.store.get().targetEdits?.[k]) || {};
  }

  editorState() {
    const s = this.store.get();
    const mode = this.mode();
    return {
      mode,
      guideAvailable: !!this.build,
      loadoutLabel: this.loadout ? cleanLabel(this.loadout.label) : undefined,
      customCount: Object.keys(s.customTargets ?? {}).length,
      slots: editorSlots(gameEditorSlots(), mode, this.guideTargets, this.edits(), s.customTargets ?? {}),
    };
  }

  /** Saves one slot from the editor. */
  setSlot(slot: string, raw: unknown): void {
    const s = this.store.get();
    if (this.mode() === "custom") {
      this.store.update({ customTargets: { ...(s.customTargets ?? {}), [slot]: sanitizeTarget(raw, slot, "custom") } });
    } else {
      const k = this.editKey();
      if (!k) return;
      const t = sanitizeTarget(raw, slot, "guide", this.guideTargets[slot]?.guideItem);
      this.store.update({ targetEdits: { ...(s.targetEdits ?? {}), [k]: { ...this.edits(), [slot]: t } } });
    }
    this.refresh();
  }

  /** Guide mode: back to the guide's own target. */
  resetSlot(slot: string): void {
    const k = this.editKey();
    if (!k) return;
    const e = { ...this.edits() };
    delete e[slot];
    this.store.update({ targetEdits: { ...(this.store.get().targetEdits ?? {}), [k]: e } });
    this.refresh();
  }

  /** Stops checking items for a slot. */
  clearSlot(slot: string): void {
    const s = this.store.get();
    if (this.mode() === "custom") {
      const c = { ...(s.customTargets ?? {}) };
      delete c[slot];
      this.store.update({ customTargets: c });
    } else {
      const k = this.editKey();
      if (!k) return;
      this.store.update({ targetEdits: { ...(s.targetEdits ?? {}), [k]: { ...this.edits(), [slot]: null } } });
    }
    this.refresh();
  }

  /** Starts "My own list" from the guide's current gear (with edits). */
  copyGuideToCustom(): void {
    const copy: Record<string, SlotTarget> = {};
    for (const [slot, t] of Object.entries(applyEdits(this.guideTargets, this.edits()))) {
      const { guideItem: _g, ...rest } = t;
      copy[slot] = { ...rest, source: "custom" };
    }
    this.store.update({ customTargets: copy, targetMode: "custom" });
    this.refresh();
  }

  /** A guide download (check for changes) is running. */
  private checking = false;
  private lastCheck?: { status: RefetchStatus; message: string; at: string };

  /** `importOptions`: how links are downloaded (tests pass their own fetch). */
  constructor(
    private readonly store: SettingsStore,
    private readonly importOptions: ImportOptions = {},
  ) {
    this.repairSaved();
    const g = store.get().guide;
    if (g) {
      try {
        this.build = parseBuildXml(g.xml);
      } catch (err) {
        console.error("[guide] stored guide no longer parses:", err);
      }
    }
    try {
      this.refresh();
    } catch (err) {
      // A saved choice that no longer fits the guide must not stop the app from starting.
      console.error("[guide] saved loadout choice doesn't work, using the default:", err);
      store.update({ selection: undefined });
      try {
        this.refresh();
      } catch (again) {
        // Nor may the guide itself: without it, the player can import another one.
        console.error("[guide] the saved guide can't be used:", again);
        this.build = undefined;
        this.refresh();
      }
    }
  }

  /**
   * Guides are converted once, at import. A fix in that conversion (e.g. Mobalytics' gem names in
   * 0.6.2) reaches guides saved before it here, without a new import. The hash stays: it names the
   * import, and the player's gear edits are kept under it.
   */
  private repairSaved(): void {
    const s = this.store.get();
    try {
      const xml = s.guide && repairGuideXml(s.guide.xml);
      const prev = s.previousGuide && repairGuideXml(s.previousGuide.guide.xml);
      if (s.guide && xml !== s.guide.xml) this.store.update({ guide: { ...s.guide, xml: xml! } });
      if (s.previousGuide && prev !== s.previousGuide.guide.xml) this.store.update({ previousGuide: { ...s.previousGuide, guide: { ...s.previousGuide.guide, xml: prev! } } });
    } catch (err) {
      console.error("[guide] couldn't update the saved guide:", err);
    }
  }

  async importGuide(input: string): Promise<void> {
    this.adopt(await importBuild(input, this.importOptions), input);
  }

  // ---- Guide updates: download the guide's link again and take its changes

  autoUpdate(): boolean {
    return this.store.get().guideAutoUpdate !== false;
  }

  setAutoUpdate(on: boolean): void {
    this.store.update({ guideAutoUpdate: on ? undefined : false });
  }

  /** Time for an automatic check: it's on, the guide has a link from a site that allows it, and the last download is a while ago. */
  dueForAutoCheck(now = Date.now()): boolean {
    const g = this.store.get().guide;
    return this.autoUpdate() && !this.checking && refetchable(g) && !manualChecksOnly(g) && now - lastDownload(g) >= GUIDE_AUTO_CHECK_MS;
  }

  /**
   * Downloads the guide's link again. A changed guide replaces the current one the way an import
   * does (undo puts the old version back), keeping the picked loadout and the player's gear edits.
   * `manual`: asked for by the player, so the shorter wait applies, and a version they went back
   * from is taken again.
   */
  async refetch(manual: boolean, now = Date.now()): Promise<RefetchResult> {
    const g = this.store.get().guide;
    if (!refetchable(g)) return { status: "unavailable", message: "This guide wasn't imported from a link, so there's nothing to download again." };
    if (this.checking) return { status: "busy", message: "Already checking the guide for changes." };
    if (!manual && manualChecksOnly(g)) return { status: "unavailable", message: `${siteOf(g)} guides are only checked when you ask.` };
    const wait = lastDownload(g) + (manual ? GUIDE_MANUAL_CHECK_MS : GUIDE_AUTO_CHECK_MS) - now;
    if (wait > 0) {
      const mins = Math.ceil(wait / 60_000);
      return { status: "wait", message: `The guide was downloaded moments ago. To go easy on ${siteOf(g)}, check again in ${mins} minute${mins === 1 ? "" : "s"}.` };
    }
    this.checking = true;
    const at = new Date(now).toISOString();
    // Counted before the download, so a failure or a crash doesn't allow another one straight away.
    this.store.update({ guide: { ...g, checkedAt: at } });
    const done = (status: RefetchStatus, message: string): RefetchResult => {
      this.lastCheck = { status, message, at };
      return { status, message };
    };
    try {
      const res = await importBuild(g.input, this.importOptions);
      const cur = this.store.get().guide;
      // Another guide was imported (or this one undone) while downloading: leave it be.
      if (!cur || cur.hash !== g.hash || cur.input !== g.input) return { status: "unchanged", message: "The guide changed while it was being checked." };
      if (res.hash === cur.hash || res.xml === cur.xml) {
        if (readByOlderVersion(cur)) this.store.update({ guide: { ...cur, reader: readerFor(cur.input) } });
        return done("unchanged", "The guide is up to date.");
      }
      if (!manual && res.hash === cur.skippedHash) return done("unchanged", "No newer version than the one you went back from.");
      this.takeUpdate(cur, res, at);
      return done("updated", `${siteOf(cur)} has a newer version of the guide. It's in use now.`);
    } catch (err) {
      return done("failed", `Couldn't check the guide for changes: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.checking = false;
    }
  }

  private takeUpdate(cur: StoredGuide, res: Awaited<ReturnType<typeof importBuild>>, at: string): void {
    const s = this.store.get();
    // The picked loadout stays, or the guide's default if it's gone. Nothing is saved until it works.
    let selection = s.selection;
    try {
      tryOut(res.build, selection);
    } catch (err) {
      if (!selection) throw err;
      selection = undefined;
      tryOut(res.build, selection);
    }
    const { skippedHash: _s, ...rest } = cur;
    const next: StoredGuide = { ...rest, xml: res.xml, hash: res.hash, checkedAt: at, updatedAt: at, reader: readerFor(cur.input) };
    // Gear edits are kept per guide version and loadout: the new version starts with the same
    // ones. The old version's stay for undo; those of the version before it (an earlier update of
    // the same link, no longer reachable by undo) are dropped.
    const edits = { ...(s.targetEdits ?? {}) };
    const dropped = s.previousGuide?.guide.input === cur.input ? s.previousGuide.guide.hash : undefined;
    for (const [key, e] of Object.entries(s.targetEdits ?? {})) {
      if (key.startsWith(`${cur.hash}:`)) edits[`${res.hash}:${key.slice(cur.hash.length + 1)}`] = e;
      else if (dropped && dropped !== cur.hash && dropped !== res.hash && key.startsWith(`${dropped}:`)) delete edits[key];
    }
    this.build = res.build;
    this.store.update({ guide: next, selection, targetEdits: edits, previousGuide: { guide: cur, selection: s.selection } });
    this.refresh();
  }

  private updateView(): GuideUpdateView {
    const g = this.store.get().guide;
    const available = refetchable(g);
    const page = guidePage(g);
    return {
      available,
      auto: this.autoUpdate(),
      manualOnly: manualChecksOnly(g),
      site: g ? siteOf(g) : "the site",
      ...(page ? { page } : {}),
      checking: this.checking,
      ...(g?.checkedAt ? { checkedAt: g.checkedAt } : {}),
      ...(g?.updatedAt ? { updatedAt: g.updatedAt } : {}),
      ...(available ? { nextManualAt: new Date(lastDownload(g) + GUIDE_MANUAL_CHECK_MS).toISOString() } : {}),
      ...(this.lastCheck ? { last: this.lastCheck } : {}),
      ...(readByOlderVersion(g) ? { outdated: readByOlderVersion(g) } : {}),
    };
  }

  /** PoE2 Build Planner files of one guide (each file a loadout). */
  async importGuideFiles(files: { name: string; text: string }[], label: string): Promise<void> {
    this.adopt(await importBuildFiles(files), "", `Build Planner: ${label}`.slice(0, 280));
  }

  private adopt(res: Awaited<ReturnType<typeof importBuild>>, input: string, label?: string): void {
    const s = res.source;
    const sourceLabel =
      label ?? (s.kind === "url" ? s.site : s.kind === "guide" ? `${s.site} guide` : s.kind === "buildFile" ? "Build Planner files" : s.kind === "code" ? "PoB code" : "PoB XML");
    const keepInput = s.kind === "url" || s.kind === "guide";
    const guide: StoredGuide = { input: keepInput ? input.trim() : "", sourceLabel, xml: res.xml, hash: res.hash, importedAt: new Date().toISOString(), ...(keepInput && readerFor(input) ? { reader: readerFor(input) } : {}) };
    const sel: Selection = res.build.activeLoadoutKey
      ? { kind: "loadout", key: res.build.activeLoadoutKey }
      : { kind: "sets", choice: {} };
    tryOut(res.build, sel);
    this.build = res.build;
    const old = this.store.get();
    // Keep the replaced guide so the import can be undone.
    this.store.update({ guide, selection: sel, targetMode: "guide", previousGuide: old.guide ? { guide: old.guide, selection: old.selection } : undefined });
    this.lastCheck = undefined;
    this.refresh();
  }

  setupDone(): void {
    this.store.update({ setupDone: true });
  }

  /** Puts back the guide that the last import replaced. */
  undoImport(): boolean {
    const prev = this.store.get().previousGuide;
    if (!prev) return false;
    try {
      const build = parseBuildXml(prev.guide.xml);
      tryOut(build, prev.selection);
      this.build = build;
    } catch {
      return false;
    }
    // Going back from an update: automatic checks don't bring that version back.
    const cur = this.store.get().guide;
    const fromUpdate = cur?.updatedAt && cur.input && cur.input === prev.guide.input && cur.hash !== prev.guide.hash;
    const restored = fromUpdate ? { ...prev.guide, skippedHash: cur.hash, ...(cur.checkedAt ? { checkedAt: cur.checkedAt } : {}) } : prev.guide;
    this.store.update({ guide: restored, selection: prev.selection, previousGuide: undefined });
    this.lastCheck = undefined;
    this.refresh();
    return true;
  }

  /** Character level -> sets whose names match it (e.g. "Level 40-70"), or the matching loadout. */
  matchLevel(level: number): string {
    if (!this.build) return "Import a guide first.";
    const byLoadout = this.build.loadouts.filter((l) => l.levelRange && level >= l.levelRange.min && (l.levelRange.max === undefined || level <= l.levelRange.max));
    const best = byLoadout.sort((a, b) => b.levelRange!.min - a.levelRange!.min)[0];
    if (best) {
      this.select({ kind: "loadout", key: best.key });
      return `Picked ${cleanLabel(best.label)} for level ${level}.`;
    }
    const sets = setsForLevel(this.build, level);
    if (Object.values(sets).some((v) => v !== undefined)) {
      this.store.update({ level, selection: { kind: "sets", choice: sets } });
      this.refresh();
      return `Picked the sets named for level ${level}.`;
    }
    return `This guide doesn't name its loadouts by level, so pick one for level ${level} yourself.`;
  }

  select(selection: Selection): void {
    this.store.update({ selection });
    this.refresh();
  }

  setLevel(level: number | undefined): void {
    this.store.update({ level });
    if (this.build && level !== undefined) {
      this.store.update({ selection: { kind: "sets", choice: setsForLevel(this.build, level) } });
    }
    this.refresh();
  }

  /** Recomputes the active loadout and its targets after any change. */
  refresh(): void {
    this.loadout = undefined;
    this.guideTargets = {};
    if (this.build) {
      const { loadout, targets } = workOut(this.build, this.store.get().selection);
      this.loadout = loadout;
      this.guideTargets = targets;
    }
    this.targets = this.mode() === "custom" ? { ...(this.store.get().customTargets ?? {}) } : applyEdits(this.guideTargets, this.edits());
  }

  /** What items in a slot are checked against now (the guide's gear with your edits, or your own list). */
  slotTarget(slot: string): SlotTarget | undefined {
    return this.targets[slot];
  }

  check(itemText: string, hotkey: string): Exclude<OverlayPayload, { kind: "price" }> {
    const custom = this.mode() === "custom";
    if (!Object.keys(this.targets).length) {
      return custom && this.store.get().guide === undefined && !Object.keys(this.store.get().customTargets ?? {}).length
        ? { kind: "message", title: "No guide yet", message: "Click the PoEssential tray icon, then import a guide, add your Path of Building character, or make your own item list.", hotkey }
        : { kind: "message", title: "Nothing to compare", message: custom ? "Your item list has no slots yet. Add some in Settings → Item targets." : "The guide's gear has no slots left to check.", hotkey };
    }
    const where = custom ? "your item list" : `the guide's "${cleanLabel(this.loadout?.label ?? "")}" gear`;
    const check = checkAgainstTargets(itemText, this.targets, undefined, { tierSlack: this.tierSlack() });
    if (check.results.length === 0) {
      const cls = check.itemClass ? `This ${check.itemClass.toLowerCase()}` : "This item";
      return { kind: "message", title: "Nothing to compare", message: `${cls} has no slot in ${where}.`, hotkey };
    }
    return { kind: "result", loadout: custom ? "Your targets" : cleanLabel(this.loadout?.label ?? ""), guide: custom ? "Your targets" : this.guideTitle(), results: check.results, hotkey };
  }

  /**
   * Bases and uniques for the loot filter: what items are checked against now (the guide's
   * gear with your edits, or your own list).
   */
  filterSources(): { sources: FilterSources; label: string } | undefined {
    const targets = Object.values(this.targets);
    if (!targets.length) return undefined;
    const bases: string[] = [];
    const uniques: { name: string; base: string }[] = [];
    for (const t of targets) {
      if (t.unique) {
        const base = t.guideItem?.baseType;
        if (base) uniques.push({ name: t.unique, base });
      } else {
        bases.push(...(t.baseTypes ?? []));
      }
    }
    const label = this.mode() === "custom" ? "your item list" : `the guide's "${cleanLabel(this.loadout?.label ?? "")}" gear (${this.guideTitle()})`;
    return { sources: { bases, uniques }, label };
  }

  /** The guide's loadouts for the Passive tree's set picker: which is picked, or the sets chosen on Home. */
  setChoices(): { loadouts: { key: string; label: string; kind: string; levelRange?: { min: number; max?: number } }[]; selected?: string; current: string } | undefined {
    const b = this.build;
    const l = this.loadout;
    if (!b || !l) return undefined;
    const sel = this.store.get().selection;
    return {
      loadouts: b.loadouts.map((x) => ({ key: x.key, label: cleanLabel(x.label), kind: x.kind, ...(x.levelRange ? { levelRange: x.levelRange } : {}) })),
      ...(sel?.kind === "loadout" ? { selected: sel.key } : sel ? {} : { selected: l.key }),
      current: cleanLabel(l.label),
    };
  }

  /** The guide build for Path of Building, switched to the picked loadout. */
  pobTarget(): GuidePobTarget | undefined {
    const g = this.store.get().guide;
    const l = this.loadout;
    if (!this.build || !g || !l) return undefined;
    return {
      label: `Guide build · ${this.guideTitle()}`,
      xml: g.xml,
      hash: `${g.hash}:${l.treeSpecIndex}:${l.itemSetId}:${l.skillSetId}:${l.configSetId}`,
      sets: [l.treeSpecIndex, l.itemSetId, l.skillSetId, l.configSetId],
      build: this.build,
      loadout: l,
    };
  }

  tierSlack(): 0 | 1 | 2 {
    return this.store.get().tierSlack ?? DEFAULT_TIER_SLACK;
  }

  setTierSlack(v: 0 | 1 | 2): void {
    this.store.update({ tierSlack: v });
  }

  private guideTitle(): string {
    const m = this.build?.meta;
    return [m?.ascendClassName, m?.className && m.className !== m.ascendClassName ? `(${m.className})` : ""].filter(Boolean).join(" ") || "Guide";
  }

  /** The gems Home shows (the loadout's skill set), for their hover cards. */
  gems(): GemView[] {
    return this.build && this.loadout ? skillGroups(this.build, this.loadout).flatMap((g) => g.gems) : [];
  }

  settingsState(hotkey: string, poeActive: boolean, lastError?: string): SettingsState {
    const s = this.store.get();
    const base: SettingsState = {
      hotkey,
      poeActive,
      level: s.level,
      targets: { mode: this.mode(), customCount: Object.keys(s.customTargets ?? {}).length, editedCount: Object.keys(this.edits()).length },
      setupDone: !!s.setupDone,
      tierSlack: this.tierSlack(),
      ...(lastError ? { lastError } : {}),
    };
    const b = this.build;
    const g = s.guide;
    if (!b || !g || !this.loadout) return base;
    const l = this.loadout;
    let view: ReturnType<typeof gearView>;
    try {
      view = gearView(b, l, this.guideTargets, this.edits(), this.mode() === "custom");
    } catch (err) {
      // The tray, the hotkeys and the windows all start with this: a guide saved by an older version must not stop them.
      console.error("[guide] the guide can't be shown:", err);
      return { ...base, lastError: lastError ?? "PoEssential can't show your guide. Import it again, or another one." };
    }
    return {
      ...base,
      guide: {
        title: this.guideTitle(),
        className: b.meta.className,
        ascendancy: b.meta.ascendClassName,
        source: g.input || g.sourceLabel,
        importedAt: g.importedAt,
        loadouts: b.loadouts.map((x) => ({ key: x.key, label: cleanLabel(x.label), kind: x.kind, ...(x.levelRange ? { levelRange: x.levelRange } : {}) })),
        canUndo: !!s.previousGuide,
        previousTitle: s.previousGuide ? s.previousGuide.guide.sourceLabel : undefined,
        update: this.updateView(),
        sets: {
          trees: b.treeSpecs.map((t) => ({ id: t.index, title: t.title })),
          items: b.itemSets.map((t) => ({ id: t.id, title: t.title })),
          skills: b.skillSets.map((t) => ({ id: t.id, title: t.title })),
          configs: b.configSets.map((t) => ({ id: t.id, title: t.title })),
        },
        selection: s.selection ?? { kind: "loadout", key: l.key },
        current: { key: l.key, label: cleanLabel(l.label), treeSpecIndex: l.treeSpecIndex, itemSetId: l.itemSetId, skillSetId: l.skillSetId, configSetId: l.configSetId },
        ...view,
        warnings: b.warnings.map((w) => w.message),
      },
    };
  }
}
