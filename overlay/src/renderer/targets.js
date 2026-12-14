// Item targets: the slot editor. Edit the guide's gear per slot, or build your own list.
// Stat names come from the bundled game data (see importer/src/check/catalog.ts).
import { defenceShort, fmt, rollSpan, slotName } from "./format.js";
import { svg } from "./icons.js";

const api = window.poeSettings;
const $ = (id) => document.getElementById(id);

function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== undefined && c !== null && c !== false) e.append(c);
  return e;
}
function button(text, cls, onClick, attrs = {}) {
  const b = el("button", cls, text);
  b.type = "button";
  for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
  b.addEventListener("click", onClick);
  return b;
}

let state = null; // { mode, guideAvailable, loadoutLabel, customCount, slots: EditorSlot[] }
let selected = null;
let draft = null;
let catalog = null;
const catalogs = new Map();
let saveTimer = null;
let query = "";

const STATUS = { guide: "Guide", edited: "Edited", removed: "Not checked", custom: "Yours", empty: "Not set" };

/** Loads the editor; `slot` (from a click on the gear view) picks that slot when it exists. */
async function load(slot) {
  state = await api.targets();
  if (slot && state.slots.some((s) => s.slot === slot)) selected = slot;
  if (!selected || !state.slots.some((s) => s.slot === selected)) selected = (state.slots.find((s) => s.target) ?? state.slots[0])?.slot;
  renderTop();
  await selectSlot(selected);
}
document.addEventListener("view:targets", (e) => void load(e.detail?.slot));

// ---- Mode and explanation
function renderTop() {
  const custom = state.mode === "custom";
  $("mode-guide").setAttribute("aria-checked", String(!custom));
  $("mode-custom").setAttribute("aria-checked", String(custom));
  $("mode-guide").disabled = !state.guideAvailable;
  $("mode-guide").title = state.guideAvailable ? "" : "Import a guide first";
  const sub = $("targets-sub");
  sub.replaceChildren(
    custom
      ? "Items are checked against your own list. Pick a slot, then add the stats you want."
      : `Items are checked against the guide's "${state.loadoutLabel ?? ""}" gear. Your edits are saved for this gear and kept if you re-import the guide.`,
  );
  if (custom && state.guideAvailable) {
    sub.append(
      " ",
      button("Copy the guide's gear into my list", "btn ghost inline-btn", async () => {
        if (state.customCount && !window.confirm("Replace your list with the guide's gear? Your current list will be lost.")) return;
        state = await api.copyGuideToCustom();
        await load();
      }),
    );
  }
}
async function setMode(mode) {
  if (mode === state.mode) return;
  state = await api.setTargetMode(mode);
  await load();
}
$("mode-guide").addEventListener("click", () => void setMode("guide"));
$("mode-custom").addEventListener("click", () => void setMode("custom"));
$("mode-guide").parentElement.addEventListener("keydown", (e) => {
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
    e.preventDefault();
    const next = state.mode === "custom" ? "guide" : "custom";
    if (next === "guide" && !state.guideAvailable) return;
    void setMode(next).then(() => $(next === "guide" ? "mode-guide" : "mode-custom").focus());
  }
});

// ---- Slot list
function slotSummary(s) {
  const t = s.target;
  if (!t) return STATUS[s.status];
  const what = t.unique ? `unique: ${t.unique}` : `${t.stats.length} stat${t.stats.length === 1 ? "" : "s"}`;
  return `${STATUS[s.status]} · ${what}`;
}
function renderList() {
  const list = $("slot-list");
  list.replaceChildren(
    ...state.slots.map((s) => {
      const b = button("", `slot-item is-${s.status}`, () => void selectSlot(s.slot, true), { role: "option", "aria-selected": String(s.slot === selected) });
      b.tabIndex = s.slot === selected ? 0 : -1;
      b.dataset.slot = s.slot;
      b.append(el("span", "slot-name", slotName(s.slot)), el("span", "slot-sub", slotSummary(s)));
      return b;
    }),
  );
  list.onkeydown = (e) => {
    const i = state.slots.findIndex((s) => s.slot === selected);
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = state.slots[(i + step + state.slots.length) % state.slots.length];
    void selectSlot(next.slot, true);
  };
}

