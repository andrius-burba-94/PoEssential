// The Patch impact report (docs/spec-patch-impact.md): what Path of Building's last update did to
// the character or the guide build, with each changed definition's own number. Mounted in its own
// window (patch-window.js) or in the main window's report dialog (settings.js). Text only.
import { artTile, el, infoTip, watchScroll } from "./ui.js";
import { svg } from "./icons.js";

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

/** Each kind of change: its icon and what it's called in plain words. */
const KIND = {
  skill: ["book", "A skill or support gem"],
  base: ["weapon", "An item base"],
  unique: ["diamond", "A unique item"],
  passive: ["tree", "A passive"],
  misc: ["cog", "The game's own numbers"],
  removed: ["tree", "Passives taken off the tree"],
};
/** The number a line leads with: damage, else EHP, else life. */
function lead(d) {
  if (Math.abs(d.dpsPct) >= 0.1) return [`${pct(d.dpsPct)} damage`, Math.sign(d.dpsPct), Math.abs(d.dpsPct)];
  if (Math.abs(d.ehpPct) >= 0.1) return [`${pct(d.ehpPct)} EHP`, Math.sign(d.ehpPct), Math.abs(d.ehpPct)];
  return [`${signed(d.life)} life`, Math.sign(d.life), Math.abs(d.lifePct)];
}

/**
 * Shows the report in `root`. `api` is window.poePatch (its own window) or poeSettings.patch (the
 * dialog).
 */
