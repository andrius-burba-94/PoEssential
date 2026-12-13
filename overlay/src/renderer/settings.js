// Settings window. Text from builds (titles, item names) is inserted with textContent only.
import { slotName, weaponSetOf } from "./format.js";
import { svg } from "./icons.js";
import { mountTree } from "./tree.js";

const api = window.poeSettings;
const $ = (id) => document.getElementById(id);

function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== undefined && c !== null && c !== false) e.append(c);
  return e;
}
const rarityClass = (r) => ({ RARE: "rare", UNIQUE: "unique", RELIC: "unique", MAGIC: "magic" })[r] || "normal";
const lv = (l) => (l.levelRange ? `Lv ${l.levelRange.min}${l.levelRange.max ? `–${l.levelRange.max}` : "+"}` : l.kind === "fallback" ? "item set" : "");

$("brand-mark").append(svg("diamond", "icon brand"));
$("about-mark").append(svg("diamond", "icon brand"));
$("start-icon-guide").append(svg("book", "icon start-svg"));
$("start-icon-char").append(svg("person", "icon start-svg"));
$("start-icon-list").append(svg("list", "icon start-svg"));
$("open-settings").append(svg("cog", "icon"));
$("planner-open").append(svg("folder", "icon"));
$("settings-close").append(svg("remove", "icon"));
$("sets-close").append(svg("remove", "icon"));
$("skills-close").append(svg("remove", "icon"));

// ---- Settings dialog: everything that isn't needed every day, in six sections.
const settingsDialog = $("settings-dialog");
const modalTabs = [...settingsDialog.querySelectorAll(".modal-tab")];
function showPane(name) {
  for (const t of modalTabs) {
    const on = t.dataset.pane === name;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $(`pane-${t.dataset.pane}`).hidden = !on;
  }
}
function openSettings(pane = "general") {
  showPane(pane);
  if (!settingsDialog.open) settingsDialog.showModal();
  settingsDialog.querySelector(`.modal-tab[data-pane="${pane}"]`)?.focus();
}
for (const t of modalTabs) t.addEventListener("click", () => showPane(t.dataset.pane));
settingsDialog.querySelector(".modal-nav").addEventListener("keydown", (e) => {
  const i = modalTabs.indexOf(document.activeElement);
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (i < 0 || !step) return;
  e.preventDefault();
  const next = modalTabs[(i + step + modalTabs.length) % modalTabs.length];
  next.focus();
  showPane(next.dataset.pane);
});
$("open-settings").addEventListener("click", () => openSettings());
$("settings-close").addEventListener("click", () => settingsDialog.close());
// Esc closes the dialog, except while a new hotkey is being recorded (Esc cancels that).
settingsDialog.addEventListener("cancel", (e) => {
  if (recording) e.preventDefault();
});
// A click on the backdrop (outside the dialog box) closes it.
for (const d of [settingsDialog, $("sets-dialog")]) {
  d.addEventListener("click", (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
}
$("sets-open").addEventListener("click", () => $("sets-dialog").showModal());
$("sets-close").addEventListener("click", () => $("sets-dialog").close());
/** The player opened "Import a different guide…" (kept open across re-renders until an import). */
let importOpened = false;
$("import-toggle").addEventListener("click", () => {
  const open = $("import-body").hidden;
  importOpened = open;
  $("import-body").hidden = !open;
  $("import-toggle").setAttribute("aria-expanded", String(open));
  if (open) $("guide-input").focus();
});
$("char-code-toggle").addEventListener("click", () => {
  const box = $("char-code");
  box.hidden = !box.hidden;
  $("char-code-toggle").setAttribute("aria-expanded", String(!box.hidden));
  if (!box.hidden) $("char-input").focus();
});

// ---- The game (PoE1 or PoE2): picked at start, switched from here or the tray (restarts the app).
let gameInfo = { id: "poe1", name: "Path of Exile", short: "PoE1", pob: "Path of Building Community", filterFolder: "Path of Exile", other: "Path of Exile 2" };
const SITES = {
  poe1: "pobb.in, pob.codes, poe.ninja, Maxroll, pastebin, rentry or poedb",
  poe2: "pobb.in, poe.ninja, poe2db, Mobalytics, Maxroll, pastebin or rentry",
};
function renderGame(g) {
  if (!g) return;
  gameInfo = g;
  $("game-name").textContent = g.name;
  $("game-switch").textContent = `Switch to ${g.other}`;
  document.documentElement.dataset.game = g.id;
  for (const e of document.querySelectorAll(".game-name")) e.textContent = g.name;
  for (const e of document.querySelectorAll(".game-pob")) e.textContent = g.pob;
  $("guide-sites").textContent = SITES[g.id] ?? SITES.poe1;
  document.title = `PoEssential · ${g.short} · Settings`;
}
// ---- PoE2 Build Planner folder: guides saved with "Download Build File".
let plannerKeys = "";
async function refreshPlanner() {
  if (gameInfo.id !== "poe2") {
    for (const e of document.querySelectorAll("[data-planner]")) e.hidden = true;
    return;
  }
  const p = await api.plannerList();
  const keys = JSON.stringify(p.guides.map((g) => [g.key, g.files.length, g.modified]));
  for (const e of document.querySelectorAll("[data-planner]")) e.hidden = !p.available;
  if (keys === plannerKeys) return;
  plannerKeys = keys;
  for (const id of ["planner-select", "start-planner-select"]) {
    const sel = $(id);
    const prev = sel.value;
    const options = p.guides.map((g) => {
      const o = document.createElement("option");
      o.value = g.key;
      const n = g.variants.length;
      o.textContent = `${g.name}${g.author ? ` (${g.author})` : ""} · ${n} loadout${n === 1 ? "" : "s"}`;
      o.title = g.variants.join(", ");
      return o;
    });
    if (!options.length) {
      const o = document.createElement("option");
      o.value = "";
      o.textContent = "No .build files there yet";
      options.push(o);
    }
    sel.replaceChildren(...options);
    if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
  }
  for (const id of ["planner-go", "start-planner-go"]) $(id).disabled = !p.guides.length;
}
async function importPlanner(selectId, buttonId, statusId, place) {
  const key = $(selectId).value;
  if (!key) return;
  errorPlace = place;
  $(buttonId).disabled = true;
  $(statusId).textContent = "Importing…";
  $(statusId).className = "status";
  try {
    const state = await api.plannerImport(key);
    if (state.lastError) {
      $(statusId).textContent = friendly(state.lastError);
      $(statusId).className = "status bad";
      render(state);
      return;
    }
    $(statusId).textContent = "";
    if (place === "start") await finishStart("setup", `Imported ${state.guide?.title ?? "the guide"}. Pick the gear to compare against below.`);
    else {
      render(state);
      toast(`Imported ${state.guide?.title ?? "the guide"}.`, state.guide?.canUndo ? () => api.undoGuide() : null);
      collapseImport();
    }
  } finally {
    $(buttonId).disabled = false;
  }
}
$("planner-go").addEventListener("click", () => importPlanner("planner-select", "planner-go", "import-status", "guide"));
$("start-planner-go").addEventListener("click", () => importPlanner("start-planner-select", "start-planner-go", "start-guide-status", "start"));
$("planner-open").addEventListener("click", () => void api.plannerOpen());
window.addEventListener("focus", () => void refreshPlanner());

$("tier-slack").addEventListener("change", async () => render(await api.setTierSlack(Number($("tier-slack").value))));

$("game-switch").addEventListener("click", () => {
  $("game-switch").disabled = true;
  void api.switchGame();
});

// ---- Views: Setup, Item targets, Start screen
const VIEWS = { setup: "view-setup", targets: "view-targets", tree: "view-tree", filter: "view-filter", start: "view-start" };
/** The Passive tree tab: loads (and starts its PoB) the first time it's shown. */
const treeView = mountTree($("tree-root"), api.tree);
let currentView = "setup";
/** Shows a view; `slot` opens the Item targets editor on that slot. */
function showView(view, slot) {
  if (!VIEWS[view]) return;
  currentView = view;
  for (const [name, id] of Object.entries(VIEWS)) $(id).hidden = name !== view;
  for (const [tab, v] of [["tab-setup", "setup"], ["tab-targets", "targets"], ["tab-tree", "tree"], ["tab-filter", "filter"]]) {
    if (view === v) $(tab).setAttribute("aria-current", "page");
    else $(tab).removeAttribute("aria-current");
  }
  hideGearTip();
  if (view === "targets") document.dispatchEvent(new CustomEvent("view:targets", { detail: slot ? { slot } : undefined }));
  if (view === "filter") void loadFilter();
  if (view === "tree") void treeView.activate();
  document.querySelector(".main").classList.toggle("fill", view === "tree");
  document.querySelector(".main").scrollTop = 0;
}
$("tab-setup").addEventListener("click", () => showView("setup"));
$("tab-targets").addEventListener("click", () => showView("targets"));
$("tab-filter").addEventListener("click", () => showView("filter"));
$("tab-tree").addEventListener("click", () => showView("tree"));
$("tab-start").addEventListener("click", () => {
  settingsDialog.close();
  showView("start");
});
$("edit-targets").addEventListener("click", () => showView("targets"));
api.onView(showView);
document.addEventListener("view:setup", () => showView("setup"));

async function finishStart(view, message) {
  render(await api.setupDone());
  showView(view);
  if (message) toast(message, null);
}

$("start-guide-go").addEventListener("click", async () => {
  const input = $("start-guide-input").value.trim();
  if (!input) return $("start-guide-input").focus();
  $("start-guide-go").disabled = true;
  $("start-guide-status").textContent = "Importing…";
  $("start-guide-status").className = "status";
  errorPlace = "start";
  try {
    const state = await api.importGuide(input);
    if (state.lastError) {
      $("start-guide-status").textContent = friendly(state.lastError);
      $("start-guide-status").className = "status bad";
      render(state);
      return;
    }
    $("start-guide-input").value = "";
    $("start-guide-status").textContent = "";
    await finishStart("setup", `Imported ${state.guide?.title ?? "the guide"}. Pick the gear to compare against below.`);
  } finally {
    $("start-guide-go").disabled = false;
  }
});
$("start-guide-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("start-guide-go").click();
});
async function startCharacter(fn) {
  errorPlace = "start";
  $("start-char-status").textContent = "Adding your character…";
  $("start-char-status").className = "status";
  const state = await fn();
  if (state.lastError || !state.character?.active) {
    $("start-char-status").textContent = state.lastError ? friendly(state.lastError) : "";
    $("start-char-status").className = "status bad";
    render(state);
    return;
  }
  $("start-char-status").textContent = "";
  await finishStart("setup", `Added ${state.character.active.label}.`);
}
$("start-char-go").addEventListener("click", () => {
  const file = $("start-char-builds").value;
  if (file) void startCharacter(() => api.importCharacterFile(file));
});
$("start-char-open").addEventListener("click", () => void startCharacter(() => api.openCharacterFile()));
$("start-custom-go").addEventListener("click", async () => {
  await api.setTargetMode("custom");
  await finishStart("targets");
});
$("start-custom-copy").addEventListener("click", async () => {
  await api.copyGuideToCustom();
  await finishStart("targets", "Your list starts as a copy of the guide's gear. Change anything you like.");
});
$("start-skip").addEventListener("click", () => void finishStart("setup"));

function renderStart(state) {
  const c = state.character;
  const sel = $("start-char-builds");
  const keep = sel.value;
  sel.replaceChildren(
    ...(c?.builds.length
      ? c.builds.map((b) => {
          const o = el("option", "", `${b.name}  ·  ${new Date(b.modified).toLocaleDateString()}`);
          o.value = b.file;
          return o;
        })
      : [el("option", "", "No saved builds found")]),
  );
  if (keep && c?.builds.some((b) => b.file === keep)) sel.value = keep;
  $("start-char-go").disabled = !c?.builds.length;
  $("start-custom-copy").hidden = !state.guide;
}

function renderTargetsSummary(state) {
  const t = state.targets;
  $("edit-targets").title =
    t.mode === "custom"
      ? `Items are checked against your own list (${t.customCount} slot${t.customCount === 1 ? "" : "s"}). The guide's gear below is for reference.`
      : t.editedCount
        ? `Items are checked against this gear, with ${t.editedCount} slot${t.editedCount === 1 ? "" : "s"} you edited.`
        : "Items are checked against this gear. Edit it to add, change or drop stats per slot.";
}

/** Network and parser errors in words a player can act on. */
function friendly(msg) {
  if (!msg) return "";
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|fetch failed|network/i.test(msg)) return "Couldn't reach that site. Check the link and your internet connection.";
  if (/HTTP 404|not found/i.test(msg)) return "That link doesn't point to a build (the page wasn't found).";
  if (/inflate|base64|zlib|incorrect header/i.test(msg)) return "That doesn't look like a PoB code. Copy it again from Path of Building (Import/Export → Generate).";
  if (/XML|parse/i.test(msg)) return "That build couldn't be read. Try exporting it from Path of Building again.";
  return msg;
}