async function selectSlot(slot, focus = false) {
  if (saveTimer) await flushSave();
  selected = slot;
  const info = state.slots.find((s) => s.slot === slot);
  draft = info?.target ? structuredClone(info.target) : null;
  query = "";
  if (!catalogs.has(slot)) catalogs.set(slot, await api.catalog(slot));
  catalog = catalogs.get(slot);
  renderList();
  renderEditor();
  if (focus) $("slot-list").querySelector(`[data-slot="${CSS.escape(slot)}"]`)?.focus();
}

// ---- Saving (automatic, debounced)
function scheduleSave() {
  setSaveStatus("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushSave(), 400);
}
async function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!draft || !selected) return;
  state = await api.setSlot(selected, draft);
  renderList();
  setSaveStatus("Saved");
}
function setSaveStatus(text) {
  const s = $("save-status");
  if (s) s.textContent = text;
}

// ---- Editor
const catalogStat = (key) => catalog?.stats.find((s) => s.key === key);

function statMeta(s) {
  if (!s) return "";
  if (s.pseudo) return "total of every line on the item";
  return [
    s.affix === "both" ? "prefix or suffix" : s.affix,
    s.best !== undefined ? `up to ${fmt(Math.round(s.best * 10) / 10)}${s.unit}` : "",
    s.tiers ? `${s.tiers} tier${s.tiers === 1 ? "" : "s"}` : "",
    s.craftedOnly ? "bench craft only" : "",
    s.influenceOnly ? "needs an influence" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function numberInput(value, label, onChange, placeholder = "any") {
  const i = el("input", "num-input");
  i.type = "number";
  i.step = "any";
  i.placeholder = placeholder;
  i.setAttribute("aria-label", label);
  if (value !== undefined && value !== null) i.value = String(value);
  i.addEventListener("input", () => {
    const v = i.value.trim() === "" ? undefined : Number(i.value);
    onChange(Number.isFinite(v) ? v : undefined);
    scheduleSave();
  });
  return i;
}

function renderEditor() {
  const box = $("slot-editor");
  const info = state.slots.find((s) => s.slot === selected);
  if (!info) {
    box.replaceChildren(el("p", "hint", "Pick a slot."));
    return;
  }
  const guideMode = state.mode === "guide";
  const head = el("div", "ed-head", el("h3", "", slotName(info.slot)), el("span", `chip is-${info.status}`, STATUS[info.status]));
  const actions = el("div", "ed-actions");
  if (guideMode && (info.status === "edited" || info.status === "removed"))
    actions.append(button("Reset to guide", "btn ghost", async () => {
      state = await api.resetSlot(info.slot);
      await selectSlot(info.slot);
    }));
  if (draft)
    actions.append(button("Stop checking this slot", "btn ghost", async () => {
      clearTimeout(saveTimer);
      saveTimer = null;
      state = await api.clearSlot(info.slot);
      await selectSlot(info.slot);
    }));
  head.append(actions);
  const parts = [head];

  if (!draft) {
    parts.push(el("p", "hint", info.status === "removed" ? "This slot isn't checked: items for it are ignored." : "No targets for this slot yet."));
    parts.push(
      button(`Set targets for ${info.slot}`, "btn primary", async () => {
        draft = { stats: [], niceAtLeast: 0 };
        renderEditor();
        await flushSave();
        renderEditor();
        $("stat-search")?.focus();
      }),
    );
    box.replaceChildren(...parts);
    return;
  }

  // What the guide had, for reference.
  const g = draft.guideItem ?? info.guideTarget?.guideItem;
  if (g) {
    const line = el("p", "hint", `Guide item: ${g.baseType && g.baseType !== g.name ? `${g.name}, ${g.baseType}` : g.name}`);
    for (const r of g.baseRolls ?? []) line.append(` · ${r.label} base roll `, rollSpan(r.pct));
    parts.push(line);
  }

  // Kind: rare with stats, or a specific unique
  const isUnique = draft.unique !== undefined;
  const kind = el("div", "seg small");
  kind.setAttribute("role", "radiogroup");
  kind.setAttribute("aria-label", "What you want in this slot");
  kind.replaceChildren(
    button("Rare or magic with these stats", "seg-btn", () => {
      delete draft.unique;
      scheduleSave();
      renderEditor();
    }, { role: "radio", "aria-checked": String(!isUnique) }),
    button("A specific unique", "seg-btn", () => {
      draft.unique = draft.unique ?? "";
      scheduleSave();
      renderEditor();
      $("unique-name")?.focus();
    }, { role: "radio", "aria-checked": String(isUnique) }),
  );
  parts.push(kind);

  const fields = el("div", "ed-fields");
  if (isUnique) {
    const u = el("input");
    u.id = "unique-name";
    u.type = "text";
    u.value = draft.unique ?? "";
    u.placeholder = "e.g. Goldrim";
    u.addEventListener("input", () => {
      draft.unique = u.value;
      scheduleSave();
    });
    fields.append(el("label", "field", el("span", "field-label", "Unique name"), u));
  } else {
    const dl = el("datalist");
    dl.id = "bases-list";
    for (const b of catalog?.bases ?? []) {
      const o = el("option");
      o.value = b.name;
      // The base's own defences tell bases apart for players who don't know the names.
      o.label = b.def ? `Lv ${b.level} · ${defenceShort(b.def)}` : `Lv ${b.level}`;
      dl.append(o);
    }
    const base = el("input");
    base.type = "text";
    base.setAttribute("list", "bases-list");
    base.placeholder = "Any base";
    base.value = draft.baseTypes?.[0] ?? "";
    base.addEventListener("input", () => {
      const v = base.value.trim();
      if (v) draft.baseTypes = [v];
      else delete draft.baseTypes;
      scheduleSave();
    });
    fields.append(el("label", "field grow", el("span", "field-label", "Base type"), base), dl);
  }
  const ilvl = numberInput(draft.minItemLevel, "Minimum item level", (v) => {
    if (v === undefined) delete draft.minItemLevel;
    else draft.minItemLevel = v;
  }, "any");
  ilvl.min = "1";
  ilvl.max = "100";
  fields.append(el("label", "field", el("span", "field-label", "Min item level"), ilvl));
  parts.push(fields);

  // Stats
  parts.push(el("h4", "ed-sub", isUnique ? "Rolls to check (optional)" : "Stats", el("span", "dim", ` ${draft.stats.length}`)));
  if (draft.stats.length) {
    const table = el("div", "stat-table");
    table.setAttribute("role", "table");
    table.setAttribute("aria-label", "Stats for this slot");
    const headRow = el("div", "st-row st-head", el("span", "", "Stat"), el("span", "", "Min"), el("span", "", "Max"), el("span", "", "Needed"), el("span", ""));
    headRow.setAttribute("role", "row");
    table.append(headRow);
    draft.stats.forEach((s, idx) => {
      const c = catalogStat(s.key);
      const name = s.name ?? c?.name ?? s.label;
      const unit = s.unit ?? c?.unit ?? "";
      const meta = [s.guideValue !== undefined ? `guide ${fmt(s.guideValue)}${unit}` : "", statMeta(c)].filter(Boolean).join(" · ");
      const nameCell = el("div", "st-name", el("span", "", name), meta ? el("span", "st-meta", meta) : null);
      nameCell.title = s.label;
      const min = numberInput(s.min, `Minimum ${name}`, (v) => (v === undefined ? delete s.min : (s.min = v)));
      const max = numberInput(s.max, `Maximum ${name}`, (v) => (v === undefined ? delete s.max : (s.max = v)), "");
      const must = s.priority !== "nice";
      const pri = button(must ? "Must have" : "Nice to have", `pri ${must ? "is-must" : "is-nice"}`, () => {
        s.priority = must ? "nice" : "must";
        draft.niceAtLeast = Math.min(draft.niceAtLeast ?? 0, draft.stats.filter((x) => x.priority === "nice").length);
        scheduleSave();
        renderEditor();
      }, { "aria-pressed": String(must), "aria-label": `${name}: ${must ? "must have" : "nice to have"} (click to change)` });
      const rm = button("", "icon-btn", () => {
        draft.stats.splice(idx, 1);
        scheduleSave();
        renderEditor();
      }, { "aria-label": `Remove ${name}`, title: "Remove" });
      rm.append(svg("remove", "icon"));
      const row = el("div", "st-row", nameCell, min, max, pri, rm);
      row.setAttribute("role", "row");
      table.append(row);
    });
    parts.push(table);
  } else {
    parts.push(el("p", "hint", isUnique ? "Leave empty to accept any roll." : "No stats yet. Search below to add the ones you want."));
  }

  const niceCount = draft.stats.filter((s) => s.priority === "nice").length;
  if (niceCount) {
    const n = numberInput(draft.niceAtLeast ?? 0, "How many nice-to-have stats are needed", (v) => (draft.niceAtLeast = Math.max(0, Math.min(niceCount, Math.round(v ?? 0)))), "0");
    n.min = "0";
    n.max = String(niceCount);
    parts.push(el("label", "nice-line", "A match also needs at least ", n, ` of the ${niceCount} nice-to-have stat${niceCount === 1 ? "" : "s"}.`));
  }

  // Add a stat
  const searchWrap = el("div", "search");
  searchWrap.append(svg("search", "icon dim"));
  const search = el("input");
  search.id = "stat-search";
  search.type = "search";
  search.placeholder = `Add a stat, e.g. "life" or "cold res"`;
  search.setAttribute("aria-label", "Search stats to add");
  search.setAttribute("aria-controls", "stat-results");
  search.autocomplete = "off";
  search.value = query;
  searchWrap.append(search);
  const results = el("ul", "results");
  results.id = "stat-results";
  results.setAttribute("aria-label", "Stats you can add");
  const fill = () => {
    query = search.value;
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const taken = new Set(draft.stats.map((s) => s.key));
    const all = (catalog?.stats ?? []).filter((s) => !taken.has(s.key));
    const hits = words.length ? all.filter((s) => words.every((w) => `${s.name} ${s.label}`.toLowerCase().includes(w))) : all;
    const shown = hits.slice(0, words.length ? 40 : 12);
    results.replaceChildren(
      ...shown.map((s) => {
        const b = button("", "result", () => {
          draft.stats.push({ key: s.key, label: s.label, name: s.name, unit: s.unit, priority: "must" });
          query = "";
          scheduleSave();
          renderEditor();
          const inputs = document.querySelectorAll(".stat-table .st-row:last-child .num-input");
          inputs[0]?.focus();
        });
        b.append(svg("plus", "icon sm chrome"), el("span", "result-name", s.name), el("span", "result-meta", statMeta(s)));
        b.title = s.label;
        return el("li", "", b);
      }),
    );
    if (!shown.length) results.append(el("li", "hint", words.length ? "No stat matches that. Try fewer words." : "No stats for this slot."));
    if (!words.length && hits.length > shown.length) results.append(el("li", "hint", `Type to search all ${hits.length} stats that can roll here.`));
  };
  search.addEventListener("input", fill);
  search.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      results.querySelector("button")?.focus();
    }
  });
  results.addEventListener("keydown", (e) => {
    const btns = [...results.querySelectorAll("button")];
    const i = btns.indexOf(document.activeElement);
    if (e.key === "ArrowDown" && i < btns.length - 1) (e.preventDefault(), btns[i + 1].focus());
    if (e.key === "ArrowUp") (e.preventDefault(), i > 0 ? btns[i - 1].focus() : search.focus());
  });
  fill();
  parts.push(el("h4", "ed-sub", "Add a stat"), searchWrap, results);
  const status = el("span", "");
  status.id = "save-status";
  parts.push(el("p", "save-line", "Changes save automatically. ", status));
  box.replaceChildren(...parts);
}
