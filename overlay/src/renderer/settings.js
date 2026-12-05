// Settings window. Text from builds (titles, item names) is inserted with textContent only.
const api = window.poeSettings;
const $ = (id) => document.getElementById(id);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const rarityClass = (r) => ({ RARE: "rare", UNIQUE: "unique", RELIC: "unique", MAGIC: "magic" })[r] || "normal";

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

function renderDiag(d, state) {
  if (!d) return;
  const rows = [
    ["Windows helper", d.helperLoaded ? "loaded" : `not loaded: ${d.helperError || "unknown error"}`],
    ["Active program", `${d.foregroundExe || "—"}${d.poeActive ? " (Path of Exile ✓)" : ""}`],
    [
      `Hotkey ${state.hotkey}`,
      d.hotkeyError ? d.hotkeyError : d.hotkeyRegistered ? "on (PoE is the active window)" : "off until Path of Exile is the active window",
    ],
    ["Last press", d.lastPress ? `${d.lastPress.at}: ${d.lastPress.outcome}` : "none received yet"],
    ["Log file", d.logFile],
  ];
  $("diag").replaceChildren(...rows.flatMap(([k, v]) => [el("dt", "", k), el("dd", "", v)]));
}

function renderCharacter(c) {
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
      : [el("option", "", "No saved PoB builds found")]),
  );
  if (keep && c.builds.some((b) => b.file === keep)) select.value = keep;
  $("char-use-build").disabled = !c.builds.length;

  const list = $("char-list");
  list.replaceChildren(
    ...(c.characters.length
      ? c.characters.map((ch) => {
          const row = el("div", "char-row");
          const pick = el("button", "pick");
          pick.type = "button";
          pick.setAttribute("role", "radio");
          pick.setAttribute("aria-checked", ch.id === c.activeId ? "true" : "false");
          pick.append(el("span", "", ch.label));
          const sub = [ch.source, ch.synced ? "kept in sync" : `imported ${new Date(ch.importedAt).toLocaleDateString()}`, ch.auto ? "picked automatically" : ""].filter(Boolean).join(" · ");
          pick.append(el("span", "sub", sub));
          pick.addEventListener("click", async () => render(await api.selectCharacter(ch.id)));
          const remove = el("button", "remove", "✕");
          remove.type = "button";
          remove.setAttribute("aria-label", `Remove ${ch.label}`);
          remove.addEventListener("click", async () => render(await api.removeCharacter(ch.id)));
          row.append(pick, remove);
          return row;
        })
      : [el("div", "hint", c.builds.length ? "No character yet. Add one below." : `No saved PoB builds found in ${c.buildsDir}. Add one below.`)]),
  );
  const pob = c.pobVersion ? `Path of Building ${c.pobVersion}` : "Path of Building";
  const e = c.engine;
  const s = $("pob-status");
  const text = !c.pobDir
    ? "Path of Building wasn't found. Install it (pathofbuilding.community) to see DPS / life / EHP changes."
    : e.state === "ready"
      ? `${pob}: ready.`
      : e.state === "starting"
        ? `${pob}: starting (a few seconds)…`
        : e.state === "loading"
          ? `${pob}: loading your character…`
          : e.state === "error"
            ? `${pob}: ${e.reason}`
            : c.characters.length
              ? `${pob}: waiting.`
              : `${pob} found. Add a character to use it.`;
  s.textContent = text;
  s.className = `status ${e.state === "ready" ? "ok" : e.state === "error" ? "bad" : ""}`;
}

