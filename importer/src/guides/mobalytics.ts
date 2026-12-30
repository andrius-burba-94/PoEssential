import { BuildImportError } from "../errors.js";
import { gemSlug, guideData, listedOptions, nameFromSlug } from "./data.js";
import { splitWeaponSets, WEAPON_SETS, weaponSetSlot, type GuideBuild, type GuideItem, type GuideSkill, type GuideVariant } from "./model.js";
import { noteBlocks, noteSection, type NoteSection } from "./notes.js";
import { arr, embeddedJson, findKey, isObj, text, type Obj } from "./pageData.js";

/**
 * Mobalytics PoE2 build guides (mobalytics.gg/poe-2/builds/<slug> and
 * /poe-2/profile/<user>/builds/<slug>). The page embeds the whole build for its own scripts in
 * window.__PRELOADED_STATE__: every variant's passive tree (PoB's numeric node ids), gems and
 * gear (mod texts). Approach from guide2pob (github.com/maxrenke/guide2pob, MIT).
 *
 * Mobalytics can change this any time; then the import says so instead of guessing.
 */

export const MOBALYTICS_URL = /^https:\/\/(?:www\.)?mobalytics\.gg\/poe-2\/(?:builds|profile\/[\w.-]+\/builds)\/[\w-]+\/?$/i;

const SLOTS: Record<string, string> = {
  mainHand: "Weapon 1", offHand: "Weapon 2", helmet: "Helmet", body: "Body Armour", gloves: "Gloves", boots: "Boots",
  amulet: "Amulet", leftRing: "Ring 1", rightRing: "Ring 2", extraRing: "Ring 3", belt: "Belt", flask1: "Flask 1", flask2: "Flask 2",
  charm1: "Charm 1", charm2: "Charm 2", charm3: "Charm 3",
};

/** Jewel slugs -> PoE2 jewel bases: names ("time-lost-ruby"), and the game's ids before 2026. */
const JEWELS: Record<string, string> = {
  "jewel-jewelstr": "Ruby", "jewel-jeweldex": "Emerald", "jewel-jewelint": "Sapphire",
  ...Object.fromEntries(["Ruby", "Emerald", "Sapphire", "Diamond"].flatMap((n) => [n, `Time-Lost ${n}`]).map((n) => [gemSlug(n), n])),
};

/** Uniques by their slug ("against-the-darkness" -> "Against the Darkness"). */
let uniqueNames: Map<string, string> | undefined;
function uniqueName(slug: string): string {
  uniqueNames ??= new Map(Object.keys(guideData().uniqueBases).reverse().map((n) => [gemSlug(n), n]));
  return uniqueNames.get(slug) ?? nameFromSlug(slug);
}

/** The most read of one variant, far more than a character has: gem groups, a group's supports, jewels. */
const MAX_SKILLS = 60;
const MAX_SUPPORTS = 12;
const MAX_JEWELS = 60;

/**
 * A jewel in a passive tree socket. Mobalytics gives a rare one's mods as the game's mod ids, with
 * no rolls: the mod's own range ("(8-12)% increased Ignite Magnitude") means any roll of it.
 */
function jewelFrom(j: Obj): GuideItem | undefined {
  const slug = text(j.jewelSlug, 100) ?? "";
  if (j.isUnique === true) {
    const named = text(j.jewelName, 100)?.replace(/^[A-Za-z]+\d+\s+/, "");
    const name = named ?? uniqueName(slug);
    return name ? { slot: "Jewel", rarity: "UNIQUE", name, explicits: [] } : undefined;
  }
  const base = Object.hasOwn(JEWELS, slug) ? JEWELS[slug] : nameFromSlug(slug);
  if (!base) return undefined;
  const texts = guideData().modTexts;
  const explicits = [...arr(j.prefixSlugs), ...arr(j.suffixSlugs)]
    .slice(0, 10)
    .map((id) => text(id, 200))
    .flatMap((id) => (id && Object.hasOwn(texts, id) ? texts[id]!.split("\n") : []))
    .map((l) => l.trim())
    .filter(Boolean);
  return { slot: "Jewel", rarity: "RARE", base, explicits };
}

const nodeIds = (slugs: unknown) =>
  arr(slugs)
    .map((s) => /^node-(\d+)$/.exec(String(s))?.[1])
    .filter((x): x is string => !!x)
    .map(Number);