// ---- Radio groups: one tab stop, arrow keys move (WAI-ARIA radio pattern)
function radioGroup(container) {
  const items = [...container.querySelectorAll('[role="radio"]')];
  const checked = items.find((b) => b.getAttribute("aria-checked") === "true") ?? items[0];
  for (const b of items) b.tabIndex = b === checked ? 0 : -1;
  container.onkeydown = (e) => {
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = items[(i + step + items.length) % items.length];
    next.focus();
    next.click();
  };
}

function radio(on, label, sub, onClick) {
  const b = el("button", "choice");
  b.type = "button";
  b.setAttribute("role", "radio");
  b.setAttribute("aria-checked", on ? "true" : "false");
  const text = el("span", "choice-label", label);
  text.title = label;
  b.append(el("span", "choice-mark"), text);
  if (sub) b.append(el("span", "choice-sub", sub));
  b.addEventListener("click", onClick);
  return b;
}

// ---- Undo toast (guide import, character removal)
let toastTimer = null;
let toastUndo = null;
function toast(text, undo) {
  $("toast-text").textContent = text;
  toastUndo = undo;
  $("toast-undo").hidden = !undo;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 12000);
}
$("toast-undo").addEventListener("click", async () => {
  $("toast").hidden = true;
  if (toastUndo) render(await toastUndo());
});

// ---- Setup status strip
function renderReady(state) {
  const c = state.character;
  const g = state.guide;
  const e = c?.engine;
  const pobOk = !!c?.pobDir && e?.state !== "error";
  const t = state.targets;
  const pobBad = c?.engine?.state === "error" || (!c?.pobDir && (c?.engineSource === "install" || c?.managed?.state === "error"));
  // [label, value, state ("ok" | "todo" | "bad"), settings pane opened on click]
  const items = [
    t.mode === "custom"
      ? ["Targets", `Your own list · ${t.customCount} slot${t.customCount === 1 ? "" : "s"}`, t.customCount > 0 ? "ok" : "todo"]
      : ["Guide", g ? `${g.title}${t.editedCount ? ` · ${t.editedCount} edited` : ""}` : "Not imported yet", g ? "ok" : "todo"],
    ["Character", c?.active ? c.active.label.replace(/^PoB (XML|code) · /, "") : "Not added yet", c?.active ? "ok" : "todo"],
    [
      "Path of Building",
      !c?.pobDir
        ? c?.engineSource === "install"
          ? "Not found"
          : c?.managed?.state === "downloading"
            ? `Setting up · ${Math.round((c.managed.progress ?? 0) * 100)}%`
            : c?.managed?.state === "error"
              ? "Couldn't set up"
              : "Setting up…"
        : e?.state === "error"
          ? "Couldn't start"
          : e?.state === "ready"
            ? `Ready${c.pobVersion ? ` · ${c.pobVersion}` : ""}`
            : "Starting…",
      pobOk ? "ok" : pobBad ? "bad" : "todo",
      "pob",
    ],
    ["Hotkey", state.hotkey, state.diag?.hotkeyError ? "bad" : "ok", "general"],
    ["Game", state.poeActive ? `${gameInfo.short} is active` : `Waiting for ${gameInfo.short}`, state.poeActive ? "ok" : "todo", "trouble"],
  ];
  const ICON = { ok: ["check", "ok"], todo: ["info", "dim"], bad: ["warn", "bad"] };
  $("ready").replaceChildren(
    ...items.map(([k, v, st, pane]) => {
      const [icon, cls] = ICON[st];
      const cell = el(pane ? "button" : "div", "ready-cell", el("span", "ready-mark", svg(icon, `icon ${cls}`)), el("span", "ready-k", k), el("span", "ready-v", v));
      cell.title = `${k}: ${v}`;
      if (pane) {
        cell.type = "button";
        cell.title += " · open settings";
        cell.addEventListener("click", () => openSettings(pane));
      }
      return el("li", `is-${st}`, cell);
    }),
  );
}

function renderDiag(d, state) {
  if (!d) return;
  const rows = [
    ["Windows helper", d.helperLoaded ? "loaded" : `not loaded: ${d.helperError || "unknown error"}`],
    ["Game", `${gameInfo.name} (${gameInfo.short})`],
    ["Active program", `${d.foregroundExe || "none"}${d.poeActive ? ` (${gameInfo.name})` : ""}`],
    [`Hotkey ${state.hotkey}`, d.hotkeyError ? d.hotkeyError : d.hotkeyRegistered ? "on (the game is active)" : `off until ${gameInfo.name} is the active window`],
    ["Last press", d.lastPress ? `${d.lastPress.at}: ${d.lastPress.outcome}` : "none yet"],
    ["Log file", d.logFile],
  ];
  $("diag").replaceChildren(...rows.flatMap(([k, v]) => [el("dt", "", k), el("dd", "", v)]));
}

