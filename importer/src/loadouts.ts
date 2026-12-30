import type { ImportWarning } from "./errors.js";
import { LIMITS } from "./limits.js";
import type { Loadout, PobBuild } from "./model.js";

/**
 * Port of Path of Building's loadout logic (src/Modules/Build.lua:
 * buildMode:SyncLoadouts and buildMode:GetLoadoutByName).
 *
 *  - A brace tag in a set title links sets: "%{([%w,]+)%}" (letters, digits, commas).
 *    "{2,3}" puts the set in loadouts 2 and 3. Later sets with the same id replace earlier ones.
 *  - Untagged sets link by identical title across tree specs, item, skill and config sets.
 *  - A set kind with exactly one set joins every loadout.
 *  - Exact-title loadouts are listed first (tree order), then tagged ones (tree order).
 *
 * Deviations from PoB, on purpose:
 *  - PoB prefixes outdated trees with "[3.x] " before exact-title matching, which stops old
 *    trees from forming loadouts. We match plain titles.
 *  - Trees that share a title each get their own loadout ("Default (tree 2)"); PoB lists
 *    them but always resolves to the first tree with that title.
 *  - When nothing links, PoB shows no loadouts. We fall back to one loadout per item set
 *    (using the active tree/skill/config sets) so the overlay always has something to compare.
 */

const LINK_RE = /\{([A-Za-z0-9,]+)\}/;

interface TaggedTitle {
  name: string;
  ids: string[];
}

export function splitLinkTitle(title: string): TaggedTitle | null {
  const m = LINK_RE.exec(title);
  if (!m?.[1]) return null;
  const name = title.split(`{${m[1]}}`).join("").trim() || "Default";
  const ids = [...new Set(m[1].split(",").filter((s) => s.length > 0))];
  return ids.length ? { name, ids } : null;
}

