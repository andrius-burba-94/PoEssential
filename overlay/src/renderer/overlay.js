// The PoEssential panel, read top to bottom in the order a player needs it:
//   1. the item and the verdict (keep / craft / maybe / skip) with its one-line reason,
//   2. the three numbers that matter most (DPS, life or ES, EHP) if equipped,
//   3. the guide check: which wanted stats it has, with values,
//   4. everything else Path of Building says, only when it changes something.
// Item text comes from the game/clipboard, so everything is inserted with textContent.
import { fmt, isTreeSocket, rarityClass, rollSpan, slotName, statLabel, weaponSetOf } from "./format.js";
import { svg } from "./icons.js";
import { basePlate, identity } from "./item-card.js";
import { leavePrice, priceSentence, showPrice } from "./price.js";
import "./smooth-scroll.js";

const root = document.getElementById("root");

function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== undefined && c !== null && c !== false) e.append(c);
  return e;
}

const ROW = {
  match: { icon: "check", cls: "ok", label: "Has it" },
  partial: { icon: "below", cls: "warn", label: "Below the target" },
  missing: { icon: "cross", cls: "bad", label: "Missing" },
};
const RES_CLASS = { Fire: "fire", Cold: "cold", Lightning: "lightning", Chaos: "chaos" };
/** A table cell that heads its column or row. */
function th(scope, cls, ...children) {
  const cell = el("th", cls, ...children);
  cell.scope = scope;
  return cell;
}
const signed = (n, unit) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${fmt(Math.abs(Math.round(n * 10) / 10))}${unit}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("x") ? "es" : "s"}`;
const dirClass = (d) => (d > 0 ? "ok" : d < 0 ? "bad" : "dim");

/** A slot by the name Home gives it: the weapons are hands. */
function place(slot) {
  const hand = /^Weapon ([12])/.exec(slot)?.[1];
  if (!hand) return slotName(slot);
  const set = weaponSetOf(slot);
  return `${hand === "1" ? "Main hand" : "Off hand"}${set > 1 ? ` (set ${set})` : ""}`;
}

/** The guide's two weapon hands when the item was checked for both (main, then off), else null. */
function guideHands(p) {
  const best = p.results?.[0];
  if (!best || !/^Weapon [12]/.test(best.slot)) return null;
  const set = p.results.filter((r) => /^Weapon [12]/.test(r.slot) && weaponSetOf(r.slot) === weaponSetOf(best.slot));
  return set.length === 2 ? set.sort((a, b) => a.slot.localeCompare(b.slot)) : null;
}

// ---- Head: the item, the slot it was judged for, and its basic facts
function head(p) {
  const h = el("header", "head");
  const best = p.kind === "result" ? p.results?.[0] : undefined;
  const slot = best?.slot ?? p.pob?.impact?.slot;
  const line = el("div", "head-line", svg("diamond", "icon sm chrome"));
  line.append(p.item ? el("span", `item-name ${rarityClass(p.item.rarity)}`, p.item.name) : el("span", "item-name", "Item"));
  // Checked in both hands (a ring with your character, a weapon for a build with two): name neither.
  const either = p.pob && /^Ring \d$/.test(slot) ? "Ring" : /^Weapon/.test(slot) && (p.pob?.pair || guideHands(p)) ? "Weapon" : "";
  if (slot) line.append(el("span", "where", either || place(slot)));
  h.append(line);
  const f = facts(p);
  if (f) h.append(f);
  return h;
}

/** What it is (base, item level, quality) and its status (corrupted, influences…), under the name. */
function facts(p) {
  const it = p.item;
  if (!it) return null;
  const line = el("p", "facts");
  const add = (node) => {
    if (line.childNodes.length) line.append(el("span", "sep", "·"));
    line.append(node);
  };
  if (it.baseType && it.baseType !== it.name) add(it.baseType);
  for (const part of it.facts ? identity(it.facts, it.rarity) : [it.itemLevel !== undefined ? `Item level ${it.itemLevel}` : "", it.quality ? `${it.quality}% quality` : ""].filter(Boolean)) add(part);
  // PoE1's colours and links ("R-G-B B"); PoE2's plain sockets are the runes' business.
  if (it.sockets && !/^S( S)*$/.test(it.sockets)) add(`Sockets ${it.sockets}`);
  for (const f of it.flags ?? []) add(el("span", /Corrupted|Mirrored/.test(f) ? "bad" : /Unidentified/.test(f) ? "warn" : "note", f));
  return line.childNodes.length ? line : null;
}

// ---- The verdict: the one thing to read in a second, with the headline numbers beside it
function verdictBlock(p) {
  const v = p.verdict;
  const b = el("section", `verdict ${v.tone} is-${v.action}`);
  const top = el("div", "verdict-top", el("span", "verdict-mark", svg(v.action, `icon xl ${v.tone}`)), el("div", "verdict-words", el("div", "verdict-title", v.title), el("div", "verdict-reason", v.reason)));
  b.append(top);
  const t = tiles(p);
  if (t) b.append(t);
  return b;
}

/** Which PoB rows become the big tiles: the headline DPS, then life or ES, then EHP. */
function tileRows(imp) {
  const rows = imp.rows;
  const pick = [];
  const take = (r) => r && !pick.includes(r) && pick.push(r);
  take(rows[0]); // headline DPS when it changes (rows come headline first)
  take(rows.find((r) => r.key === "Life") ?? rows.find((r) => r.key === "EnergyShield"));
  take(rows.find((r) => r.key === "TotalEHP"));
  for (const r of rows) if (pick.length < 3) take(r);
  return pick.slice(0, 3);
}

/** Whose numbers, for which skill, against which item: one quiet line under the tiles. */
function tilesCaption(pob) {
  if (pob.state === "loading") return el("p", "tiles-cap", pob.message || "Calculating with Path of Building…");
  const imp = pob.impact;
  const who = pob.comparing === "guide" ? "The guide build" : "Your character";
  const cap = el("p", "tiles-cap", who);
  if (pob.dps?.mode === "full") {
    const sk = el("span", "", " (all skills)");
    sk.title = "DPS is Path of Building's Full DPS: every skill the build uses, added up (Settings → DPS to compare)";
    cap.append(sk);
  } else if (pob.mainSkill) {
    const sk = el("span", "", ` (${pob.mainSkill})`);
    sk.title =
      pob.dps?.mode === "skill" && pob.dps.found !== false
        ? `DPS is for ${pob.mainSkill}, the skill picked in Settings → DPS to compare`
        : pob.dps?.mode === "skill" && pob.dps.skill
          ? `${who} doesn't use ${pob.dps.skill} (Settings → DPS to compare), so DPS is for ${pob.mainSkill}`
          : `DPS is for ${pob.mainSkill}, the build's main skill`;
    cap.append(sk);
  }
  if (pob.pair) {
    // Each side says what it replaces; the caption says which is better.
    if (samePair(pob.pair)) cap.append(el("span", "sep", "·"), pob.pair.length > 2 ? "the same in every ring slot" : "the same in either hand");
    return cap;
  }
  // A jewel's sockets section names the jewel each socket holds: the caption only counts them.
  const n = imp && isTreeSocket(imp.slot) ? pob.sockets?.choices.length : 0;
  if (n) {
    if (n > 1) cap.append(el("span", "sep", "·"), `best of ${n} sockets`);
    return cap;
  }
  cap.append(el("span", "sep", "·"), imp?.replacing ? `instead of ${pob.comparing === "guide" ? "the guide's " : ""}${imp.replacing}` : "in an empty slot");
  return cap;
}

