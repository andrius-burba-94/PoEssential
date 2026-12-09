// The PoEssential panel: one frame, one verdict (keep / craft / maybe / skip), then the guide
// match and what Path of Building says the item does to your character.
// Item text comes from the game/clipboard, so everything is inserted with textContent.
import { fmt, rarityClass, rollSpan, statLabel } from "./format.js";
import { svg } from "./icons.js";

const root = document.getElementById("root");

function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== undefined && c !== null && c !== false) e.append(c);
  return e;
}

const ROW = {
  match: { icon: "check", cls: "ok", label: "Matches" },
  partial: { icon: "below", cls: "warn", label: "Below the target" },
  missing: { icon: "cross", cls: "bad", label: "Missing" },
};
const RES_CLASS = { Fire: "fire", Cold: "cold", Lightning: "lightning", Chaos: "chaos" };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("x") ? "es" : "s"}`;

// ---- Head: what you copied, and which guide gear it's judged against
function head(p) {
  const h = el("header", "head");
  h.append(svg("diamond", "icon sm chrome"));
  const name = p.item ? el("span", `item-name ${rarityClass(p.item.rarity)}`, p.item.name) : el("span", "item-name", "Item");
  h.append(name);
  const best = p.kind === "result" ? p.results?.[0] : undefined;
  const slot = best?.slot ?? p.pob?.impact?.slot;
  const where = [slot, p.noGuide ? "your character" : p.loadout].filter(Boolean).join(" · ");
  if (where) h.append(el("span", "where", where));
  return h;
}

/** Item level, quality, sockets and status (corrupted, influences…) under the head. */
function facts(p) {
  const it = p.item;
  if (!it) return null;
  const line = el("p", "facts");
  const add = (node) => {
    if (line.childNodes.length) line.append(el("span", "sep", "·"));
    line.append(node);
  };
  if (it.itemLevel !== undefined) add(`Item level ${it.itemLevel}`);
  if (it.quality) add(`Quality ${it.quality}%`);
  if (it.sockets) add(`Sockets ${it.sockets}`);
  for (const f of it.flags ?? []) add(el("span", /Corrupted|Mirrored/.test(f) ? "bad" : /Unidentified/.test(f) ? "warn" : "note", f));
  return line.childNodes.length ? line : null;
}

// ---- The verdict: the one thing to read in a second
function verdictBlock(v) {
  const b = el("section", `verdict ${v.tone}`);
  b.setAttribute("aria-live", "polite");
  b.append(svg(v.action, `icon xl ${v.tone}`));
  const words = el("div", "verdict-words", el("div", "verdict-title", v.title), el("div", "verdict-reason", v.reason));
  b.append(words);
  return b;
}

// ---- Guide: which of the guide's stats the item has
function guideSection(p) {
  const best = p.results[0];
  const s = el("section", "sec col-guide");
  const t = best.target;
  const count = t.unique
    ? best.uniqueMatch
      ? "same unique"
      : "different item"
    : `${best.matched} of ${best.total}`;
  const custom = t.source === "custom";
  s.append(el("h2", "sec-head", el("span", "", custom ? "Your targets" : "Guide"), el("span", "sec-meta", count)));

  if (t.guideItem && (t.unique || best.verdict.level === "other-item")) {
    const g = t.guideItem;
    s.append(el("p", "line", "Guide item: ", el("span", rarityClass(g.rarity), g.baseType && g.baseType !== g.name ? `${g.name}, ${g.baseType}` : g.name)));
  } else if (t.unique && custom) {
    s.append(el("p", "line", "Wanted: ", el("span", "unique", t.unique)));
  }
  if (best.base === "different" && t.baseTypes?.length) {
    s.append(el("p", "line note", `Different base from ${custom ? "your" : "the guide's"} ${t.baseTypes.join(" / ")}.`));
  }
  if (!best.itemLevelOk && t.minItemLevel) {
    s.append(el("p", "line warn", `Item level ${best.item.itemLevel ?? "?"}; you asked for ${t.minItemLevel}+.`));
  }
  // How high the base defences rolled, against the guide's item when it has the same base.
  if (best.baseRolls?.length) {
    const guideRolls = best.base !== "different" ? t.guideItem?.baseRolls ?? [] : [];
    const line = el("p", "line note", el("span", "dim", "Base roll: "));
    best.baseRolls.forEach((r, i) => {
      if (i) line.append(", ");
      line.append(`${r.label} `, rollSpan(r.pct, "How high the base defence rolled (0% worst, 100% best)"));
      const g = guideRolls.find((x) => x.kind === r.kind);
      if (g) line.append(el("span", "dim", " · guide "), rollSpan(g.pct));
    });
    s.append(line);
  }

  if (best.rows.length) {
    const list = el("ul", "rows");
    for (const r of best.rows) {
      const k = ROW[r.status];
      const req = r.requirement;
      const li = el("li", `row ${r.status}`);
      li.append(svg(k.icon, `icon ${k.cls}`, k.label));
      const { name, unit } = statLabel(req);
      const label = el("span", "row-label", name);
      label.title = req.label;
      const meta = [r.tier ? `T${r.tier}` : "", r.affix || "", req.priority === "nice" && !req.range ? "nice to have" : ""].filter(Boolean).join(" ");
      // Below the guide's roll, but within the tiers the player allows.
      if (r.near) li.title = `Below the guide's ${fmt(req.min)}${statLabel(req).unit}, but within ${r.near.tiers} tier${r.near.tiers === 1 ? "" : "s"} of it${r.near.guideTier ? ` (the guide's roll is tier ${r.near.guideTier})` : ""}.`;
      const mid = el("div", "row-main", label, meta ? el("span", "row-meta", meta) : null);
      // Unique rolls: how close to the best roll, coloured.
      if (r.rollQuality !== undefined) mid.append(" ", rollSpan(r.rollQuality, "Roll quality (0% worst, 100% best)"));
      if (r.status === "missing" && r.craftable) mid.append(el("div", "row-sub", `Bench-craftable (${r.craftable})`));
      li.append(mid);
      const want = req.range ? `${fmt(req.range.min)}–${fmt(req.range.max)}${unit}` : req.min !== undefined ? `${fmt(req.min)}${unit}+` : "";
      const have = r.value !== undefined ? `${fmt(r.value)}${unit}` : "none";
      const val = r.near ? `${have} · guide ${fmt(req.min)}${unit}, ok` : want ? `${have} · need ${want}` : have;
      li.append(el("span", `row-val ${k.cls}`, val));
      list.append(li);
    }
    s.append(list);
  }

  if (best.extras?.length) {
    s.append(el("p", "line note", el("span", "dim", "Also on it: "), best.extras.map((e) => e.text).join(", ")));
  }
  const a = best.affixes;
  if (a && (a.maxPrefixes || a.maxSuffixes)) {
    const open = [a.openPrefixes ? plural(a.openPrefixes, "prefix") : "", a.openSuffixes ? plural(a.openSuffixes, "suffix") : ""].filter(Boolean).join(", ");
    s.append(el("p", "line note", el("span", "dim", "Open: "), open || "no open affixes"));
  }
  return s;
}

