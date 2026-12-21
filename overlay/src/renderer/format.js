// Shared formatting for the overlay and settings windows.

/** Roll quality 0..1 -> colour bucket q1 (worst, red) .. q5 (best, strong green). */
export function qualityClass(pct) {
  if (pct >= 0.8) return "q5";
  if (pct >= 0.6) return "q4";
  if (pct >= 0.4) return "q3";
  if (pct >= 0.2) return "q2";
  return "q1";
}

/** <span class="roll q4">71%</span>: the number, coloured by how good it is. */
export function rollSpan(pct, title) {
  const s = document.createElement("span");
  s.className = `roll ${qualityClass(pct)}`;
  s.textContent = `${Math.round(pct * 100)}%`;
  if (title) s.title = title;
  return s;
}

/** Fallback when an older payload has no name: "+#% to Chaos Resistance" -> Chaos Resistance, %. */
export function statLabel(req) {
  if (req.name) return { name: req.name, unit: req.unit ?? "" };
  const label = req.label ?? "";
  const unit = /#%/.test(label) && !/^Adds/i.test(label) ? "%" : "";
  let name = label.replace(/^Adds # to # (.+)$/i, "Added $1").replace(/^[+-]?#%?\s+(to\s+)?/i, "").trim();
  name = name.charAt(0).toUpperCase() + name.slice(1);
  return { name, unit };
}

/** A base's own defences ({ ar, ev, es, wd }: [min, max] each), in the game's order. */
const DEFENCES = [
  ["ar", "AR", "Armour"],
  ["ev", "EV", "Evasion Rating"],
  ["es", "ES", "Energy Shield"],
  ["wd", "Ward", "Ward"],
];
const range = ([lo, hi]) => (lo === hi ? String(lo) : `${lo}–${hi}`);
const has = (def) => DEFENCES.filter(([k]) => Array.isArray(def?.[k]));
/** "171–197 ES", "57 AR · 40 ES" (PoE2 bases have one value, PoE1's roll in a range); "" for none. */
export const defenceShort = (def) => has(def).map(([k, short]) => `${range(def[k])} ${short}`).join(" · ");
/** [["Armour", "64"], ["Evasion Rating", "45"]]: a line each, as the game's tooltip shows them. */
export const defenceLines = (def) => has(def).map(([k, , name]) => [name, range(def[k])]);

export const fmt = (n) => (n === undefined || n === null ? "" : Number.isInteger(n) ? String(n) : n.toFixed(1));
export const rarityClass = (r) => ({ RARE: "rare", UNIQUE: "unique", RELIC: "unique", MAGIC: "magic" })[r] || "normal";

/** The weapon set a slot belongs to: 2 for "Weapon 1 Swap" (and its sockets), 3 for PoE2's "Weapon 1 Set 3", else 1. */
export const weaponSetOf = (slot) => (/^Weapon [12] ?Swap/.test(slot) ? 2 : /^Weapon [12] Set 3/.test(slot) ? 3 : 1);

/** PoB names passive tree jewel sockets by node id: "Jewel 61666". */
export const isTreeSocket = (slot) => /^Jewel \d+$/.test(slot ?? "");

/** A slot as players say it: "Weapon 1 Swap" -> "Weapon 1 (set 2)", PoB's tree sockets ("Jewel 61666") -> "Tree jewel", "Ring 1" -> "Left ring". */
export function slotName(slot) {
  if (isTreeSocket(slot)) return "Tree jewel";
  // PoB's Ring 1 / Ring 2 are the game's left and right ring.
  if (slot === "Ring 1") return "Left ring";
  if (slot === "Ring 2") return "Right ring";
  const set = weaponSetOf(slot);
  if (set === 1) return slot;
  const plain = slot.replace(/^(Weapon [12])(?: ?Swap| Set 3)/, "$1");
  return plain === slot ? slot : `${plain} (set ${set})`;
}
