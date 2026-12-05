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

export const fmt = (n) => (n === undefined || n === null ? "" : Number.isInteger(n) ? String(n) : n.toFixed(1));
export const rarityClass = (r) => ({ RARE: "rare", UNIQUE: "unique", RELIC: "unique", MAGIC: "magic" })[r] || "normal";
