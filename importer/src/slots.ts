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

/**
 * The weapon set a weapon slot (or a socket in one) belongs to: 1 ("Weapon 1"), 2 ("Weapon 1 Swap",
 * PoE1's "Weapon 1Swap Abyssal Socket 1") or 3 ("Weapon 1 Set 3", PoE2 1.0's third weapon set,
 * PoB-PoE2 0.25+). Undefined for other slots.
 */
export function weaponSetOf(slot: string): 1 | 2 | 3 | undefined {
  if (!/^Weapon [12]/.test(slot)) return undefined;
  if (/^Weapon [12] ?Swap/.test(slot)) return 2;
  if (/^Weapon [12] Set 3/.test(slot)) return 3;
  return 1;
}

/** A slot of an alternate weapon set (weapon swap, or PoE2's third set). */
export function isSwapSlot(slot: string): boolean {
  return (weaponSetOf(slot) ?? 1) > 1;
}

/** "Weapon 1 Swap" / "Weapon 2 Set 3" -> "Weapon 1" / "Weapon 2"; other slots unchanged. */
export function mainWeaponSlot(slot: string): string {
  return slot.replace(/^(Weapon [12])(?: ?Swap| Set 3)/, "$1");
}

export function isAbyssalSlot(slot: string): boolean {
  return / ?Abyssal Socket \d+$/.test(slot);
}

/** PoB's sockets inside an item: PoE1 abyssal sockets, PoE2 jewel sockets ("Ring 1 Jewel Socket 1"). */
const ITEM_SOCKET = /^(.*?) ?(?:Abyssal|Jewel) Socket \d+$/;

export function isItemSocketSlot(slot: string): boolean {
  return ITEM_SOCKET.test(slot);
}

export function isTreeJewelSlot(slot: string): boolean {
  return /^Jewel \d+$/.test(slot);
}

/** The equipment slot a socket slot belongs to ("Weapon 1Swap Abyssal Socket 2" -> "Weapon 1 Swap", "Ring 1 Jewel Socket 1" -> "Ring 1"). */
export function parentSlot(slot: string): string {
  const m = ITEM_SOCKET.exec(slot);
  if (!m?.[1]) return slot;
  return m[1].replace(/^(Weapon [12])Swap$/, "$1 Swap");
}

function slotOrder(slot: string): number {
  const base = mainWeaponSlot(parentSlot(slot));
  const idx = (BASE_SLOTS as readonly string[]).indexOf(base);
  const set = weaponSetOf(slot) ?? 1;
  const swap = set === 3 ? 0.7 : set === 2 ? 0.4 : 0;
  const socket = isItemSocketSlot(slot) ? 0.2 : 0;
  if (idx >= 0) return idx + swap + socket;
  if (isTreeJewelSlot(slot)) return 100;
  return 50;
}

export interface EquippedEntry {
  slot: string;
  item: PobItem;
}

/**
 * Items the loadout equips, in display order. The first weapon set is always included; the
 * swap set or PoE2's third set only when the item set shows it (or every set with includeSwap).
 * Tree jewels come from the loadout's passive tree, as "Jewel <nodeId>".
 */
export function equippedItems(
  build: PobBuild,
  loadout: Loadout,
  options: { includeSwap?: boolean; includeTreeJewels?: boolean } = {},
): EquippedEntry[] {
  const set = build.itemSets.find((s) => s.id === loadout.itemSetId);
  const out: EquippedEntry[] = [];
  if (set) {
    for (const slot of Object.values(set.slots)) {
      const item = build.items[slot.itemId];
      if (!item) continue;
      const ws = weaponSetOf(slot.name) ?? 1;
      if (ws > 1 && !(options.includeSwap ?? ws === set.weaponSet)) continue;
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
