// Settings window. Text from builds (titles, item names) is inserted with textContent only.
import { slotName, weaponSetOf } from "./format.js";
import { basePlate, describeCard, identity, modList, socketNote, wantMark } from "./item-card.js";
import { forgetGemCards, refreshGemCard, wireGem } from "./gem-hover.js";
import { hideCard, placeCard, scrollCard } from "./hover-card.js";
import { brandMark } from "./brand.js";
import { svg } from "./icons.js";
import { infoTip, watchScroll } from "./ui.js";
import { mountTree } from "./tree.js";
import { mountFilter } from "./filter.js";
import { mountTour } from "./tour.js";
import { mountNotes } from "./notes.js";
import { mountPriceSettings } from "./price-settings.js";
import { mountFeedback } from "./feedback.js";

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

$("brand-mark").append(brandMark());
$("about-mark").append(brandMark("brand-mark sm", { small: true }));
$("start-icon-guide").append(svg("book", "icon start-svg"));
$("start-icon-char").append(svg("person", "icon start-svg"));
$("start-icon-list").append(svg("list", "icon start-svg"));
$("open-settings").append(svg("cog", "icon"));
$("planner-open").append(svg("folder", "icon"));
$("settings-close").append(svg("remove", "icon"));
$("sets-close").append(svg("remove", "icon"));
for (const e of document.querySelectorAll("[data-icon]")) e.append(svg(e.dataset.icon, "icon"));

