// Settings window. Text from builds (titles, item names) is inserted with textContent only.
import { svg } from "./icons.js";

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
$("start-icon-guide").append(svg("book", "icon start-svg"));
$("start-icon-char").append(svg("person", "icon start-svg"));
$("start-icon-list").append(svg("list", "icon start-svg"));

// ---- Views: Setup, Item targets, Start screen
const VIEWS = { setup: "view-setup", targets: "view-targets", start: "view-start" };
let currentView = "setup";
function showView(view) {
  if (!VIEWS[view]) return;
  currentView = view;
  for (const [name, id] of Object.entries(VIEWS)) $(id).hidden = name !== view;
  $("tab-setup").toggleAttribute("aria-current", view === "setup");
  $("tab-targets").toggleAttribute("aria-current", view === "targets");
  for (const id of ["tab-setup", "tab-targets"]) if ($(id).hasAttribute("aria-current")) $(id).setAttribute("aria-current", "page");
  if (view === "targets") document.dispatchEvent(new CustomEvent("view:targets"));
  window.scrollTo(0, 0);
}
$("tab-setup").addEventListener("click", () => showView("setup"));
$("tab-targets").addEventListener("click", () => showView("targets"));
$("tab-start").addEventListener("click", () => showView("start"));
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
  $("targets-summary").textContent =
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
  b.append(el("span", "choice-mark", on ? svg("check", "icon sm") : null), el("span", "choice-label", label));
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
  const items = [
    ...(t.mode === "custom"
      ? [["Targets", `your own list, ${t.customCount} slot${t.customCount === 1 ? "" : "s"}`, t.customCount > 0]]
      : [
          ["Guide", g ? g.title : "not imported", !!g],
          ["Gear", g ? `${g.current.label}${t.editedCount ? ` (${t.editedCount} edited)` : ""}` : "pick after importing", !!g],
        ]),
    ["Character", c?.active ? c.active.label.replace(/^PoB (XML|code) · /, "") : "not added", !!c?.active],
    [
      "Path of Building",
      !c?.pobDir
        ? c?.engineSource === "install"
          ? "not found"
          : c?.managed?.state === "downloading"
            ? `setting up ${Math.round((c.managed.progress ?? 0) * 100)}%`
            : c?.managed?.state === "error"
              ? "couldn't set up"
              : "setting up"
        : e?.state === "error"
          ? "error"
          : e?.state === "ready"
            ? `ready${c.pobVersion ? ` (${c.pobVersion})` : ""}`
            : "starting",
      pobOk,
    ],
    ["Hotkey", state.hotkey, !state.diag?.hotkeyError],
    ["Game", state.poeActive ? "active" : "waiting", state.poeActive],
  ];
  $("ready").replaceChildren(
    ...items.map(([k, v, ok]) => el("li", ok ? "is-ok" : "is-todo", svg(ok ? "check" : "info", `icon sm ${ok ? "ok" : "dim"}`), el("span", "ready-k", k), el("span", "ready-v", v))),
  );
}

function renderDiag(d, state) {
  if (!d) return;
  const rows = [
    ["Windows helper", d.helperLoaded ? "loaded" : `not loaded: ${d.helperError || "unknown error"}`],
    ["Active program", `${d.foregroundExe || "none"}${d.poeActive ? " (Path of Exile)" : ""}`],
    [`Hotkey ${state.hotkey}`, d.hotkeyError ? d.hotkeyError : d.hotkeyRegistered ? "on (the game is active)" : "off until Path of Exile is the active window"],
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
          const remove = el("button", "icon-btn", svg("remove", "icon"));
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
      ? `${pob} is ready.`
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
      ? `PoEssential ${u.version} is ready to install.`
      : u.state === "downloading"
        ? `Downloading PoEssential ${u.version ?? "update"}… ${Math.round((u.progress ?? 0) * 100)}%`
        : u.state === "checking"
          ? `PoEssential ${sh.version} · checking for updates…`
          : u.state === "error"
            ? `PoEssential ${sh.version} · ${u.message}`
            : u.state === "idle"
              ? `PoEssential ${sh.version} is up to date.`
              : `PoEssential ${sh.version}${sh.packaged ? "" : " (run from source)"}`;
  line.className = `status ${u.state === "ready" ? "ok" : ""}`;
  $("update-install").hidden = u.state !== "ready";
}

function renderGuide(g, state) {
  $("guide-card").hidden = !g;
  $("loadout-block").hidden = !g;
  $("guide-input-label").textContent = g ? "Import a different guide" : "Import a guide";
  if (!g) {
    $("gear").replaceChildren(el("p", "hint", "Import a guide to see its items."));
    $("warnings").replaceChildren();
    return;
  }
  $("guide-title").textContent = g.title;
  $("guide-meta").textContent = `From ${g.source} · ${new Date(g.importedAt).toLocaleDateString()} · ${g.loadouts.length} loadout${g.loadouts.length === 1 ? "" : "s"}`;

  const list = $("loadouts");
  const radios = g.loadouts.map((l) => radio(g.selection.kind === "loadout" && g.selection.key === l.key, l.label, lv(l), async () => render(await api.select({ kind: "loadout", key: l.key }))));
  if (g.selection.kind === "sets") radios.push(radio(true, g.current.label, "picked sets", () => undefined));
  list.replaceChildren(...radios);
  radioGroup(list);

  const level = state.character?.active?.level;
  const hasLevels = g.loadouts.some((l) => l.levelRange);
  $("match-level").hidden = !(level && hasLevels);
  if (level) $("match-level").textContent = `Match my character (Lv ${level})`;

  fillSelect($("set-tree"), g.sets.trees, g.current.treeSpecIndex);
  fillSelect($("set-items"), g.sets.items, g.current.itemSetId);
  fillSelect($("set-skills"), g.sets.skills, g.current.skillSetId);
  fillSelect($("set-config"), g.sets.configs, g.current.configSetId);
  if (g.loadouts.every((l) => l.kind === "fallback")) $("sets-details").open = true;
  if (state.level) $("level").value = String(state.level);

  $("gear-h").textContent = `Guide gear · ${g.current.label}`;
  $("gear").replaceChildren(
    ...(g.slots.length
      ? g.slots.map((s) => el("div", "gear-row", el("span", "slot", s.slot), el("span", `name ${rarityClass(s.rarity)}`, s.item)))
      : [el("p", "hint", "This item set has no items.")]),
  );
  $("warnings").replaceChildren(...g.warnings.map((w) => el("li", "", svg("warn", "icon sm warn"), el("span", "", w))));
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
  renderStart(state);
  renderTargetsSummary(state);
  if (firstRender) {
    firstRender = false;
    const fromHash = location.hash.replace("#", "");
    const nothingSetUp = !state.guide && !state.character?.active && !state.targets.customCount;
    if (VIEWS[fromHash]) showView(fromHash);
    else if (!state.setupDone && nothingSetUp) showView("start");
  }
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
  $("poe-status").textContent = state.poeActive ? `Path of Exile is active. Hover an item and press ${state.hotkey}.` : "Waiting for Path of Exile (it must be the active window).";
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
});
$("apply-level").addEventListener("click", async () => {
  const v = Number($("level").value);
  if (v > 0) render(await api.setLevel(v));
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
$("engine-own").addEventListener("change", async (e) => {
  render(await api.setEngineSource(e.target.checked ? "install" : "managed"));
});
$("startup").addEventListener("change", async (e) => {
  render(await api.setStartup(e.target.checked));
});
$("update-install").addEventListener("click", () => void api.installUpdate());

api.onState(render);
api.get().then(render);