/** Runes, soul cores and idols by their slug ("greater-iron-rune" -> "Greater Iron Rune"). */
let runeNames: Map<string, string> | undefined;
function runeName(slug: string): string {
  runeNames ??= new Map(Object.entries(guideData().baseIds).filter(([path]) => path.includes("/SoulCores/") && !path.includes("/QuestItems/")).map(([, name]) => [gemSlug(name), name]));
  return runeNames.get(slug) ?? nameFromSlug(slug);
}

/** An amulet's anoint: its text on older pages, now the passive's id ("anointment-DeliriumAnoint_MagnumOpus"). */
function anointText(v: unknown): string | undefined {
  if (!isObj(v)) return text(v, 300);
  const said = text(v.description ?? v.name, 300);
  if (said) return said;
  const d = guideData();
  const id = text(v.slug, 200)?.replace(/^anointment-/, "");
  const name = id && Object.hasOwn(d.passiveIds, id) ? d.anoints?.[String(d.passiveIds[id])] : undefined;
  return name ? `Allocates ${name}` : undefined;
}

function itemFrom(raw: Obj, slot: string, extra: { runes?: unknown; anointment?: unknown }): GuideItem | undefined {
  const name = text(raw.name, 200);
  if (!name) return undefined;
  // Each mod with how it got there ("fractured", "desecrated"), where the page says.
  const mods = (v: unknown) =>
    arr(v)
      .slice(0, 30)
      .filter(isObj)
      .flatMap((d) => {
        const line = text(d.description, 300);
        return line ? [{ line, must: d.mustHave === true, marks: arr(d.modifiers).map((m) => String(m).toLowerCase()) }] : [];
      });
  const explicit = mods(raw.explicitDescriptions);
  const fractured = explicit.filter((m) => m.marks.includes("fractured")).map((m) => m.line);
  const desecrated = explicit.filter((m) => m.marks.includes("desecrated") && !m.marks.includes("fractured")).map((m) => m.line);
  // Authors can mark the mods that matter; most leave every one unmarked, and then all count alike.
  const nice = explicit.some((m) => m.must) ? explicit.filter((m) => !m.must).map((m) => m.line) : [];
  // Most pages leave the base's own implicits out: they then come from the game data (toPob.ts).
  const implicits = mods(raw.implicitDescriptions).map((m) => m.line);
  const stat = (name: string, max: number) => {
    const n = Math.round(Number(arr(raw.stats).filter(isObj).find((s) => s.name === name)?.value));
    return n > 0 && n <= max ? n : undefined;
  };
  const itemLevel = stat("Item Level", 100);
  const quality = stat("Quality", 100);
  const unique = raw.isUnique === true;
  const anoint = anointText(extra.anointment);
  const sockets = arr(extra.runes).slice(0, 10);
  const runes = sockets.map((r) => (isObj(r) ? text(r.slug, 100) : undefined)).filter((x): x is string => !!x).map(runeName);
  return {
    slot,
    rarity: unique ? "UNIQUE" : "RARE",
    // Mobalytics names rares by their base type.
    ...(unique ? { name } : { base: name }),
    ...(implicits.length ? { implicits } : {}),
    explicits: explicit.filter((m) => !m.marks.includes("fractured") && !m.marks.includes("desecrated")).map((m) => m.line),
    ...(fractured.length ? { fractured } : {}),
    ...(desecrated.length ? { desecrated } : {}),
    ...(nice.length ? { nice } : {}),
    ...(anoint ? { enchants: [anoint] } : {}),
    ...(sockets.length ? { sockets: sockets.length } : {}),
    ...(runes.length ? { runes } : {}),
    ...(itemLevel ? { itemLevel } : {}),
    ...(quality ? { quality } : {}),
    ...(arr(raw.modifiers).some((m) => /^corrupted$/i.test(String(m))) ? { corrupted: true } : {}),
  };
}