function render(state) {
  renderCharacter(state.character);
  if (!recording) {
    $("hotkey-display").textContent = state.hotkey;
    $("hotkey-display").className = "hotkey-box";
  }
  $("hotkey-problem").textContent = state.hotkeyProblem || "";
  renderDiag(state.diag, state);
  $("poe-status").textContent = state.poeActive
    ? `Path of Exile is active. Hover an item and press ${state.hotkey}.`
    : "Waiting for Path of Exile (it must be the active window).";
  $("poe-status").className = `status ${state.poeActive ? "ok" : ""}`;
  const status = $("import-status");
  status.textContent = state.lastError || "";
  status.className = `status ${state.lastError ? "bad" : ""}`;
  if (state.level) $("level").value = String(state.level);

  const g = state.guide;
  $("guide-card").hidden = !g;
  $("loadout-block").hidden = !g;
  if (!g) return;

  $("guide-title").textContent = g.title;
  $("guide-meta").textContent = `From ${g.source} · imported ${new Date(g.importedAt).toLocaleString()} · ${g.loadouts.length} loadout${g.loadouts.length === 1 ? "" : "s"}`;

  const list = $("loadouts");
  list.replaceChildren(
    ...g.loadouts.map((l) => {
      const b = el("button");
      b.type = "button";
      b.setAttribute("role", "radio");
      const on = g.selection.kind === "loadout" && g.selection.key === l.key;
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.append(el("span", "", l.label));
      const lv = l.levelRange ? `Lv ${l.levelRange.min}${l.levelRange.max ? `–${l.levelRange.max}` : "+"}` : l.kind === "fallback" ? "item set" : "";
      b.append(el("span", "dim", lv));
      b.addEventListener("click", async () => render(await api.select({ kind: "loadout", key: l.key })));
      return b;
    }),
  );
  if (g.selection.kind === "sets") {
    const b = el("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", "true");
    b.append(el("span", "", g.current.label), el("span", "dim", "picked sets"));
    list.append(b);
  }

  fillSelect($("set-tree"), g.sets.trees, g.current.treeSpecIndex);
  fillSelect($("set-items"), g.sets.items, g.current.itemSetId);
  fillSelect($("set-skills"), g.sets.skills, g.current.skillSetId);
  fillSelect($("set-config"), g.sets.configs, g.current.configSetId);
  if (g.loadouts.every((l) => l.kind === "fallback")) $("sets-details").open = true;

  $("gear-title").textContent = `Guide gear · ${g.current.label}`;
  const gear = $("gear");
  gear.replaceChildren(
    ...(g.slots.length
      ? g.slots.map((s) => {
          const row = el("div", "gear-row");
          row.append(el("span", "slot", s.slot), el("span", `name ${rarityClass(s.rarity)}`, s.item));
          return row;
        })
      : [el("div", "hint", "This item set has no items.")]),
  );
  $("warnings").replaceChildren(...g.warnings.map((w) => el("div", "", `⚠ ${w}`)));
}

$("import").addEventListener("click", async () => {
  const input = $("guide-input").value.trim();
  if (!input) return;
  $("import").disabled = true;
  $("import-status").textContent = "Importing…";
  $("import-status").className = "status";
  try {
    const state = await api.importGuide(input);
    if (!state.lastError) $("guide-input").value = "";
    render(state);
    if (!state.lastError) {
      $("import-status").textContent = "Imported.";
      $("import-status").className = "status ok";
    }
  } finally {
    $("import").disabled = false;
  }
});
$("guide-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("import").click();
});
$("apply-sets").addEventListener("click", async () => {
  const num = (id) => Number($(id).value);
  render(await api.select({ kind: "sets", choice: { treeSpecIndex: num("set-tree"), itemSetId: num("set-items"), skillSetId: num("set-skills"), configSetId: num("set-config") } }));
});
$("apply-level").addEventListener("click", async () => {
  const v = Number($("level").value);
  if (v > 0) render(await api.setLevel(v));
});
// ---- Click-to-record hotkey ----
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
  if (key === "C" && mods.includes("Ctrl")) return `${accel} is the game's copy shortcut, which the overlay uses itself.`;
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
  $("hotkey-display").textContent = "Press the keys you want…";
  $("hotkey-display").className = "hotkey-box recording";
  $("record-hotkey").textContent = "Cancel";
  window.addEventListener("keydown", onRecordKey, true);
});
$("check-clipboard").addEventListener("click", () => api.checkClipboard());

async function characterAction(button, fn) {
  button.disabled = true;
  $("pob-status").textContent = "Importing your character…";
  try {
    render(await fn());
  } finally {
    button.disabled = false;
  }
}
$("char-use-build").addEventListener("click", () => {
  const file = $("char-builds").value;
  if (file) characterAction($("char-use-build"), () => api.importCharacterFile(file));
});
$("char-open").addEventListener("click", () => characterAction($("char-open"), () => api.openCharacterFile()));
$("char-import").addEventListener("click", () => {
  const input = $("char-input").value.trim();
  if (input) characterAction($("char-import"), async () => {
    const state = await api.importCharacter(input);
    if (!state.lastError) $("char-input").value = "";
    return state;
  });
});

api.onState(render);
api.get().then(render);