// ---- Two hands: the left ring and the right ring (and the third, for a build with that slot), or the main hand and the off hand
/** Every side changes exactly the same (e.g. all ring slots empty). */
function samePair([first, ...rest]) {
  const key = (i) => JSON.stringify([i.rows.map((r) => [r.key, r.after]), i.resistances, i.warnings.map((w) => w.text)]);
  return rest.every((i) => key(i) === key(first));
}

/** The rows the pair's tiles show: the headline DPS, life or ES, EHP, then anything else, at most three. */
function pairTileKeys(pair) {
  const keys = [];
  for (const imp of pair) for (const r of tileRows(imp)) if (!keys.includes(r.key)) keys.push(r.key);
  const head = pair.map((i) => i.rows[0]?.key);
  const rank = (k) => (head.includes(k) && /DPS/.test(k) ? 0 : k === "Life" || k === "EnergyShield" ? 1 : k === "TotalEHP" ? 2 : 3);
  return keys.sort((a, b) => rank(a) - rank(b)).slice(0, 3);
}

/** Everything any hand changes, a line per stat: the headline numbers, resistances, then the rest. */
function pairLines(pair) {
  const top = pairTileKeys(pair);
  const lines = [];
  const add = (label, main, cells) => lines.push({ label, main, before: cells.find(Boolean).before, cells });
  const addRow = (k) => {
    const cells = pair.map((imp) => imp.rows.find((r) => r.key === k));
    add(cells.find(Boolean).label, top.includes(k), cells);
  };
  top.forEach(addRow);
  for (const name of Object.keys(RES_CLASS)) {
    const cells = pair.map((imp) => {
      const r = imp.resistances.find((x) => x.name === name);
      return r && { dir: r.dir, before: `${r.before}%`, delta: signed(r.after - r.before, "%"), to: `to ${r.after}%` };
    });
    if (cells.some(Boolean)) add(el("span", `res-name ${RES_CLASS[name]}`, `${name} res`), false, cells);
  }
  for (const k of new Set(pair.flatMap((imp) => imp.rows.map((r) => r.key)))) if (!top.includes(k)) addRow(k);
  return lines;
}

/**
 * Every hand in one ruled table: the stat, what it is before, then what each hand changes it by
 * (always the change; a resistance also says where it ends up). The best hand is marked, but not
 * on a Skip: none is worth it then, and the verdict's reason says why for each.
 */