function guideNoteSection(p) {
  const s = el("section", "sec col-guide");
  s.append(el("h2", "sec-head", el("span", "", "Guide"), el("span", "sec-meta", p.guideNote ? "no slot" : "none")));
  s.append(el("p", "line note", p.guideNote || "No guide imported. Judging by your character alone."));
  return s;
}

// ---- Your character: what PoB says changes if you equip it
function characterSection(pob) {
  const s = el("section", "sec col-char");
  const imp = pob.impact;
  const right = imp?.replacing ? `replaces ${imp.replacing}` : pob.comparing === "guide" ? "" : pob.character || "";
  // Whose numbers: the player's character, or the guide build when there's no character.
  const who = pob.comparing === "guide" ? "Guide build" : "Your character";
  const title = el("span", "", who, pob.mainSkill ? el("span", "sec-skill", ` · ${pob.mainSkill}`) : null);
  if (pob.mainSkill) title.title = `DPS is for ${pob.mainSkill}, the build's main skill in Path of Building`;
  s.append(el("h2", "sec-head", title, right ? el("span", "sec-meta", right) : null));

  if (pob.state === "loading") {
    const sk = el("div", "skeleton");
    sk.setAttribute("aria-label", pob.message || "Calculating with Path of Building");
    // Roughly the height of a typical answer (4 stat rows, resistances, a warning), so the
    // panel barely grows when the numbers arrive.
    for (let i = 0; i < 4; i++) sk.append(el("div", "sk-row", el("span", "sk sk-a"), el("span", "sk sk-b"), el("span", "sk sk-c")));
    sk.append(el("div", "sk-chips", el("span", "sk sk-chip"), el("span", "sk sk-chip")));
    s.append(sk, el("p", "line dim", pob.message || "Calculating with Path of Building…"), el("p", "line sk-gap"));
    return s;
  }
  if (pob.state !== "ready" || !imp) {
    const cls = pob.state === "error" ? "warn" : "note";
    s.append(el("p", `line msg ${cls}`, svg(pob.state === "error" ? "warn" : "info", `icon ${cls}`), el("span", "", pob.message || "Path of Building isn't available.")));
    return s;
  }

  if (imp.rows.length) {
    const t = el("table", "impact");
    const body = el("tbody");
    for (const r of imp.rows) {
      const cls = r.dir > 0 ? "ok" : r.dir < 0 ? "bad" : "dim";
      body.append(el("tr", "", el("th", "", r.label), el("td", "num", r.before === r.after ? r.after : `${r.before} → ${r.after}`), el("td", `num delta ${cls}`, r.delta)));
    }
    t.append(body);
    s.append(t);
  } else {
    s.append(el("p", "line note", "No change to DPS, life or defences."));
  }

  if (imp.resistances?.length) {
    const chips = el("div", "chips");
    for (const r of imp.resistances) {
      const c = el("span", `chip ${RES_CLASS[r.name] || ""}`);
      c.append(el("span", "chip-name", r.name), el("span", "num", `${r.before}% → ${r.after}%`), svg(r.dir > 0 ? "up" : "below", `icon sm ${r.dir > 0 ? "ok" : "bad"}`, r.dir > 0 ? "up" : "down"));
      chips.append(c);
    }
    s.append(chips);
  }
  if (imp.unchanged?.length) s.append(el("p", "line dim", `Unchanged: ${imp.unchanged.join(", ")}`));

  const warnings = imp.warnings.filter((w) => w.bad || imp.warnings.length === 1 || !/requirements still met/.test(w.text));
  if (warnings.length) {
    const list = el("ul", "warnings");
    for (const w of warnings) {
      const icon = w.bad ? svg("warn", "icon warn", "Problem") : w.fix ? svg("craft", "icon warn", "Craftable") : w.info ? svg("info", "icon dim") : svg("check", "icon ok");
      list.append(el("li", w.bad ? "warn" : w.fix ? "fix" : "note", icon, el("span", "", w.text)));
    }
    s.append(list);
  }
  return s;
}