export function parseLevelRange(name: string): Loadout["levelRange"] {
  const range = /\b(?:lv|lvl|level)\.?\s*(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\b/i.exec(name);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const plus = /\b(?:lv|lvl|level)\.?\s*(\d{1,3})\s*\+/i.exec(name);
  if (plus) return { min: Number(plus[1]) };
  return undefined;
}

type SetLike = { id: number; title: string };

/** Said once for a build of which parts were left out (see limits.ts). */
export const trimmedWarning = (): ImportWarning => ({
  code: "BUILD_TRIMMED",
  message: "This build holds far more than a real one (sets, gear, gems or loadouts), so only the first part of it is used.",
});

export function resolveLoadouts(
  build: Pick<
    PobBuild,
    | "treeSpecs"
    | "itemSets"
    | "skillSets"
    | "configSets"
    | "activeSpecIndex"
    | "activeItemSetId"
    | "activeSkillSetId"
    | "activeConfigSetId"
  >,
): { loadouts: Loadout[]; activeLoadoutKey?: string; warnings: ImportWarning[] } {
  const warnings: ImportWarning[] = [];

  // Tree specs: tagged ones go to treeLinks, the rest are matched by title.
  const treeLinks = new Map<string, { specIndex: number; name: string }>();
  const treeLinkOrder: string[] = [];
  const untaggedSpecs: { index: number; title: string; levelRange?: Loadout["levelRange"] }[] = [];
  for (const spec of build.treeSpecs) {
    const tagged = splitLinkTitle(spec.title);
    if (tagged) {
      for (const id of tagged.ids) {
        if (treeLinks.has(id)) {
          warnings.push({
            code: "DUPLICATE_LINK_ID",
            message: `Two passive trees belong to the same loadout; the later one ("${spec.title}") is used.`,
            detail: `Two passive trees use the link {${id}}.`,
          });
        } else {
          treeLinkOrder.push(id);
        }
        treeLinks.set(id, { specIndex: spec.index, name: tagged.name });
      }
    } else {
      untaggedSpecs.push({ index: spec.index, title: spec.title, levelRange: spec.levelRange });
    }
  }

  const identify = (sets: SetLike[]) => {
    const links = new Map<string, number>();
    /** The first set with each title. */
    const titles = new Map<string, number>();
    for (const set of sets) {
      const tagged = splitLinkTitle(set.title);
      if (tagged) for (const id of tagged.ids) links.set(id, set.id);
      else if (!titles.has(set.title)) titles.set(set.title, set.id);
    }
    return { links, titles, one: sets.length === 1, first: sets[0]?.id };
  };
  const items = identify(build.itemSets);
  const skills = identify(build.skillSets);
  const configs = identify(build.configSets);

  let loadouts: Loadout[] = [];
  const seenTitles = new Map<string, number>();

  for (const spec of untaggedSpecs) {
    const t = spec.title;
    if ((items.one || items.titles.has(t)) && (skills.one || skills.titles.has(t)) && (configs.one || configs.titles.has(t))) {
      // Several trees can share a title (e.g. three untitled "Default" trees). PoB lists each one
      // but resolves them all to the first tree; we keep each tree selectable with its own key.
      const n = (seenTitles.get(t) ?? 0) + 1;
      seenTitles.set(t, n);
      loadouts.push({
        key: n === 1 ? `title:${t}` : `title:${t}#${n}`,
        name: t,
        label: n === 1 ? t : `${t} (tree ${spec.index})`,
        kind: "title",
        treeSpecIndex: spec.index,
        itemSetId: items.one ? items.first! : items.titles.get(t)!,
        skillSetId: skills.one ? skills.first! : skills.titles.get(t)!,
        configSetId: configs.one ? configs.first! : configs.titles.get(t)!,
        levelRange: parseLevelRange(t) ?? spec.levelRange,
      });
    }
  }

  for (const id of treeLinkOrder) {
    const tree = treeLinks.get(id)!;
    if ((items.one || items.links.has(id)) && (skills.one || skills.links.has(id)) && (configs.one || configs.links.has(id))) {
      loadouts.push({
        key: `tag:${id}`,
        name: tree.name,
        label: `${tree.name} {${id}}`,
        kind: "tag",
        linkId: id,
        treeSpecIndex: tree.specIndex,
        itemSetId: items.one ? items.first! : items.links.get(id)!,
        skillSetId: skills.one ? skills.first! : skills.links.get(id)!,
        configSetId: configs.one ? configs.first! : configs.links.get(id)!,
        levelRange: parseLevelRange(tree.name),
      });
    }
  }

  if (loadouts.length === 0 && build.itemSets.length > 0) {
    warnings.push({
      code: "LOADOUT_FALLBACK",
      message: "The guide has no loadouts, so each of its gear sets is offered on its own, with the guide's main tree and skills.",
    });
    for (const set of build.itemSets) {
      loadouts.push({
        key: `itemset:${set.id}`,
        name: set.title,
        label: set.title,
        kind: "fallback",
        treeSpecIndex: build.activeSpecIndex,
        itemSetId: set.id,
        skillSetId: build.activeSkillSetId,
        configSetId: build.activeConfigSetId,
        levelRange: parseLevelRange(set.title),
      });
    }
  }

  // One title can hold an id for every loadout there could be; each becomes a menu entry.
  if (loadouts.length > LIMITS.sets) {
    loadouts = loadouts.slice(0, LIMITS.sets);
    warnings.push(trimmedWarning());
  }

  const active =
    loadouts.find(
      (l) =>
        l.treeSpecIndex === build.activeSpecIndex &&
        l.itemSetId === build.activeItemSetId &&
        l.skillSetId === build.activeSkillSetId &&
        l.configSetId === build.activeConfigSetId,
    ) ??
    loadouts.find((l) => l.kind !== "fallback" && l.treeSpecIndex === build.activeSpecIndex) ??
    loadouts.find((l) => l.kind === "fallback" && l.itemSetId === build.activeItemSetId) ??
    loadouts[0];

  return { loadouts, activeLoadoutKey: active?.key, warnings };
}

export interface SetChoice {
  treeSpecIndex?: number;
  itemSetId?: number;
  skillSetId?: number;
  configSetId?: number;
}

/**
 * A loadout from sets the user picked one by one. Real guides often don't link their sets
 * (e.g. six trees named "Level 1-12"…, two item sets, four skill sets), so the UI lets the user
 * choose each kind. Unpicked kinds use the build's active set.
 */
export function makeLoadout(build: PobBuild, choice: SetChoice): Loadout {
  const pick = <T extends { id: number }>(sets: T[], id: number | undefined, active: number) =>
    sets.find((s) => s.id === id) ?? sets.find((s) => s.id === active) ?? sets[0]!;
  const tree =
    build.treeSpecs.find((s) => s.index === choice.treeSpecIndex) ??
    build.treeSpecs.find((s) => s.index === build.activeSpecIndex) ??
    build.treeSpecs[0]!;
  const items = pick(build.itemSets, choice.itemSetId, build.activeItemSetId);
  const skills = pick(build.skillSets, choice.skillSetId, build.activeSkillSetId);
  const config = pick(build.configSets, choice.configSetId, build.activeConfigSetId);
  const name = items.title === tree.title ? tree.title : `${tree.title} + ${items.title}`;
  return {
    key: `custom:${tree.index}:${items.id}:${skills.id}:${config.id}`,
    name,
    label: name,
    kind: "custom",
    treeSpecIndex: tree.index,
    itemSetId: items.id,
    skillSetId: skills.id,
    configSetId: config.id,
    levelRange: parseLevelRange(tree.title) ?? parseLevelRange(items.title),
  };
}

/** Picks a set for a character level from set titles ("Level 1-12", "Lvl 70+"), per kind. */
export function setsForLevel(build: PobBuild, level: number): SetChoice {
  const byLevel = <T>(sets: T[], title: (s: T) => string) =>
    sets
      .map((s) => ({ s, r: parseLevelRange(title(s)) }))
      .filter((x) => x.r && level >= x.r.min && (x.r.max === undefined || level <= x.r.max))
      .sort((a, b) => b.r!.min - a.r!.min)[0]?.s;
  return {
    treeSpecIndex: byLevel(build.treeSpecs, (s) => s.title)?.index,
    itemSetId: byLevel(build.itemSets, (s) => s.title)?.id,
    skillSetId: byLevel(build.skillSets, (s) => s.title)?.id,
    configSetId: byLevel(build.configSets, (s) => s.title)?.id,
  };
}

/** Picks the loadout whose level range contains the character level (for auto-switching). */
export function loadoutForLevel(loadouts: Loadout[], level: number): Loadout | undefined {
  const ranged = loadouts.filter((l) => l.levelRange);
  return ranged
    .filter((l) => level >= l.levelRange!.min && (l.levelRange!.max === undefined || level <= l.levelRange!.max))
    .sort((a, b) => b.levelRange!.min - a.levelRange!.min)[0];
}
