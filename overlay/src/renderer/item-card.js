// What an item is, drawn the same way on Home's hover card and in the hotkey panel: a plate with
// the item's own numbers (defences, or damage), kept apart from its mods, which are a list with
// the numbers in a column of their own. Data: ItemFacts (importer) and ItemCard (main/guide.ts).
// Item text comes from guides and the clipboard, so everything is inserted with textContent.

function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== undefined && c !== null && c !== false) e.append(c);
  return e;
}

const number = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** [673, 673] -> "673"; a unique's ranges -> "122–139". */
const span = ([lo, hi]) => (lo === hi ? number(lo) : `${number(lo)}–${number(hi)}`);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

const RARITY = { NORMAL: "Normal", MAGIC: "Magic", RARE: "Rare", UNIQUE: "Unique", RELIC: "Relic" };
/** Each defence goes with an attribute, as in the game: its name takes that colour (theme.css). */
const DEFENCE_CLASS = { armour: "attr-str", evasion: "attr-dex", energyShield: "attr-int" };
const DAMAGE_NAME = { physical: "Physical", fire: "Fire", cold: "Cold", lightning: "Lightning", chaos: "Chaos" };

/** "Rare Body Armour", "Item level 80", "20% quality"…: what the item is, part by part. */
export function identity(facts, rarity) {
  const f = facts ?? {};
  return [
    [RARITY[rarity], f.type].filter(Boolean).join(" "),
    f.itemLevel ? `Item level ${f.itemLevel}` : "",
    f.quality ? `${f.quality}% quality` : "",
  ].filter(Boolean);
}

/** "level 65 · 121 Dex", or "" when anyone can use it. */
export function needs(facts) {
  const r = facts?.requires;
  if (!r) return "";
  return [r.level ? `level ${r.level}` : "", ...[["str", "Str"], ["dex", "Dex"], ["int", "Int"]].map(([k, name]) => (r[k] ? `${r[k]} ${name}` : ""))].filter(Boolean).join(" · ");
}

/** The item's own numbers: [value, name, class, the base's own number] each, the one that matters most first. */
function figures(f) {
  const out = [];
  const w = f.weapon;
  if (w) {
    out.push([span(w.dps), "DPS", "", ""]);
    out.push([span(w.attacksPerSecond), "attacks/s", "", ""]);
    out.push([`${span(w.crit)}%`, "crit", "", ""]);
  }
  for (const d of f.defences ?? []) out.push([span(d.value), d.kind === "evasion" ? "Evasion Rating" : d.label, DEFENCE_CLASS[d.kind] ?? "", d.base && !same(d.base, d.value) ? span(d.base) : ""]);
  if (f.block) out.push([`${span(f.block)}%`, "chance to block", "", ""]);
  return out;
}

/** The plate, or null for an item with no numbers of its own (rings, amulets, jewels). */
export function basePlate(facts, { withNeeds = true } = {}) {
  const f = facts ?? {};
  const figs = figures(f);
  const need = withNeeds ? needs(f) : "";
  if (!figs.length && !need) return null;
  const plate = el("div", `plate-base${figs.length ? "" : " bare"}`);
  if (figs.length) {
    // Read as said: "1,763 Evasion Rating", and at the end of the line what the plain base has.
    const list = el("ul", `figs${f.weapon ? " inline" : ""}`);
    for (const [value, name, cls, base] of figs) list.append(el("li", "fig", el("strong", "fig-value", value), " ", el("span", `fig-name ${cls}`, name), base ? el("span", "fig-base", `Base ${base}`) : null));
    plate.append(list);
  }
  const more = el("p", "plate-line");
  const hits = f.weapon?.damage ?? [];
  hits.forEach((d) => {
    const [lo, hi] = [span(d.min), span(d.max)];
    more.append(el("span", "plate-part", el("strong", "", lo.includes("–") ? `(${lo}) to (${hi})` : `${lo}–${hi}`), ` ${DAMAGE_NAME[d.type]}`, d.type === "physical" && f.weapon.physicalDps ? ` (${span(f.weapon.physicalDps)} DPS)` : null));
  });
  if (f.weapon?.range) more.append(el("span", "plate-part", "Range ", el("strong", "", `${f.weapon.range} m`)));
  if (more.childNodes.length) plate.append(more);
  if (need) plate.append(el("p", "plate-line", el("span", "plate-part", `Needs ${need}`)));
  return plate;
}