function renderCharacter(c, g) {
  if (!c) return;
  const select = $("char-builds");
  const keep = select.value;
  select.replaceChildren(
    ...(c.builds.length
      ? c.builds.map((b) => {
          const o = el("option", "", `${b.name}  ·  ${new Date(b.modified).toLocaleDateString()}`);
          o.value = b.file;
          return o;
        })
      : [el("option", "", "No saved builds found")]),
  );
  if (keep && c.builds.some((b) => b.file === keep)) select.value = keep;
  $("char-use-build").disabled = !c.builds.length;

  const list = $("char-list");
  list.replaceChildren(
    ...(c.characters.length
      ? c.characters.map((ch) => {
          const row = el("div", "char-row");
          const sub = [ch.source, ch.synced ? "kept in sync" : `imported ${new Date(ch.importedAt).toLocaleDateString()}`, ch.auto ? "picked automatically" : ""].filter(Boolean).join(" · ");
          const pick = radio(ch.id === c.activeId, ch.label, sub, async () => render(await api.selectCharacter(ch.id)));
          const remove = el("button", "btn square danger", svg("remove", "icon"));
          remove.type = "button";
          remove.setAttribute("aria-label", `Remove ${ch.label}`);
          remove.title = "Remove";
          remove.addEventListener("click", async () => {
            const state = await api.removeCharacter(ch.id);
            render(state);
            toast(`Removed ${ch.label}.`, () => api.restoreCharacter());
          });
          row.append(pick, remove);
          return row;
        })
      : [el("p", "hint", c.builds.length ? "None yet. Add one from your Path of Building builds below." : `No saved builds in ${c.buildsDir}. Add one below.`)]),
  );
  radioGroup(list);

  // PoE2: the character Path of Building downloaded from the account last.
  const d = c.accountDownload;
  $("char-account").hidden = !d;
  if (d) {
    const when = new Date(d.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    $("char-account-text").textContent = [d.name, [d.className, d.level ? `Lv ${d.level}` : ""].filter(Boolean).join(" "), d.league, `downloaded ${when}`].filter(Boolean).join(" · ");
  }
  // Skills the active character has that this Path of Building doesn't know (account imports).
  const active = c.characters.find((ch) => ch.id === c.activeId);
  const missing = active?.missingSkills ?? [];
  $("char-missing").hidden = !missing.length;
  if (missing.length) {
    const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;
    const p = c.managed?.preview;
    const preview = c.engineSource === "managed" && p && !p.inUse;
    $("char-missing").textContent =
      `Left out: ${list}, with ${missing.length === 1 ? "its" : "their"} supports. This Path of Building doesn't know ${missing.length === 1 ? "it" : "them"} yet.` +
      (preview ? ` ${p.on ? "The preview is being set up" : "Turn on the preview in Settings › Path of Building"}: your character is imported again with it.` : " A newer Path of Building will bring them in.");
  }

  // Guide and character classes differ: say so (the numbers are still right for the character).
  const note = $("class-note");
  const a = c.active;
  const mismatch = g && a?.className && g.className && a.className !== g.className;
  note.hidden = !mismatch;
  if (mismatch) note.textContent = `Your character is a ${a.ascendancy || a.className}; the guide is for a ${g.ascendancy || g.className}. Path of Building's numbers are still for your character.`;

  const pob = c.pobVersion ? `Path of Building ${c.pobVersion}` : "Path of Building";
  const e = c.engine;
  const s = $("pob-status");
  const m = c.managed;
  const own = c.engineSource === "install";
  s.textContent = !c.pobDir
    ? own
      ? "Path of Building wasn't found. Show PoEssential where it is, or untick the option below to use PoEssential's own copy."
      : m.state === "downloading"
        ? `Setting up Path of Building${m.target ? ` ${m.target}` : ""}… ${Math.round((m.progress ?? 0) * 100)}%`
        : m.state === "error"
          ? m.message || "Path of Building couldn't be set up. It retries later."
          : "Setting up Path of Building…"
    : e.state === "ready"
      ? ""
      : e.state === "starting"
        ? `${pob} is starting (a few seconds)…`
        : e.state === "loading"
          ? `${pob} is loading your character…`
          : e.state === "error"
            ? `${pob} couldn't start: ${e.reason}`
            : c.characters.length
              ? `${pob} found.`
              : `${pob} found. Add a character to use it.`;
  s.className = `status ${c.pobDir && e.state === "ready" ? "ok" : e.state === "error" || (!c.pobDir && (own || m.state === "error")) ? "bad" : ""}`;
  $("pob-locate").hidden = !own || (!!c.pobDir && e.state !== "error");
  renderEngine(c);
  renderCompare(c, g);
  renderDps(c);
}

/** "Compare items with: My character | The guide build" (only when there's a guide). */
function renderCompare(c, g) {
  const row = $("compare-row");
  const note = $("compare-note");
  row.hidden = !g;
  if (!g) {
    note.hidden = true;
    return;
  }
  const kind = c.comparing?.kind;
  const hasChar = c.characters.length > 0;
  for (const [id, k] of [["cmp-character", "character"], ["cmp-guide", "guide"]]) {
    const b = $(id);
    b.setAttribute("aria-checked", String(kind === k));
    b.tabIndex = kind === k ? 0 : -1;
  }
  $("cmp-character").disabled = !hasChar;
  const skill = c.comparing?.mainSkill && c.dps?.mode !== "full" ? ` Main skill: ${c.comparing.mainSkill}.` : "";
  note.hidden = false;
  note.textContent =
    kind === "guide"
      ? `${hasChar ? "" : "No character added, so "}DPS, life and defence changes are for the guide build: its gear, tree and skills for the gear you picked.${skill}`
      : `DPS, life and defence changes are for your character.${skill}`;
}

/** "DPS to compare: Full DPS | Specific skill [skill ▾]" (whenever something is compared). */
function renderDps(c) {
  const d = c.dps;
  const row = $("dps-row");
  row.hidden = !c.comparing || !d;
  if (row.hidden) return;
  for (const [id, k] of [["dps-full", "full"], ["dps-skill", "skill"]]) {
    const b = $(id);
    b.setAttribute("aria-checked", String(d.mode === k));
    b.tabIndex = d.mode === k ? 0 : -1;
  }
  const pick = $("dps-pick");
  pick.hidden = d.mode !== "skill";
  // The build's skills (from PoB), plus the chosen one if this build doesn't have it.
  const names = [...d.skills];
  if (d.skill && !names.includes(d.skill)) names.push(d.skill);
  const want = names.join("\n");
  if (pick.dataset.names !== want) {
    pick.dataset.names = want;
    pick.replaceChildren(...names.map((n) => Object.assign(document.createElement("option"), { value: n, textContent: n })));
  }
  pick.value = d.skill ?? "";
  pick.disabled = !names.length;
  const whose = c.comparing.kind === "guide" ? "the guide build" : "your character";
  $("dps-note").textContent =
    d.mode === "full"
      ? `DPS changes add up every skill ${whose} uses (Path of Building's Full DPS), including ones you don't use at the same time.` +
        (d.skipped?.length ? ` Left out: ${d.skipped.join(", ")} (Path of Building can't calculate ${d.skipped.length > 1 ? "them" : "it"} yet).` : "")
      : !d.skill
        ? "Pick the skill whose DPS item comparisons show."
        : d.found === false
          ? `This loadout of ${whose} doesn't use ${d.skill}, so DPS changes are for ${c.comparing.mainSkill ?? "its main skill"}.`
          : !d.skills.length
            ? `DPS changes are for ${d.skill}. The skill list appears once Path of Building has loaded ${whose}.`
            : `DPS changes are for ${d.skill} only.`;
}

/** Which Path of Building does the numbers, and whether it's current. */
function renderEngine(c) {
  const m = c.managed;
  const own = c.engineSource === "install";
  const version = c.pobVersion || m.version;
  $("engine-line").textContent = own
    ? c.install
      ? `Calculations use your own Path of Building${c.install.version ? ` ${c.install.version}` : ""} (${c.install.dir}).`
      : "Calculations use your own Path of Building install."
    : version
      ? `Calculations use Path of Building ${version}. PoEssential keeps it up to date and checks each new version before switching.`
      : "PoEssential downloads its own copy of Path of Building and keeps it up to date.";
  const notes = [];
  if (!own && m.target && m.state !== "downloading") notes.push(`Updating to Path of Building ${m.target}… ${Math.round((m.progress ?? 0) * 100)}%`);
  if (!own && m.newerPob) notes.push(`Path of Building ${m.newerPob} is out. PoEssential switches to it once it has been checked (usually within a day).`);
  if (!own && m.message && m.state !== "error") notes.push(m.message);
  const note = $("engine-note");
  note.hidden = !notes.length;
  note.textContent = notes.join(" ");
  // The preview: PoB's development branch at a commit PoEssential checked, while a game update
  // waits for PoB's next release. Shown only while there is one (or it's on).
  const p = m.preview;
  $("engine-preview-row").hidden = own || !p;
  if (p) {
    $("engine-preview").checked = p.on;
    const when = p.approvedAt ? ` from ${new Date(p.approvedAt).toLocaleDateString()}` : "";
    $("engine-preview-hint").textContent =
      `Path of Building's development version${when}: it has newer game data (skills, items) that isn't in a release yet. ` +
      "PoEssential checks it before offering it, but it may still have bugs. Once the next release is out, PoEssential uses that instead." +
      (p.on && !p.inUse ? " Switching to it…" : "");
  }
  $("engine-own").checked = own;
  $("engine-own-hint").textContent =
    own && !c.install
      ? "Path of Building wasn't found in the usual places. Use “Locate Path of Building…” above."
      : "For PoB's beta branch or a modified copy. Its numbers are only as current as your PoB: it updates when you open it.";
}

/** Start with Windows and app updates. */
function renderShell(sh) {
  if (!sh) return;
  $("startup").checked = sh.startup.enabled;
  $("startup").disabled = !sh.startup.available;
  $("startup-hint").hidden = sh.startup.available;
  const u = sh.update;
  const line = $("update-line");
  line.textContent =
    u.state === "ready"
      ? `PoEssential ${u.version} is ready. It installs when PoEssential closes, or restart now.`
      : u.state === "downloading"
        ? `Downloading PoEssential ${u.version ?? "update"}… ${Math.round((u.progress ?? 0) * 100)}%${u.when === "now" ? " · restarts when done" : ""}`
        : u.state === "available"
          ? `PoEssential ${u.version} is available (you have ${sh.version})${u.skipped ? " · skipped" : ""}.`
          : u.state === "checking"
          ? `PoEssential ${sh.version} · checking for updates…`
          : u.state === "error"
            ? `PoEssential ${sh.version} · ${u.message}`
            : u.state === "idle"
              ? `PoEssential ${sh.version} is up to date${u.checkedAt ? ` · checked ${checkedTime(u.checkedAt)}` : ""}.`
              : `PoEssential ${sh.version}${sh.packaged ? "" : " (run from source)"}`;
  line.className = `status ${u.state === "ready" || u.state === "available" ? "ok" : ""}`;
  // Found but not wanted yet (asked later, skipped, or a failed download): install from here.
  const canInstall = u.state === "ready" || u.state === "available" || (u.state === "error" && !!u.version);
  $("update-install").hidden = !canInstall;
  $("update-install").textContent = u.state === "ready" ? "Restart to update" : "Install update";
  // Checking needs the installed app (it has the update feed); not while a check or download runs.
  const check = $("update-check");
  check.hidden = u.state === "ready" || u.state === "downloading";
  check.disabled = u.state === "off" || u.state === "checking" || updateChecking;
  check.textContent = u.state === "checking" || updateChecking ? "Checking…" : "Check for updates";
  check.title = u.state === "off" ? "Available in the installed app." : "";
  $("about-version").textContent = sh.version;
  $("foot-version").textContent = u.state === "ready" ? `PoEssential ${u.version} is ready · restart in Settings` : `PoEssential ${sh.version}`;
}

// ---- Guide pane and the gear view
/** Where a guide came from, short: the site for links, "PoB code" otherwise. */
function sourceLabel(src) {
  try {
    const u = new URL(src);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return src.length > 40 ? `${src.slice(0, 37)}…` : src;
  }
}

// ---- Guide updates: download the guide's link again (by hand, or on its own every few hours except Maxroll and Mobalytics guides)
/** "just now", "12 min ago", "3 h ago", "2 days ago". */
function ago(iso) {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 36) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
let guideUpdateTimer = null;
let lastGuide = null;
function renderGuideUpdate(g) {
  lastGuide = g;
  const u = g.update;
  $("guide-update").hidden = !u?.available;
  clearTimeout(guideUpdateTimer);
  if (!u?.available) return;
  const status = $("guide-update-status");
  const failed = !u.checking && u.last?.status === "failed";
  status.className = failed ? "meta bad" : "meta";
  status.title = failed ? u.last.message : "";
  if (u.checking) status.textContent = "Checking for changes…";
  else if (failed) status.textContent = "Couldn't check for changes";
  else status.textContent = [u.updatedAt ? `Updated ${ago(u.updatedAt)}` : "", u.checkedAt ? `checked ${ago(u.checkedAt)}` : ""].filter(Boolean).join(" · ").replace(/^c/, "C") || "Not checked yet";
  // Checks by hand have a short wait between them, to go easy on the guide sites.
  const wait = Date.parse(u.nextManualAt ?? "") - Date.now();
  const btn = $("guide-refetch");
  btn.disabled = u.checking || wait > 0;
  btn.title = wait > 0 ? `You can check again in ${Math.ceil(wait / 60000)} min.` : "Download the guide again and use its changes, if any.";
  $("guide-auto-update").checked = u.auto;
  // Maxroll and Mobalytics guides are only checked by hand: no "on its own" switch for them.
  $("guide-auto-update").closest("label").hidden = u.manualOnly;
  const note = $("guide-manual-note");
  note.hidden = !u.manualOnly;
  note.textContent = u.manualOnly ? `${u.site} guides are checked only when you ask.` : "";
  // The page the guide came from, opened in the browser (the window's open handler takes https links only).
  const open = $("guide-open");
  open.hidden = !u.page;
  if (u.page) {
    open.href = u.page;
    open.title = u.page;
    open.replaceChildren(document.createTextNode(`Open on ${u.site}`), svg("window"));
  }
  // Redraw when the wait is over, and once a minute for the "checked … ago" text.
  guideUpdateTimer = setTimeout(() => lastGuide && renderGuideUpdate(lastGuide), wait > 0 ? Math.min(wait + 250, 60000) : 60000);
}
function guideNotice(n, state) {
  if (!n) return;
  toast(n.message, n.status === "updated" && state?.guide?.canUndo ? () => api.undoGuide() : null);
}
$("guide-refetch").addEventListener("click", async () => {
  $("guide-refetch").disabled = true;
  const state = await api.refetchGuide();
  render(state);
  guideNotice(state.guideCheck, state);
});
$("guide-auto-update").addEventListener("change", async (e) => render(await api.setGuideAutoUpdate(e.target.checked)));
api.onGuideCheck(async (n) => guideNotice(n, await api.get()));

function renderGuide(g, state) {
  $("guide-card").hidden = !g;
  $("loadout-block").hidden = !g;
  $("guide-input-label").textContent = g ? "Import a different guide" : "Import a guide";
  // Where guides can come from: spelled out until the first import, then on hover.
  $("guide-hint").hidden = !!g;
  // With a guide loaded, importing another is one click away instead of always open.
  $("import-toggle").hidden = !g;
  if (!g) $("import-body").hidden = false;
  else if (!importOpened) $("import-body").hidden = true;
  $("import-toggle").setAttribute("aria-expanded", String(!$("import-body").hidden));
  $("guide-input").title = $("guide-hint").textContent;
  renderGear(g, state);
  if (!g) return;
  $("guide-title").textContent = g.title;
  $("guide-title").title = g.title;
  const who = g.ascendancy || g.className;
  $("guide-meta").textContent = [who, sourceLabel(g.source), new Date(g.importedAt).toLocaleDateString(), `${g.loadouts.length} loadout${g.loadouts.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  $("guide-meta").title = g.source;
  renderGuideUpdate(g);

  const list = $("loadouts");
  const radios = g.loadouts.map((l) => radio(g.selection.kind === "loadout" && g.selection.key === l.key, l.label, lv(l), async () => render(await api.select({ kind: "loadout", key: l.key }))));
  if (g.selection.kind === "sets") radios.push(radio(true, g.current.label, "picked sets", () => undefined));
  list.replaceChildren(...radios);
  radioGroup(list);
  list.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: "nearest" });

  const level = state.character?.active?.level;
  const hasLevels = g.loadouts.some((l) => l.levelRange);
  $("match-level").hidden = !(level && hasLevels);
  if (level) $("match-level").textContent = `Match my character (Lv ${level})`;

  fillSelect($("set-tree"), g.sets.trees, g.current.treeSpecIndex);
  fillSelect($("set-items"), g.sets.items, g.current.itemSetId);
  fillSelect($("set-skills"), g.sets.skills, g.current.skillSetId);
  fillSelect($("set-config"), g.sets.configs, g.current.configSetId);
  // Guides without named loadouts are picked by sets: make that the obvious action.
  $("sets-open").textContent = g.loadouts.every((l) => l.kind === "fallback") ? "Pick tree, items and skills…" : "Choose sets…";
  if (state.level) $("level").value = String(state.level);
}

/** The paper doll: [slot, grid area, glyph]. Rings and the amulet are one unit tall. */
const DOLL = [
  ["Weapon 1", "w1", "weapon"],
  ["Helmet", "hl", "helmet"],
  ["Weapon 2", "w2", "weapon"],
  ["Amulet", "am", "amulet", "compact"],
  ["Ring 1", "r1", "ring", "compact"],
  ["Body Armour", "bd", "body"],
  ["Ring 2", "r2", "ring", "compact"],
  ["Gloves", "gl", "gloves"],
  ["Belt", "bt", "belt", "compact wide"],
  ["Boots", "bo", "boots"],
];
const FLASKS = {
  poe1: ["Flask 1", "Flask 2", "Flask 3", "Flask 4", "Flask 5"],
  poe2: ["Flask 1", "Flask 2", "Charm 1", "Charm 2", "Charm 3"],
};
const SHORT = { "Weapon 1": "Main hand", "Weapon 2": "Off hand", "Body Armour": "Body" };

/** "Goldrim, Leather Cap" -> ["Goldrim", "Leather Cap"]; rares are listed by base only. */
function splitName(s) {
  if (s.rarity !== "UNIQUE" && s.rarity !== "RELIC") return [s.item, ""];
  const i = s.item.indexOf(", ");
  return i > 0 ? [s.item.slice(0, i), s.item.slice(i + 2)] : [s.item, ""];
}

/** What a slot is checked against, in a few words ("3 must · 2 nice"). */
function targetWords(t) {
  if (!t) return "";
  if (t.unique) return "this unique";
  const parts = [t.must.length ? `${t.must.length} must` : "", t.nice.length ? `${t.nice.length} nice` : ""].filter(Boolean);
  return parts.length ? parts.join(" · ") : "any of this base";
}

/**
 * A gear slot: the picture (or the slot's outline icon) in its own box, the words in another, so
 * text never sits on the picture. The layout decides where each box goes (see settings.css).
 */
function slotCell(name, area, glyph, size, s, label) {
  const cell = el("div", `gslot ${size ?? ""}`);
  if (area) cell.style.gridArea = area;
  cell.dataset.slot = name;
  const frame = el("span", "gslot-frame");
  frame.append(svg(glyph, "gslot-glyph"));
  const text = el("span", "gslot-text");
  text.append(el("span", "gslot-name", label ?? SHORT[name] ?? name));
  cell.append(frame, text);
  if (!s) {
    cell.classList.add("empty");
    cell.setAttribute("aria-label", `${name}: empty`);
    return cell;
  }
  const [item, base] = splitName(s);
  cell.classList.add("filled", rarityClass(s.rarity));
  if (s.art) addArt(cell, frame, s.art);
  text.append(el("span", `gslot-item ${rarityClass(s.rarity)}`, item));
  if (base) text.append(el("span", "gslot-base", base));
  if (s.target) text.append(el("span", "gslot-meta", targetWords(s.target)));
  if (s.target?.edited) cell.classList.add("edited");
  cell.setAttribute("aria-label", `${name}: ${s.item}`);
  if (!s.target) cell.title = s.item; // long magic names get cut; the full name on hover
  if (s.target) wireSlot(cell, s);
  return cell;
}

// ---- Item pictures (poess-art://, downloaded once by the app and cached; see itemArt.ts)
/** Whether pictures are shown: the game has a picture source and the player hasn't turned them off. */
let artOn = false;
/** Pictures that loaded once, with their size: re-renders (state updates are frequent) show them straight away. */
const artLoaded = new Map();

/**
 * Some pictures are three layers side by side, to be stacked: flasks (glass, front ornament,
 * liquid) and some gems (symbol, -, crystal). Returns the layers' order, bottom to top.
 */
function stripLayers(path, w, h) {
  if (path.startsWith("Flasks/") && w * 2 === h * 3) return [0, 2, 1];
  if (path.startsWith("Gems/") && w === h * 3) return [2, 1, 0];
  return null;
}
/** The picture as an element: the <img> itself, or its layers stacked. */
function artElement(img, path, size, cls) {
  const order = stripLayers(path, size.w, size.h);
  if (!order) return img;
  const box = el("span", `${cls} art-stack`);
  box.style.aspectRatio = `${size.w / 3} / ${size.h}`;
  for (const i of order) {
    const layer = el("span", "art-layer");
    layer.style.backgroundImage = `url("${img.src}")`;
    layer.style.backgroundPosition = `${i * 50}% 0`;
    box.append(layer);
  }
  return box;
}
const artUrl = (path) => `poess-art://item/${path.split("/").map(encodeURIComponent).join("/")}`;
/** The picture over the outline icon; the icon stays if the picture can't be loaded. */
function addArt(cell, frame, path) {
  if (!artOn) return;
  const img = el("img", "gslot-art");
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  img.src = artUrl(path);
  const known = artLoaded.get(path);
  if (known) {
    frame.append(artElement(img, path, known, "gslot-art"));
    cell.classList.add("has-art");
    return;
  }
  img.addEventListener("load", () => {
    const size = { w: img.naturalWidth, h: img.naturalHeight };
    artLoaded.set(path, size);
    img.replaceWith(artElement(img, path, size, "gslot-art"));
    cell.classList.add("has-art");
  });
  img.addEventListener("error", () => img.remove());
  frame.append(img);
}

/** Hover or focus shows what the slot is checked against; click or Enter edits it. */
function wireSlot(cell, s) {
  cell.classList.add("has-tip");
  cell.tabIndex = 0;
  cell.setAttribute("role", "button");
  cell.setAttribute("aria-describedby", "gear-tip");
  const open = () => {
    tipSlot = s.slot;
    showSlotTip(cell, s);
  };
  const close = () => {
    tipSlot = null;
    hideGearTip();
  };
  cell.addEventListener("mouseenter", open);
  cell.addEventListener("focus", open);
  cell.addEventListener("mouseleave", close);
  cell.addEventListener("blur", close);
  cell.addEventListener("click", () => showView("targets", s.slot));
  cell.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      showView("targets", s.slot);
    }
  });
}