function pairTiles(p) {
  const pob = p.pob;
  const pair = pob.pair;
  const lines = pairLines(pair);
  const best = p.verdict?.action === "skip" || samePair(pair) ? -1 : pair.indexOf(pair.find((i) => i.slot === pob.impact?.slot));
  const side = (i) => (i === best ? " best" : "");
  // How well it fits the guide's item for each hand, when that differs and the guide's list doesn't say it.
  const fits = guideHands(p) ? [] : pair.map((imp) => p.results?.find((x) => x.slot === imp.slot)).map((r) => r && (r.target.unique ? r.verdict.label : `${r.matched} of ${r.total} guide stats`));
  // Three columns are narrow: "Left", "Right", "Third" (the head already says it's a ring), and no
  // "the guide's" (the caption says it's the guide build).
  const heads = pair.map((imp, i) =>
    th(
      "col",
      `pair-side${side(i)}`,
      el("span", "pair-name", pair.length > 2 ? place(imp.slot).replace(/ ring$/, "") : place(imp.slot), i === best ? svg("check", "icon sm ok", pair.length > 2 ? "the best ring slot" : "the better hand") : null),
      el("span", "pair-sub", imp.replacing ? `replaces ${pob.comparing === "guide" && pair.length < 3 ? "the guide's " : ""}${imp.replacing.split(", ")[0]}` : "empty slot"),
      fits[i] && fits.some((f) => f !== fits[0]) ? el("span", "pair-sub", fits[i]) : null,
    ),
  );
  const cell = (c, i) => el("td", `pair-val ${c ? dirClass(c.dir) : "none"}${side(i)}`, c ? c.delta : "–", c?.to ? el("span", "pair-to", c.to) : null);
  const table = lines.length
    ? el(
        "table",
        `ruled pair${pair.length > 2 ? " three" : ""}`,
        el("caption", "visually-hidden", "What each hand changes"),
        el("thead", "", el("tr", "", el("td", "pair-label"), th("col", "pair-before", "Before"), ...heads)),
        el("tbody", "", ...lines.map((l) => el("tr", l.main ? "main" : "", th("row", "pair-label", l.label), el("td", "pair-before", l.before), ...l.cells.map(cell)))),
      )
    : el("p", "tiles-none", `No change to ${pair[0].noDps ? "" : "DPS, "}life or defences in ${pair.length > 2 ? "any ring slot" : "either hand"}`);
  const warnings = pairWarnings(pair);
  return el("div", "tiles-wrap", table, warnings.length ? warningList(warnings) : null, tilesCaption(pob));
}

/** The problems, each once, saying which hands unless all of them have it. */
function pairWarnings(pair) {
  const byText = new Map();
  for (const imp of pair) for (const w of imp.warnings.filter(warningShown)) byText.set(w.text, { w, slots: [...(byText.get(w.text)?.slots ?? []), place(imp.slot)] });
  return [...byText.values()].map(({ w, slots }) => (slots.length === pair.length ? w : { ...w, text: `${slots.map((s, i) => (i ? s.toLowerCase() : s)).join(" and ")}: ${w.text}` }));
}

/** Everything but the plain "all fine". */
const warningShown = (w) => !(w.bad === false && !w.fix && !w.info && /requirements still met/.test(w.text));

/** Problems first: they decide the call. */
function warningList(warnings) {
  const list = el("ul", "warnings");
  for (const w of [...warnings].sort((a, b) => Number(b.bad) - Number(a.bad))) {
    const icon = w.bad ? svg("warn", "icon warn", "Problem") : w.fix ? svg("craft", "icon warn", "Craftable") : w.info ? svg("info", "icon dim") : svg("check", "icon ok");
    list.append(el("li", w.bad ? "bad" : w.fix ? "fix" : "note", icon, el("span", "", w.text)));
  }
  return list;
}

function tiles(p) {
  const pob = p.pob;
  if (!pob) return null;
  if (pob.state === "loading") {
    // The caption says what's happening; the empty tiles only hold the place of the numbers.
    const sk = el("div", "tiles n3");
    sk.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 3; i++) sk.append(el("div", "tile sk-tile", el("span", "sk sk-a"), el("span", "sk sk-b")));
    return el("div", "tiles-wrap", sk, tilesCaption(pob));
  }
  const imp = pob.impact;
  if (pob.state !== "ready" || !imp) return null;
  if (pob.pair) return pairTiles(p);
  const rows = tileRows(imp);
  const grid = rows.length
    ? el(
        "div",
        `tiles n${rows.length}`,
        ...rows.map((r) => {
          const t = el("div", `tile ${dirClass(r.dir)}`, el("span", "tile-label", r.label), el("span", "tile-value", svg(r.dir > 0 ? "up" : "below", "icon sm", r.dir > 0 ? "better" : "worse"), r.delta), el("span", "tile-sub", `${r.before} → ${r.after}`));
          t.title = `${r.label}: ${r.before} → ${r.after} (${r.delta})`;
          return t;
        }),
      )
    : el("div", "tiles n1", el("div", "tile dim", el("span", "tile-label", "If you equip it"), el("span", "tile-value", `No change to ${imp.noDps ? "" : "DPS, "}life or defences`)));
  return el("div", "tiles-wrap", grid, tilesCaption(pob));
}