/**
 * A mod's number and the rest of it: "+129 to maximum Life" -> ["+129", "to maximum Life"],
 * "Adds 2 to 3 Cold Damage" -> ["2–3", "added Cold Damage"]. A mod that doesn't start with its
 * number keeps its sentence whole.
 */
export function splitMod(text) {
  const adds = /^Adds (\(?[\d.–]+\)?) to (\(?[\d.–]+\)?) (.+)$/.exec(text);
  if (adds) return [`${adds[1]}${/[(–]/.test(adds[1] + adds[2]) ? " to " : "–"}${adds[2]}`, `added ${adds[3]}`];
  const lead = /^([+-]?)(\([\d.–-]+\)|[\d.]+)(%?) (.+)$/.exec(text);
  if (!lead) return ["", text];
  return [`${lead[1]}${lead[2].replace(/^\(([\d.]+–[\d.]+)\)$/, "$1")}${lead[3]}`, lead[4]];
}

/** The mark in front of a wanted stat: filled when the item must have it, hollow when it's optional. */
export function wantMark(want) {
  const m = el("span", `want ${want}`);
  m.setAttribute("role", "img");
  m.setAttribute("aria-label", want === "must" ? "Must have" : "Optional");
  return m;
}

function modRow(line) {
  const [value, rest] = splitMod(line.text);
  // Numbers inside a sentence stand out like the ones in the column.
  const words = el("span", "mod-text");
  if (value) words.append(rest);
  else for (const part of rest.split(/([+-]?\d[\d.–]*%?)/)) words.append(/^[+-]?\d/.test(part) ? el("strong", "", part) : part);
  if (line.mark) words.append(" ", el("span", "mod-mark", line.mark));
  return el("li", `mod${value ? "" : " whole"}${line.want ? " wanted" : ""}`, line.want ? wantMark(line.want) : null, value ? el("span", "mod-value", value) : null, words, line.need ? el("span", "mod-need", `needs ${line.need}`) : null);
}

/** A labelled list of mods, or null when there are none. */
export function modList(label, lines, note) {
  if (!lines?.length) return null;
  return el("section", "mods", el("h3", "mods-label", label, note ? el("span", "mods-note", note) : null), el("ul", "mods-list", ...lines.map(modRow)));
}

/** "Greater Iron Rune ×2, Body Rune": what's in the sockets, and how many are left empty. */
export function socketNote(sockets) {
  if (!sockets?.count) return "";
  const names = [...new Set(sockets.runes)].map((n) => {
    const times = sockets.runes.filter((x) => x === n).length;
    return times > 1 ? `${n} ×${times}` : n;
  });
  const free = sockets.count - sockets.runes.length;
  if (free) names.push(`${free} ${names.length ? "more " : ""}socket${free === 1 ? "" : "s"}`);
  return names.join(", ");
}

/** The card in one paragraph, for screen readers (the hover card itself is only seen). */
export function describeCard(card, rarity) {
  if (!card) return "";
  const list = (label, lines) => (lines?.length ? `${label}: ${lines.map((l) => `${l.text}${l.want ? (l.want === "must" ? " (must have)" : " (optional)") : ""}`).join("; ")}.` : "");
  const figs = figures(card.facts).map(([v, name, , note]) => `${name} ${v}${note ? ` (base ${note})` : ""}`);
  const need = needs(card.facts);
  return [
    `${identity(card.facts, rarity).join(", ")}.`,
    figs.length ? `${figs.join(", ")}.` : "",
    need ? `Needs ${need}.` : "",
    list("Implicit", card.implicit),
    list("Enchant", card.enchant),
    list("Mods", card.mods),
    card.rest.length ? `Also checked: ${card.rest.map((r) => `${r.text}${r.need ? ` ${r.need}` : ""}`).join("; ")}.` : "",
    list(`Runes, ${socketNote(card.facts.sockets)}`, card.rune),
  ].filter((x) => x && x !== ".").join(" ");
}