/** The weapon set the doll shows (1, 2 = weapon swap, 3 = PoE2's third set); the game shows one at a time too. */
let shownWeaponSet = 1;
/** "Weapon 1" in the shown set: "Weapon 1", "Weapon 1 Swap" or "Weapon 1 Set 3". */
const weaponSlotIn = (slot, set) => (set === 2 ? `${slot} Swap` : set === 3 ? `${slot} Set 3` : slot);
let lastGear = null;

/** Set 1 / Set 2 (/ Set 3) above the doll, when the guide puts weapons in more than one set. */
function renderWeaponSets(sets) {
  const box = $("weapon-sets");
  box.hidden = sets.length < 2;
  if (box.hidden) return box.replaceChildren();
  box.replaceChildren(
    ...sets.map((n) => {
      const b = el("button", "seg-btn", `Set ${n}`);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(n === shownWeaponSet));
      b.title = n === 1 ? "The weapons you hold" : `The guide's weapon set ${n} (weapon swap)`;
      b.addEventListener("click", () => {
        shownWeaponSet = n;
        if (lastGear) renderGear(...lastGear);
        box.querySelector('[aria-checked="true"]')?.focus();
      });
      return b;
    }),
  );
}

function renderGear(g, state) {
  lastGear = [g, state];
  const bySlot = new Map((g?.slots ?? []).map((s) => [s.slot, s]));
  const focused = document.activeElement?.closest?.(".gslot")?.dataset.slot;
  const placed = new Set();
  // Weapon sets the guide fills (set 1 always): the doll's weapon slots show one at a time.
  const isWeapon = (slot) => /^Weapon [12](?: ?Swap| Set 3)?$/.test(slot);
  const sets = [1, ...[2, 3].filter((n) => (g?.slots ?? []).some((s) => isWeapon(s.slot) && weaponSetOf(s.slot) === n))];
  if (!sets.includes(shownWeaponSet)) shownWeaponSet = 1;
  renderWeaponSets(sets);
  for (const s of g?.slots ?? []) if (isWeapon(s.slot)) placed.add(s.slot);
  const cells = DOLL.map(([name, area, glyph, size]) => {
    placed.add(name);
    if (name.startsWith("Weapon ")) {
      // Labelled "Main hand" / "Off hand" in every set: the switch above says which set is shown.
      const slot = weaponSlotIn(name, shownWeaponSet);
      return slotCell(slot, area, glyph, size, bySlot.get(slot), SHORT[name]);
    }
    return slotCell(name, area, glyph, size, bySlot.get(name));
  });
  $("doll").replaceChildren(...cells);
  const flaskSlots = FLASKS[gameInfo.id] ?? FLASKS.poe1;
  $("flasks").replaceChildren(
    ...flaskSlots.map((name) => {
      placed.add(name);
      return slotCell(name, null, name.startsWith("Charm") ? "charm" : "flask", "mini", bySlot.get(name));
    }),
  );

  // The passive tree's jewels: one row under the flasks (two at most), the rest in "+N more".
  const jewels = (g?.slots ?? []).filter((s) => /^Jewel \d+$/.test(s.slot));
  for (const s of jewels) placed.add(s.slot);
  const JEWEL_CELLS = 10;
  const shownJewels = jewels.length > JEWEL_CELLS ? jewels.slice(0, JEWEL_CELLS - 1) : jewels;
  const jewelCells = shownJewels.map((s) => slotCell(s.slot, null, "jewel", "jewel", s, "Jewel"));
  if (shownJewels.length < jewels.length) {
    const rest = jewels.slice(shownJewels.length);
    const more = el("button", "gslot jewel more", el("span", "gslot-frame", svg("jewel", "gslot-glyph")), el("span", "gslot-text", el("span", "gslot-name", "More jewels"), el("span", "gslot-item", `+${rest.length}`)));
    more.type = "button";
    more.setAttribute("aria-describedby", "gear-tip");
    const open = () => placeTip(more, [el("p", "tip-head", el("span", "", "More jewels"), el("span", "tip-slot", `${rest.length}`)), el("ul", "tip-list", ...rest.map((s) => el("li", rarityClass(s.rarity), s.item)))]);
    more.addEventListener("mouseenter", open);
    more.addEventListener("focus", open);
    more.addEventListener("mouseleave", hideGearTip);
    more.addEventListener("blur", hideGearTip);
    jewelCells.push(more);
  }
  $("jewels").hidden = !jewelCells.length;
  $("jewels").replaceChildren(...jewelCells);

  // Anything else without a place (weapon swap, abyss sockets…): a short line of chips.
  const extras = (g?.slots ?? []).filter((s) => !placed.has(s.slot));
  const chips = extras.map((s) => {
    const chip = el("span", `extra ${rarityClass(s.rarity)}`, `${slotLabel(s.slot)}: ${splitName(s)[0]}`);
    chip.dataset.slot = s.slot;
    if (s.target) wireSlot(chip, s);
    return chip;
  });
  $("extras").hidden = !chips.length;
  $("extras").replaceChildren(...(chips.length ? [el("span", "", "Also:")] : []), ...chips);

  const t = state.targets;
  const custom = t.mode === "custom";
  $("gear-h").textContent = "Guide gear";
  $("gear-loadout").textContent = g ? (custom ? `${g.current.label} · for reference` : g.current.label) : "";
  $("edit-targets").textContent = custom ? "Edit my list" : "Edit item targets";
  const empty = $("gear-empty");
  empty.hidden = !!g?.slots.length;
  empty.textContent = custom
    ? g
      ? "This gear has no items. Your own list is what items are checked against."
      : "Your own list is what items are checked against. Import a guide to see its gear here too."
    : g
      ? "This item set has no items."
      : "Import a guide to see its gear here.";

  renderSkills(g, state);
  importNotes = g?.warnings ?? [];
  $("notes-btn").hidden = !importNotes.length;
  $("notes-btn").replaceChildren(svg("warn", "icon sm"), `${importNotes.length} import note${importNotes.length === 1 ? "" : "s"}`);

  if (focused) document.querySelector(`.gslot[data-slot="${CSS.escape(focused)}"], .extra[data-slot="${CSS.escape(focused)}"]`)?.focus();
  const reopen = tipSlot && bySlot.get(tipSlot)?.target ? document.querySelector(`[data-slot="${CSS.escape(tipSlot)}"].has-tip`) : null;
  if (reopen) showSlotTip(reopen, bySlot.get(tipSlot));
  else hideGearTip();
}