// ---- Guide: which of the guide's stats the item has
function matchPips(matched, total) {
  const box = el("span", "pips");
  box.setAttribute("aria-hidden", "true");
  for (let i = 0; i < Math.min(total, 10); i++) box.append(el("span", `pip${i < matched ? " on" : ""}`));
  return box;
}

/** Prefixes, then suffixes, as players read an item; in the guide's order within each. */
const rowRank = (r) => (r.affix === "prefix" ? 0 : r.affix === "suffix" ? 1 : 2);

/** What a stat should be: "50", "20–40", "up to 5%", or "any" when any amount will do. */
function wanted(req, unit) {
  if (req.range) return `${fmt(req.range.min)}–${fmt(req.range.max)}${unit}`;
  if (req.min !== undefined && req.max !== undefined) return `${fmt(req.min)}–${fmt(req.max)}${unit}`;
  if (req.min !== undefined) return `${fmt(req.min)}${unit}`;
  return req.max !== undefined ? `up to ${fmt(req.max)}${unit}` : "any";
}

/** Red is for what the item needs: a bonus stat it hasn't got is only a quiet cross. */
const rowLook = (r) => (r.status === "missing" && r.requirement.priority === "nice" ? { ...ROW.missing, cls: "dim", label: "Missing, optional" } : ROW[r.status]);