function variantFrom(v: Obj, title: string): GuideVariant {
  const tree = isObj(v.passiveTree) ? v.passiveTree : {};
  const group = (k: string) => (isObj(tree[k]) ? (tree[k] as Obj).selectedSlugs : undefined);
  // The main tree and ascendancy, then each weapon set's own passives ("set1Tree"… "set3Tree").
  const modes = new Map<number, Set<number>>();
  const take = (ids: number[], set: number) => {
    for (const n of ids) {
      let s = modes.get(n);
      if (!s) modes.set(n, (s = new Set()));
      s.add(set);
    }
  };
  take(nodeIds(group("mainTree")), 0);
  take(nodeIds(group("ascendancyTree")), 0);
  for (const n of WEAPON_SETS) take(nodeIds(group(`set${n}Tree`)), n);
  // The option picked on a passive that offers several is listed next to it, like a passive.
  const options = listedOptions(modes.keys());
  for (const option of options.values()) modes.delete(option);
  const passiveTree = splitWeaponSets(modes);
  const { passives } = passiveTree;

  const attributes = { str: [] as number[], dex: [] as number[], int: [] as number[] };
  for (const a of arr(tree.attributeNodes)) {
    if (!isObj(a)) continue;
    const id = nodeIds([a.nodeSlug])[0];
    const k = a.attribute;
    if (id !== undefined && (k === "str" || k === "dex" || k === "int")) attributes[k].push(id);
  }

  const items: GuideItem[] = [];
  const equipment = isObj(v.equipment) ? v.equipment : {};
  for (const [key, slot] of Object.entries(SLOTS)) {
    const s = equipment[key];
    if (!isObj(s)) continue;
    // Weapons come per weapon set ({ set1, set2, set3 }); other slots hold the item itself.
    const perSet = WEAPON_SETS.some((n) => `set${n}` in s);
    const sets = perSet ? WEAPON_SETS.map((n) => ({ inner: s[`set${n}`], set: n })) : [{ inner: s, set: 1 as const }];
    for (const { inner, set } of sets) {
      if (!isObj(inner)) continue;
      const raw = inner.commonItem ?? inner.uniqueItem;
      if (!isObj(raw)) continue;
      const it = itemFrom(raw, weaponSetSlot(slot, set), { runes: inner.runes, anointment: inner.anointment });
      if (it) items.push(it);
    }
  }

  const skills: GuideSkill[] = [];
  for (const g of arr(isObj(v.skillGems) ? v.skillGems.gems : undefined).slice(0, MAX_SKILLS)) {
    if (!isObj(g) || !isObj(g.activeSkill)) continue;
    const main = text(g.activeSkill.gemSlug, 120) ?? text(g.activeSkill.name, 120);
    if (!main) continue;
    const mainName = text(g.activeSkill.name, 100);
    const subs = arr(g.subSkills)
      .slice(0, MAX_SUPPORTS)
      .map((x) => (isObj(x) ? { ref: text(x.gemSlug, 120) ?? text(x.name, 120), name: text(x.name, 100) } : undefined))
      .filter((x): x is { ref: string; name: string | undefined } => !!x?.ref);
    const level = Number(g.activeSkill.level);
    const gems = [{ ref: main, name: mainName }, ...subs].map(({ ref, name }, i) => ({ ref, ...(name ? { name } : {}), ...(i === 0 && level >= 1 && level <= 40 ? { level: Math.round(level) } : {}) }));
    const weaponSet = WEAPON_SETS.find((n) => g.weaponSet === `set${n}`);
    skills.push({ ...(mainName ? { label: mainName } : {}), gems, ...(weaponSet ? { weaponSet } : {}) });
  }

  const jewels: GuideVariant["jewels"] = [];
  for (const j of arr(tree.jewels).slice(0, MAX_JEWELS)) {
    if (!isObj(j)) continue;
    const node = nodeIds([j.nodeSlug])[0];
    if (node === undefined) continue;
    const item = jewelFrom(j);
    if (item) jewels.push({ node, item });
  }

  const hasAttributes = attributes.str.length + attributes.dex.length + attributes.int.length > 0;
  return {
    title,
    ...passiveTree,
    ...(hasAttributes ? { attributes } : {}),
    ...(options.size ? { options: Object.fromEntries(options) } : {}),
    items,
    skills,
    ...(jewels.length ? { jewels } : {}),
  };
}