// ---- Skill gems: the loadout's gem groups as cards, skill gem first, supports under it
const gemGroupName = (grp) => grp.gems.filter((x) => !x.support).map((x) => x.name).join(", ") || grp.label;

/** One gem group: where it's socketed, then its gems with level / quality. */
function skillCard(grp, mainSkill) {
  const main = !!mainSkill && grp.gems.some((x) => !x.support && x.name === mainSkill);
  const card = el("article", `skill-card${main ? " main" : ""}${grp.gems.every((x) => !x.enabled) ? " off" : ""}`);
  const head = el("div", "skill-head", el("span", "skill-where", grp.slot ? (SHORT[grp.slot] ?? slotLabel(grp.slot)) : "No item slot"));
  if (main) head.append(el("span", "skill-main", "Main skill"));
  card.append(head);
  const list = el("ul", "skill-gems");
  for (const gem of grp.gems) {
    const lq = [gem.level ? String(gem.level) : "", gem.quality ? String(gem.quality) : ""];
    const icon = el("span", `socket ${gem.support ? "support" : "active"}`);
    const li = el("li", `gem ${gem.support ? "support" : "active"}${gem.enabled ? "" : " off"}`, icon, el("span", "gem-name", gem.name));
    // The gem's own picture replaces the socket when it loads.
    if (artOn && gem.art) {
      const img = el("img", "gem-art");
      img.alt = "";
      img.decoding = "async";
      img.src = artUrl(gem.art);
      const known = artLoaded.get(gem.art);
      if (known) icon.replaceWith(artElement(img, gem.art, known, "gem-art"));
      else {
        img.addEventListener("load", () => {
          const size = { w: img.naturalWidth, h: img.naturalHeight };
          artLoaded.set(gem.art, size);
          if (icon.isConnected) icon.replaceWith(artElement(img, gem.art, size, "gem-art"));
        });
        img.addEventListener("error", () => img.remove());
      }
    }
    if (lq[0] || lq[1]) {
      const v = el("span", "gem-lq", lq[1] ? `${lq[0] || "–"} / ${lq[1]}` : lq[0]);
      v.title = [gem.level ? `Level ${gem.level}` : "", gem.quality ? `${gem.quality}% quality` : ""].filter(Boolean).join(" · ");
      li.append(v);
    }
    if (!gem.enabled) li.title = "Turned off in the guide";
    list.append(li);
  }
  card.append(list);
  // Hovering a group lights up the item slot it's socketed in.
  if (grp.slot) {
    const light = (on) => document.querySelector(`.gslot[data-slot="${CSS.escape(grp.slot)}"]`)?.classList.toggle("linked", on);
    card.addEventListener("mouseenter", () => light(true));
    card.addEventListener("mouseleave", () => light(false));
  }
  return card;
}

