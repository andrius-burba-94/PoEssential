// The Patch impact window (docs/spec-patch-impact.md): what Path of Building's last update did to
// the character or the guide build, with each changed definition's own number. Text only.
import { el, infoTip, watchScroll } from "./ui.js";
import { svg } from "./icons.js";

const api = window.poePatch;
const root = document.getElementById("patch-root");

let status = { state: "idle" };
let ready = { ok: false, sources: {} };
let source;
let pinned;

const MINUS = "−";
function compact(n) {
  if (n < 0) return `${MINUS}${compact(-n)}`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return n >= 100 ? Math.round(n).toLocaleString("en-US") : String(Math.round(n * 10) / 10);
}
function pct(p) {
  const a = Math.abs(p);
  return `${p > 0 ? "+" : p < 0 ? MINUS : ""}${a >= 10 ? a.toFixed(0) : a.toFixed(1)}%`;
}
const signed = (n) => `${n > 0 ? "+" : n < 0 ? MINUS : ""}${compact(Math.abs(n))}`;
function change(text, dir) {
  const s = el("span", `d ${dir > 0 ? "up" : dir < 0 ? "down" : ""}`);
  if (dir) s.append(svg(dir > 0 ? "up" : "below", "icon tri"));
  s.append(text);
  return s;
}

const KIND = { skill: ["book", "Skill"], base: ["weapon", "Item base"], unique: ["diamond", "Unique"], passive: ["tree", "Passive"], misc: ["cog", "Game numbers"], removed: ["tree", "Passive tree"] };
/** The number a line leads with: DPS, else EHP, else life. */
function lead(d, r) {
  if (Math.abs(d.dpsPct) >= 0.1) return [`${pct(d.dpsPct)} ${r.dpsLabel}`, Math.sign(d.dpsPct)];
  if (Math.abs(d.ehpPct) >= 0.1) return [`${pct(d.ehpPct)} EHP`, Math.sign(d.ehpPct)];
  return [`${signed(d.life)} Life`, Math.sign(d.life)];
}

function head(r) {
  const again = el("button", "btn sm", svg("undo", "icon"), "Run again");
  again.type = "button";
  again.addEventListener("click", () => void run(true));
  const both = ready.sources.character && ready.sources.guide;
  const seg = both ? sourceSwitch() : null;
  return el("section", "gap-head plate",
    el("div", "gap-who",
      el("p", "pt-versions", `Path of Building ${r.oldVersion}`, el("span", "arrow", "→"), r.newVersion),
      el("p", "muted small", `${r.source === "guide" ? "The guide build" : "Your character"}: ${r.label}`),
    ),
    seg, again,
  );
}

function sourceSwitch() {
  const seg = el("div", "seg pt-source", ...[["character", "My character"], ["guide", "The guide build"]].map(([k, label]) => {
    const b = el("button", "seg-btn", label);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", source === k ? "true" : "false");
    b.addEventListener("click", () => {
      if (source === k) return;
      source = k;
      pinned = undefined;
      void run(false);
    });
    return b;
  }));
  seg.setAttribute("role", "radiogroup");
  seg.setAttribute("aria-label", "Numbers are for");
  return seg;
}

function totals(r) {
  const rows = [[r.dpsLabel, r.dpsKey, r.total.dpsPct], ["Life", "Life", r.total.lifePct], ["EHP", "TotalEHP", r.total.ehpPct]];
  const table = el("table", "gap-totals");
  table.append(el("thead", null, el("tr", null, el("th"), el("th", null, r.oldVersion), el("th", null, r.newVersion), el("th", null, "Change"))));
  const body = el("tbody");
  for (const [label, key, p] of rows) {
    body.append(el("tr", null, el("th", null, label), el("td", null, compact(r.totals.before[key] ?? 0)), el("td", null, compact(r.totals.after[key] ?? 0)), el("td", null, change(pct(p), Math.sign(Math.round(p * 10))))));
  }
  table.append(body);
  return el("section", "gap-card plate", el("h2", "gap-h", "What this update did"), table);
}

