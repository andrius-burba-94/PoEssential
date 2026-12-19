import { checkItem, type SlotTarget } from "@poe-build-checker/importer";

/**
 * Line actions for the guide gap report (docs/spec-guide-gap.md, section 7) that need the
 * item check rather than PoB: the craft hint, and which lines can open the Item targets editor.
 */

export interface CraftHint {
  /** The stat as the bench offers it, e.g. "+# to Maximum Frenzy Charges". */
  label: string;
  /** Player-facing name, e.g. "Maximum Frenzy Charges". */
  name: string;
  affix: "prefix" | "suffix";
  /** The item already has a bench craft: this one would replace it. */
  replacesCraft: boolean;
}

/**
 * A guide stat the character's item lacks that the crafting bench can add, into an open prefix or
 * suffix (PoE1 only: PoE2 has no bench). Must-have stats first, in the target's order. Uses the
 * same check as the in-game panel, so the two agree.
 */
export function craftHint(itemText: string | undefined, target: SlotTarget | undefined, poe1: boolean): CraftHint | undefined {
  if (!poe1 || !itemText || !target || target.unique) return undefined;
  let res;
  try {
    res = checkItem(itemText, target);
  } catch {
    return undefined;
  }
  if (res.item.corrupted || res.item.rarity === "UNIQUE" || !res.affixes) return undefined;
  const open = res.affixes;
  const rows = res.rows
    .filter((r) => r.status === "missing" && r.craftable)
    .sort((a, b) => (a.requirement.priority === b.requirement.priority ? 0 : a.requirement.priority === "must" ? -1 : 1));
  for (const r of rows) {
    const affix = r.craftable!;
    if ((affix === "prefix" ? open.openPrefixes : open.openSuffixes) <= 0) continue;
    return {
      label: r.requirement.label,
      name: r.requirement.name ?? r.requirement.label,
      affix,
      replacesCraft: res.extras.some((e) => e.crafted),
    };
  }
  return undefined;
}