let skillsCollapsed = false;
try {
  skillsCollapsed = localStorage.getItem("skills-collapsed") === "1";
} catch {
  /* storage unavailable: start open */
}
function applySkillsCollapsed() {
  $("skills-toggle").setAttribute("aria-expanded", String(!skillsCollapsed));
  $("skills-list").hidden = skillsCollapsed;
  $("skills-block").classList.toggle("collapsed", skillsCollapsed);
}
$("skills-toggle").addEventListener("click", () => {
  skillsCollapsed = !skillsCollapsed;
  try {
    localStorage.setItem("skills-collapsed", skillsCollapsed ? "1" : "0");
  } catch {
    /* fine: it just isn't remembered */
  }
  applySkillsCollapsed();
});
$("skills-expand").addEventListener("click", () => $("skills-dialog").showModal());
$("skills-close").addEventListener("click", () => $("skills-dialog").close());
$("skills-dialog").addEventListener("click", (e) => {
  const d = $("skills-dialog");
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
});

function renderSkills(g, state) {
  const groups = g?.skills ?? [];
  const mainSkill = state.character?.comparing?.mainSkill;
  $("skills-block").hidden = !g;
  $("skills-count").textContent = groups.length ? `${groups.length} group${groups.length === 1 ? "" : "s"}` : "";
  $("skills-expand").hidden = !groups.length;
  $("skills-list").replaceChildren(...(groups.length ? groups.map((grp) => skillCard(grp, mainSkill)) : [el("p", "hint", "No gems in this skill set.")]));
  $("skills-grid").replaceChildren(...groups.map((grp) => skillCard(grp, mainSkill)));
  $("skills-dialog-meta").textContent = g ? `${g.current.label} · ${groups.length} group${groups.length === 1 ? "" : "s"}` : "";
  applySkillsCollapsed();
}

// ---- Hover cards: what a slot is checked against, and a gem group's gems
/** The slot whose card is open (kept across re-renders). */
let tipSlot = null;
/** Notes from the guide import, shown on the "N import notes" button. */
let importNotes = [];
{
  const b = $("notes-btn");
  const open = () => placeTip(b, [el("p", "tip-head", el("span", "", "Notes from the import")), el("ul", "tip-list", ...importNotes.map((x) => el("li", "", x)))]);
  b.addEventListener("mouseenter", open);
  b.addEventListener("focus", open);
  b.addEventListener("click", open);
  b.addEventListener("mouseleave", hideGearTip);
  b.addEventListener("blur", hideGearTip);
}

/** PoB names passive-tree jewel sockets by node id ("Jewel 61666"); swap weapons "Weapon 1 Swap". */
const slotLabel = slotName;

function gearTip() {
  let tip = document.getElementById("gear-tip");
  if (!tip) {
    tip = el("div", "gear-tip");
    tip.id = "gear-tip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    document.body.append(tip);
  }
  return tip;
}

function hideGearTip() {
  const tip = document.getElementById("gear-tip");
  if (tip) tip.hidden = true;
}