function lineRow(line, r) {
  const [text, dir] = lead(line.delta, r);
  const [icon, kind] = KIND[line.kind] ?? ["diamond", ""];
  const row = el("button", `gap-line${pinned === line.id ? " pinned" : ""}`,
    svg(icon, "icon kind"),
    el("span", "gl-text", el("span", "gl-title", line.name), el("span", "gl-sub", kind)),
    el("span", "gl-num", change(text, dir)),
  );
  row.type = "button";
  row.setAttribute("aria-pressed", pinned === line.id ? "true" : "false");
  row.addEventListener("mouseenter", () => showDetail(line));
  row.addEventListener("focus", () => showDetail(line));
  row.addEventListener("click", () => {
    pinned = pinned === line.id ? undefined : line.id;
    render();
  });
  return row;
}

const STATS = (r) => [[r.dpsKey, r.dpsLabel], ["Life", "Life"], ["EnergyShield", "Energy Shield"], ["TotalEHP", "EHP"], ["FireResist", "Fire res."], ["ColdResist", "Cold res."], ["LightningResist", "Lightning res."], ["ChaosResist", "Chaos res."], ["Armour", "Armour"], ["Evasion", "Evasion"], ["Spirit", "Spirit"]];

function detail(line, r) {
  if (!line) return el("div", "gap-detail-empty muted", "Hover a change to see what it was and what it does to your numbers. Click to keep it here.");
  const box = el("div", "gap-detail-body", el("h3", "gd-title", line.name));
  const table = el("table", "gd-stats");
  for (const [key, label] of STATS(r)) {
    const b = line.before[key], a = line.after[key];
    if (b === undefined && a === undefined) continue;
    if (Math.abs((a ?? 0) - (b ?? 0)) < Math.max(0.05, Math.abs(b ?? 0) * 0.0005)) continue;
    table.append(el("tr", null, el("th", null, label), el("td", null, compact(b ?? 0)), el("td", "arrow", "→"), el("td", null, compact(a ?? 0)), el("td", null, change(signed((a ?? 0) - (b ?? 0)), Math.sign((a ?? 0) - (b ?? 0))))));
  }
  if (table.childElementCount) box.append(el("h4", "gd-h", line.kind === "removed" ? "Without them (in the old version)" : "Old version → now"), table);
  // What changed, as Path of Building's data says it: under the numbers, folded for data definitions.
  if (line.changes.length) {
    const cut = (s) => (s.length > 160 ? `${s.slice(0, 157)}…` : s);
    const ul = el("ul", "pt-change");
    for (const c of line.changes.slice(0, 6)) {
      if (c.old !== undefined) ul.append(el("li", null, el("span", "was", MINUS), el("code", null, cut(c.old))));
      if (c.new !== undefined) ul.append(el("li", null, el("span", "now", "+"), el("code", null, cut(c.new))));
    }
    if (line.kind === "removed") box.append(el("h4", "gd-h", "Passives your build had"), ul);
    else if (line.kind === "passive") box.append(el("h4", "gd-h", "What changed in its stats"), ul);
    else box.append(el("details", "pt-raw", el("summary", null, "What changed in Path of Building's data"), ul));
  }
  return box;
}

function showDetail(line) {
  if (pinned) return;
  const panel = document.getElementById("patch-detail");
  if (panel && status.report) panel.replaceChildren(detail(line, status.report));
}

function lines(r) {
  const body = el("div", "gap-list scroll-panel");
  if (!r.lines.length) body.append(el("p", "muted gap-none", "None of the changes this update made to Path of Building's data moves your numbers."));
  for (const l of r.lines) body.append(lineRow(l, r));
  queueMicrotask(() => watchScroll(body));
  const aside = el("aside", "gap-detail", detail(r.lines.find((l) => l.id === pinned), r));
  aside.id = "patch-detail";
  return el("section", "gap-card plate gap-main",
    el("header", "gap-main-head", el("h2", "gap-h", "Each change on its own")),
    el("div", "gap-split", body, aside),
  );
}