// ---- Settings dialog: everything that isn't needed every day, in six sections.
const settingsDialog = $("settings-dialog");
const modalTabs = [...settingsDialog.querySelectorAll(".modal-tab")];
function showPane(name) {
  if (recording && recorders[recording].pane !== name) stopRecording();
  if (name === "price") void priceSettings.shown();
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
// Closing Settings (or leaving the section) while a hotkey is being recorded cancels the recording,
// so it never waits for keys out of sight.
settingsDialog.addEventListener("close", () => {
  if (recording) stopRecording();
});
// A click on the backdrop (outside the dialog box) closes it.
for (const d of [settingsDialog, $("sets-dialog"), $("report-dialog"), $("feedback-dialog")]) {
  d.addEventListener("click", (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
}
mountFeedback(api);
$("sets-open").addEventListener("click", () => {
  closeMenus(false);
  $("sets-dialog").showModal();
});
$("sets-close").addEventListener("click", () => $("sets-dialog").close());
/** The player opened "Import a different guide" (kept open across re-renders until an import). */
let importOpened = false;
$("import-toggle").addEventListener("click", () => {
  const open = $("import-body").hidden;
  importOpened = open;
  $("import-body").hidden = !open;
  $("import-toggle").setAttribute("aria-expanded", String(open));
  if (open) $("guide-input").focus();
});
// ---- Pop-up menus (game, guide, character): one open at a time; Esc or a click outside closes it.
const MENUS = { game: ["game-pick", "game-menu"], guide: ["guide-pick", "guide-menu"], char: ["char-pick", "char-menu"] };
let openMenu = null;
function showMenu(name) {
  closeMenus(false);
  const [b, m] = MENUS[name];
  $(m).hidden = false;
  $(b).setAttribute("aria-expanded", "true");
  openMenu = name;
  if ($(m).classList.contains("scroll-panel")) watchScroll($(m));
  ($(m).querySelector('[aria-checked="true"]') ?? $(m).querySelector("button:not([hidden]), input, select"))?.focus({ preventScroll: true });
}
function closeMenus(returnFocus) {
  if (!openMenu) return;
  const [b, m] = MENUS[openMenu];
  $(m).hidden = true;
  $(b).setAttribute("aria-expanded", "false");
  openMenu = null;
  if (returnFocus) $(b).focus();
}
/** Closes the open menu after a pick made with the mouse (keyboard users keep it open and press Esc). */
const closeOnPointer = (e) => e?.detail > 0 && closeMenus(false);
for (const [name, [b]] of Object.entries(MENUS)) $(b).addEventListener("click", () => (openMenu === name ? closeMenus(false) : showMenu(name)));
document.addEventListener("pointerdown", (e) => {
  // A dialog opened from a menu (the character video) leaves it open behind, to carry on there.
  if (openMenu && !e.target.closest?.(".pop-wrap") && !document.querySelector("dialog[open]")) closeMenus(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && openMenu && !document.querySelector("dialog[open]")) {
    e.preventDefault();
    closeMenus(true);
  }
});
$("game-trouble").addEventListener("click", () => {
  closeMenus(false);
  openSettings("trouble");
});
$("gear-import").addEventListener("click", () => {
  showMenu("guide");
  $("guide-input").focus();
});
$("gear-char").addEventListener("click", () => showMenu("char"));

// ---- Home on small windows: one panel at a time (Gear / Skill gems / In-game numbers)
const homeTabs = [...document.querySelectorAll("[data-home-tab]")];
function setHomeTab(tab) {
  $("home-grid").dataset.tab = tab;
  for (const b of homeTabs) {
    const on = b.dataset.homeTab === tab;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
}
for (const b of homeTabs) b.addEventListener("click", () => {
  notesView.close();
  setHomeTab(b.dataset.homeTab);
});
setHomeTab("gear");

// ---- Explanations, in tooltips
$("gear-info").replaceWith(
  infoTip("About the guide gear", [
    el("strong", "", "Click a slot"),
    " to see or change what PoEssential looks for on that item (its item targets). ",
    el("strong", "", "“4 must-have, 1 nice”"),
    " means an item needs those four stats to count as a match, and the fifth is a bonus.",
  ]),
);
const numsTipText = el("span", "");
$("nums-info").replaceWith(infoTip("About the in-game numbers", numsTipText, { side: "right" }));
$("char-account-tip").replaceWith(
  infoTip("About your last import", "When you import a character in Path of Building (Import/Export Build), it keeps a copy of what it got from your Path of Exile account. PoEssential reads that copy with its own, newer Path of Building, so recent skills show up, and follows your next imports there."),
);
watchScroll($("equip"));
watchScroll($("skills-list"));

$("char-code-toggle").addEventListener("click", () => {
  const box = $("char-code");
  box.hidden = !box.hidden;
  $("char-code-toggle").setAttribute("aria-expanded", String(!box.hidden));
  if (!box.hidden) $("char-input").focus();
});

// ---- The game (PoE1 or PoE2): picked at start, switched from here or the tray (restarts the app).
let gameInfo = { id: "poe1", name: "Path of Exile", short: "PoE1", pob: "Path of Building Community", filterFolder: "Path of Exile", folderHint: "Documents › My Games › Path of Exile", other: "Path of Exile 2" };
const SITES = {
  poe1: "pobb.in, pob.codes, poe.ninja, Maxroll, pastebin, rentry or poedb",
  poe2: "pobb.in, poe.ninja, poe2db, Mobalytics, Maxroll, pastebin or rentry",
};
function renderGame(g) {
  if (!g) return;
  gameInfo = g;
  $("game-name").textContent = g.short;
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
      closeMenus(false);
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
  closeMenus(false);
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
  hideCard();
  if (view === "targets") document.dispatchEvent(new CustomEvent("view:targets", { detail: slot ? { slot } : undefined }));
  if (view === "filter") void filterView.activate();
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
api.onView(showView);

// ---- The tour: opens with the window once per start until "Don't show this at start" is
// ticked, and from Settings > How it works.
let tourHidden = false;
/** The price check's key, "" when the player removed it. */
let priceKey = "";
const tour = mountTour({
  context: () => ({ game: gameInfo, hotkey: $("hotkey-chip-v").textContent || "Ctrl+B", priceKey, hidden: tourHidden }),
  onHide: (hidden) => {
    tourHidden = hidden;
    void api.setTourHidden(hidden);
  },
});
$("tour-open").addEventListener("click", () => {
  settingsDialog.close();
  tour.open();
});
// "How to add my character?": the tour's character video by itself.
for (const id of ["start-char-how", "char-how"]) $(id).addEventListener("click", () => tour.openOne("pob"));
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

// ---- Context bar: the guide (and its loadout), the character, Path of Building and the hotkey
function renderContext(state) {
  const c = state.character;
  const g = state.guide;
  const e = c?.engine;
  $("guide-pick-v").replaceChildren(...(g ? [g.title, el("span", "sep", "·"), el("span", "note", g.current.label)] : ["Import a guide"]));
  $("guide-pick").classList.toggle("todo", !g);
  $("guide-pick").title = g ? `${g.title} · ${g.current.label}` : "";
  const a = c?.active;
  $("char-pick-v").textContent = a ? a.label.replace(/^PoB (XML|code) · /, "") : "Add your character";
  $("char-pick").classList.toggle("todo", !a);
  $("char-pick").title = a ? a.label : "";

  // Path of Building: ready, setting up, or a problem (its settings open on click).
  const pobOk = !!c?.pobDir && e?.state === "ready";
  const pobBad = e?.state === "error" || (!c?.pobDir && (c?.engineSource === "install" || c?.managed?.state === "error"));
  const short = !c?.pobDir
    ? c?.engineSource === "install"
      ? "not found"
      : c?.managed?.state === "downloading"
        ? `setting up ${Math.round((c.managed.progress ?? 0) * 100)}%`
        : c?.managed?.state === "error"
          ? "problem"
          : "setting up…"
    : e?.state === "error"
      ? "problem"
      : // Starting or loading a character keeps the version: the dot and the tip say it's busy,
        // and the bar doesn't change width (which would shift the Guide and character slots).
        (c.pobVersion ?? (e?.state === "ready" ? "ready" : "starting…"));
  $("pob-chip-v").textContent = short;
  $("pob-dot").className = `dot ${pobOk ? "ok" : pobBad ? "bad" : "busy"}`;
  $("pob-chip").classList.toggle("bad", pobBad);
  const pobTip = $("pob-chip-tip");
  pobTip.replaceChildren(
    el("strong", "", pobOk ? `Path of Building ${c.pobVersion ?? ""} is ready.` : pobBad ? "Path of Building has a problem." : e?.state === "loading" ? "Path of Building is loading your character." : "Path of Building is getting ready."),
    " ",
    pobBad ? ($("pob-status").textContent || c?.managed?.message || "") : "It calculates the DPS, life and defence numbers. PoEssential keeps its own copy up to date.",
    el("p", "", "Click for its settings."),
  );

  // Hotkey
  $("hotkey-chip-v").textContent = state.hotkey;
  const hkBad = !!state.diag?.hotkeyError;
  priceKey = state.price?.hotkey ?? "";
  $("hotkey-chip").classList.toggle("bad", hkBad);
  $("hotkey-chip-tip").replaceChildren(
    hkBad ? el("strong", "", state.diag.hotkeyError) : el("span", "", "In game, hover an item and press ", el("strong", "", state.hotkey), " to check it", ...(priceKey ? [", or ", el("strong", "", priceKey), " to see its price."] : ["."])),
    el("p", "", !hkBad && priceKey ? "Click to change the keys." : "Click to change it."),
  );
  priceSettings.render(state);
  for (const x of document.querySelectorAll(".hotkey-text")) x.textContent = state.hotkey;

  // The game: running or not
  $("game-dot").className = `dot ${state.poeActive ? "ok" : ""}`;
  $("game-status").textContent = state.poeActive ? `${gameInfo.name} is running. Hover an item and press ${state.hotkey}.` : `Waiting for ${gameInfo.name}. It has to be the active window.`;
  $("game-pick").setAttribute("aria-label", `Game: ${gameInfo.name}, ${state.poeActive ? "running" : "waiting for the game"}`);
}
$("pob-chip").addEventListener("click", () => openSettings("pob"));
$("hotkey-chip").addEventListener("click", () => openSettings("general"));

function renderDiag(d, state) {
  if (!d) return;
  const rows = [
    [navigator.platform.startsWith("Linux") ? "System helper (X11)" : "Windows helper", d.helperLoaded ? "loaded" : `not loaded: ${d.helperError || "unknown error"}`],
    ["Game", `${gameInfo.name} (${gameInfo.short})`],
    ["Active program", `${d.foregroundExe || "none"}${d.poeActive ? ` (${gameInfo.name})` : ""}`],
    [`Item check ${state.hotkey}`, d.hotkeyError ? d.hotkeyError : d.hotkeyRegistered ? "on (the game is active)" : `off until ${gameInfo.name} is the active window`],
    ...(state.price?.hotkey ? [[`Price check ${state.price.hotkey}`, state.price.hotkeyError ?? (state.price.hotkeyRegistered ? "on (the game is active)" : `off until ${gameInfo.name} is the active window`)]] : []),
    ...(state.hideout?.hotkey ? [[`Hideout ${state.hideout.hotkey}`, state.hideout.hotkeyError ?? (state.hideout.hotkeyRegistered ? "on (the game is active)" : `off until ${gameInfo.name} is the active window`)]] : []),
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
          // Path of Building busy with the active character: said in its own row, so the menu
          // doesn't grow a status line (and jump) for the few seconds it takes.
          const busy = ch.id === c.activeId && c.pobDir && (c.engine?.state === "starting" || c.engine?.state === "loading");
          const sub = busy
            ? "Path of Building is loading it…"
            : [ch.source, ch.synced ? "kept in sync" : `imported ${new Date(ch.importedAt).toLocaleDateString()}`, ch.auto ? "picked automatically" : ""].filter(Boolean).join(" · ");
          const pick = radio(ch.id === c.activeId, ch.label, sub, async (e) => {
            closeOnPointer(e);
            render(await api.selectCharacter(ch.id));
          });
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
    $("char-account-name").textContent = [d.name, d.className, d.level ? `Lv ${d.level}` : ""].filter(Boolean).join(" · ");
    $("char-account-text").textContent = [d.league, `imported ${when}`].filter(Boolean).join(" · ");
  }
  // Skills the active character has that this Path of Building doesn't know (account imports).
  const active = c.characters.find((ch) => ch.id === c.activeId);
  const missing = active?.missingSkills ?? [];
  $("char-missing").hidden = !missing.length;
  if (missing.length) {
    const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}`;
    $("char-missing").textContent =
      `Left out: ${list}, with ${missing.length === 1 ? "its" : "their"} supports. This Path of Building doesn't know ${missing.length === 1 ? "it" : "them"} yet.` +
      " A newer Path of Building will bring them in.";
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
      : (e.state === "starting" || e.state === "loading") && a
        ? "" // said in the character's row
        : e.state === "starting"
          ? `${pob} is starting (a few seconds)…`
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
  renderNumsTip(c);
}

/** "Numbers are for: My character | The guide build" (only when there's a guide). */
let compareText = "";
function renderCompare(c, g) {
  const row = $("compare-row");
  row.hidden = !g;
  compareText = "";
  if (!g) return;
  const kind = c.comparing?.kind;
  const hasChar = c.characters.length > 0;
  for (const [id, k] of [["cmp-character", "character"], ["cmp-guide", "guide"]]) {
    const b = $(id);
    b.setAttribute("aria-checked", String(kind === k));
    b.tabIndex = kind === k ? 0 : -1;
  }
  $("cmp-character").disabled = !hasChar;
  const skill = c.comparing?.mainSkill && c.dps?.mode !== "full" ? ` Main skill: ${c.comparing.mainSkill}.` : "";
  compareText =
    kind === "guide"
      ? `${hasChar ? "" : "No character added, so "}DPS, life and defence changes are for the guide build: its gear, tree and skills for the gear you picked.${skill}`
      : `DPS, life and defence changes are for your character.${skill}`;
}

/** "DPS to compare: Full DPS | Specific skill [skill ▾]" (whenever something is compared). */
function renderDps(c) {
  const d = c.dps;
  const row = $("dps-row");
  row.hidden = !c.comparing || !d;
  dpsText = "";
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
  dpsGem = d.gem;
  pick.disabled = !names.length;
  const whose = c.comparing.kind === "guide" ? "the guide build" : "your character";
  // A problem shows under the choice; the rest is the panel's tooltip.
  const warn = d.mode === "skill" && (!d.skill || d.found === false);
  $("dps-note").hidden = !warn;
  $("dps-note").textContent =
    d.mode === "full"
      ? `DPS changes add up every skill ${whose} uses (Path of Building's Full DPS), including ones you don't use at the same time.`
      : !d.skill
        ? "Pick the skill whose DPS item comparisons show."
        : d.found === false
          ? `This loadout of ${whose} doesn't use ${d.skill}, so DPS changes are for ${c.comparing.mainSkill ?? "its main skill"}.`
          : !d.skills.length
            ? `DPS changes are for ${d.skill}. The skill list appears once Path of Building has loaded ${whose}.`
            : `DPS changes are for ${d.skill} only.`;
  dpsText = warn ? "" : $("dps-note").textContent;
}
let dpsText = "";
let dpsGem;
function renderNumsTip(c) {
  numsTipText.replaceChildren(
    el("strong", "", "When you press the hotkey"),
    ", the panel shows what the item would do to DPS, life and defences, calculated by Path of Building.",
    ...[compareText, dpsText].filter(Boolean).map((t) => el("p", "", t)),
  );
  $("nums-empty").hidden = !$("compare-row").hidden || !$("dps-row").hidden;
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
  $("engine-own").checked = own;
  const linux = navigator.platform.startsWith("Linux");
  $("engine-own-hint").textContent =
    own && !c.install
      ? linux
        ? "Path of Building wasn't found. Install it from Flathub (Path of Building, community.pathofbuilding.PathOfBuilding), or untick this to use PoEssential's own copy."
        : "Path of Building wasn't found in the usual places. Use “Locate Path of Building” above."
      : linux
        ? "On Linux: the Path of Building Flatpak from Flathub. Its numbers are only as current as your PoB: it updates when you open it."
        : "For PoB's beta branch or a modified copy. Its numbers are only as current as your PoB: it updates when you open it.";
}

/** Start with Windows and app updates. */
function renderShell(sh) {
  if (!sh) return;
  if (navigator.platform.startsWith("Linux")) $("startup-title").textContent = "Start when you sign in";
  $("startup").checked = sh.startup.enabled;
  $("startup").disabled = !sh.startup.available;
  $("startup-hint").hidden = sh.startup.available;
  const u = sh.update;
  const line = $("update-line");
  // "Install update" (or Install now in the prompt) restarts by itself once it's downloaded:
  // no button then, only what's happening.
  const restarting = (u.state === "ready" || u.state === "downloading") && u.when === "now";
  line.textContent =
    u.state === "ready" && restarting
      ? `Installing PoEssential ${u.version}. PoEssential closes and starts again by itself in a moment.`
      : u.state === "ready"
      ? `PoEssential ${u.version} is downloaded. It installs when PoEssential closes, or restart now to install it.`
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
  const canInstall = !restarting && (u.state === "ready" || u.state === "available" || (u.state === "error" && !!u.version));
  $("update-install").hidden = !canInstall;
  $("update-install").textContent = u.state === "ready" ? "Restart now" : "Install update";
  $("auto-updates").checked = sh.autoUpdates !== false;
  $("auto-updates").disabled = !sh.packaged;
  // Checking needs the installed app (it has the update feed); not while a check or download runs.
  const check = $("update-check");
  check.hidden = u.state === "ready" || u.state === "downloading";
  check.disabled = u.state === "off" || u.state === "checking" || updateChecking;
  check.textContent = u.state === "checking" || updateChecking ? "Checking…" : "Check for updates";
  check.title = u.state === "off" ? "Available in the installed app." : "";
  $("about-version").textContent = sh.version;
  $("foot-version").textContent = restarting ? `Installing PoEssential ${u.version}…` : u.state === "ready" ? `PoEssential ${u.version} is downloaded · restart in Settings` : `PoEssential ${sh.version}`;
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
  // Imported before PoEssential read this site's guides better: a new download brings in what it missed.
  const outdated = $("guide-outdated");
  outdated.hidden = !u.outdated;
  outdated.textContent = u.outdated ? `PoEssential reads more of ${u.site}'s guides now (${u.outdated}). Check for updates to bring it in.` : "";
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
// ---- Guide gap and Patch impact: in a dialog inside the app, or moved to their own window.
const reportDialog = $("report-dialog");
$("report-close").append(svg("remove", "icon"));
$("report-close").addEventListener("click", () => reportDialog.close());
/** Each report is mounted once, the first time it opens (gap.js / patch.js load then). */
const reports = {};
let reportShown;
async function openReport(kind) {
  closeMenus(false);
  reportShown = kind;
  $("report-h").textContent = kind === "gap" ? "Guide gap" : "Patch impact";
  $("report-gap").hidden = kind !== "gap";
  $("report-patch").hidden = kind !== "patch";
  if (!reportDialog.open) reportDialog.showModal();
  if (kind === "patch") void api.patch.opened();
  if (reports[kind]) return void reports[kind].refresh();
  if (kind === "gap") {
    const { mountGap } = await import("./gap.js");
    reports.gap = mountGap($("report-gap"), api.gap, { onLeave: () => reportDialog.close() });
  } else {
    const { mountPatch } = await import("./patch.js");
    reports.patch = mountPatch($("report-patch"), api.patch);
  }
}
$("gap-open").addEventListener("click", () => {
  if (!lastGear?.[0]) showMenu("guide");
  else if (!lastGear[1].character?.active) showMenu("char");
  else void openReport("gap");
});
$("patch-open").addEventListener("click", () => void openReport("patch"));
$("report-window").addEventListener("click", () => {
  void (reportShown === "patch" ? api.patch.openWindow() : api.gap.openWindow());
  reportDialog.close();
});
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
  const radios = g.loadouts.map((l) =>
    radio(g.selection.kind === "loadout" && g.selection.key === l.key, l.label, lv(l), async (e) => {
      closeOnPointer(e);
      render(await api.select({ kind: "loadout", key: l.key }));
    }),
  );
  if (g.selection.kind === "sets") radios.push(radio(true, g.current.label, "picked sets", () => undefined));
  list.replaceChildren(...radios);
  radioGroup(list);
  list.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: "nearest" });

  const level = state.character?.active?.level;
  const hasLevels = g.loadouts.some((l) => l.levelRange);
  $("match-level").hidden = !(level && hasLevels);
  if (level) $("match-level").textContent = `Match my character's level (Lv ${level})`;

  fillSelect($("set-tree"), g.sets.trees, g.current.treeSpecIndex);
  fillSelect($("set-items"), g.sets.items, g.current.itemSetId);
  fillSelect($("set-skills"), g.sets.skills, g.current.skillSetId);
  fillSelect($("set-config"), g.sets.configs, g.current.configSetId);
  // Guides without named loadouts are picked by sets: make that the obvious action.
  $("sets-open").textContent = g.loadouts.every((l) => l.kind === "fallback") ? "Pick tree, items and skills" : "Choose sets";
  if (state.level) $("level").value = String(state.level);
}

/**
 * The paper doll: [slot, grid area, glyph]. Rings and the amulet are one unit tall. Ring 3 shows
 * only when the guide fills it: few builds have the slot (the Ritualist's Unfurled Finger).
 */
const DOLL = [
  ["Weapon 1", "w1", "weapon"],
  ["Helmet", "hl", "helmet"],
  ["Weapon 2", "w2", "weapon"],
  ["Ring 3", "r3", "ring", "compact"],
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
const SHORT = { "Body Armour": "Body" };

/** "Goldrim, Leather Cap" -> ["Goldrim", "Leather Cap"]; rares are listed by base only. */
function splitName(s) {
  if (s.rarity !== "UNIQUE" && s.rarity !== "RELIC") return [s.item, ""];
  const i = s.item.indexOf(", ");
  return i > 0 ? [s.item.slice(0, i), s.item.slice(i + 2)] : [s.item, ""];
}

/** What a slot is checked against, in a few words ("3 must-have, 2 nice"). */
function targetWords(t) {
  if (!t) return "";
  if (t.unique) return "This unique only";
  const parts = [t.must.length ? `${t.must.length} must-have` : "", t.nice.length ? `${t.nice.length} nice` : ""].filter(Boolean);
  return parts.length ? parts.join(", ") : "Any of this base";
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
  // The same words on the slot, on its card and for screen readers.
  const shown = label ?? SHORT[name] ?? slotName(name);
  text.append(el("span", "gslot-name", shown));
  cell.append(frame, text);
  if (!s) {
    cell.classList.add("empty");
    cell.setAttribute("aria-label", `${shown}: empty`);
    return cell;
  }
  const [item, base] = splitName(s);
  cell.classList.add("filled", rarityClass(s.rarity));
  if (s.art) addArt(cell, frame, s.art);
  text.append(el("span", `gslot-item ${rarityClass(s.rarity)}`, item));
  if (base) text.append(el("span", "gslot-base", base));
  if (s.target) text.append(el("span", "gslot-meta", targetWords(s.target)));
  if (s.target?.edited) cell.classList.add("edited");
  cell.setAttribute("aria-label", `${shown}: ${s.item}`);
  cell.setAttribute("aria-description", describeCard(s.card, s.rarity));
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
  cell.classList.add("has-card");
  cell.tabIndex = 0;
  cell.setAttribute("role", "button");
  const open = () => {
    tipSlot = s.slot;
    showSlotTip(cell, s);
  };
  const close = () => {
    tipSlot = null;
    hideCard();
    // The mouse passed over another slot: the one with keyboard focus gets its card back.
    const focused = document.activeElement;
    if (focused !== cell && focused?.classList.contains("has-card") && focused.matches(":focus-visible")) focused.dispatchEvent(new Event("focus"));
  };
  // The card lets the mouse through to the slots under it; a card taller than the window scrolls from its slot.
  cell.addEventListener("wheel", (e) => scrollCard(e.deltaY) && e.preventDefault(), { passive: false });
  cell.addEventListener("mouseenter", open);
  cell.addEventListener("focus", open);
  cell.addEventListener("mouseleave", close);
  cell.addEventListener("blur", close);
  cell.addEventListener("click", () => showView("targets", s.slot));
  cell.addEventListener("keydown", (e) => {
    if ((e.key === "PageDown" || e.key === "PageUp") && scrollCard(e.key === "PageDown" ? 200 : -200)) return void e.preventDefault();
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

/** The author's notes: names in them point at the guide's gear and gems. */
const notesView = mountNotes({
  gemCards: api.gemCards,
  artOn: () => artOn,
  slotCard: (anchor, slot) => {
    const s = lastGear?.[0]?.slots.find((x) => x.slot === slot);
    if (s?.target) showSlotTip(anchor, s);
  },
});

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
  const cells = DOLL.filter(([name]) => name !== "Ring 3" || bySlot.has(name)).map(([name, area, glyph, size]) => {
    placed.add(name);
    if (name.startsWith("Weapon ")) {
      // Labelled "Main hand" / "Off hand" in every set: the switch above says which set is shown.
      const slot = weaponSlotIn(name, shownWeaponSet);
      return slotCell(slot, area, glyph, size, bySlot.get(slot), slotName(name));
    }
    return slotCell(name, area, glyph, size, bySlot.get(name));
  });
  $("doll").replaceChildren(...cells);
  const flaskSlots = FLASKS[gameInfo.id] ?? FLASKS.poe1;
  const row = (name, glyph, s, label) => {
    placed.add(name);
    return slotCell(name, null, glyph, "row", s, label);
  };
  const flasks = flaskSlots.filter((n) => n.startsWith("Flask"));
  const charms = flaskSlots.filter((n) => n.startsWith("Charm"));
  $("flasks").replaceChildren(...flasks.map((n) => row(n, "flask", bySlot.get(n))));
  $("charms").replaceChildren(...charms.map((n) => row(n, "charm", bySlot.get(n))));
  // The passive tree's jewels: every one, the panel scrolls when a build has many.
  const jewels = (g?.slots ?? []).filter((s) => /^Jewel \d+$/.test(s.slot));
  $("jewels").replaceChildren(...jewels.map((s) => row(s.slot, "jewel", s, "Jewel")));
  const count = (names) => `${names.filter((n) => bySlot.has(n)).length}/${names.length}`;
  $("flasks-n").textContent = count(flasks);
  $("charms-n").textContent = count(charms);
  $("jewels-n").textContent = String(jewels.length);
  $("charms-h").hidden = $("charms").hidden = !charms.length;
  $("jewels-h").hidden = $("jewels").hidden = !jewels.length;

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
  // No guide and no list of their own: the page says how to start instead of showing gear.
  const starting = !g && !custom;
  const char = state.character?.active;
  $("home-h").textContent = starting ? "Get started" : "Your guide's gear";
  $("home-purpose").hidden = !starting;
  $("home-keys").hidden = starting;
  $("first-steps").hidden = !starting;
  $("gear-hint").hidden = !g?.slots.length;
  $("step-char").textContent = char ? char.label : "Optional: shows what items do to your damage and life";
  $("gear-char").textContent = char ? "Change" : "Add";
  $("gear-empty").hidden = starting || !!g?.slots.length;
  // The Guide gap report needs both builds: with one of them, its button says which is missing and opens that menu.
  const gapNeeds = !g ? "Import a guide first" : !char ? "Add your character first" : "";
  $("gap-open").hidden = !(g || char);
  $("gap-open").classList.toggle("needs", !!gapNeeds);
  $("gap-open").title = gapNeeds ? `${gapNeeds}: the report compares the two.` : "";
  $("gap-open-v").textContent = gapNeeds || "What to fix first to match the guide";
  $("patch-open").hidden = !(g || char);
  // After a game update: the button says what it did to the build, until the report is opened.
  const notice = state.patchNotice;
  const patchBtn = $("patch-open");
  patchBtn.classList.toggle("notice", !!notice);
  $("patch-open-v").textContent = notice ? notice.text : "What the last game update changed";
  patchBtn.title = notice ? `${notice.text}. Open the report to see each change.` : "";
  $("gear-empty-text").textContent = !custom
    ? "This item set has no items."
    : g
      ? "This gear has no items. Your own list is what items are checked against."
      : "Your own list is what items are checked against. Import a guide to see its gear here too.";

  renderSkills(g, state);
  const from = g?.update;
  notesView.render(g?.notes, from?.page ? { url: from.page, site: from.site } : undefined);
  importNotes = g?.warnings ?? [];
  $("notes-btn").hidden = !importNotes.length;
  // Quiet: item checks still work, so it's a note on the import, not an alarm.
  $("notes-btn").replaceChildren(svg("info", "icon sm"), `${importNotes.length} import note${importNotes.length === 1 ? "" : "s"}`);
  $("notes-btn").setAttribute("aria-label", `${importNotes.length} note${importNotes.length === 1 ? "" : "s"} on how the guide was imported`);

  if (focused) document.querySelector(`.gslot[data-slot="${CSS.escape(focused)}"], .extra[data-slot="${CSS.escape(focused)}"]`)?.focus();
  const reopen = tipSlot && bySlot.get(tipSlot)?.target ? document.querySelector(`[data-slot="${CSS.escape(tipSlot)}"].has-card`) : null;
  if (reopen) showSlotTip(reopen, bySlot.get(tipSlot));
  else if (!refreshGemCard()) hideCard();
}

// ---- Skill gems: the loadout's gem groups as cards, skill gem first, supports under it
const gemGroupName = (grp) => grp.gems.filter((x) => !x.support).map((x) => x.name).join(", ") || grp.label;

/** One gem group: where it's socketed, then its gems with level / quality. */
function skillCard(grp, mainSkill, at) {
  const main = !!mainSkill && grp.gems.some((x) => !x.support && x.name === mainSkill);
  const card = el("article", `skill-card${main ? " main" : ""}${grp.gems.every((x) => !x.enabled) ? " off" : ""}`);
  const head = el("div", "skill-head", el("span", "skill-where", grp.slot ? (SHORT[grp.slot] ?? slotLabel(grp.slot)) : grp.weaponSet ? `Weapon set ${grp.weaponSet}` : "No item slot"));
  if (main) head.append(el("span", "skill-main", "Main skill"));
  card.append(head);
  const list = el("ul", "skill-gems");
  for (const [i, gem] of grp.gems.entries()) {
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
    if (lq[0] || lq[1]) li.append(el("span", "gem-lq", lq[1] ? `${lq[0] || "–"} / ${lq[1]}` : lq[0]));
    li.tabIndex = -1;
    wireGem(li, gem, { ask: api.gemCards, at: `home:${at}.${i}`, art: artOn });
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

let gemCardsFrom;

// The gem list is one Tab stop: up and down go from gem to gem.
$("skills-list").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const rows = [...$("skills-list").querySelectorAll(".gem")];
  const from = rows.indexOf(document.activeElement);
  const to = rows[from < 0 ? 0 : from + (e.key === "ArrowDown" ? 1 : -1)];
  if (!rows.length) return;
  e.preventDefault();
  to?.focus();
});

function renderSkills(g, state) {
  // Another Path of Building (an update, or the player's own install) can say something else.
  const pob = `${state.character?.pobDir ?? ""}|${state.character?.pobVersion ?? ""}`;
  if (pob !== gemCardsFrom) forgetGemCards();
  gemCardsFrom = pob;
  const focusedGem = document.activeElement?.closest?.(".gem")?.dataset.gemAt;
  const groups = g?.skills ?? [];
  const mainSkill = state.character?.comparing?.mainSkill;
  $("skills-count").textContent = groups.length ? `${groups.length} group${groups.length === 1 ? "" : "s"}` : "";
  $("skills-list").replaceChildren(...(groups.length ? groups.map((grp, at) => skillCard(grp, mainSkill, at)) : [el("p", "hint", g ? "No gems in this skill set." : "Import a guide to see its skill gems.")]));
  if (focusedGem) document.querySelector(`.gem[data-gem-at="${CSS.escape(focusedGem)}"]`)?.focus();
}

// ---- Hover cards: what a slot is checked against, and a gem group's gems
/** The slot whose card is open (kept across re-renders). */
let tipSlot = null;
/** Notes from the guide import (parts it couldn't fully read), shown on the "N import notes" button. */
let importNotes = [];
{
  const b = $("notes-btn");
  const open = () =>
    placeCard(b, [
      el("p", "tip-head", el("span", "", "About this guide's import")),
      el("ul", "tip-list", ...importNotes.map((x) => el("li", "", x))),
      el("p", "tip-foot", "Item checks still work. Only what's named here may be less exact."),
    ]);
  b.addEventListener("mouseenter", open);
  b.addEventListener("focus", open);
  b.addEventListener("click", open);
  b.addEventListener("mouseleave", hideCard);
  b.addEventListener("blur", hideCard);
}

/** PoB names passive-tree jewel sockets by node id ("Jewel 61666"); swap weapons "Weapon 1 Swap". */
const slotLabel = slotName;

function showSlotTip(anchor, s) {
  const t = s.target;
  const card = s.card;
  const facts = card?.facts ?? {};
  const [name, base] = splitName(s);
  const about = [base, ...identity(facts, s.rarity)].filter(Boolean);
  const head = el("header", "tip-top", el("p", `tip-name ${rarityClass(s.rarity)}`, name), el("p", "tip-about", about.join(" · "), facts.corrupted ? el("span", "bad", " · Corrupted") : null));
  const parts = [head];
  // Its own numbers, on a plate of their own; an item without any only says who can use it.
  const plate = basePlate(facts);
  if (plate) parts.push(plate);

  const body = el("div", "tip-body");
  const add = (node) => node && body.append(node);
  if (card) {
    add(modList("Implicit", card.implicit));
    add(modList("Enchant", card.enchant));
    const of = (affix) => card.mods.filter((l) => l.affix === affix);
    const known = card.mods.some((l) => l.affix);
    add(modList("Prefixes", of("prefix")));
    add(modList("Suffixes", of("suffix")));
    add(modList(known ? "Other mods" : "Mods", of(undefined)));
  }
  // Checked, but not one line of the item: a resistance total, or a stat the player added.
  if (card?.rest.length) {
    add(
      el(
        "section",
        "mods",
        el("h3", "mods-label", "Also checked"),
        el("ul", "mods-list", ...card.rest.map((r) => el("li", "mod wanted", wantMark(r.want), el("span", "mod-text", r.need ? el("span", "mod-asked", r.need) : null, r.need ? " " : null, r.text.replace(/#%?\s?/, ""))))),
      ),
    );
  }
  if (card) {
    const sockets = socketNote(facts.sockets);
    add(card.rune.length ? modList("Runes", card.rune, sockets) : sockets ? el("section", "mods", el("h3", "mods-label", facts.sockets.runes.length ? "Runes" : "Sockets", el("span", "mods-note", sockets))) : null);
  }
  if (body.childNodes.length) parts.push(body);

  // What's checked, and what the marks mean.
  const foot = el("footer", "tip-foot");
  if (t) {
    const wants = [...(card?.mods ?? []), ...(card?.rest ?? [])].map((l) => l.want);
    const key = el("p", "tip-key");
    if (t.unique) key.append(el("span", "tip-key-part", wantMark("must"), "Must be this unique"));
    if (wants.includes("must")) key.append(el("span", "tip-key-part", wantMark("must"), "Must have"));
    if (wants.includes("nice")) key.append(el("span", "tip-key-part", wantMark("nice"), t.niceAtLeast ? `Optional, at least ${t.niceAtLeast}` : "Optional"));
    if (!key.childNodes.length) key.append("Any item of this base counts.");
    foot.append(key);
    const bases = t.bases?.filter((b) => b !== (base || name)) ?? [];
    if (bases.length) foot.append(el("p", "", `${t.bases.length > bases.length ? "Also counts" : "Bases that count"}: ${bases.join(", ")}`));
    if (t.minItemLevel) foot.append(el("p", "", `Item level ${t.minItemLevel} or higher`));
    foot.append(el("p", "", t.reference ? "For reference: items are checked against your own list. Click to edit it." : t.edited ? "With your changes. Click to edit what's checked." : "From the guide. Click to edit what's checked."));
    parts.push(foot);
  }
  placeCard(anchor, parts);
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

/** The keys that can be recorded, each with its section and its parts on the page. `remove`: the ones the player can go without. */
const priceSettings = mountPriceSettings($("pane-price"), api, (state) => render(state), () => openSettings("general"));
const recorders = {
  check: { pane: "general", box: $("hotkey-display"), button: $("record-hotkey"), problem: $("hotkey-problem") },
  price: { pane: "general", box: $("price-hotkey-display"), button: $("record-price-hotkey"), problem: $("price-hotkey-problem"), remove: $("remove-price-hotkey") },
  hideout: { pane: "general", box: $("hideout-hotkey-display"), button: $("record-hideout-hotkey"), problem: $("hideout-hotkey-problem"), remove: $("remove-hideout-hotkey") },
};
/** Which one is being recorded, or false. */
let recording = false;
let errorPlace = "guide";

let firstRender = true;
let lastTargetsKey = null;

function render(state) {
  // A new guide, loadout or character while the tree is open: show the new builds.
  if (currentView === "tree") void treeView.activate();
  // The same on the Loot filter page: another guide stage can put its file out of date.
  if (currentView === "filter") void filterView.refresh();
  artOn = !!(state.itemArt?.available && state.itemArt?.enabled);
  renderStart(state);
  if (firstRender) {
    firstRender = false;
    // #targets/<slot> opens the Item targets editor on that slot (Guide gap's "Edit slot rule").
    const [fromHash, hashSlot] = location.hash.replace("#", "").split("/");
    const nothingSetUp = !state.guide && !state.character?.active && !state.targets.customCount;
    if (VIEWS[fromHash]) showView(fromHash, hashSlot ? decodeURIComponent(hashSlot) : undefined);
    else if (!state.setupDone && nothingSetUp) showView("start");
    // Once per start (or #tour, for the design preview): the tour opens over the window.
    tourHidden = !!state.tour?.hidden;
    if (fromHash === "tour" || state.tour?.atStart) {
      queueMicrotask(() => {
        tour.open();
        void api.tourShown();
      });
    }
  }
  renderGame(state.game);
  void refreshPlanner();
  // A different guide, loadout or target mode while Item targets is open: reload its editor.
  const targetsKey = JSON.stringify([state.guide?.title, state.guide?.current, state.targets.mode]);
  if (targetsKey !== lastTargetsKey && lastTargetsKey !== null && currentView === "targets") document.dispatchEvent(new CustomEvent("view:targets"));
  lastTargetsKey = targetsKey;
  // The league can be picked on the price check's pop-up too: Item targets shows the same one.
  document.dispatchEvent(new CustomEvent("trade:league", { detail: state.price?.league }));
  if (state.tierSlack !== undefined && document.activeElement !== $("tier-slack")) $("tier-slack").value = String(state.tierSlack);
  renderCharacter(state.character, state.guide);
  renderContext(state);
  renderGuide(state.guide, state);
  if (recording !== "check") {
    $("hotkey-display").textContent = state.hotkey;
    $("hotkey-display").className = "hotkey-box";
  }
  $("hotkey-problem").textContent = state.hotkeyProblem || "";
  for (const which of ["price", "hideout"]) {
    const { box, problem, remove } = recorders[which];
    const key = state[which]?.hotkey;
    if (recording !== which) {
      box.textContent = key || "None";
      box.className = "hotkey-box";
      problem.textContent = state[which]?.hotkeyError ?? "";
    }
    remove.hidden = !key || recording === which;
  }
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
      closeMenus(false);
    }
  } finally {
    $("import").disabled = false;
  }
});
$("guide-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("import").click();
});

// ---- Loadout
$("match-level").addEventListener("click", async (e) => {
  closeOnPointer(e);
  render(await api.levelFromCharacter());
});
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
  if (key === "V" && mods.length === 1 && mods[0] === "Ctrl") return `${accel} is the paste shortcut, which PoEssential uses for the hideout key.`;
  return null;
}

function stopRecording() {
  recorders[recording].button.textContent = "Change";
  recording = false;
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
  const which = recording;
  const { box, button, problem: line } = recorders[which];
  const combo = accelerator(e);
  if (!combo.key) {
    box.textContent = `${combo.mods.join("+")}+…`;
    return;
  }
  const problem = problemWith(combo);
  if (problem) {
    box.textContent = combo.accel;
    line.textContent = problem;
    return;
  }
  recording = false;
  button.textContent = "Change";
  window.removeEventListener("keydown", onRecordKey, true);
  // A refusal is shown at the key it's about.
  const { hotkeyProblem, ...state } = await api.setHotkey(combo.accel, which);
  render(state);
  if (hotkeyProblem) line.textContent = hotkeyProblem;
}

for (const [which, r] of Object.entries(recorders)) {
  r.remove?.addEventListener("click", async () => render(await api.setHotkey("", which)));
  r.button.addEventListener("click", () => {
    if (recording) {
      stopRecording();
      return;
    }
    recording = which;
    if (r.remove) r.remove.hidden = true;
    r.problem.textContent = "";
    r.box.textContent = "Press the keys you want (Esc cancels)";
    r.box.className = "hotkey-box recording";
    r.button.textContent = "Cancel";
    window.addEventListener("keydown", onRecordKey, true);
  });
}
$("check-clipboard").addEventListener("click", () => api.checkClipboard());
$("price-clipboard").addEventListener("click", () => api.checkClipboard("price"));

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
    } else closeMenus(false);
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
// ---- Loot filter tab (filter.js)
const filterView = mountFilter($("filter-root"), api, () => gameInfo);

$("dps-full").addEventListener("click", async () => render(await api.setDps({ mode: "full" })));
$("dps-skill").addEventListener("click", async () => render(await api.setDps({ mode: "skill" })));
// The picked skill's gem, for its hover card (none when the build compared with doesn't have it).
wireGem($("dps-pick"), () => dpsGem, { ask: api.gemCards, at: "dps" });
$("dps-pick").addEventListener("mousedown", hideCard);
$("dps-pick").addEventListener("change", async (e) => render(await api.setDps({ mode: "skill", skill: e.target.value })));
$("cmp-character").addEventListener("click", async () => render(await api.setCompareWith("character")));
$("cmp-guide").addEventListener("click", async () => render(await api.setCompareWith("guide")));
$("engine-own").addEventListener("change", async (e) => {
  render(await api.setEngineSource(e.target.checked ? "install" : "managed"));
});
$("item-art").addEventListener("change", async (e) => render(await api.setItemArt(e.target.checked)));
$("startup").addEventListener("change", async (e) => {
  render(await api.setStartup(e.target.checked));
});
$("update-install").addEventListener("click", () => void api.installUpdate());
$("auto-updates").addEventListener("change", async (e) => render(await api.setAutoUpdates(e.target.checked)));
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
