// The Guide gap window (docs/spec-guide-gap.md): what the guide stage has that the character
// hasn't, ranked by what it's worth, with Path of Building's numbers. Text only (no HTML strings).
import { el, infoTip, watchScroll } from "./ui.js";
import { svg } from "./icons.js";
import { slotName } from "./format.js";

const api = window.poeGap;
const root = document.getElementById("gap-root");

let status = { state: "idle" };
let tab = "damage";
/** The line the side panel shows: pinned by a click, else the one hovered or focused. */
let pinned;
let shown;

// ---- Numbers ----

const MINUS = "−";
function compact(n) {
  if (n < 0) return `${MINUS}${compact(-n)}`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return Math.round(n).toLocaleString("en-US");
}
function pct(p) {
  const a = Math.abs(p);
  const body = a >= 10 ? a.toFixed(0) : a.toFixed(1);
  return `${p > 0 ? "+" : p < 0 ? MINUS : ""}${body}%`;
}
function signed(n) {
  return `${n > 0 ? "+" : n < 0 ? MINUS : ""}${compact(Math.abs(n))}`;
}
/** A change, never colour alone: an arrow and a signed number. */
function change(text, dir) {
  const s = el("span", `d ${dir > 0 ? "up" : dir < 0 ? "down" : ""}`);
  if (dir) s.append(svg(dir > 0 ? "up" : "below", "icon tri"));
  s.append(text);
  return s;
}
function ago(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const m = Math.round(ms / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

const metricOf = (line) => (tab === "damage" ? line.delta.dpsPct : line.delta.ehpPct);

// ---- Pieces ----

const KIND_ICON = { jewel: "jewel", flask: "flask", skill: "book", newSkill: "book", passives: "tree", smallPassives: "tree", ascendancy: "diamond" };
function iconFor(line) {
  if (line.kind === "gear" && line.slot) {
    const s = line.slot.toLowerCase();
    for (const k of ["helmet", "gloves", "boots", "belt", "amulet"]) if (s.includes(k)) return k;
    if (s.includes("ring")) return "ring";
    if (s.includes("body")) return "body";
    if (s.includes("weapon")) return "weapon";
  }
  if (line.kind === "flask" && /^Charm/.test(line.slot ?? "")) return "charm";
  return KIND_ICON[line.kind] ?? "diamond";
}
const titleOf = (line) => (line.kind === "gear" && line.slot ? slotName(line.slot) : line.title);

function head(r) {
  const age = r.characterUpdatedAt ? `Character data from ${ago(r.characterUpdatedAt)}` : "";
  const refresh = el("button", "btn sm", svg("undo", "icon"), "Run again");
  refresh.type = "button";
  refresh.title = "Read your character and the guide again and redo every comparison";
  refresh.addEventListener("click", () => void run(true));
  return el("section", "gap-head plate",
    el("div", "gap-who",
      el("p", "gap-pair", el("strong", null, r.character.label), el("span", "gap-vs", " against "), el("strong", null, r.guide.label)),
      el("p", "muted small", age, age ? " · " : "", `Report from ${ago(r.createdAt)}`),
    ),
    refresh,
  );
}

function totals(r) {
  const rows = [
    [r.dpsLabel, r.totals.yours[r.dpsKey] ?? 0, r.totals.guide[r.dpsKey] ?? 0, r.total.dpsPct],
    ["Life", r.totals.yours.Life ?? 0, r.totals.guide.Life ?? 0, r.total.lifePct],
    ["EHP", r.totals.yours.TotalEHP ?? 0, r.totals.guide.TotalEHP ?? 0, r.total.ehpPct],
  ];
  const table = el("table", "gap-totals");
  const thead = el("tr", null, el("th"), el("th", null, "You"), el("th", null, "Guide*"), el("th", null, "Gap"));
  table.append(el("thead", null, thead));
  const body = el("tbody");
  for (const [label, you, guide, p] of rows) {
    body.append(el("tr", null, el("th", null, label), el("td", null, compact(you)), el("td", null, compact(guide)), el("td", null, change(pct(p), Math.sign(Math.round(p * 10))))));
  }
  table.append(body);
  const own = r.totals.guideOwn[r.dpsKey] ?? 0;
  const foot = el("p", "muted small", `* With your Path of Building settings, so the comparison is fair. With its own settings the guide shows ${compact(own)} ${r.dpsLabel}.`);
  return el("section", "gap-card plate", el("h2", "gap-h", "Where you stand"), table, foot);
}

function settings(r) {
  if (!r.settings.length && !r.smallSettings) return null;
  const list = el("ul", "gap-settings");
  for (const s of r.settings) {
    const shares = [];
    if (Math.abs(s.dpsPct) >= 1) shares.push(change(`${pct(s.dpsPct)} ${r.dpsLabel}`, Math.sign(s.dpsPct)));
    if (Math.abs(s.ehpPct) >= 1) shares.push(change(`${pct(s.ehpPct)} EHP`, Math.sign(s.ehpPct)));
    list.append(el("li", null,
      el("span", "gs-label", s.label),
      el("span", "gs-vals muted", `Guide: ${s.guide} · You: ${s.yours}`),
      el("span", "gs-share", ...shares),
    ));
  }
  if (r.smallSettings) list.append(el("li", "muted small", `${r.smallSettings} more small difference${r.smallSettings === 1 ? "" : "s"} (under 1% each).`));
  const tip = infoTip("About these settings", [
    el("p", null, "Path of Building's Configuration tab: what the guide's author assumed while you fight (charges, buffs, enemy conditions)."),
    el("p", null, "Each number is how much of the guide's own result comes from that assumption. The gaps below use your settings on both builds."),
  ]);
  return el("section", "gap-card plate", el("h2", "gap-h", "The guide's numbers assume", tip), list);
}

function lineRow(line, r) {
  const m = metricOf(line);
  const sub = line.subtitle;
  const secondary = tab === "damage"
    ? (Math.abs(line.delta.ehpPct) >= 1 ? `${pct(line.delta.ehpPct)} EHP` : "")
    : (Math.abs(line.delta.dpsPct) >= 1 ? `${pct(line.delta.dpsPct)} ${r.dpsLabel}` : line.delta.life ? `${signed(line.delta.life)} Life` : "");
  const hunting = (r.hunted ?? []).includes(line.id);
  const row = el("button", `gap-line${pinned === line.id ? " pinned" : ""}`,
    svg(iconFor(line), "icon kind"),
    el("span", "gl-text", el("span", "gl-title", titleOf(line), hunting ? el("span", "gl-badge", "Tracking") : null), sub ? el("span", "gl-sub", sub) : null),
    el("span", "gl-num", change(`${pct(m)} ${tab === "damage" ? r.dpsLabel : "EHP"}`, Math.sign(m)), secondary ? el("span", "gl-sec muted", secondary) : null),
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

const STAT_ROWS = (r) => [
  [r.dpsKey, r.dpsLabel], ["Life", "Life"], ["EnergyShield", "Energy Shield"], ["TotalEHP", "EHP"],
  ["FireResist", "Fire res."], ["ColdResist", "Cold res."], ["LightningResist", "Lightning res."], ["ChaosResist", "Chaos res."],
  ["Armour", "Armour"], ["Evasion", "Evasion"], ["Spirit", "Spirit"],
];

function detail(line, r) {
  if (!line) return el("div", "gap-detail-empty muted", "Hover a line to see Path of Building's numbers for it. Click to keep it here.");
  const box = el("div", "gap-detail-body");
  box.append(el("h3", "gd-title", titleOf(line)));
  if (line.subtitle) box.append(el("p", "gd-sub", line.subtitle));
  const table = el("table", "gd-stats");
  for (const [key, label] of STAT_ROWS(r)) {
    const b = line.before[key], a = line.after[key];
    if (b === undefined && a === undefined) continue;
    if (Math.abs((a ?? 0) - (b ?? 0)) < Math.max(0.5, Math.abs(b ?? 0) * 0.001)) continue;
    table.append(el("tr", null, el("th", null, label), el("td", null, compact(b ?? 0)), el("td", "arrow", "→"), el("td", null, compact(a ?? 0)),
      el("td", null, change(signed((a ?? 0) - (b ?? 0)), Math.sign((a ?? 0) - (b ?? 0))))));
  }
  if (table.childElementCount) box.append(el("h4", "gd-h", "If you matched it"), table);
  if (line.parts.length) {
    const parts = el("ul", "gd-parts");
    for (const p of line.parts) {
      const d = p.delta;
      const bits = [];
      if (d && Math.abs(d.dpsPct) >= 0.5) bits.push(change(`${pct(d.dpsPct)} ${r.dpsLabel}`, Math.sign(d.dpsPct)));
      if (d && Math.abs(d.ehpPct) >= 0.5) bits.push(change(`${pct(d.ehpPct)} EHP`, Math.sign(d.ehpPct)));
      if (d && !bits.length && Math.abs(d.life) >= 1) bits.push(change(`${signed(d.life)} Life`, Math.sign(d.life)));
      parts.append(el("li", null, el("span", "gp-label", p.label), el("span", "gp-num", ...(bits.length ? bits : [el("span", "muted", "no change")]))));
    }
    const what = line.kind === "skill" ? "Each gem on its own" : "Each missing mod on its own";
    box.append(el("h4", "gd-h", what), parts);
  }
  for (const n of line.notes) box.append(el("p", "gd-note", svg("info", "icon"), n));
  if (line.craft) {
    const c = line.craft;
    const where = `your ${titleOf(line).toLowerCase()} (open ${c.affix})`;
    box.append(el("p", "gd-note craft", svg("craft", "icon"),
      el("span", null, "Crafting bench: add ", el("strong", null, c.name), ` to ${where}.`, c.replacesCraft ? " It replaces your current bench craft." : "")));
  }
  const skip = el("button", "btn sm", svg("skip", "icon"), "Skip this");
  skip.type = "button";
  skip.title = "Hide this line for this character and guide stage (for example an item you won't chase)";
  skip.addEventListener("click", async () => {
    pinned = undefined;
    shown = undefined;
    status = await api.skip(line.id, true);
    render();
  });
  const actions = el("div", "gd-actions");
  let explain;
  if (line.huntable) {
    const on = (status.report?.hunted ?? []).includes(line.id);
    const hunt = el("button", `btn sm${on ? " primary" : ""}`, svg(on ? "check" : "diamond", "icon"), on ? "Tracking in game" : "Track in game");
    hunt.type = "button";
    hunt.setAttribute("aria-pressed", on ? "true" : "false");
    hunt.title = on ? "Click to stop tracking" : "";
    hunt.addEventListener("click", async () => {
      status = await api.hunt(line.id, !on);
      render();
    });
    actions.append(hunt);
    // What tracking does, in words: the button alone doesn't say where it shows up.
    const slot = titleOf(line);
    explain = el("p", "gd-explain muted small", on
      ? `Tracking. When you check a ${slot.toLowerCase()} item in game with the hotkey, the panel shows a line like “Has 2 of 3 mods you're tracking”. It stops by itself once this gap is closed.`
      : `In game, the item check will point out ${slot.toLowerCase()} items that have what yours is missing, with a line like “Has 2 of 3 mods you're tracking”.`);
  }
  if (line.trade) {
    const trade = el("button", "btn sm", svg("search", "icon"), "Trade search");
    trade.type = "button";
    trade.title = "Search the official trade site for the guide's item in this slot (opens your browser)";
    trade.addEventListener("click", () => void searchTrade(line, box));
    actions.append(trade);
  }
  if (line.editSlot) {
    const edit = el("button", "btn sm", svg("edit", "icon"), "Edit slot rule");
    edit.type = "button";
    edit.title = "Open Item targets on this slot, to change what counts as a good item there";
    edit.addEventListener("click", () => void api.editSlot(line.editSlot));
    actions.append(edit);
  }
  actions.append(skip);
  if (line.trade) {
    const league = el("button", "btn ghost gd-league-btn", "League");
    league.type = "button";
    league.title = "Change the league Trade search uses";
    league.addEventListener("click", () => {
      box.querySelector(".gd-league")?.remove();
      box.append(leagueForm(line, box));
    });
    void api.league().then((l) => { if (l) league.textContent = `League: ${l}`; });
    actions.append(league);
  }
  box.append(actions);
  if (explain) box.append(explain);
  return box;
}

/** Trade search: opens the browser, or first asks for the league (once; remembered per game). */
async function searchTrade(line, box, league) {
  const res = await api.trade(line.id, league);
  box.querySelector(".gd-league")?.remove();
  if (res.ok) return;
  if (!res.needLeague && !league) return box.append(el("p", "gd-note bad", svg("warn", "icon"), res.error ?? "Couldn't open the trade site."));
  box.append(leagueForm(line, box, res.error));
}

function leagueForm(line, box, error) {
  const input = el("input");
  input.type = "text";
  input.maxLength = 60;
  input.placeholder = "e.g. Standard";
  input.setAttribute("aria-label", "League");
  const go = el("button", "btn sm primary", "Search");
  go.type = "submit";
  const form = el("form", "gd-league",
    el("label", null, "Which league do you trade in?"),
    el("div", "gd-league-row", input, go),
    el("p", "muted small", "Its name as the trade site shows it. Asked once; change it with the League button any time."),
    error ? el("p", "small bad", error) : null,
  );
  void api.league().then((l) => { if (l && !input.value) input.value = l; });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void searchTrade(line, box, input.value);
  });
  queueMicrotask(() => input.focus());
  return form;
}

function showDetail(line) {
  if (pinned) return;
  shown = line?.id;
  const panel = document.getElementById("gap-detail");
  const r = status.report;
  if (panel && r) panel.replaceChildren(detail(line, r));
}

function lines(r) {
  const skipped = new Set(r.skipped);
  const list = (tab === "damage" ? r.damage : r.defence).filter((l) => !skipped.has(l.id));
  const tabs = el("div", "seg small", ...[["damage", "Damage"], ["defence", "Defence"]].map(([k, label]) => {
    const b = el("button", "seg-btn", label);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", tab === k ? "true" : "false");
    b.addEventListener("click", () => {
      tab = k;
      pinned = undefined;
      render();
    });
    return b;
  }));
  tabs.setAttribute("role", "radiogroup");
  tabs.setAttribute("aria-label", "Rank by");
  const body = el("div", "gap-list scroll-panel");
  body.tabIndex = -1;
  if (!list.length) body.append(el("p", "muted gap-none", tab === "damage" ? "No gap worth 1% or more of your damage." : "No gap worth 1% or more of your life or EHP."));
  for (const l of list) body.append(lineRow(l, r));
  const other = tab === "damage" ? r.other.dpsPct : r.other.ehpPct;
  if (list.length && other >= 1) {
    body.append(el("div", "gap-other", el("span", null, "Other"), el("span", "muted", pct(other)),
      infoTip("What Other is", el("p", null, "Changes work together: matching everything gives more than the lines added up. Other is that difference, plus gaps under 1% each."), { side: "right" })));
  } else if (list.length && other <= -1) {
    body.append(el("p", "gap-other muted", "These overlap: together they're worth less than their sum."));
  }
  queueMicrotask(() => watchScroll(body));
  const current = [...r.damage, ...r.defence].find((l) => l.id === (pinned ?? shown));
  return el("section", "gap-card plate gap-main",
    el("header", "gap-main-head", el("h2", "gap-h", "What to fix first"), tabs),
    el("div", "gap-split", body, aside(detail(current, r))),
  );
}

function aside(content) {
  const a = el("aside", "gap-detail", content);
  a.id = "gap-detail";
  return a;
}

function extras(r) {
  const out = [];
  if (r.closed.length) {
    const ul = el("ul", "gap-small-list");
    for (const c of r.closed) {
      const was = c.dpsPct >= 1 ? `${pct(c.dpsPct)} ${r.dpsLabel}` : `${pct(c.ehpPct)} EHP`;
      ul.append(el("li", null, svg("check", "icon ok"), el("span", null, c.title), el("span", "muted", `closed (was ${was})`)));
    }
    out.push(el("details", "gap-card plate gap-fold", el("summary", null, `Closed since last time (${r.closed.length})`), ul));
  }
  const all = new Map([...r.damage, ...r.defence].map((l) => [l.id, l]));
  const skipped = r.skipped.map((id) => all.get(id)).filter(Boolean);
  if (skipped.length) {
    const ul = el("ul", "gap-small-list");
    for (const l of skipped) {
      const back = el("button", "btn ghost", "Show again");
      back.type = "button";
      back.addEventListener("click", async () => {
        status = await api.skip(l.id, false);
        render();
      });
      ul.append(el("li", null, el("span", null, titleOf(l)), back));
    }
    out.push(el("details", "gap-card plate gap-fold", el("summary", null, `Skipped (${skipped.length})`), ul));
  }
  const notes = [...r.notes];
  if (r.extraPassives) notes.push(`You have ${r.extraPassives} passive${r.extraPassives === 1 ? "" : "s"} the guide doesn't take. Compare the trees in the Passive tree view.`);
  if (notes.length || r.errors.length) {
    const ul = el("ul", "gap-notes");
    for (const n of notes) ul.append(el("li", null, svg("info", "icon"), n));
    for (const e of r.errors) ul.append(el("li", "bad", svg("warn", "icon"), e));
    // Foldable like the lists above, open until the player folds it (remembered).
    const fold = el("details", "gap-card plate gap-fold", el("summary", null, `Good to know (${notes.length + r.errors.length})`), ul);
    fold.open = localStorage.getItem("gap-notes-folded") !== "1";
    fold.addEventListener("toggle", () => localStorage.setItem("gap-notes-folded", fold.open ? "0" : "1"));
    out.push(fold);
  }
  return out;
}

// ---- States ----

function waiting(s) {
  const bar = el("div", "gap-progress", el("span", null));
  bar.firstChild.style.width = `${Math.round((s.progress ?? 0) * 100)}%`;
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("aria-valuenow", String(Math.round((s.progress ?? 0) * 100)));
  return el("section", "gap-card plate gap-state",
    el("h2", "gap-h", "Comparing you with the guide"),
    el("p", null, s.step ?? "Starting Path of Building…"),
    bar,
    el("p", "muted small", "Path of Building tries each piece of the guide on your character, one at a time. This takes a few seconds."),
  );
}

function problem(text, canRetry) {
  const box = el("section", "gap-card plate gap-state", el("h2", "gap-h", "No report yet"), el("p", null, text));
  if (canRetry) {
    const again = el("button", "btn primary", "Try again");
    again.type = "button";
    again.addEventListener("click", () => void run(true));
    box.append(again);
  }
  return box;
}

function render() {
  const s = status;
  if (s.state === "running") return root.replaceChildren(waiting(s));
  if (s.state === "error") return root.replaceChildren(problem(s.error ?? "Something went wrong.", !s.notReady));
  if (s.state !== "done" || !s.report) return root.replaceChildren(waiting({ step: "Starting…", progress: 0 }));
  const r = s.report;
  const settingsCard = settings(r);
  root.replaceChildren(
    el("div", `gap-top${settingsCard ? "" : " solo"}`, head(r), totals(r), ...(settingsCard ? [settingsCard] : [])),
    lines(r),
    ...extras(r),
  );
}

async function run(force) {
  const ready = await api.status();
  if (!ready.ready.ok) {
    status = { state: "error", error: ready.ready.reason, notReady: true };
    return render();
  }
  status = { state: "running", step: "Starting Path of Building…", progress: 0 };
  render();
  status = await api.run(force);
  render();
}

api.onChanged((s) => {
  // Progress and results from the run this window started (or a run started elsewhere).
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