function other(r) {
  const o = r.other;
  const bits = [];
  if (Math.abs(o.dpsPct) >= 0.1) bits.push(change(`${pct(o.dpsPct)} ${r.dpsLabel}`, Math.sign(o.dpsPct)));
  if (Math.abs(o.lifePct) >= 0.1) bits.push(change(`${pct(o.lifePct)} Life`, Math.sign(o.lifePct)));
  if (Math.abs(o.ehpPct) >= 0.1) bits.push(change(`${pct(o.ehpPct)} EHP`, Math.sign(o.ehpPct)));
  const card = el("section", "gap-card plate pt-other", el("h2", "gap-h", "Other",
    infoTip("What Other is", [el("p", null, "Path of Building's own calculation changes (code can't be put back one piece at a time), and changes that work together: put back one by one, they add up differently.")])));
  card.append(el("p", null, ...(bits.length ? bits.flatMap((b, i) => (i ? [" · ", b] : [b])) : [el("span", "muted", "Nothing else: the lines above explain the whole change.")])));
  if (r.codeFiles.length) card.append(el("p", "pt-files", `Path of Building's calculation code changed in: ${r.codeFiles.slice(0, 12).join(", ")}${r.codeFiles.length > 12 ? "…" : ""}.`));
  const notes = el("button", "btn sm", svg("book", "icon"), "Path of Building's release notes");
  notes.type = "button";
  notes.addEventListener("click", () => void api.openNotes());
  card.append(notes);
  if (r.noEffect.length) {
    const ul = el("ul", "pt-noeffect");
    for (const n of r.noEffect) ul.append(el("li", null, n.name));
    card.append(el("details", "gap-fold", el("summary", null, `${r.noEffect.length} more change${r.noEffect.length === 1 ? "" : "s"} your build uses, with no effect on your numbers`), ul));
  }
  if (r.errors.length) {
    const ul = el("ul", "gap-notes");
    for (const e of r.errors) ul.append(el("li", "bad", svg("warn", "icon"), e));
    card.append(ul);
  }
  return card;
}

function waiting(s) {
  const bar = el("div", "gap-progress", el("span", null));
  bar.firstChild.style.width = `${Math.round((s.progress ?? 0) * 100)}%`;
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuenow", String(Math.round((s.progress ?? 0) * 100)));
  return el("section", "gap-card plate gap-state", el("h2", "gap-h", "Comparing the two versions"), el("p", null, s.step ?? "Starting Path of Building…"), bar,
    el("p", "muted small", "Your build runs in the old Path of Building, then in the new one, where each change is put back on its own. This takes up to a minute."));
}

function problem(text) {
  return el("section", "gap-card plate gap-state", el("h2", "gap-h", "No report yet"), el("p", null, text));
}

function render() {
  const s = status;
  if (s.state === "running") return root.replaceChildren(waiting(s));
  if (s.state === "error") return root.replaceChildren(problem(s.error ?? "Something went wrong."));
  if (s.state !== "done" || !s.report) return root.replaceChildren(waiting({ step: "Starting…", progress: 0 }));
  const r = s.report;
  // No line to show: a short card instead of an empty list and side panel.
  const each = r.lines.length ? lines(r) : el("section", "gap-card plate", el("h2", "gap-h", "Each change on its own"), el("p", "muted", "None of the changes this update made to Path of Building's data moves your numbers."));
  root.replaceChildren(el("div", "gap-top solo", head(r), totals(r)), each, other(r));
}

async function run(force) {
  const st = await api.status();
  ready = st.ready;
  if (!ready.ok) {
    status = { state: "error", error: ready.reason };
    return render();
  }
  source = source ?? (ready.sources.character ? "character" : "guide");
  status = { state: "running", step: "Starting Path of Building…", progress: 0 };
  render();
  status = await api.run(source, force);
  render();
}

api.onChanged((s) => {
  status = s;
  render();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && pinned) {
    pinned = undefined;
    render();
  }
});
void run(false);