/** Variant tab labels ("Early", "Endgame"…) aren't in the build data: they're read from the page's tabs. */
function tabLabel(html: string, id: string): string | undefined {
  const at = html.indexOf(`data-key="${id}"`);
  if (at < 0) return undefined;
  for (const m of html.slice(at, at + 4000).matchAll(/>([^<>]{1,40})</g)) {
    const t = m[1]!.trim();
    if (t) return t;
  }
  return undefined;
}

/** The author's note on each variant, by the variant's id (the page keeps them with its tabs). */
function variantNotes(content: unknown, ids: Set<string>): Map<string, NoteSection[]> {
  const out = new Map<string, NoteSection[]>();
  for (const w of arr(content).slice(0, 500).filter(isObj)) {
    const tabs = arr(isObj(w.data) ? w.data.childrenVariants : undefined).slice(0, MAX_VARIANTS).filter(isObj);
    // Other widgets have tabs too: the build's are the ones with the variants' ids.
    if (!tabs.length || !tabs.every((t) => ids.has(String(t.id)))) continue;
    for (const t of tabs) {
      const notes = noteSection("stage", noteBlocks(isObj(t.description) ? t.description.value : undefined));
      if (notes.length && !out.has(String(t.id))) out.set(String(t.id), notes);
    }
  }
  return out;
}

/** Asc. nodes vote for the ascendancy (Mobalytics doesn't name it). */
function detectAscendancy(variants: GuideVariant[]): string | undefined {
  const votes = new Map<string, number>();
  const asc = guideData().ascendancyNodes;
  for (const v of variants) for (const n of v.passives) {
    const a = asc[String(n)];
    if (a) votes.set(a, (votes.get(a) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * A guide with its own Path of Building code comes back as "code", with the page's variants
 * alongside when it has any: the code may hold only one of them (e.g. just the endgame setup).
 */
export type MobalyticsResult = { kind: "code"; code: string; name: string; guide?: GuideBuild } | { kind: "guide"; guide: GuideBuild };

/** The most variants (levelling stages, budgets…) read from one Mobalytics build. */
const MAX_VARIANTS = 30;

export function mobalyticsFromHtml(html: string, url: string): MobalyticsResult {
  const state = embeddedJson(html, "window.__PRELOADED_STATE__");
  const doc = findKey(state, ["userGeneratedDocumentBySlug", "userGeneratedDocumentBySlugifiedName"], (v) => isObj(v) && isObj(v.data) && isObj((v.data as Obj).data));
  const data = isObj(doc) && isObj(doc.data) && isObj((doc.data as Obj).data) ? ((doc.data as Obj).data as Obj) : undefined;
  if (!data || !isObj(data.buildVariants)) {
    throw new BuildImportError("NOT_A_BUILD", "That Mobalytics page has no build PoEssential can read (Mobalytics may have changed its pages).");
  }
  const name = text(data.name, 200) ?? "Mobalytics build";
  const pob = text(data.pobCode, 4 * 1024 * 1024);

  // Guides have a handful; a page with thousands would make each one scan the page (audit 2026-12-19).
  const raw = arr(data.buildVariants.values).filter(isObj).slice(0, MAX_VARIANTS);
  const variants = raw.map((v, i) => variantFrom(v, text(v.title, 80) ?? text(v.name, 80) ?? (text(v.id, 80) ? tabLabel(html, String(v.id)) : undefined) ?? `Variant ${i + 1}`));
  const page = isObj(doc) && isObj(doc.data) ? doc.data : {};
  const notes = variantNotes(page.content, new Set(raw.map((v) => String(v.id))));
  variants.forEach((v, i) => {
    const own = notes.get(String(raw[i]!.id));
    if (own) v.notes = own;
  });
  const usable = variants.filter((v) => v.items.length || v.passives.length || v.skills.length);
  const by = page.author ?? data.author;
  const author = isObj(by) ? text(by.name, 100) : text(by, 100);
  const ascendancy = detectAscendancy(usable);
  const guide: GuideBuild | undefined = usable.length
    ? { name, ...(author ? { author } : {}), link: url, source: "Mobalytics", ...(ascendancy ? { ascendancy } : {}), variants: usable }
    : undefined;
  if (pob) return { kind: "code", code: pob, name, ...(guide ? { guide } : {}) };
  if (!guide) throw new BuildImportError("NOT_A_BUILD", "That Mobalytics build has no gear, skills or passives PoEssential can read.");
  return { kind: "guide", guide };
}