/** One wanted stat: state | the stat (tier, roll…) | what's wanted | what the item has. A bench craft gets a line under it. */
function guideRow(r) {
  const req = r.requirement;
  const k = rowLook(r);
  const { name, unit } = statLabel(req);
  const label = el("span", "stat-name", name.replace(/#%?\s?/g, ""));
  label.title = req.label;
  const words = el("div", "stat", label);
  if (r.tier && r.status !== "missing") words.append(el("span", "badge", `T${r.tier}`));
  // Below the guide's roll, but within the tiers the player allows: why it's ticked all the same.
  if (r.near) words.append(el("span", "stat-note", `within ${plural(r.near.tiers, "tier")}`));
  if (req.priority === "nice" && !req.range) words.append(el("span", "stat-note", "optional"));
  // Unique rolls: how close to the best roll, coloured.
  if (r.rollQuality !== undefined) words.append(el("span", "stat-note", "roll ", rollSpan(r.rollQuality, "Roll quality (0% worst, 100% best)")));
  const row = el("tr", r.status, el("td", "col-icon", svg(k.icon, `icon ${k.cls}`, k.label)), th("row", "col-stat", words), el("td", "col-ref", wanted(req, unit)), el("td", `col-num ${k.cls}`, r.value !== undefined ? `${fmt(r.value)}${unit}` : "none"));
  if (r.near) row.title = `Below the guide's ${fmt(req.min)}${unit}, but within the tiers you allow${r.near.guideTier ? ` (the guide's roll is tier ${r.near.guideTier})` : ""}.`;
  if (r.status !== "missing" || !r.craftable) return [row];
  row.classList.add("has-more");
  const more = el("td", "col-more", svg("craft", "icon sm"), `Bench craft: ${r.craftable}`);
  more.colSpan = 4;
  return [row, el("tr", "", more)];
}

/** A ruled list with the panel's one set of columns, so every section lines up with the next. */
const ruledList = (name, ref, num, bodies) =>
  el("table", "ruled list", el("caption", "visually-hidden", name), el("thead", "", el("tr", "", el("td", "col-icon"), th("col", "col-stat", "Stat"), th("col", "col-ref", ref), th("col", "col-num", num))), ...bodies);

/** "2 of 6 stats" with its pips, or whether it's the unique; `where` is added to the words. */
function matchCount(r, where = "") {
  if (r.target.unique) return [`${r.uniqueMatch ? "same unique" : "different item"}${where}`];
  return [matchPips(r.matched, r.total), `${r.matched} of ${r.total} stats${where}`];
}

/** What the guide has in the slot, when the item isn't that. */
function guideItemLine(t) {
  const g = t.guideItem;
  return el("p", "line", el("span", "dim", "Guide uses "), el("span", rarityClass(g.rarity), g.baseType && g.baseType !== g.name ? `${g.name}, ${g.baseType}` : g.name));
}

/** One slot's comparison: what the guide has there, then each wanted stat. */
function guideMatch(r, title, custom) {
  const t = r.target;
  const out = [];
  if (t.guideItem && ((t.unique && !r.uniqueMatch) || r.verdict.level === "other-item")) out.push(guideItemLine(t));
  else if (t.unique && custom) out.push(el("p", "line", el("span", "dim", "Wanted: "), el("span", "unique", t.unique)));
  if (r.base === "different" && t.baseTypes?.length) out.push(el("p", "line note", `Different base from ${custom ? "your" : "the guide's"} ${t.baseTypes.join(" / ")}.`));
  if (!r.itemLevelOk && t.minItemLevel) out.push(el("p", "line warn", `Item level ${r.item.itemLevel ?? "?"}: ${t.minItemLevel}+ wanted.`));
  if (r.rows.length) {
    // A heavier line parts prefixes from suffixes.
    const groups = [0, 1, 2].map((n) => r.rows.filter((x) => rowRank(x) === n)).filter((g) => g.length);
    const ref = r.rows.every((x) => x.requirement.range) ? "Rolls" : custom ? "You want" : "Guide wants";
    out.push(ruledList(title, ref, "Item", groups.map((g) => el("tbody", "", ...g.flatMap(guideRow)))));
  }
  return out;
}

/** The same check in both hands: the guide holds two alike. */
const sameMatch = ([a, b]) => {
  const key = (r) => JSON.stringify([r.target.unique, r.target.baseTypes, r.rows, r.base, r.itemLevelOk]);
  return key(a) === key(b);
};

/** What a hand asks of one stat, coloured by whether the item has it; the shape says it too. */
function handCell(r) {
  if (!r) return el("td", "col-hand none", "–");
  const k = rowLook(r);
  const { unit } = statLabel(r.requirement);
  const cell = el("td", `col-hand ${k.cls}`, el("span", "hand-want", wanted(r.requirement, unit), svg(k.icon, "icon sm", k.label)));
  if (r.near) cell.title = `Below the guide's ${fmt(r.requirement.min)}${unit}, but within the tiers you allow.`;
  return cell;
}

/**
 * Two weapons' stats in one table, so a stat both hands want is one row: what each hand wants of
 * it, then what the item has. Prefixes first, as in the one-slot list. What the item lacks is a line
 * per hand under it: two full lists would make the panel taller than many screens.
 */
function handsTable(hands, title) {
  const stats = new Map();
  hands.forEach((r, i) => {
    const seen = {};
    for (const row of r.rows) {
      // A list may name a stat twice: keep each.
      const key = row.requirement.key ?? row.requirement.label;
      const id = `${key}#${(seen[key] = (seen[key] ?? 0) + 1)}`;
      if (!stats.has(id)) stats.set(id, [undefined, undefined]);
      stats.get(id)[i] = row;
    }
  });
  const line = (cells) => {
    const wants = cells.filter(Boolean);
    const r = wants[0];
    const { name, unit } = statLabel(r.requirement);
    const label = el("span", "stat-name", name.replace(/#%?\s?/g, ""));
    label.title = r.requirement.label;
    const words = el("div", "stat", label);
    if (r.tier && r.status !== "missing") words.append(el("span", "badge", `T${r.tier}`));
    const near = wants.find((x) => x.near);
    if (near) words.append(el("span", "stat-note", `within ${plural(near.near.tiers, "tier")}`));
    if (wants.every((x) => x.requirement.priority === "nice")) words.append(el("span", "stat-note", "optional"));
    return el("tr", "", th("row", "col-stat", words), ...cells.map(handCell), el("td", "col-num", r.value !== undefined ? `${fmt(r.value)}${unit}` : "none"));
  };
  const rows = [...stats.values()].filter((cells) => cells.some((r) => r && r.status !== "missing"));
  const rank = (cells) => rowRank(cells.find(Boolean));
  const groups = [0, 1, 2].map((n) => rows.filter((c) => rank(c) === n)).filter((g) => g.length);
  const heads = hands.map((r) => {
    const bases = r.target.baseTypes?.join(" / ") || r.target.guideItem?.baseType;
    const sub = bases ? el("span", "hand-sub", bases) : null;
    if (sub) sub.title = bases;
    return th("col", "col-hand", el("span", "hand-name", place(r.slot)), sub);
  });
  const table = el(
    "table",
    "ruled list hands",
    el("caption", "visually-hidden", `${title}: what each hand wants`),
    el("thead", "", el("tr", "", th("col", "col-stat", "Stat"), ...heads, th("col", "col-num", "Item"))),
    ...groups.map((g) => el("tbody", "", ...g.map(line))),
  );
  return [rows.length ? table : null, ...hands.map(missingLine)].filter(Boolean);
}

/** "Main hand 3 of 7 · missing Added Physical Damage 16, …": what one hand wants and the item lacks. */
function missingLine(r) {
  const missing = r.rows.filter((x) => x.status === "missing").sort((a, b) => rowRank(a) - rowRank(b));
  const line = el("p", "line hand-missing", el("span", "hand-name", place(r.slot)), ` ${r.matched} of ${r.total}`);
  if (!missing.length) return line;
  line.append(el("span", "sep", "·"), el("span", missing.every((x) => x.requirement.priority === "nice") ? "" : "bad", "missing "));
  missing.forEach((x, i) => {
    const { name, unit } = statLabel(x.requirement);
    const want = wanted(x.requirement, unit);
    const notes = [x.requirement.priority === "nice" ? "optional" : "", x.craftable ? `bench craft: ${x.craftable}` : ""].filter(Boolean).join(", ");
    line.append(i ? ", " : "", el("span", "hand-stat", name.replace(/#%?\s?/g, "")), want === "any" ? "" : ` ${want}`, notes ? ` (${notes})` : "");
  });
  return line;
}

function guideSection(p) {
  const best = p.results[0];
  const s = el("section", "sec col-guide");
  const custom = best.target.source === "custom";
  const title = custom ? "Your targets" : "Guide";
  const hands = guideHands(p);
  const each = hands && !sameMatch(hands) ? hands : null;
  const meta = each ? null : el("span", "sec-meta", ...matchCount(best, hands ? " in either hand" : ""));
  s.append(el("h2", "sec-head", el("span", "sec-title", title), p.loadout && !custom && !p.noGuide ? el("span", "sec-sub", p.loadout) : null, meta));

  // A slot the player is hunting (Guide gap): this item has what their own lacks.
  if (p.hunt) {
    const h = p.hunt;
    const text = h.matched >= h.total ? `Closes a gap you're tracking (${h.title}, ${h.worth})` : `Has ${h.matched} of ${h.total} mods you're tracking (${h.title}, ${h.worth})`;
    s.append(el("p", "line hunt", svg("check", "icon sm ok"), text));
  }
  // A guide with two weapons wants something else in each hand: the item against both, in one table.
  // A unique has no stats to line up, so then each hand has its own lines.
  if (each && each.every((r) => !r.target.unique && r.rows.length)) {
    for (const r of each) if (!r.itemLevelOk && r.target.minItemLevel) s.append(el("p", "line warn", `${place(r.slot)}: item level ${r.item.itemLevel ?? "?"}, ${r.target.minItemLevel}+ wanted.`));
    s.append(...handsTable(each, title));
  } else if (each) for (const r of each) s.append(el("div", "hand", el("h3", "hand-head", el("span", "hand-name", place(r.slot)), el("span", "sec-meta", ...matchCount(r))), ...guideMatch(r, `${title}, ${place(r.slot).toLowerCase()}`, custom)));
  else s.append(...guideMatch(best, title, custom));

  // For crafters: room left for a bench craft.
  const a = best.affixes;
  if (a && (a.maxPrefixes || a.maxSuffixes)) {
    const open = [a.openPrefixes ? plural(a.openPrefixes, "prefix") : "", a.openSuffixes ? plural(a.openSuffixes, "suffix") : ""].filter(Boolean).join(" · ");
    s.append(el("div", "affixes", el("span", "affixes-label", "Open affixes"), el("span", `affixes-val${open ? "" : " none"}`, open || "None")));
  }
  return s;
}

function guideNoteSection(p) {
  const s = el("section", "sec col-guide");
  s.append(el("h2", "sec-head", el("span", "sec-title", "Guide"), el("span", "sec-meta", p.guideNote ? "no slot" : "none")));
  s.append(el("p", "line note", p.guideNote || "No guide imported. Judging by your character alone."));
  return s;
}

// ---- Your character: the rest of what PoB says, only when there's something to say
function characterSection(pob) {
  const s = el("section", "sec col-char");
  const imp = pob.impact;
  const who = pob.comparing === "guide" ? "Guide build" : "Your character";
  if (pob.state === "loading") return null; // the tiles show the wait
  if (pob.state !== "ready" || !imp) {
    s.append(el("h2", "sec-head", el("span", "sec-title", who)));
    const cls = pob.state === "error" ? "warn" : "note";
    s.append(el("p", `line msg ${cls}`, svg(pob.state === "error" ? "warn" : "info", `icon ${cls}`), el("span", "", pob.message || "Path of Building isn't available.")));
    return s;
  }
  if (pob.pair) return null; // all in the table of both hands
  s.append(el("h2", "sec-head", el("span", "sec-title", "Also changes")));
  const before = s.childNodes.length;
  const warnings = imp.warnings.filter(warningShown);
  if (warnings.length) s.append(warningList(warnings));

  // The rest, resistances included, in the guide list's columns.
  const shown = new Set(tileRows(imp));
  const changes = imp.rows.filter((r) => !shown.has(r)).map((r) => ({ delta: r.delta, dir: r.dir, label: r.label, from: r.before === r.after ? r.after : `${r.before} → ${r.after}` }));
  for (const r of imp.resistances ?? []) {
    // A warning that names it already has both numbers.
    if (warnings.some((w) => w.text.startsWith(`${r.name} resistance`))) continue;
    changes.push({ delta: signed(r.after - r.before, "%"), dir: r.dir, label: el("span", `res-name ${RES_CLASS[r.name] || ""}`, `${r.name} resistance`), from: `${r.before}% → ${r.after}%` });
  }
  if (changes.length)
    s.append(ruledList("Also changes", "Before → after", "Change", [el("tbody", "", ...changes.map((c) => el("tr", "", el("td", "col-icon"), th("row", "col-stat", c.label), el("td", "col-ref", c.from), el("td", `col-num ${dirClass(c.dir)}`, c.delta))))]));
  // Nothing beyond the tiles: no section.
  return s.childNodes.length > before ? s : null;
}

// ---- A jewel: every passive tree socket it could go in, best first
/** The guide's other tree jewels in one line ("6 more guide jewels · 0 of 2–4 stats"), or null. */
function guideJewels(p) {
  const rest = (p.results?.slice(1) ?? []).filter((r) => isTreeSocket(r.slot));
  if (rest.length < 2) return null;
  const span = (xs) => (Math.min(...xs) === Math.max(...xs) ? `${xs[0]}` : `${Math.min(...xs)}–${Math.max(...xs)}`);
  return `${rest.length} more guide jewels · ${span(rest.map((r) => r.matched))} of ${span(rest.map((r) => r.total))} stats`;
}

/** Shows every socket up to four, else the best three and a count. */
const SOCKETS_SHOWN = 4;

/** "−4.2%" -> -4.2 (the panel's deltas use a true minus sign). */
const deltaNumber = (d) => parseFloat(String(d).replace("−", "-")) || 0;

/**
 * Each socket the jewel could go in, named by the jewel in it now, best first: the headline DPS
 * change on the right, and under it everything else it changes, however small. For a jewel this
 * stands in for "Also changes" (one socket included), so the panel always says what it's compared with.
 */
function socketsSection(p) {
  const sk = p.pob?.state === "ready" ? p.pob.sockets : undefined;
  if (!sk?.choices.length) return null;
  const one = sk.choices.length === 1;
  const s = el("section", "sec sockets", el("h2", "sec-head", el("span", "sec-title", one ? "Your socket" : "Your sockets"), el("span", "sec-meta", sk.label)));
  const shown = sk.choices.length <= SOCKETS_SHOWN ? sk.choices : sk.choices.slice(0, SOCKETS_SHOWN - 1);
  const list = el("ul", "sock-list");
  for (const c of shown) {
    const name = c.replacing ? `instead of ${c.replacing}` : "in an empty socket";
    const li = el("li", "sock", el("span", "sock-name", name), el("span", `num sock-delta ${dirClass(c.dir)}`, c.dir === 0 ? "±0%" : c.delta));
    li.title = name;
    if (c.problem) li.append(el("p", "sock-problem", svg("warn", "icon sm bad", "Problem"), el("span", "", c.problem)));
    // A resistance the warning already names ("Cold resistance drops below the cap") isn't listed again.
    const changes = (c.changes ?? []).filter((ch) => !(c.problem && / res$/.test(ch.label) && c.problem.startsWith(`${ch.label.replace(/ res$/, "")} resistance`)));
    if (changes.length) {
      const sub = el("p", "sock-changes");
      changes.forEach((ch, i) => {
        if (i) sub.append(el("span", "sep", "·"));
        sub.append(el("span", "sock-change", `${ch.label} `, el("span", `num ${dirClass(ch.dir)}`, ch.delta)));
      });
      li.append(sub);
    }
    list.append(li);
  }
  s.append(list);
  const rest = sk.choices.slice(shown.length);
  if (rest.length) {
    const low = rest.reduce((a, c) => (deltaNumber(c.delta) < deltaNumber(a.delta) ? c : a));
    s.append(el("p", "line sock-more", `${plural(rest.length, "more socket")}, none better (down to ${low.delta} ${sk.label})`));
  }
  const guide = guideJewels(p);
  if (guide) s.append(el("p", "line sock-guide", el("span", "other-slot", "Guide"), guide));
  return s;
}

// ---- Other slots the item also fits (guide and PoB together, one line each)
function otherSlots(p) {
  const bySlot = new Map();
  const hands = guideHands(p);
  // Tree jewels: the guide's other jewels go on one line (in "Which socket" when it's shown).
  const jewels = guideJewels(p);
  const ranked = p.pob?.state === "ready" && p.pob.sockets?.choices.length;
  for (const r of p.results?.slice(1) ?? []) {
    if (jewels && isTreeSocket(r.slot)) continue;
    // Every hand is in the comparison already.
    if (hands?.includes(r) || p.pob?.pair?.some((i) => i.slot === r.slot)) continue;
    bySlot.set(r.slot, [r.target.unique ? r.verdict.label : `guide ${r.matched} of ${r.total}`]);
  }
  if (jewels && !ranked) bySlot.set("Jewel 0", [jewels]);
  for (const o of p.pob?.others ?? []) bySlot.set(o.slot, [...(bySlot.get(o.slot) ?? []), o.summary]);
  if (!bySlot.size) return null;
  const s = el("section", "sec others", el("h2", "sec-head", el("span", "sec-title", "Also fits")));
  for (const [slot, parts] of bySlot) s.append(el("p", "line", el("span", "other-slot", place(slot)), parts.filter(Boolean).join(" · ")));
  return s;
}

function hint(p) {
  const kbd = (k) => el("span", "kbd", k);
  return el("footer", "hint", kbd("Esc"), " closes", el("span", "sep", "·"), kbd(p.hotkey), " checks another item", ...(p.priceHotkey ? [el("span", "sep", "·"), kbd(p.priceHotkey), " shows its price"] : []));
}

function renderResult(p) {
  const frame = el("article", `frame panel${p.pob?.pair ? " two-hands" : ""}`);
  frame.append(head(p));
  // The call and the item's own numbers: one after the other, or stacked beside the guide when wide.
  const lead = el("div", "lead");
  frame.append(lead);
  if (p.verdict) lead.append(verdictBlock(p));
  // The item's own numbers. What it needs is in "Watch out", when the character can't meet it.
  const plate = basePlate(p.item?.facts, { withNeeds: !p.pob?.impact });
  if (plate) lead.append(plate);
  if (p.item?.flags?.includes("Unidentified")) lead.append(el("p", "notice warn", svg("info", "icon sm"), "Unidentified: identify it to see all its stats."));
  frame.append(p.results.length ? guideSection(p) : guideNoteSection(p));
  if (p.pob) {
    // A jewel's sockets list every change themselves (socketsSection), so no "Also changes".
    const c = p.pob.state === "ready" && p.pob.sockets?.choices.length ? null : characterSection(p.pob);
    if (c) frame.append(c);
  }
  else if (p.showHint) frame.append(el("section", "sec col-char", el("p", "line dim", "Add your Path of Building character in PoEssential to see DPS and life changes too.")));
  const sockets = socketsSection(p);
  if (sockets) frame.append(sockets);
  const others = otherSlots(p);
  if (others) frame.append(others);
  if (p.showHint) frame.append(hint(p));
  return frame;
}

function renderMessage(p) {
  const frame = el("article", "frame panel");
  frame.append(el("header", "head", el("div", "head-line", svg("diamond", "icon sm chrome"), el("span", "item-name", p.title))));
  frame.append(el("p", "message", p.message));
  const kbd = (k) => el("span", "kbd", k);
  // `which`: "price" when the price check's key was pressed.
  if (p.which === "price" && p.hotkey) frame.append(el("footer", "hint", kbd("Esc"), " closes", el("span", "sep", "·"), kbd(p.hotkey), " prices another item"));
  else frame.append(el("footer", "hint", kbd("Esc"), " or move the mouse away to close"));
  return frame;
}

let current = null;
/** Two columns (guide | character), when one column would be taller than the screen. */
let wide = false;

function render(isNew = false) {
  if (current.kind === "price") {
    showPrice(root, current, isNew, (height, room) => window.poeOverlay?.resize(height, room));
    announce(current);
    return;
  }
  leavePrice();
  const frame = current.kind === "result" ? renderResult(current) : renderMessage(current);
  frame.classList.toggle("wide", wide && current.kind === "result");
  root.replaceChildren(frame);
  announce(current);
  // Measure right away: a hidden window gets no animation frames. scrollHeight is the full
  // height even when the window is shorter (the panel then scrolls, as a last resort).
  window.poeOverlay?.resize(frame.scrollHeight + 2);
}

/** The call in one sentence, in a live region that outlives the panel's redraws. */
function announce(p) {
  const box = document.getElementById("status");
  const text = p.kind === "price" ? priceSentence(p) : p.kind === "result" ? (p.verdict && p.verdict.action !== "pending" ? `${p.item?.name ?? "Item"}: ${p.verdict.title}. ${p.verdict.reason}` : "") : `${p.title}. ${p.message}`;
  if (box && box.textContent !== text) box.textContent = text;
}

function show(payload) {
  current = payload;
  wide = false; // every new item starts as one column
  render(true);
}

window.poeOverlay?.onShow(show);
// Fonts load on first use, so the first panel would be measured with a wider stand-in font and get a
// window too tall for it. Load them now, and measure again if a panel was quicker.
Promise.allSettled([...document.fonts].map((f) => f.load())).then(() => current && current.kind !== "price" && render()); // the price check waits for its own
window.poeOverlay?.onUpdate((u) => {
  if (current && u.requestId === current.requestId) {
    current = u.price ? { ...current, price: u.price } : { ...current, pob: u.pob, ...(u.verdict ? { verdict: u.verdict } : {}) };
    render();
  }
});
// The main process widened the window: lay out in two columns once the new width applies.
window.poeOverlay?.onLayout((l) => {
  if (!current || l.requestId !== current.requestId) return;
  wide = !!l.wide;
  const apply = () => render();
  if (window.innerWidth === l.width) apply();
  else {
    const t = setTimeout(apply, 150);
    window.addEventListener("resize", () => (clearTimeout(t), apply()), { once: true });
  }
});
