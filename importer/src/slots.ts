import type { Loadout, PobBuild, PobItem, PobSkill } from "./model.js";

/** PoB's baseSlots (src/Classes/ItemsTab.lua), in display order. */
export const BASE_SLOTS = [
  "Weapon 1",
  "Weapon 2",
  "Helmet",
  "Body Armour",
  "Gloves",
  "Boots",
  "Amulet",
  "Ring 1",
  "Ring 2",
  "Ring 3",
  "Belt",
  "Charm 1",
  "Charm 2",
  "Charm 3",
  "Graft 1",
  "Graft 2",
  "Flask 1",
  "Flask 2",
  "Flask 3",
  "Flask 4",
  "Flask 5",
] as const;

export function isSwapSlot(slot: string): boolean {
  return /^Weapon [12] ?Swap/.test(slot);
}

export function isAbyssalSlot(slot: string): boolean {
  return / ?Abyssal Socket \d+$/.test(slot);
}

export function isTreeJewelSlot(slot: string): boolean {
  return /^Jewel \d+$/.test(slot);
}

/** The equipment slot a socket slot belongs to ("Weapon 1Swap Abyssal Socket 2" -> "Weapon 1 Swap"). */
export function parentSlot(slot: string): string {
  const m = /^(.*?) ?Abyssal Socket \d+$/.exec(slot);
  if (!m?.[1]) return slot;
  return m[1].replace(/^(Weapon [12])Swap$/, "$1 Swap");
}

function slotOrder(slot: string): number {
  const base = parentSlot(slot).replace(/ Swap$/, "");
  const idx = (BASE_SLOTS as readonly string[]).indexOf(base);
  const swap = isSwapSlot(slot) ? 0.5 : 0;
  const socket = isAbyssalSlot(slot) ? 0.25 : 0;
  if (idx >= 0) return idx + swap + socket;
  if (isTreeJewelSlot(slot)) return 100;
  return 50;
}

export interface EquippedEntry {
  slot: string;
  item: PobItem;
}

/**
 * Items the loadout equips, in display order. Weapon swap slots are included only when the
 * item set uses the second weapon set (or when includeSwap is set). Tree jewels come from the
 * loadout's passive tree, as "Jewel <nodeId>".
 */
export function equippedItems(
  build: PobBuild,
  loadout: Loadout,
  options: { includeSwap?: boolean; includeTreeJewels?: boolean } = {},
): EquippedEntry[] {
  const set = build.itemSets.find((s) => s.id === loadout.itemSetId);
  const out: EquippedEntry[] = [];
  if (set) {
    const swapOn = options.includeSwap ?? set.useSecondWeaponSet;
    for (const slot of Object.values(set.slots)) {
      const item = build.items[slot.itemId];
      if (!item) continue;
      if (isSwapSlot(slot.name) && !swapOn) continue;
      out.push({ slot: slot.name, item });
    }
  }
  if (options.includeTreeJewels ?? true) {
    const spec = build.treeSpecs.find((s) => s.index === loadout.treeSpecIndex);
    for (const [nodeId, itemId] of Object.entries(spec?.jewels ?? {})) {
      const item = build.items[itemId];
      if (item) out.push({ slot: `Jewel ${nodeId}`, item });
    }
  }
  return out.sort((a, b) => slotOrder(a.slot) - slotOrder(b.slot) || a.slot.localeCompare(b.slot));
}

/** Gem groups socketed in a slot for this loadout (needed to check sockets/links on a swap). */
export function skillsInSlot(build: PobBuild, loadout: Loadout, slot: string): PobSkill[] {
  const set = build.skillSets.find((s) => s.id === loadout.skillSetId);
  return (set?.skills ?? []).filter((s) => s.slot === slot);
}

export function getLoadout(build: PobBuild, keyOrName?: string): Loadout | undefined {
  if (!keyOrName) return build.loadouts.find((l) => l.key === build.activeLoadoutKey) ?? build.loadouts[0];
  const q = keyOrName.toLowerCase();
  return (
    build.loadouts.find((l) => l.key.toLowerCase() === q) ??
    build.loadouts.find((l) => l.label.toLowerCase() === q) ??
    build.loadouts.find((l) => l.name.toLowerCase() === q) ??
    build.loadouts.find((l) => l.linkId?.toLowerCase() === q)
  );
}
