// Draws the Guide Check panel. Item text comes from the game/clipboard, so everything is
// inserted with textContent (never innerHTML).

const root = document.getElementById("root");

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const fmt = (n) => (n === undefined || n === null ? "" : Number.isInteger(n) ? String(n) : n.toFixed(1));
const ICON = { match: ["✓", "ok"], partial: ["!", "warn"], missing: ["✗", "bad"] };
const LEVEL_CLASS = { strong: "ok", unique: "ok", usable: "warn", weak: "bad", "other-item": "bad" };
const rarityClass = (r) => ({ RARE: "rare", UNIQUE: "unique", RELIC: "unique", MAGIC: "magic" })[r] || "normal";
const named = (name, base) => (base && base !== name ? `${name}, ${base}` : name);

function header(title, sub) {
  const h = el("div", "frame-head");
  h.append(el("div", "frame-title sc", title));
  if (sub) h.append(el("div", "frame-sub", sub));
  return h;
}

function renderResult(p) {
  const best = p.results[0];
  const frame = el("div", "frame");
  frame.append(header("Guide Check", `${best.slot} · ${p.loadout}`));

  const v = el("div", "verdict");
  const level = LEVEL_CLASS[best.verdict.level] || "note";
  const score = best.target.unique ? (best.uniqueMatch ? "✓" : "✗") : `${best.matched}/${best.total}`;
  v.append(el("div", `score ${level}`, score));
  const vt = el("div");
  vt.append(el("div", `label ${level}`, best.verdict.label), el("div", "detail", best.verdict.detail));
  v.append(vt);
  frame.append(v);

  const items = el("div", "items");
  const g = best.target.guideItem;
  if (g) {
    const line = el("div");
    line.append("Guide: ", el("span", rarityClass(g.rarity), named(g.name, g.baseType)));
    items.append(line);
  }
  const mine = el("div");
  mine.append("Yours: ", el("span", rarityClass(best.item.rarity), named(best.item.name, best.item.baseType)));
  if (best.item.itemLevel) mine.append(` · ilvl ${best.item.itemLevel}`);
  if (best.base === "different") mine.append(el("span", "warn", " · different base"));
  items.append(mine);
  frame.append(items);

  if (best.rows.length) {
    const rows = el("div", "rows");
    for (const r of best.rows) {
      const req = r.requirement;
      const row = el("div", `row ${r.status}`);
      const [icon, cls] = ICON[r.status];
      row.append(el("span", `icon ${cls}`, icon));
      const mid = el("div");
      mid.append(el("div", "stat", req.label));
      const meta = [
        r.tier ? `T${r.tier}${r.tierCount ? ` of ${r.tierCount}` : ""}` : "",
        r.affix || "",
        r.craftable ? `bench-craftable as ${r.craftable}` : "",
        req.priority === "nice" && !req.range ? "nice-to-have" : "",
      ].filter(Boolean);
      if (meta.length) mid.append(el("div", "meta", meta.join(" · ")));
      if (r.rollQuality !== undefined) {
        const bar = el("div", "bar");
        const fill = el("div");
        fill.style.width = `${Math.round(r.rollQuality * 100)}%`;
        bar.append(fill);
        mid.append(bar);
      }
      row.append(mid);
      const want = req.range ? `(${fmt(req.range.min)}–${fmt(req.range.max)})` : req.min !== undefined ? `${fmt(req.min)}+` : "";
      const have = r.value !== undefined ? fmt(r.value) : "missing";
      row.append(el("span", `val ${cls}`, want ? `${have} / ${want}` : have));
      rows.append(row);
    }
    frame.append(rows);
  }

  if (best.extras.length) {
    const s = el("div", "section");
    s.append(el("h3", "", "Not in guide"));
    for (const e of best.extras) {
      const line = el("div");
      line.append(el("span", "extra", e.text));
      const meta = [e.affix, e.tier ? `T${e.tier}` : "", e.crafted ? "crafted" : ""].filter(Boolean).join(" · ");
      if (meta) line.append(el("span", "dim", `  ${meta}`));
      s.append(line);
    }
    frame.append(s);
  }

  if (best.affixes && (best.affixes.maxPrefixes || best.affixes.maxSuffixes)) {
    const a = best.affixes;
    const open = [
      a.openPrefixes ? `${a.openPrefixes} open prefix${a.openPrefixes > 1 ? "es" : ""}` : "",
      a.openSuffixes ? `${a.openSuffixes} open suffix${a.openSuffixes > 1 ? "es" : ""}` : "",
    ].filter(Boolean).join(", ") || "no open affixes";
    const s = el("div", "section");
    s.append(el("h3", "", "Crafting room"));
    s.append(el("div", "note", `${a.prefixes}/${a.maxPrefixes} prefixes · ${a.suffixes}/${a.maxSuffixes} suffixes → ${open}`));
    frame.append(s);
  }

  if (p.results.length > 1) {
    const o = el("div", "others");
    o.append(el("span", "sc", "Other slots: "));
    o.append(p.results.slice(1).map((r) => `${r.slot} — ${r.target.unique ? r.verdict.label : `${r.matched}/${r.total} ${r.verdict.label}`}`).join(" · "));
    frame.append(o);
  }

  const foot = el("div", "foot");
  foot.append(el("span", "", "Hover to keep open"), el("span", "", "Esc or move away to close"), el("span", "", `${p.hotkey} on another item`));
  frame.append(foot);
  return frame;
}

