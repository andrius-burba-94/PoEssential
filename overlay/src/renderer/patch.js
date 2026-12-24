// The Patch impact report (docs/spec-patch-impact.md): what Path of Building's last update did to
// the character or the guide build, with each changed definition's own number. Mounted in its own
// window (patch-window.js) or in the main window's report dialog (settings.js). Text only.
import { artTile, el, watchScroll } from "./ui.js";
import { gemText, refreshGemCard } from "./gem-hover.js";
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
/**
 * Path of Building's code files, as what they work out: the calculation ones by name, the screens
 * (which only show numbers) apart. A file not listed here counts as calculation code.
 */
const CODE_AREAS = {
  CalcOffence: "damage", CalcDefence: "defences", CalcTriggers: "triggered skills", CalcPerform: "buffs, auras and charges",
  CalcSetup: "how your build is prepared for the maths", CalcActiveSkill: "how each skill is put together", CalcMirages: "mirage and copied skills",
  Calcs: "the calculation core", CalcTools: "calculation helpers", ModParser: "how item and passive text is read", ModTools: "how modifiers add up",
  ModDB: "how modifiers add up", ModList: "how modifiers add up", ModStore: "how modifiers add up", Item: "how items are read", PassiveSpec: "the passive tree",
  PassiveTree: "the passive tree", SkillStatMap: "what skill stats do", StatDescriber: "how stats are worded", Common: "shared code", Data: "game data loading",
};
const SCREENS = {
  BuildDisplayStats: "the stats sidebar", CalcsTab: "Calcs tab", CalcSections: "Calcs tab", CalcBreakdownControl: "Calcs tab", CompareTab: "Compare tab",
  ItemsTab: "Items tab", SkillsTab: "Skills tab", TreeTab: "Tree tab", PassiveTreeView: "Tree tab", ConfigTab: "Configuration tab", ImportTab: "Import tab",
  NotesTab: "Notes tab", PartyTab: "Party tab", Main: "the main window", Build: "the build screen", BuildList: "the build list",
};
function codeAreas(files) {
  const calc = new Set(), screens = new Set();
  for (const f of files) {
    if (SCREENS[f]) screens.add(SCREENS[f]);
    else if (/(Tab|Control|View|Popup|List)$/.test(f)) screens.add(f.replace(/([a-z])([A-Z])/g, "$1 $2"));
    else calc.add(CODE_AREAS[f] ?? f.replace(/^Calc/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase());
  }
  // Damage and defences first: the order of CODE_AREAS, then the rest.
  const order = Object.values(CODE_AREAS);
  const rank = (x) => (order.includes(x) ? order.indexOf(x) : order.length);
  return { calc: [...calc].sort((a, b) => rank(a) - rank(b)), screens: [...screens] };
}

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

  /** A change's name; a skill's shows its gem's card (as it is now). `at`: where on the page (unique). */
  const named = (line, at, opts) => gemText(line.name, line.gem ? [{ ...line.gem, name: line.name }] : [], { ask: api.gemCards, at: `patch:${at}`, ...opts });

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
        el("p", "rh-pair", el("strong", null, "Game update"), el("span", "rh-vs", "·"), `Path of Building ${r.oldVersion} → ${r.newVersion}`),
        notesButton(r),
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

  /** Path of Building's own list of what the new version changed, on GitHub. */
  function notesButton(r) {
    const b = el("button", "btn primary pt-notes", svg("book", "icon"), `Release notes for ${r.newVersion}`, svg("window", "icon ext"));
    b.type = "button";
    b.title = `The release notes of Path of Building ${r.newVersion}, the version that follows this game update, on GitHub`;
    b.addEventListener("click", () => void api.openNotes());
    return b;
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
      el("span", "rl-text", el("span", "rl-title", ...named(line, `row:${line.id}`, { focusable: false, wait: 250, stack: true })), el("span", "rl-sub", kind)),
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

  /** What changed in a definition, in plain words (main's describe.ts): "was → now" or a sentence. */
  function points(list) {
    const ul = el("ul", "pt-points");
    for (const p of list) {
      if (p.note) ul.append(el("li", null, p.note));
      else if (p.was !== undefined && p.now !== undefined) ul.append(el("li", "pair", el("span", "was", p.was), el("span", "to", "→"), el("span", "now", p.now)));
      else if (p.was !== undefined) ul.append(el("li", "gone", el("span", "tag", "Removed"), el("span", "was", p.was)));
      else if (p.now !== undefined) ul.append(el("li", "came", el("span", "tag", "New"), el("span", "now", p.now)));
    }
    return ul;
  }

  /** The raw lines, folded: for whoever wants Path of Building's data itself. */
  function rawLines(changes) {
    const cut = (s) => (s.length > 160 ? `${s.slice(0, 157)}…` : s);
    const ul = el("ul", "pt-change");
    for (const c of changes.slice(0, 6)) {
      if (c.old !== undefined) ul.append(el("li", null, el("span", "was", MINUS), el("code", null, cut(c.old))));
      if (c.new !== undefined) ul.append(el("li", null, el("span", "now", "+"), el("code", null, cut(c.new))));
    }
    return el("details", "pt-raw", el("summary", null, "The game data, line by line"), ul);
  }

  const STATS = (r) => [[r.dpsKey, "Damage"], ["Life", "Life"], ["EnergyShield", "Energy shield"], ["TotalEHP", "Effective HP"], ["FireResist", "Fire res."], ["ColdResist", "Cold res."], ["LightningResist", "Lightning res."], ["ChaosResist", "Chaos res."], ["Armour", "Armour"], ["Evasion", "Evasion"], ["Spirit", "Spirit"]];

  function detail(line, r) {
    if (!line) return el("div", "rd-empty", svg("info", "icon"), el("p", null, "Point at a change to see what it was and what it does to your numbers. Click it to keep it here."));
    const [icon, kind] = KIND[line.kind] ?? ["diamond", ""];
    const box = el("div", "rd-body", el("header", "rd-head", artTile(line.art, svg(icon, "icon kind"), "art-tile xl"), el("div", null, el("h3", "rd-title", ...named(line, "panel", { beside: () => root.querySelector(".report-detail") })), el("p", "rd-sub", kind))));
    const table = el("table", "rd-stats");
    for (const [key, label] of STATS(r)) {
      const b = line.before[key], a = line.after[key];
      if (b === undefined && a === undefined) continue;
      if (Math.abs((a ?? 0) - (b ?? 0)) < Math.max(0.05, Math.abs(b ?? 0) * 0.0005)) continue;
      table.append(el("tr", null, el("th", null, label), el("td", null, compact(b ?? 0)), el("td", "arrow", "→"), el("td", null, compact(a ?? 0)), el("td", null, change(signed((a ?? 0) - (b ?? 0)), Math.sign((a ?? 0) - (b ?? 0))))));
    }
    if (table.childElementCount) box.append(el("h4", "rd-h", line.kind === "removed" ? "Your numbers without them (old version → now)" : "Your numbers before → after this change"), table);
    // What changed, in plain words; the raw lines folded under it (not for passives: theirs are the words).
    const pts = line.points ?? [];
    if (pts.length) box.append(el("h4", "rd-h", line.kind === "removed" ? "Passives your build had" : "What changed"), points(pts));
    if (line.changes.length && line.kind !== "removed" && line.kind !== "passive") box.append(rawLines(line.changes));
    return box;
  }

  function showDetail(line) {
    if (pinned) return;
    const panel = root.querySelector(".report-detail");
    if (panel && status.report) panel.replaceChildren(detail(line, status.report));
    refreshGemCard();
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
    const result = bits.length
      ? el("p", "pt-result", "Together they change your numbers by ", ...bits.flatMap((b, i) => (i ? [" and ", b] : [b])), ".")
      : el("p", "pt-result", r.lines.length ? "They change nothing else: the changes above explain the whole difference." : "Together they don't change your damage, life or EHP.");
    const card = el("section", "report-card plate pt-other",
      el("header", "rc-head", el("h2", "rc-h", "Other changes to the maths")),
      el("p", "pt-explain", "Besides the game data above, Path of Building also changed how it works your numbers out. Those changes can't be measured one at a time, so they're counted here together, with changes that only add up in combination."),
      result,
    );
    const areas = codeAreas(r.codeFiles);
    if (areas.calc.length || areas.screens.length) {
      const dl = el("dl", "pt-areas");
      if (areas.calc.length) dl.append(el("dt", null, "What it reworked"), el("dd", null, areas.calc.join(", ")));
      if (areas.screens.length) dl.append(el("dt", null, "Screens only"), el("dd", null, `${areas.screens.join(", ")} (these don't affect numbers)`));
      card.append(dl, el("details", "pt-raw", el("summary", null, "Code files that changed"), el("p", "pt-files", `${r.codeFiles.join(", ")}.`)));
    }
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
    for (const n of r.noEffect) {
      const pts = n.points ?? [];
      const [icon, kind] = KIND[n.kind] ?? ["diamond", ""];
      const head = (tag) => el(tag, tag === "div" ? "ne-head" : null, svg(icon, "icon"), Object.assign(el("span", "ne-name", ...named(n, `ne:${n.name}`, { focusable: false, wait: 250, stack: true })), n.gem ? {} : { title: n.name }), el("span", "ne-kind", kind));
      const raw = n.changes?.length && n.kind !== "passive";
      const item = pts.length || raw ? el("details", "ne-item", head("summary"), el("div", "ne-body", pts.length ? points(pts) : null, raw ? rawLines(n.changes) : null)) : el("div", "ne-item flat", head("div"));
      ul.append(el("li", null, item));
    }
    return el("details", "report-card plate report-fold",
      el("summary", null, el("span", null, "Changed, but no effect on your numbers"), el("span", "rf-n", String(r.noEffect.length))),
      el("p", "muted small", "Your build uses these, and the update changed them, but not in a way that moves your damage, life or EHP. Open one to see what changed."), ul);
  }

  function waiting(s) {
    const bar = el("div", "report-progress", el("span", null));
    bar.firstChild.style.width = `${Math.round((s.progress ?? 0) * 100)}%`;
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuenow", String(Math.round((s.progress ?? 0) * 100)));
    return el("section", "report-card plate report-state", el("h2", "rc-h", "Comparing before and after the update"), el("p", null, s.step ?? "Starting…"), bar,
      el("p", "muted small", "Your build is calculated before and after the update, then each change is put back on its own. This takes up to a minute."));
  }

  function problem(text) {
    return el("section", "report-card plate report-state", el("h2", "rc-h", "No report yet"), el("p", null, text));
  }

  function render() {
    draw();
    refreshGemCard();
  }

  function draw() {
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
    status = { state: "running", step: "Starting…", progress: 0 };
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