// ---- Other slots the item also fits (guide and PoB together, one line each)
function otherSlots(p) {
  const bySlot = new Map();
  for (const r of p.results?.slice(1) ?? []) bySlot.set(r.slot, [r.target.unique ? r.verdict.label : `guide ${r.matched} of ${r.total}`]);
  for (const o of p.pob?.others ?? []) bySlot.set(o.slot, [...(bySlot.get(o.slot) ?? []), o.summary]);
  if (!bySlot.size) return null;
  const s = el("section", "sec others");
  for (const [slot, parts] of bySlot) s.append(el("p", "line note", el("span", "dim", `${slot}: `), parts.filter(Boolean).join(" · ")));
  return s;
}

function hint(p) {
  const kbd = (k) => el("span", "kbd", k);
  return el("footer", "hint", "Hover to keep open", el("span", "sep", "·"), kbd("Esc"), " closes", el("span", "sep", "·"), kbd(p.hotkey), " on another item");
}

function renderResult(p) {
  const frame = el("article", "frame panel");
  frame.append(head(p), el("hr", "rule"));
  if (p.verdict) frame.append(verdictBlock(p.verdict));
  const f = facts(p);
  if (f) frame.append(f);
  if (p.item?.flags?.includes("Unidentified")) frame.append(el("p", "facts warn", "Unidentified: identify it to see all its stats."));
  frame.append(p.results.length ? guideSection(p) : guideNoteSection(p));
  if (p.pob) frame.append(characterSection(p.pob));
  else if (p.showHint) frame.append(el("section", "sec col-char", el("p", "line dim", "Add your Path of Building character in Settings to see DPS and life changes too.")));
  const others = otherSlots(p);
  if (others) frame.append(others);
  if (p.showHint) frame.append(hint(p));
  return frame;
}

function renderMessage(p) {
  const frame = el("article", "frame panel");
  frame.append(el("header", "head", svg("diamond", "icon sm chrome"), el("span", "item-name", p.title)), el("hr", "rule"));
  frame.append(el("p", "message", p.message));
  frame.append(el("footer", "hint", el("span", "kbd", "Esc"), " or move the mouse away to close"));
  return frame;
}

let current = null;
/** Two columns (guide | character), when one column would be taller than the screen. */
let wide = false;

function render() {
  const frame = current.kind === "result" ? renderResult(current) : renderMessage(current);
  frame.classList.toggle("wide", wide && current.kind === "result");
  root.replaceChildren(frame);
  // Measure right away: a hidden window gets no animation frames. scrollHeight is the full
  // height even when the window is shorter (the panel then scrolls, as a last resort).
  window.poeOverlay?.resize(frame.scrollHeight + 2);
}

function show(payload) {
  current = payload;
  wide = false; // every new item starts as one column
  render();
}

window.poeOverlay?.onShow(show);
window.poeOverlay?.onUpdate((u) => {
  if (current && u.requestId === current.requestId) {
    current = { ...current, pob: u.pob, ...(u.verdict ? { verdict: u.verdict } : {}) };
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
