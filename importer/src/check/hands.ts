import { currentGame, type GameId } from "../game.js";
import { isOneHand, isTwoHand } from "../stats/normalize.js";

/**
 * Which weapons can be held in the off hand next to which main hand, as Path of Building has it
 * (ItemsTab:IsItemValidForSlot). The two games differ:
 * - PoE1: any two one-handers, but a wand only pairs with a wand.
 * - PoE2: claws, daggers, flails and one-hand axes, maces and swords, next to anything but a wand
 *   or a sceptre. Wands and spears are main hand only. A sceptre goes next to any one-hander.
 */
const POE2_OFF_HAND = new Set(["Claw", "Dagger", "Flail", "One Hand Axe", "One Hand Mace", "One Hand Sword", "Thrusting One Hand Sword"]);

/** What PoE2's Giant's Blood lets you hold in one hand. */
const GIANTS_BLOOD = /^(?:One|Two) Hand (?:Axe|Mace|Sword)$/;

export function isWeapon(itemClass: string | undefined): boolean {
  return isOneHand(itemClass) || isTwoHand(itemClass);
}

/** The hands a guide (or the player's own list) fills in one weapon set, by item class. */
export interface GuideHands {
  main?: string;
  off?: string;
}

/** Two-handers held in one hand: only Giant's Blood puts one next to another weapon or a shield. */
function giantsBlood({ main, off }: GuideHands, game: GameId): boolean {
  if (game !== "poe2" || !off || off === "Quiver") return false;
  return [main, off].some((c) => isTwoHand(c) && GIANTS_BLOOD.test(c!));
}

/** Whether a weapon of this class can go in the off hand, given what the guide holds. */
export function fitsOffHand(itemClass: string, hands: GuideHands, game: GameId = currentGame()): boolean {
  // The guide holds one there itself, so it can: a wand with a bow (Arcane Archery), a sceptre with a talisman…
  if (hands.off === itemClass) return true;
  if (giantsBlood(hands, game) && GIANTS_BLOOD.test(itemClass)) return true;
  if (!isOneHand(itemClass) || isTwoHand(hands.main)) return false;
  const main = hands.main;
  if (game !== "poe2") return !main || (main === "Wand") === (itemClass === "Wand");
  if (itemClass === "Sceptre") return true;
  return POE2_OFF_HAND.has(itemClass) && main !== "Wand" && main !== "Sceptre";
}

/**
 * The hands of one weapon set to check a weapon for. Both when the guide holds a weapon in each and
 * this one can go in either; otherwise the one it belongs in, which is the main hand unless the
 * guide keeps that kind in the off hand only (PoE2's wand and sceptre).
 */
export function weaponHands(itemClass: string, hands: GuideHands, game: GameId = currentGame()): { main: boolean; off: boolean } {
  const swap = giantsBlood(hands, game) && GIANTS_BLOOD.test(itemClass);
  /** Same number of hands as the guide's weapon, or a list that takes any weapon. */
  const alike = (guide: string | undefined) => !guide || guide === itemClass || (isOneHand(itemClass) && isOneHand(guide)) || (isTwoHand(itemClass) && isTwoHand(guide)) || (swap && GIANTS_BLOOD.test(guide));
  const off = alike(hands.off) && fitsOffHand(itemClass, hands, game);
  const offOnly = off && game === "poe2" && itemClass === "Sceptre" && hands.off === "Sceptre" && !!hands.main && hands.main !== "Sceptre";
  return { main: alike(hands.main) && !offOnly, off };
}