function renderMessage(p) {
  const frame = el("div", "frame");
  frame.append(header(p.title));
  frame.append(el("div", "message", p.message));
  return frame;
}

/** "Your character · if equipped": Path of Building's numbers for the player's own build. */
function renderPob(pob) {
  const frame = el("div", "frame pob");
  const imp = pob.impact;
  const sub = imp ? `${imp.slot}${imp.replacing ? ` · replacing ${imp.replacing}` : ""}` : pob.character || "";
  frame.append(header("Your character · if equipped", sub));
  if (pob.state !== "ready" || !imp) {
    frame.append(el("div", `message ${pob.state === "error" ? "bad" : ""}`, pob.message || "Calculating with Path of Building…"));
    return frame;
  }
  const rows = el("div", "rows");
  for (const r of imp.rows) {
    const row = el("div", "prow");
    const cls = r.dir > 0 ? "ok" : r.dir < 0 ? "bad" : "dim";
    row.append(el("span", r.dir === 0 ? "dim" : "stat", r.label));
    row.append(el("span", r.dir === 0 ? "dim val" : "val", r.before === r.after ? r.after : `${r.before} → ${r.after}`));
    row.append(el("span", `delta ${cls}`, r.delta));
    rows.append(row);
  }
  frame.append(rows);
  if (imp.warnings.length) {
    const w = el("div", "section");
    for (const warn of imp.warnings) {
      const line = el("div", warn.bad ? "warn" : "note");
      line.append(el("span", "", warn.bad ? "⚠ " : "✓ "), warn.text);
      w.append(line);
    }
    frame.append(w);
  }
  if (pob.others?.length) {
    const o = el("div", "others");
    o.append(el("span", "sc", "Other slots: "), pob.others.map((x) => `${x.slot}: ${x.summary}`).join(" · "));
    frame.append(o);
  }
  return frame;
}

let current = null;

function show(payload) {
  current = payload;
  const parts = [payload.kind === "result" ? renderResult(payload) : renderMessage(payload)];
  if (payload.pob) parts.push(renderPob(payload.pob));
  root.replaceChildren(...parts);
  // Measure right away: a hidden window gets no animation frames, so waiting for one would
  // mean the panel is never shown again after the first time it was hidden.
  window.poeOverlay?.resize(root.getBoundingClientRect().height + 2);
}

window.poeOverlay?.onShow(show);
window.poeOverlay?.onUpdate((u) => {
  if (current && u.requestId === current.requestId) show({ ...current, pob: u.pob });
});
