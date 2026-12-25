import { BuildImportError } from "../errors.js";
import { guideData } from "./data.js";
import { splitWeaponSets, WEAPON_SETS, weaponSetSlot, type GuideBuild, type GuideItem, type GuideSkill, type GuideVariant } from "./model.js";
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

/** Jewel slugs -> PoE2 jewel bases. */
const JEWELS: Record<string, string> = {
  "jewel-jewelstr": "Ruby", "jewel-jeweldex": "Emerald", "jewel-jewelint": "Sapphire",
};

const nodeIds = (slugs: unknown) =>
  arr(slugs)
    .map((s) => /^node-(\d+)$/.exec(String(s))?.[1])
    .filter((x): x is string => !!x)
    .map(Number);

function itemFrom(raw: Obj, slot: string, extra: { runes?: unknown; anointment?: unknown }): GuideItem | undefined {
  const name = text(raw.name, 200);
  if (!name) return undefined;
  const lines = (v: unknown) => arr(v).map((d) => (isObj(d) ? text(d.description, 300) : undefined)).filter((x): x is string => !!x);
  const unique = raw.isUnique === true;
  const anoint = isObj(extra.anointment) ? text(extra.anointment.description ?? extra.anointment.name, 300) : text(extra.anointment, 300);
  const runes = arr(extra.runes).length;
  return {
    slot,
    rarity: unique ? "UNIQUE" : "RARE",
    // Mobalytics names rares by their base type.
    ...(unique ? { name } : { base: name }),
    implicits: lines(raw.implicitDescriptions),
    explicits: lines(raw.explicitDescriptions),
    ...(anoint ? { enchants: [anoint] } : {}),
    ...(runes ? { sockets: runes } : {}),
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
  for (const g of arr(isObj(v.skillGems) ? v.skillGems.gems : undefined)) {
    if (!isObj(g) || !isObj(g.activeSkill)) continue;
    const main = text(g.activeSkill.gemSlug, 120) ?? text(g.activeSkill.name, 120);
    if (!main) continue;
    const mainName = text(g.activeSkill.name, 100);
    const subs = arr(g.subSkills)
      .map((x) => (isObj(x) ? { ref: text(x.gemSlug, 120) ?? text(x.name, 120), name: text(x.name, 100) } : undefined))
      .filter((x): x is { ref: string; name: string | undefined } => !!x?.ref);
    const gems = [{ ref: main, name: mainName }, ...subs].map(({ ref, name }) => ({ ref, ...(name ? { name } : {}) }));
    skills.push({ ...(mainName ? { label: mainName } : {}), gems });
  }

  const jewels: GuideVariant["jewels"] = [];
  for (const j of arr(tree.jewels)) {
    if (!isObj(j)) continue;
    const node = nodeIds([j.nodeSlug])[0];
    if (node === undefined) continue;
    const slug = text(j.jewelSlug, 100) ?? "";
    const unique = j.isUnique === true;
    jewels.push({
      node,
      item: unique
        ? { slot: "Jewel", rarity: "UNIQUE", name: (text(j.jewelName, 100) ?? slug).replace(/^[A-Za-z]+\d+\s+/, ""), explicits: [] }
        : { slot: "Jewel", rarity: "RARE", base: JEWELS[slug] ?? "Diamond", explicits: [] },
    });
  }

  const hasAttributes = attributes.str.length + attributes.dex.length + attributes.int.length > 0;
  return {
    title,
    ...passiveTree,
    ...(hasAttributes ? { attributes } : {}),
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
  const usable = variants.filter((v) => v.items.length || v.passives.length || v.skills.length);
  const author = isObj(data.author) ? text(data.author.name, 100) : text(data.author, 100);
  const ascendancy = detectAscendancy(usable);
  const guide: GuideBuild | undefined = usable.length
    ? { name, ...(author ? { author } : {}), link: url, source: "Mobalytics", ...(ascendancy ? { ascendancy } : {}), variants: usable }
    : undefined;
  if (pob) return { kind: "code", code: pob, name, ...(guide ? { guide } : {}) };
  if (!guide) throw new BuildImportError("NOT_A_BUILD", "That Mobalytics build has no gear, skills or passives PoEssential can read.");
  return { kind: "guide", guide };
}