/** Shows the card next to an element: beside it when there's room, else below or above. */
function placeTip(anchor, parts) {
  const tip = gearTip();
  tip.replaceChildren(...parts);
  tip.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  let left = r.right + 8;
  if (left + w > window.innerWidth - 8) left = r.left - 8 - w;
  let top = Math.min(Math.max(8, r.top), window.innerHeight - h - 8);
  if (left < 8) {
    left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    top = r.bottom + 6 + h > window.innerHeight - 8 ? Math.max(8, r.top - 6 - h) : r.bottom + 6;
  }
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function showSlotTip(anchor, s) {
  const t = s.target;
  const parts = [el("p", "tip-head", el("span", `name ${rarityClass(s.rarity)}`, s.item), el("span", "tip-slot", slotLabel(s.slot)))];
  if (t.unique) parts.push(el("p", "tip-line", "Wanted: ", el("strong", "", t.unique), " (unique)"));
  if (t.bases?.length) parts.push(el("p", "tip-line", `Base${t.bases.length > 1 ? "s" : ""}: ${t.bases.join(", ")}`));
  if (t.minItemLevel) parts.push(el("p", "tip-line", `Item level ${t.minItemLevel}+`));
  const list = (title, items) => {
    if (!items.length) return;
    parts.push(el("p", "tip-sub", title));
    parts.push(el("ul", "tip-list", ...items.map((x) => el("li", "", x))));
  };
  list("Must have", t.must);
  list(t.niceAtLeast ? `Nice to have (at least ${t.niceAtLeast})` : "Nice to have", t.nice);
  if (!t.unique && !t.must.length && !t.nice.length) parts.push(el("p", "tip-line dim", "Any item of this base counts."));
  parts.push(el("p", "tip-foot", t.reference ? "The guide's targets, for reference: items are checked against your own list · click to edit your list" : `${t.edited ? "Your edited targets" : "From the guide"} · click to change them`));
  placeTip(anchor, parts);
}


function fillSelect(select, options, selected) {
  select.replaceChildren(
    ...options.map((o) => {
      const opt = el("option", "", `${o.id}. ${o.title}`);
      opt.value = String(o.id);
      opt.selected = o.id === selected;
      return opt;
    }),
  );
}

let recording = false;
let errorPlace = "guide";

let firstRender = true;

function render(state) {
  // A new guide, loadout or character while the tree is open: show the new builds.
  if (currentView === "tree") void treeView.activate();
  artOn = !!(state.itemArt?.available && state.itemArt?.enabled);
  renderStart(state);
  renderTargetsSummary(state);
  if (firstRender) {
    firstRender = false;
    const fromHash = location.hash.replace("#", "");
    const nothingSetUp = !state.guide && !state.character?.active && !state.targets.customCount;
    if (VIEWS[fromHash]) showView(fromHash);
    else if (!state.setupDone && nothingSetUp) showView("start");
  }
  renderGame(state.game);
  void refreshPlanner();
  if (state.tierSlack !== undefined && document.activeElement !== $("tier-slack")) $("tier-slack").value = String(state.tierSlack);
  renderReady(state);
  renderCharacter(state.character, state.guide);
  renderGuide(state.guide, state);
  if (!recording) {
    $("hotkey-display").textContent = state.hotkey;
    $("hotkey-display").className = "hotkey-box";
  }
  $("hotkey-problem").textContent = state.hotkeyProblem || "";
  renderDiag(state.diag, state);
  renderShell(state.shell);
  renderArtSetting(state.itemArt);
  $("poe-status").textContent = state.poeActive ? `${gameInfo.name} is active. Hover an item and press ${state.hotkey}.` : `Waiting for ${gameInfo.name} (it must be the active window).`;
  $("poe-status").className = `status ${state.poeActive ? "ok" : ""}`;
  // Errors show next to whatever caused them (guide import or character).
  const status = $("import-status");
  const guideError = errorPlace === "guide" ? state.lastError : undefined;
  status.textContent = friendly(guideError);
  status.className = `status ${guideError ? "bad" : ""}`;
  if (state.notice) {
    $("loadout-status").textContent = state.notice;
  }
}

// ---- Guide
$("import").addEventListener("click", async () => {
  const input = $("guide-input").value.trim();
  if (!input) {
    $("guide-input").focus();
    return;
  }
  errorPlace = "guide";
  $("import").disabled = true;
  $("import-status").textContent = "Importing…";
  $("import-status").className = "status";
  try {
    const state = await api.importGuide(input);
    render(state);
    if (!state.lastError) {
      $("guide-input").value = "";
      $("import-status").textContent = "";
      toast(`Imported ${state.guide?.title ?? "the guide"}.`, state.guide?.canUndo ? () => api.undoGuide() : null);
      collapseImport();
    }
  } finally {
    $("import").disabled = false;
  }
});
$("guide-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("import").click();
});

// ---- Loadout
$("match-level").addEventListener("click", async () => render(await api.levelFromCharacter()));
$("apply-sets").addEventListener("click", async () => {
  const num = (id) => Number($(id).value);
  render(await api.select({ kind: "sets", choice: { treeSpecIndex: num("set-tree"), itemSetId: num("set-items"), skillSetId: num("set-skills"), configSetId: num("set-config") } }));
  $("sets-dialog").close();
});
$("apply-level").addEventListener("click", async () => {
  const v = Number($("level").value);
  if (v > 0) {
    render(await api.setLevel(v));
    $("sets-dialog").close();
  }
});
$("level").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("apply-level").click();
});

// ---- Click-to-record hotkey
const CODE_KEYS = {
  Space: "Space", Tab: "Tab", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
  Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Insert: "Insert",
  Delete: "Delete", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  NumpadAdd: "numadd", NumpadSubtract: "numsub", NumpadMultiply: "nummult", NumpadDivide: "numdiv", NumpadDecimal: "numdec",
};

/** Turns a key event into an Electron accelerator ("Ctrl+Alt+D"), or null for modifier-only presses. */
function accelerator(e) {
  let key = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^F\d{1,2}$/.test(e.code)) key = e.code;
  else if (/^Numpad\d$/.test(e.code)) key = `num${e.code.slice(6)}`;
  else key = CODE_KEYS[e.code] || null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
  return { key, mods, accel: key ? [...mods, key].join("+") : null };
}

/** Rejects combinations that would clash with the game or the copy keys. */
function problemWith({ key, mods, accel }) {
  const fKey = /^F\d{1,2}$/.test(key);
  if (!mods.length && !fKey) return "Add Ctrl, Alt or Shift: single keys are used by the game.";
  if (mods.length === 1 && mods[0] === "Shift" && !fKey) return "Shift plus a key types text in game chat. Add Ctrl or Alt.";
  if (key === "C" && mods.includes("Ctrl")) return `${accel} is the game's copy shortcut, which PoEssential uses itself.`;
  return null;
}

function stopRecording() {
  recording = false;
  $("record-hotkey").textContent = "Change…";
  window.removeEventListener("keydown", onRecordKey, true);
  api.get().then(render);
}

async function onRecordKey(e) {
  e.preventDefault();
  e.stopPropagation();
  if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    stopRecording();
    return;
  }
  const combo = accelerator(e);
  if (!combo.key) {
    $("hotkey-display").textContent = `${combo.mods.join("+")}+…`;
    return;
  }
  const problem = problemWith(combo);
  if (problem) {
    $("hotkey-display").textContent = combo.accel;
    $("hotkey-problem").textContent = problem;
    return;
  }
  recording = false;
  $("record-hotkey").textContent = "Change…";
  window.removeEventListener("keydown", onRecordKey, true);
  const state = await api.setHotkey(combo.accel);
  render(state);
  if (!state.hotkeyProblem) $("hotkey-problem").textContent = "";
}

$("record-hotkey").addEventListener("click", () => {
  if (recording) {
    stopRecording();
    return;
  }
  recording = true;
  $("hotkey-problem").textContent = "";
  $("hotkey-display").textContent = "Press the keys you want (Esc cancels)";
  $("hotkey-display").className = "hotkey-box recording";
  $("record-hotkey").textContent = "Cancel";
  window.addEventListener("keydown", onRecordKey, true);
});
$("check-clipboard").addEventListener("click", () => api.checkClipboard());