export function mountPatch(root, api) {
  root.classList.add("report-app");
  let status = { state: "idle" };
  let ready = { ok: false, sources: {} };
  let source;
  let pinned;

  // ---- The summary band: the versions, the verdict, the three numbers ----

  function verdict(r) {
    const t = r.total;
    const parts = [];
    if (Math.abs(t.dpsPct) >= 0.1) parts.push([t.dpsPct, `${pct(t.dpsPct)} damage`]);
    if (Math.abs(t.lifePct) >= 0.1) parts.push([t.lifePct, `${pct(t.lifePct)} life`]);
    if (Math.abs(t.ehpPct) >= 0.1) parts.push([t.ehpPct, `${pct(t.ehpPct)} EHP`]);
    const whose = r.source === "guide" ? "the guide build" : "your build";
    if (!parts.length) return { tone: "same", title: `This update didn't change ${whose}'s numbers`, sub: r.lines.length ? "Some changes pull up and some down, and they cancel out." : "Nothing it changed moves your damage, life or EHP." };
    const ups = parts.filter(([v]) => v > 0), downs = parts.filter(([v]) => v < 0);
    const list = (xs) => xs.map(([, s]) => s.replace(/^[+−]/, "")).join(" and ");
    if (!downs.length) return { tone: "up", title: `This update gave ${whose} ${list(ups)}`, sub: "" };
    if (!ups.length) return { tone: "down", title: `This update cost ${whose} ${list(downs)}`, sub: "" };
    return { tone: "mixed", title: `This update gave ${whose} ${list(ups)}, and cost ${list(downs)}`, sub: "" };
  }

  function meter(label, before, after, p) {
    const dir = Math.sign(Math.round(p * 10));
    return el("div", `rm${dir > 0 ? " up" : dir < 0 ? " down" : ""}`,
      el("span", "rm-k", label),
      el("span", "rm-v", el("span", "rm-of", `${compact(before)} → `), el("b", null, compact(after))),
      el("span", "rm-words", change(pct(p), dir)),
    );
  }

  function hero(r) {
    const again = el("button", "btn sm", svg("undo", "icon"), "Run again");
    again.type = "button";
    again.addEventListener("click", () => void run(true));
    const both = ready.sources.character && ready.sources.guide;
    const v = verdict(r);
    const mark = el("span", `pt-mark ${v.tone}`, svg(v.tone === "up" ? "up" : v.tone === "down" ? "below" : v.tone === "mixed" ? "maybe" : "check", "icon"));
    return el("section", "report-hero plate",
      el("div", "rh-who",
        el("p", "rh-pair", el("strong", null, `Path of Building ${r.oldVersion}`), el("span", "rh-vs", "→"), el("strong", null, r.newVersion)),
        el("p", "rh-meta", `${r.source === "guide" ? "The guide build" : "Your character"}: ${r.label}`, both ? sourceSwitch() : null, again),
      ),
      el("div", "rh-body",
        el("div", "rh-lead", mark, el("div", null, el("h2", "rh-title", v.title), v.sub ? el("p", "rh-sub", v.sub) : null)),
        el("div", "rh-meters",
          meter("Damage", r.totals.before[r.dpsKey] ?? 0, r.totals.after[r.dpsKey] ?? 0, r.total.dpsPct),
          meter("Life", r.totals.before.Life ?? 0, r.totals.after.Life ?? 0, r.total.lifePct),
          meter("Effective HP", r.totals.before.TotalEHP ?? 0, r.totals.after.TotalEHP ?? 0, r.total.ehpPct),
        ),
      ),
    );
  }

  function sourceSwitch() {
    const seg = el("div", "seg small pt-source", ...[["character", "My character"], ["guide", "The guide build"]].map(([k, label]) => {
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

  // ---- The changes, each on its own ----

  function lineRow(line, best) {
    const [text, dir, size] = lead(line.delta);
    const [icon, kind] = KIND[line.kind] ?? ["diamond", ""];
    const bar = el("span", `rl-bar${dir < 0 ? " down" : ""}`, el("span", null));
    bar.firstChild.style.width = `${Math.max(3, Math.min(100, (size / best) * 100)).toFixed(1)}%`;
    const row = el("button", `rl${pinned === line.id ? " pinned" : ""}`,
      artTile(line.art, svg(icon, "icon kind")),
      el("span", "rl-text", el("span", "rl-title", line.name), el("span", "rl-sub", kind)),
      el("span", "rl-num", change(text, dir), bar),
    );
    row.type = "button";
    row.dataset.id = line.id;
    row.setAttribute("aria-pressed", pinned === line.id ? "true" : "false");
    row.addEventListener("mouseenter", () => showDetail(line));
    row.addEventListener("focus", () => showDetail(line));
    row.addEventListener("click", () => {
      pinned = pinned === line.id ? undefined : line.id;
      render();
    });
    return row;
  }

  const STATS = (r) => [[r.dpsKey, "Damage"], ["Life", "Life"], ["EnergyShield", "Energy shield"], ["TotalEHP", "Effective HP"], ["FireResist", "Fire res."], ["ColdResist", "Cold res."], ["LightningResist", "Lightning res."], ["ChaosResist", "Chaos res."], ["Armour", "Armour"], ["Evasion", "Evasion"], ["Spirit", "Spirit"]];

  function detail(line, r) {
    if (!line) return el("div", "rd-empty", svg("info", "icon"), el("p", null, "Point at a change to see what it was and what it does to your numbers. Click it to keep it here."));
    const [icon, kind] = KIND[line.kind] ?? ["diamond", ""];
    const box = el("div", "rd-body", el("header", "rd-head", artTile(line.art, svg(icon, "icon kind"), "art-tile xl"), el("div", null, el("h3", "rd-title", line.name), el("p", "rd-sub", kind))));
    const table = el("table", "rd-stats");
    for (const [key, label] of STATS(r)) {
      const b = line.before[key], a = line.after[key];
      if (b === undefined && a === undefined) continue;
      if (Math.abs((a ?? 0) - (b ?? 0)) < Math.max(0.05, Math.abs(b ?? 0) * 0.0005)) continue;
      table.append(el("tr", null, el("th", null, label), el("td", null, compact(b ?? 0)), el("td", "arrow", "→"), el("td", null, compact(a ?? 0)), el("td", null, change(signed((a ?? 0) - (b ?? 0)), Math.sign((a ?? 0) - (b ?? 0))))));
    }
    if (table.childElementCount) box.append(el("h4", "rd-h", line.kind === "removed" ? "Your numbers without them (old version → now)" : "Your numbers before → after this change"), table);
    // What changed, as Path of Building's data says it: under the numbers, folded for data definitions.
    if (line.changes.length) {
      const cut = (s) => (s.length > 160 ? `${s.slice(0, 157)}…` : s);
      const ul = el("ul", "pt-change");
      for (const c of line.changes.slice(0, 6)) {
        if (c.old !== undefined) ul.append(el("li", null, el("span", "was", MINUS), el("code", null, cut(c.old))));
        if (c.new !== undefined) ul.append(el("li", null, el("span", "now", "+"), el("code", null, cut(c.new))));
      }
      if (line.kind === "removed") box.append(el("h4", "rd-h", "Passives your build had"), ul);
      else if (line.kind === "passive") box.append(el("h4", "rd-h", "What changed in its stats"), ul);
      else box.append(el("details", "pt-raw", el("summary", null, "What changed in Path of Building's data"), ul));
    }
    return box;
  }

  function showDetail(line) {
    if (pinned) return;
    const panel = root.querySelector(".report-detail");
    if (panel && status.report) panel.replaceChildren(detail(line, status.report));
  }

  function lines(r) {
    const body = el("div", "report-list scroll-panel");
    const best = Math.max(0.1, ...r.lines.map((l) => lead(l.delta)[2]));
    for (const l of r.lines) body.append(lineRow(l, best));
    queueMicrotask(() => watchScroll(body));
    const aside = el("aside", "report-detail", detail(r.lines.find((l) => l.id === pinned), r));
    return el("section", "report-card plate report-main",
      el("header", "rc-head", el("h2", "rc-h", "What changed for your build"), el("span", "rc-meta", "each change put back on its own, biggest first")),
      el("div", "report-split", body, aside),
    );
  }

  function other(r) {
    const o = r.other;
    const bits = [];
    if (Math.abs(o.dpsPct) >= 0.1) bits.push(change(`${pct(o.dpsPct)} damage`, Math.sign(o.dpsPct)));
    if (Math.abs(o.lifePct) >= 0.1) bits.push(change(`${pct(o.lifePct)} life`, Math.sign(o.lifePct)));
    if (Math.abs(o.ehpPct) >= 0.1) bits.push(change(`${pct(o.ehpPct)} EHP`, Math.sign(o.ehpPct)));
    const notes = el("button", "btn sm", svg("book", "icon"), "Path of Building's release notes");
    notes.type = "button";
    notes.addEventListener("click", () => void api.openNotes());
    const card = el("section", "report-card plate pt-other",
      el("header", "rc-head", el("h2", "rc-h", "How Path of Building calculates",
        infoTip("What this is", [el("p", null, "Changes to Path of Building's own calculations (code can't be put back one piece at a time), and changes that work together: put back one by one, they add up differently.")])), notes),
      el("p", null, ...(bits.length ? ["Together these move your numbers by ", ...bits.flatMap((b, i) => (i ? [" and ", b] : [b])), "."] : [el("span", "muted", r.lines.length ? "Nothing else: the changes above explain the whole difference." : "Nothing here either: its calculation changes don't move your numbers.")])),
    );
    if (r.codeFiles.length) card.append(el("p", "pt-files", `Calculation code that changed: ${r.codeFiles.slice(0, 12).join(", ")}${r.codeFiles.length > 12 ? "…" : ""}.`));
    if (r.errors.length) {
      const ul = el("ul", "report-notes");
      for (const e of r.errors) ul.append(el("li", "bad", svg("warn", "icon"), e));
      card.append(ul);
    }
    return card;
  }

  function noEffect(r) {
    if (!r.noEffect.length) return null;
    const ul = el("ul", "pt-noeffect");
    for (const n of r.noEffect) ul.append(el("li", null, svg((KIND[n.kind] ?? ["diamond"])[0], "icon"), n.name));
    const d = el("details", "report-card plate report-fold",
      el("summary", null, el("span", null, "Changed, but no effect on your numbers"), el("span", "rf-n", String(r.noEffect.length))),
      el("p", "muted small", "Your build uses these, and the update changed them, but not in a way that moves your damage, life or EHP."), ul);
    return d;
  }

  function waiting(s) {
    const bar = el("div", "report-progress", el("span", null));
    bar.firstChild.style.width = `${Math.round((s.progress ?? 0) * 100)}%`;
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuenow", String(Math.round((s.progress ?? 0) * 100)));
    return el("section", "report-card plate report-state", el("h2", "rc-h", "Comparing the two versions"), el("p", null, s.step ?? "Starting Path of Building…"), bar,
      el("p", "muted small", "Your build runs in the old Path of Building, then in the new one, where each change is put back on its own. This takes up to a minute."));
  }

  function problem(text) {
    return el("section", "report-card plate report-state", el("h2", "rc-h", "No report yet"), el("p", null, text));
  }

  function render() {
    const s = status;
    if (s.state === "running") return root.replaceChildren(waiting(s));
    if (s.state === "error") return root.replaceChildren(problem(s.error ?? "Something went wrong."));
    if (s.state !== "done" || !s.report) return root.replaceChildren(waiting({ step: "Starting…", progress: 0 }));
    const r = s.report;
    const parts = [hero(r)];
    if (r.lines.length) parts.push(lines(r));
    parts.push(other(r));
    const ne = noEffect(r);
    if (ne) parts.push(ne);
    root.replaceChildren(...parts);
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
    if (!root.isConnected) return;
    status = s;
    render();
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pinned) {
      e.stopPropagation();
      pinned = undefined;
      render();
    }
  });
  void run(false);
  return { refresh: () => run(false) };
}