// ---- Character
async function characterAction(button, fn) {
  errorPlace = "character";
  button.disabled = true;
  $("pob-status").textContent = "Adding your character…";
  try {
    const state = await fn();
    render(state);
    if (state.lastError) {
      $("pob-status").textContent = friendly(state.lastError);
      $("pob-status").className = "status bad";
    }
    return state;
  } finally {
    button.disabled = false;
  }
}
$("char-use-build").addEventListener("click", () => {
  const file = $("char-builds").value;
  if (file) characterAction($("char-use-build"), () => api.importCharacterFile(file));
});
$("char-open").addEventListener("click", () => characterAction($("char-open"), () => api.openCharacterFile()));
$("char-account-add").addEventListener("click", () => characterAction($("char-account-add"), () => api.importCharacterFromAccount()));
$("char-import").addEventListener("click", async () => {
  const input = $("char-input").value.trim();
  if (!input) {
    $("char-input").focus();
    return;
  }
  const state = await characterAction($("char-import"), () => api.importCharacter(input));
  if (!state.lastError) $("char-input").value = "";
});
$("char-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("char-import").click();
});
$("pob-locate").addEventListener("click", async () => {
  errorPlace = "character";
  const state = await api.locatePob();
  render(state);
  if (state.lastError) {
    $("pob-status").textContent = state.lastError;
    $("pob-status").className = "status bad";
  }
});
// ---- Loot filter tab
async function loadFilter() {
  renderLootFilter(await api.filterState());
}

function renderLootFilter(s) {
  const o = s.options;
  $("filter-guide").checked = o.fromGuide;
  $("filter-char").checked = o.fromCharacter;
  for (const b of $("filter-tiers").querySelectorAll(".seg-btn")) {
    const on = Number(b.dataset.tiers) === o.tiers;
    b.setAttribute("aria-checked", String(on));
    b.tabIndex = on ? 0 : -1;
  }
  // The example matches the game: PoE2's bases, PoE1's.
  $("filter-tiers-hint").textContent =
    gameInfo.id === "poe2"
      ? "Same item type and defence, a level step up or down: e.g. Silk Robe next to Bone Raiment and Keth Raiment. Runeforged bases only sit next to Runeforged ones. Rings, amulets and belts only use the exact base."
      : "Same item type and defence, a level step up or down: e.g. Vaal Regalia next to Widowsilk Robe and Arcane Vestment. Rings, amulets and belts only use the exact base.";
  showFilterColour(o.colour, s.colourName);
  // Base filter: NeverSink's (included) and the player's own filters in PoE's folder.
  const sel = $("filter-base");
  const opt = (value, label) => {
    const x = el("option", "", label);
    x.value = value;
    return x;
  };
  const groups = [el("optgroup", "", ...s.bundled.map((b) => opt(b.id, `${b.label} (included)`)))];
  groups[0].label = "Included";
  if (s.files.length) {
    const g = el("optgroup", "", ...s.files.map((f) => opt(f, f.replace(/\.filter$/i, ""))));
    g.label = "Your filters";
    groups.push(g);
  }
  sel.replaceChildren(...groups);
  if (![...sel.options].some((x) => x.value === o.base)) sel.append(opt(o.base, `${o.base} (not found)`));
  sel.value = o.base;

  // Colour style: only for the included filters, and only where the game bundles more than one.
  const styled = s.styles.length > 1 && s.bundled.some((b) => b.id === o.base);
  for (const id of ["filter-style-label", "filter-style", "filter-style-hint"]) $(id).hidden = !styled;
  const styleSel = $("filter-style");
  styleSel.replaceChildren(...s.styles.map((x) => opt(x.id, x.label)));
  styleSel.value = o.style;

  $("filter-folder").textContent = s.folderLooksRight ? `Folder: ${s.folder}` : `${gameInfo.name}'s folder wasn't found at ${s.folder}. Pick it (Documents › My Games › ${gameInfo.filterFolder}).`;
  $("filter-folder").className = s.folderLooksRight ? "hint" : "status bad";

  const p = s.plan;
  const box = $("filter-preview");
  const group = (title, items, cls, empty) => {
    const g = el("div", "fp-group", el("p", "fp-title", `${title} `, el("span", "dim", `(${items.length})`)));
    g.append(items.length ? el("div", "fp-chips", ...items.map((x) => el("span", `fp-chip ${cls}`, x))) : el("p", "hint", empty));
    return g;
  };
  box.replaceChildren(
    el("p", "hint", `From ${s.sourceLabel}.`),
    group("Build uniques", p.uniques.map((u) => `${u.name} (${u.base})`), "unique", "None."),
    group("Build bases", p.exact, "exact", "None: import a guide or add a character."),
    group("Similar bases", p.similar, "similar", o.tiers ? "None for these bases." : "Off."),
    ...(p.unknown.length ? [el("p", "hint", `Not real base types, left out: ${p.unknown.join(", ")}.`)] : []),
    ...(p.uniques.length ? [el("p", "hint", "Filters can't tell uniques apart by name, so other uniques on the same bases light up too.")] : []),
  );
  $("filter-write").disabled = !p.exact.length && !p.uniques.length;
  const st = $("filter-status");
  st.textContent = s.message ? s.message.text : s.lastAt ? `Last created ${new Date(s.lastAt).toLocaleString()}.` : "";
  st.className = `status ${s.message?.tone ?? ""}`;
}

/** Shows the highlight colour: the picker, the sample labels and chips, and the beam's game colour. */
function showFilterColour(hex, name) {
  const view = $("view-filter");
  const h = /^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex : "#00dcdc";
  if ($("filter-colour").value.toLowerCase() !== h.toLowerCase()) $("filter-colour").value = h;
  view.style.setProperty("--hl-r", String(parseInt(h.slice(1, 3), 16)));
  view.style.setProperty("--hl-g", String(parseInt(h.slice(3, 5), 16)));
  view.style.setProperty("--hl-b", String(parseInt(h.slice(5, 7), 16)));
  if (name) $("filter-colour-name").textContent = name;
  $("filter-colour-reset").hidden = h.toLowerCase() === "#00dcdc";
}

const setFilter = async (patch) => renderLootFilter(await api.setFilterOptions(patch));
// While dragging in the picker: only the samples follow; the choice is saved when it closes.
$("filter-colour").addEventListener("input", (e) => showFilterColour(e.target.value));
$("filter-colour").addEventListener("change", (e) => void setFilter({ colour: e.target.value }));
$("filter-colour-reset").addEventListener("click", () => void setFilter({ colour: "#00dcdc" }));
$("filter-guide").addEventListener("change", (e) => void setFilter({ fromGuide: e.target.checked }));
$("filter-char").addEventListener("change", (e) => void setFilter({ fromCharacter: e.target.checked }));
$("filter-base").addEventListener("change", (e) => void setFilter({ base: e.target.value }));
$("filter-style").addEventListener("change", (e) => void setFilter({ style: e.target.value }));
for (const b of $("filter-tiers").querySelectorAll(".seg-btn")) b.addEventListener("click", () => void setFilter({ tiers: Number(b.dataset.tiers) }));
$("filter-write").addEventListener("click", async () => {
  $("filter-write").disabled = true;
  renderLootFilter(await api.writeFilter());
});
$("filter-open").addEventListener("click", async () => renderLootFilter(await api.openFilterFolder()));
$("filter-locate").addEventListener("click", async () => renderLootFilter(await api.locateFilterFolder()));

$("dps-full").addEventListener("click", async () => render(await api.setDps({ mode: "full" })));
$("dps-skill").addEventListener("click", async () => render(await api.setDps({ mode: "skill" })));
$("dps-pick").addEventListener("change", async (e) => render(await api.setDps({ mode: "skill", skill: e.target.value })));
$("cmp-character").addEventListener("click", async () => render(await api.setCompareWith("character")));
$("cmp-guide").addEventListener("click", async () => render(await api.setCompareWith("guide")));
$("engine-preview").addEventListener("change", async (e) => {
  render(await api.setEnginePreview(e.target.checked));
});
$("engine-own").addEventListener("change", async (e) => {
  render(await api.setEngineSource(e.target.checked ? "install" : "managed"));
});
$("item-art").addEventListener("change", async (e) => render(await api.setItemArt(e.target.checked)));
$("startup").addEventListener("change", async (e) => {
  render(await api.setStartup(e.target.checked));
});
$("update-install").addEventListener("click", () => void api.installUpdate());
/** A check started here is running (the button says so until the answer comes back). */
let updateChecking = false;
$("update-check").addEventListener("click", async () => {
  updateChecking = true;
  $("update-check").disabled = true;
  $("update-check").textContent = "Checking…";
  try {
    const next = await api.checkUpdates();
    updateChecking = false;
    render(next);
  } catch {
    updateChecking = false;
    render(await api.get());
  }
});
/** "14:05" today, else "12 Dec, 14:05". */
function checkedTime(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

api.onState(render);
api.get().then(render);

/** After a successful import the form folds away again. */
function collapseImport() {
  importOpened = false;
  $("import-body").hidden = true;
  $("import-toggle").setAttribute("aria-expanded", "false");
}

/** Settings → General → Pictures (items, and the passive tree's icons). */
function renderArtSetting(a) {
  if (!a) return;
  $("item-art").checked = a.enabled && a.available;
  $("item-art").disabled = !a.available;
  $("item-art-hint").textContent = a.available
    ? `Item pictures come from ${a.host ?? "the image server"}.${a.passiveHost ? ` Passive tree icons come from ${a.passiveHost}.` : ""} Each is downloaded once and kept on this PC.`
    : `Not available for ${gameInfo.name} yet.`;
}
