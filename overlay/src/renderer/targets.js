// Item targets: pick a slot on a small paper doll (the same shape as Home's gear view), then edit
// what counts as a good item there. Edits the guide's gear per slot, or the player's own list.
// Stat names come from the bundled game data (see importer/src/check/catalog.ts).
import { fmt, rarityClass, rollSpan, slotName, weaponSetOf } from "./format.js";
import { svg } from "./icons.js";
import { DEFAULT_TRADE_STATUS, leagueField, showLeague, statusSelect } from "./trade.js";
import { el, infoTip, watchScroll } from "./ui.js";

const api = window.poeSettings;
const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";

function button(text, cls, onClick, attrs = {}) {
  const b = el("button", cls, text);
  b.type = "button";
  for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
  b.addEventListener("click", onClick);
  return b;
}
/** An icon icons.js doesn't have, drawn the same way (16 grid). */
function pathIcon(paths, cls = "icon") {
  const s = svg("", cls);
  for (const d of paths) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    s.append(p);
  }
  return s;
}
const banIcon = (cls) => pathIcon(["M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z", "M3.8 3.8l8.4 8.4"], cls);
const downIcon = (cls) => pathIcon(["M4 6l4 4 4-4"], cls);

let state = null; // { mode, guideAvailable, loadoutLabel, customCount, slots: EditorSlot[] }
let selected = null;
let draft = null;
let catalog = null;
const catalogs = new Map();
let saveTimer = null;
let query = "";
/** The guide's gear from the settings state, for item pictures ({ slot, item, rarity, art }). */
let gear = new Map();
let artOn = false;
/** Which listings trade searches show (the trade site's Status filter), as last read from the app. */
let tradeStatus = DEFAULT_TRADE_STATUS;
/** The league searches use and the trade site's list ({ league, leagues, current }), as last read. */
let tradeLeague = null;
/** The weapon set the doll shows (1, 2 = weapon swap, 3 = PoE2's third set), like Home's doll. */
let shownSet = 1;

/** Loads the editor; `slot` (from a click on Home's gear view) picks that slot when it exists. */
async function load(slot) {
  const [editor, full] = await Promise.all([api.targets(), api.get().catch(() => null)]);
  state = editor;
  artOn = !!(full?.itemArt?.available && full?.itemArt?.enabled);
  gear = new Map((full?.guide?.slots ?? []).map((s) => [s.slot, s]));
  if (slot && state.slots.some((s) => s.slot === slot)) selected = slot;
  if (!selected || !state.slots.some((s) => s.slot === selected)) selected = (state.slots.find((s) => s.target) ?? state.slots[0])?.slot;
  renderTop();
  await selectSlot(selected);
}
document.addEventListener("view:targets", (e) => void load(e.detail?.slot));
// settings.js may have opened this page (#targets) before this module ran.
queueMicrotask(() => {
  if (!$("view-targets").hidden && !state) void load();
});

// ---- Page head: Guide's gear / My own list, its explanation in a tooltip, and the copy action
let modeExtras = null;
function renderTop() {
  const custom = state.mode === "custom";
  $("mode-guide").setAttribute("aria-checked", String(!custom));
  $("mode-custom").setAttribute("aria-checked", String(custom));
  $("mode-guide").tabIndex = custom ? -1 : 0;
  $("mode-custom").tabIndex = custom ? 0 : -1;
  $("mode-guide").disabled = !state.guideAvailable;
  $("mode-guide").title = state.guideAvailable ? "" : "Import a guide first";
  if (!modeExtras) {
    modeExtras = el("div", "tg-mode-extras");
    $("mode-custom").parentElement.after(modeExtras);
  }
  const loadout = state.loadoutLabel ? ` (now ${state.loadoutLabel})` : "";
  const tip = infoTip(
    "About Guide's gear and My own list",
    [
      el("p", "", el("strong", "", "Guide's gear"), ` starts from the guide's items for the loadout picked in the Guide menu${loadout}. Your edits are kept if you re-import the guide.`),
      el("p", "", el("strong", "", "My own list"), " is yours alone: start empty, or copy the guide's gear into it."),
    ],
    { side: "right" },
  );
  modeExtras.replaceChildren(tip);
  if (custom && state.guideAvailable) {
    modeExtras.append(
      button("Copy the guide's gear into my list", "btn ghost", async () => {
        if (state.customCount && !window.confirm("Replace your list with the guide's gear? Your current list will be lost.")) return;
        state = await api.copyGuideToCustom();
        await load(selected);
      }),
    );
  }
}
async function setMode(mode) {
  if (mode === state.mode) return;
  state = await api.setTargetMode(mode);
  await load(selected);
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

// ---- The paper doll: [slot, grid area, glyph, shape], as on Home (rings and amulet one unit tall)
const DOLL = [
  ["Weapon 1", "w1", "weapon", "tall"],
  ["Helmet", "hl", "helmet", "tall"],
  ["Weapon 2", "w2", "weapon", "tall"],
  ["Ring 3", "r3", "ring", "compact"],
  ["Amulet", "am", "amulet", "compact"],
  ["Ring 1", "r1", "ring", "compact"],
  ["Body Armour", "bd", "body", "tall"],
  ["Ring 2", "r2", "ring", "compact"],
  ["Gloves", "gl", "gloves", "tall"],
  ["Belt", "bt", "belt", "compact"],
  ["Boots", "bo", "boots", "tall"],
];
const SHORT = { "Body Armour": "Body" };
const isWeapon = (slot) => /^Weapon [12](?: ?Swap| Set 3)?$/.test(slot);
const weaponIn = (slot, set) => (set === 2 ? `${slot} Swap` : set === 3 ? `${slot} Set 3` : slot);

/** What the slot shows: the guide's item (guide mode) or the wanted unique / base (own list). */
function itemOf(s) {
  if (state.mode === "custom") {
    const t = s.target;
    const name = t?.unique || t?.baseTypes?.[0];
    return name ? { name, rarity: t.unique ? "UNIQUE" : "" } : null;
  }
  const g = s.target?.guideItem ?? s.guideTarget?.guideItem;
  const worn = gear.get(s.slot);
  if (!g && !worn) return null;
  const name = g?.name ?? worn.item.split(", ")[0];
  return { name, base: g?.baseType, rarity: g?.rarity ?? worn?.rarity, art: worn?.art };
}

/** The slot's mark: stat count, unique, not checked or not set; "edited" adds a pencil. Words for screen readers. */
function badgeOf(s) {
  const t = s.target;
  const foot = el("span", "tg-foot");
  const words = [];
  if (s.status === "edited") {
    foot.append(svg("edit", "icon tg-mark"));
    words.push("edited");
  }
  if (s.status === "removed") {
    foot.append(banIcon("icon tg-mark"), el("span", "tg-long", "Not checked"));
    words.push("not checked");
  } else if (!t) {
    foot.append(el("span", "tg-long dim", "Not set"), el("span", "tg-short dim", "–"));
    words.push("no targets");
  } else if (t.unique) {
    foot.append(el("span", "tg-udia"), el("span", "tg-long", "Unique"));
    words.push(`the unique ${t.unique}`);
  } else {
    const n = t.stats.length;
    foot.append(el("span", "tg-long", `${n} stat${n === 1 ? "" : "s"}`), el("span", "tg-short", String(n)));
    words.push(`${n} stat${n === 1 ? "" : "s"}`);
  }
  return { foot, words };
}

// Item pictures (poess-art://, downloaded once by the app and cached; same approach as settings.js)
const artLoaded = new Map();
const artUrl = (path) => `poess-art://item/${path.split("/").map(encodeURIComponent).join("/")}`;
/** Flasks are three layers side by side (glass, ornament, liquid), to be stacked. */
function stripLayers(path, w, h) {
  if (path.startsWith("Flasks/") && w * 2 === h * 3) return [0, 2, 1];
  return null;
}
function artElement(img, path, size) {
  const order = stripLayers(path, size.w, size.h);
  if (!order) return img;
  const box = el("span", "tg-img tg-stack");
  box.style.aspectRatio = `${size.w / 3} / ${size.h}`;
  for (const i of order) {
    const layer = el("span", "tg-layer");
    layer.style.backgroundImage = `url("${img.src}")`;
    layer.style.backgroundPosition = `${i * 50}% 0`;
    box.append(layer);
  }
  return box;
}
/** The picture over the outline icon; the icon stays if the picture can't be loaded. */
function addArt(cell, frame, path) {
  const img = el("img", "tg-img");
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  img.src = artUrl(path);
  const known = artLoaded.get(path);
  if (known) {
    frame.append(artElement(img, path, known));
    cell.classList.add("has-art");
    return;
  }
  img.addEventListener("load", () => {
    const size = { w: img.naturalWidth, h: img.naturalHeight };
    artLoaded.set(path, size);
    img.replaceWith(artElement(img, path, size));
    cell.classList.add("has-art");
  });
  img.addEventListener("error", () => img.remove());
  frame.append(img);
}

/** One slot on the doll. `label` is the short name shown; the full name goes to screen readers. */
function slotButton(s, area, glyph, shape, label) {
  if (!s) {
    // A weapon-set slot the guide leaves empty: shown so the doll keeps its shape.
    const cell = el("div", `tg-slot ${shape} is-none`, el("span", "tg-name", label), el("span", "tg-art", svg(glyph, "tg-glyph")));
    if (area) cell.style.gridArea = area;
    return cell;
  }
  const view = itemOf(s);
  const on = s.slot === selected;
  const b = button("", `tg-slot ${shape} is-${s.status}`, () => void pickSlot(s.slot), { "aria-pressed": String(on) });
  b.dataset.slot = s.slot;
  b.tabIndex = on ? 0 : -1;
  if (area) b.style.gridArea = area;
  const frame = el("span", "tg-art", svg(glyph, "tg-glyph"));
  if (artOn && view?.art) addArt(b, frame, view.art);
  const { foot, words } = badgeOf(s);
  b.append(el("span", "tg-name", label), view ? el("span", `tg-item ${rarityClass(view.rarity)}`, view.name) : el("span", "tg-item"), frame, foot);
  b.setAttribute("aria-label", [slotName(s.slot), view?.name, ...words].filter(Boolean).join(", "));
  b.title = view?.base && view.base !== view.name ? `${view.name}, ${view.base}` : (view?.name ?? "");
  return b;
}

function renderList() {
  const list = $("slot-list");
  list.className = "tg-dollpanel plate";
  list.setAttribute("role", "group");
  list.setAttribute("aria-labelledby", "tg-doll-h");
  const bySlot = new Map(state.slots.map((s) => [s.slot, s]));
  const placed = new Set();

  // Weapon sets the guide fills (set 1 always): the doll shows one set at a time, as the game does.
  const sets = [1, ...[2, 3].filter((n) => state.slots.some((s) => isWeapon(s.slot) && weaponSetOf(s.slot) === n))];
  // (selectSlot shows the picked weapon's set; the switch can then show another set.)
  if (!sets.includes(shownSet)) shownSet = 1;
  for (const s of state.slots) if (isWeapon(s.slot)) placed.add(s.slot);

  const head = el("div", "tg-panel-head", el("h2", "", "Pick a slot"));
  head.querySelector("h2").id = "tg-doll-h";
  if (sets.length > 1) {
    const seg = el("div", "seg small tg-sets");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Weapon set");
    for (const n of sets) {
      const b = button(`Set ${n}`, "seg-btn", () => {
        shownSet = n;
        renderList();
        $("slot-list").querySelector(".tg-sets [aria-checked='true']")?.focus();
      }, { role: "radio", "aria-checked": String(n === shownSet) });
      b.title = n === 1 ? "The weapons you hold" : `The guide's weapon set ${n} (weapon swap)`;
      b.tabIndex = n === shownSet ? 0 : -1;
      seg.append(b);
    }
    seg.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      shownSet = sets[(sets.indexOf(shownSet) + step + sets.length) % sets.length];
      renderList();
      $("slot-list").querySelector(".tg-sets [aria-checked='true']")?.focus();
    });
    head.append(seg);
  }

  const doll = el("div", "tg-doll");
  for (const [name, area, glyph, shape] of DOLL) {
    // Few builds have a third ring slot: it shows only when the slot list has it.
    if (name === "Ring 3" && !bySlot.has(name)) continue;
    placed.add(name);
    if (name.startsWith("Weapon ")) {
      const slot = weaponIn(name, shownSet);
      doll.append(slotButton(bySlot.get(slot), area, glyph, shape, slotName(name)));
    } else doll.append(slotButton(bySlot.get(name), area, glyph, shape, SHORT[name] ?? slotName(name)));
  }
  const flaskNames = state.slots.map((s) => s.slot).filter((n) => /^(Flask|Charm) \d$/.test(n));
  const flasks = el("div", "tg-flasks");
  for (const n of flaskNames) {
    placed.add(n);
    flasks.append(slotButton(bySlot.get(n), null, n.startsWith("Charm") ? "charm" : "flask", "mini", n));
  }
  // Tree jewels and anything else without a place on the doll (abyss sockets…): small cells, scrolling when many.
  let jewelNo = 0;
  const extras = state.slots.filter((s) => !placed.has(s.slot));
  const extraRow = el("div", "tg-extras scroll-panel");
  for (const s of extras) {
    const jewel = /^Jewel \d+$/.test(s.slot);
    extraRow.append(slotButton(s, null, jewel ? "jewel" : "ring", "chip", jewel ? `Jewel ${++jewelNo}` : slotName(s.slot)));
  }

  const legend = el(
    "p",
    "tg-legend",
    el("span", "", "Number = stats checked"),
    el("span", "", el("span", "tg-udia"), "unique"),
    el("span", "", svg("edit", "icon tg-mark"), "edited"),
    el("span", "", banIcon("icon tg-mark"), "not checked"),
  );
  legend.setAttribute("aria-hidden", "true"); // each slot's own label says the same in words

  const body = el("div", "tg-doll-body", doll, flasks);
  if (extras.length) body.append(extraRow);
  body.append(legend);
  list.replaceChildren(head, body);
  // Keep the doll reachable by Tab when the picked slot is in another weapon set.
  if (!list.querySelector("button.tg-slot[tabindex='0']")) list.querySelector("button.tg-slot")?.setAttribute("tabindex", "0");
  if (flaskNames.length) flasks.style.setProperty("--n", String(flaskNames.length));
  if (extras.length) watchScroll(extraRow);

  list.onkeydown = (e) => {
    if (!e.target.closest?.(".tg-slot")) return;
    const btns = [...list.querySelectorAll("button.tg-slot")];
    const i = btns.indexOf(document.activeElement);
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      void pickSlot(btns[e.key === "Home" ? 0 : btns.length - 1].dataset.slot, true);
    } else if (step && i >= 0) {
      e.preventDefault();
      void pickSlot(btns[(i + step + btns.length) % btns.length].dataset.slot, true);
    }
  };
}

// ---- Small windows: the doll folds into the slot button in the editor head, opening as a popover
const targetsBox = () => $("slot-list").parentElement;
function setDollOpen(open, refocus = true) {
  const box = targetsBox();
  if (box.classList.contains("doll-open") === open) return;
  box.classList.toggle("doll-open", open);
  $("tg-slot-btn")?.setAttribute("aria-expanded", String(open));
  if (open) $("slot-list").querySelector("button.tg-slot[aria-pressed='true']")?.focus();
  else if (refocus) $("tg-slot-btn")?.focus();
}
document.addEventListener("pointerdown", (e) => {
  const box = $("slot-list")?.parentElement;
  if (box?.classList.contains("doll-open") && !e.target.closest("#slot-list, #tg-slot-btn")) setDollOpen(false, false);
});
$("slot-list").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && targetsBox().classList.contains("doll-open")) {
    e.preventDefault();
    setDollOpen(false);
  }
});

/** A click or arrow key on the doll. The popover closes on a pick and gives focus back to its button. */
async function pickSlot(slot, keyboard = false) {
  const popover = targetsBox().classList.contains("doll-open");
  if (popover && !keyboard) {
    targetsBox().classList.remove("doll-open");
    await selectSlot(slot);
    $("tg-slot-btn")?.focus();
    return;
  }
  await selectSlot(slot, keyboard);
}

async function selectSlot(slot, focus = false) {
  if (saveTimer) await flushSave();
  selected = slot;
  // Picking a weapon (here or from Home) shows its weapon set on the doll.
  if (isWeapon(slot)) shownSet = weaponSetOf(slot);
  const info = state.slots.find((s) => s.slot === slot);
  draft = info?.target ? structuredClone(info.target) : null;
  query = "";
  if (slot && !catalogs.has(slot)) catalogs.set(slot, await api.catalog(slot));
  catalog = catalogs.get(slot);
  renderList();
  renderEditor();
  if (focus) $("slot-list").querySelector(`[data-slot="${CSS.escape(slot)}"]`)?.focus();
}

// ---- Saving (automatic, debounced); the head's small status says when it's done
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
  renderHead();
  setSaveStatus("Saved");
}
function setSaveStatus(text) {
  const s = $("save-status");
  if (!s) return;
  s.classList.toggle("busy", text !== "Saved");
  s.querySelector(".tg-saved-text").textContent = text;
}

// ---- Editor
const catalogStat = (key) => catalog?.stats.find((s) => s.key === key);
const bestText = (s) => (s.best !== undefined ? `${fmt(Math.round(s.best * 10) / 10)}${s.unit}` : "");

/** A dense one-line summary, for the Add a stat results. */
function statMeta(s) {
  if (!s) return "";
  if (s.pseudo) return "total of every line on the item";
  return [
    s.affix === "both" ? "prefix or suffix" : s.affix,
    s.best !== undefined ? `up to ${bestText(s)}` : "",
    s.tiers ? `${s.tiers} tier${s.tiers === 1 ? "" : "s"}` : "",
    s.craftedOnly ? "bench craft only" : "",
    s.influenceOnly ? "needs an influence" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The P / S badge before a stat: prefix or suffix, tiers and best roll live in its tooltip. */
function affixBadge(c, name, guide) {
  if (!c) return el("span", "tg-afx-none");
  const word = c.pseudo ? "Total" : c.affix === "prefix" ? "Prefix" : c.affix === "suffix" ? "Suffix" : c.affix === "both" ? "Either" : "Bench";
  const kind = c.pseudo ? "Total" : c.affix === "both" ? "Prefix or suffix" : c.affix === "prefix" ? "Prefix" : c.affix === "suffix" ? "Suffix" : "Bench craft";
  const facts = [c.tiers ? `${c.tiers} tier${c.tiers === 1 ? "" : "s"}` : "", c.best !== undefined ? `best roll ${bestText(c)}` : ""].filter(Boolean);
  const lines = [el("p", "", el("strong", "", kind), facts.length ? ` · ${facts.join(" · ")}` : "")];
  if (c.pseudo) lines.push(el("p", "", "Adds up every line on the item that gives this, e.g. all resistances."));
  else lines.push(el("p", "", "An item has room for 3 prefixes and 3 suffixes. Higher tiers roll bigger numbers and need a higher item level."));
  if (c.craftedOnly) lines.push(el("p", "", "Only from the crafting bench."));
  if (c.influenceOnly) lines.push(el("p", "", "Needs an influenced item (Shaper, Elder, a Conqueror…)."));
  // The Guide column folds away on small windows; the guide's value stays here.
  if (guide) lines.push(el("p", "", "Guide item: ", el("strong", "", guide)));
  const b = el("button", "tg-afx", word);
  b.type = "button";
  b.setAttribute("aria-label", `${kind}${facts.length ? `, ${facts.join(", ")}` : ""}: ${name}`);
  const tip = el("span", "tip", ...lines);
  tip.setAttribute("role", "tooltip");
  return el("span", "has-tip tg-afx-wrap", b, tip);
}

function numberInput(value, label, onChange, placeholder = "any") {
  const i = el("input", "tg-num");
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

/** A two-way switch (radio pair): click either, or arrow keys to flip. `focusKey` keeps focus over re-renders. */
function twoWay(label, options, value, onPick, cls = "") {
  const seg = el("div", `seg small ${cls}`);
  seg.setAttribute("role", "radiogroup");
  seg.setAttribute("aria-label", label);
  for (const o of options) {
    const on = o.value === value;
    const b = button(o.text, `seg-btn ${o.cls ?? ""}`, () => on || onPick(o.value), { role: "radio", "aria-checked": String(on) });
    if (o.icon) b.prepend(o.icon);
    b.tabIndex = on ? 0 : -1;
    b.dataset.focusKey = o.focusKey;
    seg.append(b);
  }
  seg.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const other = options.find((o) => o.value !== value);
    if (!other) return;
    onPick(other.value);
    // Focus follows the choice, as in any radio group.
    document.querySelector(`#slot-editor [data-focus-key="${CSS.escape(other.focusKey)}"]`)?.focus();
  });
  return seg;
}
const dia = () => el("span", "tg-dia");

/** Re-renders the editor and puts focus back on the control that had it. */
function rerender() {
  const key = document.activeElement?.dataset?.focusKey;
  renderEditor();
  if (key) document.querySelector(`#slot-editor [data-focus-key="${CSS.escape(key)}"]`)?.focus();
}

function renderHead() {
  const head = $("tg-ed-head");
  const info = state.slots.find((s) => s.slot === selected);
  if (!head || !info) return;
  const guideMode = state.mode === "guide";
  const view = itemOf(info);
  const g = draft?.guideItem ?? info.guideTarget?.guideItem;

  // Small windows: the slot name is the button that opens the doll.
  const open = targetsBox().classList.contains("doll-open");
  const slotBtn = button("", "tg-slot-btn", () => setDollOpen(!targetsBox().classList.contains("doll-open")), {
    "aria-haspopup": "true",
    "aria-expanded": String(open),
    "aria-controls": "slot-list",
    "aria-label": `Slot: ${slotName(info.slot)}${view ? `, ${view.name}` : ""}. Pick another slot`,
  });
  slotBtn.id = "tg-slot-btn";
  slotBtn.append(el("span", "tg-slot-btn-text", slotName(info.slot), view ? el("span", "tg-sep", " · ") : null, view ? el("span", rarityClass(view.rarity), view.name) : null), downIcon("icon sm"));

  const title = el("h2", "tg-ed-title", el("span", "", slotName(info.slot)));
  title.id = "tg-ed-h";
  if (view) {
    const item = el("span", `tg-ed-item ${rarityClass(view.rarity)}`, view.name);
    if (view.base && view.base !== view.name) item.title = `${view.name}, ${view.base}`;
    title.append(el("span", "tg-sep", "·"), item);
  }
  const parts = [slotBtn, title];
  // Own list: the guide's item for this slot stays at hand, for reference.
  if (!guideMode && g) title.title = `The guide has: ${g.baseType && g.baseType !== g.name ? `${g.name}, ${g.baseType}` : g.name}`;
  // The guide item's base rolls (armour, evasion…), as a quality number.
  if (guideMode && g?.baseRolls?.length) {
    const rolls = el("span", "tg-rolls");
    for (const r of g.baseRolls) rolls.append(el("span", "", `${r.label} roll `, rollSpan(r.pct)));
    rolls.title = "How well the guide item's base defences rolled";
    parts.push(rolls);
  }
  if (info.status === "edited") parts.push(el("span", "tg-chip edited", svg("edit", "icon"), "Edited"));
  if (info.status === "removed") parts.push(el("span", "tg-chip", banIcon("icon"), "Not checked"));
  if (draft) {
    const saved = el("span", "tg-saved", svg("check", "icon"), el("span", "tg-saved-text", "Saved"));
    saved.id = "save-status";
    saved.setAttribute("role", "status");
    saved.title = "Changes save automatically";
    parts.push(saved);
  }
  const actions = el("div", "tg-ed-actions");
  if (guideMode && (info.status === "edited" || info.status === "removed")) {
    const b = button("", "btn ghost", async () => {
      clearTimeout(saveTimer);
      saveTimer = null;
      state = await api.resetSlot(info.slot);
      await selectSlot(info.slot);
    }, { "aria-label": "Reset to guide", title: "Put the guide's targets back for this slot" });
    b.append(svg("undo", "icon"), el("span", "tg-lbl", "Reset to guide"));
    actions.append(b);
  }
  if (draft) {
    const b = button("", "btn ghost", async () => {
      clearTimeout(saveTimer);
      saveTimer = null;
      state = await api.clearSlot(info.slot);
      await selectSlot(info.slot);
    }, { "aria-label": "Stop checking this slot", title: "Items for this slot are ignored until you set targets again" });
    b.append(banIcon("icon"), el("span", "tg-lbl", "Stop checking"));
    actions.append(b);
  }
  parts.push(actions);
  head.replaceChildren(...parts);
}

let results = null; // the Add a stat popover (lives on <body> so no panel clips it)
function closeResults() {
  results?.remove();
  results = null;
  $("stat-search")?.setAttribute("aria-expanded", "false");
  $("stat-search")?.removeAttribute("aria-activedescendant");
}

function renderEditor() {
  closeResults();
  closeBasePicker();
  const box = $("slot-editor");
  box.className = "tg-editor plate";
  box.setAttribute("aria-labelledby", "tg-ed-h");
  box.removeAttribute("aria-live");
  const info = state.slots.find((s) => s.slot === selected);
  const head = el("div", "tg-panel-head tg-ed-head");
  head.id = "tg-ed-head";
  const body = el("div", "tg-ed-body scroll-panel");
  box.replaceChildren(head, body);
  if (!info) {
    body.append(el("p", "hint", "Pick a slot."));
    return;
  }
  renderHead();
  watchScroll(body);

  if (!draft) {
    const empty = el("div", "tg-empty");
    empty.append(
      el("p", "hint", info.status === "removed" ? "This slot isn't checked: items for it are ignored." : "No targets for this slot yet."),
      button(`Set targets for ${slotName(info.slot)}`, "btn primary", async () => {
        draft = { stats: [], niceAtLeast: 0 };
        renderEditor();
        await flushSave();
        renderEditor();
        $("stat-search")?.focus();
      }),
    );
    body.append(empty);
    return;
  }

  // What you want: a rare with stats, or a specific unique; then its base and item level.
  const isUnique = draft.unique !== undefined;
  const what = el("div", "tg-what");
  const kindK = el("span", "tg-k", "Looking for");
  kindK.id = "tg-kind-k";
  const kind = twoWay("Looking for", [
    { value: "rare", text: "Rare or magic", focusKey: "kind-rare" },
    { value: "unique", text: "A specific unique", focusKey: "kind-unique" },
  ], isUnique ? "unique" : "rare", (v) => {
    if (v === "rare") delete draft.unique;
    else draft.unique = draft.unique ?? "";
    scheduleSave();
    rerender();
  });
  kind.removeAttribute("aria-label");
  kind.setAttribute("aria-labelledby", "tg-kind-k");
  what.append(el("div", "tg-field", kindK, kind));
  if (isUnique) {
    const u = el("input");
    u.id = "unique-name";
    u.type = "text";
    u.value = draft.unique ?? "";
    u.placeholder = "e.g. Goldrim";
    u.addEventListener("input", () => {
      draft.unique = u.value;
      scheduleSave();
      // The trade search names the unique, and can only open once there is a name.
      box.querySelector(".tg-trade")?.replaceWith(tradeSection(info));
    });
    what.append(el("label", "tg-field grow", el("span", "tg-k", "Unique name"), u));
  } else {
    what.append(basesField());
  }
  const ilvl = numberInput(draft.minItemLevel, "Minimum item level", (v) => {
    if (v === undefined) delete draft.minItemLevel;
    else draft.minItemLevel = v;
  });
  ilvl.min = "1";
  ilvl.max = "100";
  ilvl.classList.add("tg-ilvl");
  what.append(el("label", "tg-field", el("span", "tg-k", "Min item level"), ilvl));
  body.append(what);

  // Stats
  if (draft.stats.length) {
    const hasGuide = draft.stats.some((s) => s.guideValue !== undefined);
    const table = el("div", `tg-stats${hasGuide ? "" : " no-guide"}`);
    table.setAttribute("role", "table");
    table.setAttribute("aria-label", `Stats for ${slotName(info.slot)}`);
    const needTip = infoTip("Must or nice to have?", [
      el("p", "", el("strong", "", "Must"), ": an item without this stat is not a match."),
      el("p", "", el("strong", "", "Nice"), ": a bonus. Set below how many of them a match needs."),
    ], { side: "right" });
    const cell = (cls, ...c) => {
      const x = el("span", cls, ...c);
      x.setAttribute("role", "columnheader");
      return x;
    };
    const headRow = el("div", "tg-row tg-row-head", cell("", isUnique ? "Rolls to check" : "Stat"), cell("tg-col-guide", "Guide"), cell("", "Min"), cell("", "Max"), cell("tg-need-h", "Needed", needTip), el("span", ""));
    headRow.setAttribute("role", "row");
    table.append(headRow);
    draft.stats.forEach((s, idx) => {
      const c = catalogStat(s.key);
      const name = s.name ?? c?.name ?? s.label;
      const unit = s.unit ?? c?.unit ?? "";
      const label = el("span", "tg-stat-name", name);
      label.title = s.label;
      const guideText = s.guideValue !== undefined ? `${fmt(s.guideValue)}${unit}` : "";
      const nameCell = el("span", "tg-name-cell", affixBadge(c, name, guideText), label);
      const guide = el("span", "tg-col-guide", guideText || "–");
      if (s.guideValue === undefined) guide.classList.add("dim");
      const min = numberInput(s.min, `Minimum ${name}`, (v) => (v === undefined ? delete s.min : (s.min = v)));
      const max = numberInput(s.max, `Maximum ${name}`, (v) => (v === undefined ? delete s.max : (s.max = v)), "");
      const need = twoWay(`${name}: needed`, [
        { value: "must", text: "Must", cls: "tg-must", icon: dia(), focusKey: `need-${s.key}-must` },
        { value: "nice", text: "Nice", cls: "tg-nice", icon: dia(), focusKey: `need-${s.key}-nice` },
      ], s.priority === "nice" ? "nice" : "must", (v) => {
        s.priority = v;
        draft.niceAtLeast = Math.min(draft.niceAtLeast ?? 0, draft.stats.filter((x) => x.priority === "nice").length);
        scheduleSave();
        rerender();
      }, "tg-need");
      const rm = button("", "btn square tg-rm", () => {
        draft.stats.splice(idx, 1);
        draft.niceAtLeast = Math.min(draft.niceAtLeast ?? 0, draft.stats.filter((x) => x.priority === "nice").length);
        scheduleSave();
        rerender();
        $("stat-search")?.focus();
      }, { "aria-label": `Remove ${name}`, title: "Remove" });
      rm.append(svg("remove", "icon"));
      const row = el("div", "tg-row");
      row.setAttribute("role", "row");
      nameCell.setAttribute("role", "cell");
      guide.setAttribute("role", "cell");
      row.append(nameCell, guide);
      for (const x of [min, max, need, rm]) {
        const wrap = el("span", "tg-cell", x);
        wrap.setAttribute("role", "cell");
        row.append(wrap);
      }
      table.append(row);
    });
    body.append(table);
  } else {
    body.append(el("p", "hint tg-none", isUnique ? "Any roll of this unique counts. Add a stat to check its rolls too." : "No stats yet. Search below to add the ones you want."));
  }

  // The matching rule, in one sentence.
  const mustCount = draft.stats.filter((s) => s.priority !== "nice").length;
  const niceCount = draft.stats.length - mustCount;
  if (draft.stats.length) {
    const rule = el("label", "tg-rule");
    // The rule line is a flex row: the full stop stays inside its sentence, or it gets a gap.
    rule.append(mustCount ? el("span", "", "A match has every ", el("strong", "", "Must"), niceCount ? " stat" : " stat.") : "A match has");
    if (niceCount) {
      const n = numberInput(draft.niceAtLeast ?? 0, "How many nice-to-have stats a match needs", (v) => (draft.niceAtLeast = Math.max(0, Math.min(niceCount, Math.round(v ?? 0)))), "0");
      n.min = "0";
      n.max = String(niceCount);
      n.classList.add("tg-atleast");
      rule.append(mustCount ? " and at least " : " at least ", n, ` of the ${niceCount} `, el("strong", "", "Nice"), ` stat${niceCount === 1 ? "" : "s"}.`);
    }
    body.append(rule);
  }

  body.append(addStatField(body));
  box.append(tradeSection(info));
}

// ---- Base types: any number of bases (up to 10), as removable chips; none means any base.
// Clicking the field (or typing, or arrow down) opens a large list under it: every base the slot
// can take, with its level and defences, grouped by defence (or by item type where the slot takes
// several), narrowed by typing or by the chips on top. Bases already picked are left out.
const MAX_BASES = 10;
/** A base's defences in the game's order: key, short and full name, and the attribute's colour. */
const DEF_KEYS = [
  ["ar", "AR", "Armour", "str"],
  ["ev", "EV", "Evasion", "dex"],
  ["es", "ES", "Energy Shield", "int"],
  ["wd", "Ward", "Ward", ""],
];
let basePick = null; // the open base list (lives on <body> so no panel clips it)
let baseKind = ""; // the group chip picked in the base list ("" = all of them)
let baseScroll = 0; // where the list was scrolled, so adding a base doesn't jump back to the top
let reopenBases = false; // a pick re-renders the editor: open the list again on the new field
function closeBasePicker() {
  basePick?.panel.remove();
  basePick = null;
  $("base-search")?.setAttribute("aria-expanded", "false");
  $("base-search")?.removeAttribute("aria-activedescendant");
  document.querySelector("#slot-editor .tg-bases-open")?.setAttribute("aria-expanded", "false");
}
window.addEventListener("resize", () => basePick?.place());
// The list follows the field when the editor scrolls (but not when the list itself does).
document.addEventListener("scroll", (e) => basePick && !basePick.panel.contains(e.target) && basePick.place(), { capture: true, passive: true });

const span = ([lo, hi]) => (lo === hi ? String(lo) : `${lo}–${hi}`);
/** "Lv 80 · 206 AR · 57 ES", each defence in its attribute's colour. */
function baseMeta(b) {
  const parts = [`Lv ${b.level}`];
  for (const [k, short, , attr] of DEF_KEYS) if (Array.isArray(b.def?.[k])) parts.push(" · ", el("span", attr ? `attr-${attr}` : "", `${span(b.def[k])} ${short}`));
  return parts;
}
/** "AbyssJewel" -> "Abyss Jewel". */
const className = (c) => c.replace(/([a-z])([A-Z])/g, "$1 $2");
/**
 * How the base list groups a slot's bases: by item type where the slot takes several (weapons),
 * else by defence (AR, EV, ES, then the hybrids). Undefined when there's only one group.
 */
function baseGroups(all) {
  const classes = [...new Set(all.map((b) => b.itemClass))].sort((a, b) => className(a).localeCompare(className(b)));
  if (classes.length > 1) return { of: (b) => b.itemClass, groups: classes.map((c) => ({ id: c, chip: [className(c)], name: className(c) })) };
  // Ward only counts for bases with nothing else: PoE2's Runeforged bases add it to AR, EV or ES.
  const keys = (b) => {
    const all = DEF_KEYS.filter(([k]) => Array.isArray(b.def?.[k]));
    const main = all.filter(([k]) => k !== "wd");
    return main.length ? main : all;
  };
  const of = (b) => keys(b).map(([k]) => k).join("+") || "none";
  const seen = new Map();
  for (const b of all) if (!seen.has(of(b))) seen.set(of(b), keys(b));
  if (seen.size < 2) return undefined;
  const rank = (ks) => (ks.length ? ks.length * 10 + ks.reduce((n, [k]) => n + DEF_KEYS.findIndex(([x]) => x === k), 0) : 99);
  const groups = [...seen].sort(([, a], [, b]) => rank(a) - rank(b)).map(([id, ks]) => ({
    id,
    chip: ks.length ? ks.flatMap(([, short, , attr], i) => [i ? "/" : "", el("span", attr ? `attr-${attr}` : "", short)]) : ["No defences"],
    name: ks.length ? ks.map(([, , name]) => name).join(" + ") : "No defences",
  }));
  return { of, groups };
}

function basesField() {
  const all = catalog?.bases ?? [];
  const names = new Map(all.map((b) => [b.name.toLowerCase(), b.name]));
  const groups = baseGroups(all);
  if (!groups?.groups.some((g) => g.id === baseKind)) baseKind = "";
  const bases = draft.baseTypes ?? [];
  const box = el("div", "tg-bases");
  const k = el("span", "tg-k", "Base types");
  k.id = "tg-bases-k";
  box.setAttribute("role", "group");
  box.setAttribute("aria-labelledby", "tg-bases-k");
  bases.forEach((name, i) => {
    const rm = button("", "tg-base-rm", () => {
      draft.baseTypes.splice(i, 1);
      if (!draft.baseTypes.length) delete draft.baseTypes;
      scheduleSave();
      rerender();
      document.querySelector("#slot-editor .tg-bases input")?.focus();
    }, { "aria-label": `Remove ${name}`, title: "Remove" });
    rm.append(svg("cross", "icon sm"));
    box.append(el("span", "tg-base", el("span", "tg-base-name", name), rm));
  });
  const input = el("input");
  input.type = "text";
  input.id = "base-search";
  input.autocomplete = "off";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", "base-results");
  input.setAttribute("aria-label", bases.length ? "Add another base" : "Base type");
  if (groups) input.setAttribute("aria-keyshortcuts", "Alt+ArrowLeft Alt+ArrowRight");
  input.dataset.focusKey = "base-input";
  input.placeholder = bases.length ? (bases.length < MAX_BASES ? "Add a base" : "") : "Any base";
  input.disabled = bases.length >= MAX_BASES;
  const add = (v) => {
    const name = v.trim();
    if (!name) return false;
    const list = draft.baseTypes ?? [];
    if (!list.some((b) => b.toLowerCase() === name.toLowerCase()) && list.length < MAX_BASES) {
      draft.baseTypes = [...list, name];
      scheduleSave();
    }
    // Keep the list open for the next base, where it was.
    reopenBases = (draft.baseTypes?.length ?? 0) < MAX_BASES;
    rerender();
    return true;
  };

  let hits = [];
  let active = -1;
  const setActive = (i) => {
    active = i;
    const opts = basePick ? [...basePick.list.querySelectorAll("[role=option]")] : [];
    opts.forEach((o, j) => o.setAttribute("aria-selected", String(j === i)));
    if (opts[i]) {
      input.setAttribute("aria-activedescendant", opts[i].id);
      opts[i].scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };
  const place = () => {
    if (!basePick) return;
    const r = box.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const down = below >= 320 || below >= above;
    const width = Math.min(window.innerWidth - 20, Math.max(r.width, 560));
    const s = basePick.panel.style;
    s.left = `${Math.round(Math.max(10, Math.min(r.left, window.innerWidth - 10 - width)))}px`;
    s.width = `${Math.round(width)}px`;
    s.maxHeight = `${Math.round(Math.max(160, Math.min(560, down ? below : above)))}px`;
    s.top = down ? `${Math.round(r.bottom + 4)}px` : "";
    s.bottom = down ? "" : `${Math.round(window.innerHeight - r.top + 4)}px`;
  };
  const pickKind = (id) => {
    baseKind = id;
    baseScroll = 0;
    open();
  };
  /** Opens (or refreshes) the list: the bases not picked yet, in the chip's group, matching every word typed. */
  const open = () => {
    if (input.disabled) return;
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const taken = new Set(bases.map((b) => b.toLowerCase()));
    const left = all.filter((b) => !taken.has(b.name.toLowerCase()));
    const typed = words.length ? left.filter((b) => words.every((w) => b.name.toLowerCase().includes(w))) : left;
    // A search that finds nothing in the chip's group looks through all of them.
    const kind = groups && baseKind && (!words.length || typed.some((b) => groups.of(b) === baseKind)) ? baseKind : "";
    const shown = kind ? typed.filter((b) => groups.of(b) === kind) : typed;
    // With every group shown, each gets a heading; the catalog's order (highest level first) stays.
    const sections = groups && !kind ?groups.groups.map((g) => ({ g, list: shown.filter((b) => groups.of(b) === g.id) })).filter((s) => s.list.length) : [{ list: shown }];
    hits = sections.flatMap((s) => s.list);

    if (!basePick) {
      const panel = el("div", "tg-bp");
      // Clicks in the list keep focus in the field.
      panel.addEventListener("mousedown", (e) => e.preventDefault());
      const kinds = el("div", "tg-bp-kinds");
      kinds.setAttribute("role", "group");
      kinds.setAttribute("aria-label", "Show only");
      const list = el("div", "tg-bp-list scroll-panel");
      list.id = "base-results";
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", "Bases you can add");
      list.addEventListener("scroll", () => (baseScroll = list.scrollTop), { passive: true });
      const note = el("p", "tg-bp-note");
      panel.append(...(groups ? [kinds] : []), list, note);
      document.body.append(panel);
      basePick = { panel, kinds, list, note, place };
      input.setAttribute("aria-expanded", "true");
      toggle.setAttribute("aria-expanded", "true");
    }
    const { kinds, list, note } = basePick;
    if (groups) {
      const count = (id) => typed.filter((b) => !id || groups.of(b) === id).length;
      const chip = (id, label, title) => {
        const c = button("", "tg-bp-kind", () => pickKind(id), { "aria-pressed": String(kind === id), tabindex: "-1", title });
        c.append(el("span", "", ...label), el("span", "n", String(count(id))));
        return c;
      };
      kinds.replaceChildren(chip("", ["All"], "Every base"), ...groups.groups.map((g) => chip(g.id, g.chip, g.name)));
    }
    let i = 0;
    const option = (b) => {
      const n = i++;
      const o = el("div", "tg-bp-opt", el("span", "tg-bp-name", b.name), el("span", "tg-bp-meta", ...baseMeta(b)));
      o.id = `base-opt-${n}`;
      o.setAttribute("role", "option");
      o.addEventListener("click", () => add(b.name));
      o.addEventListener("mousemove", () => active !== n && setActive(n));
      return o;
    };
    list.replaceChildren(
      ...sections.map((s, j) => {
        const grid = el("div", "tg-bp-grid", ...s.list.map(option));
        if (!s.g) return grid;
        const h = el("div", "tg-bp-h", s.g.name, el("span", "n", String(s.list.length)));
        h.id = `base-group-${j}`;
        const sec = el("div", "tg-bp-sec", h, grid);
        sec.setAttribute("role", "group");
        sec.setAttribute("aria-labelledby", h.id);
        return sec;
      }),
    );
    if (!hits.length) list.append(el("p", "tg-bp-empty", !left.length ? "Every base is picked already." : words.length ? "No base has that in its name. Enter adds it as typed." : "No bases in this group."));
    const picked = bases.length ? ` · ${bases.length} picked` : "";
    note.textContent = `${hits.length === left.length ? `All ${left.length}` : `${hits.length} of ${left.length}`} bases, highest level first${picked}. Click one to add it (up to ${MAX_BASES}).`;
    watchScroll(list);
    place();
    list.scrollTop = baseScroll;
    setActive(words.length && hits.length ? 0 : -1);
  };

  // A button at the end of the field opens and closes the list, like a select's arrow.
  const toggle = button("", "tg-bases-open", () => {
    if (basePick) return closeBasePicker();
    input.focus();
    open();
  }, { "aria-label": "Show all bases", "aria-expanded": "false", "aria-controls": "base-results", tabindex: "-1", title: "Show all bases" });
  toggle.append(downIcon("icon"));
  toggle.addEventListener("mousedown", (e) => e.preventDefault());
  toggle.disabled = input.disabled;

  input.addEventListener("input", () => {
    baseScroll = 0;
    open();
  });
  input.addEventListener("click", () => !basePick && open());
  input.addEventListener("focus", () => {
    if (!reopenBases) return;
    reopenBases = false;
    open();
  });
  input.addEventListener("blur", () => closeBasePicker());
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!basePick) open();
      else setActive(Math.min(hits.length - 1, active + 1));
    } else if (e.key === "ArrowUp" && basePick) {
      e.preventDefault();
      setActive(Math.max(0, active - 1));
    } else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && basePick && groups) {
      // Alt+arrows step through the group chips.
      e.preventDefault();
      const ids = ["", ...groups.groups.map((g) => g.id)];
      pickKind(ids[(ids.indexOf(baseKind) + (e.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      // A full base name, else the highlighted one, else whatever is typed.
      add(names.get(input.value.trim().toLowerCase()) ?? (basePick && hits[active] ? hits[active].name : input.value));
    } else if (e.key === "Escape" && basePick) {
      e.preventDefault();
      e.stopPropagation();
      closeBasePicker();
    } else if (e.key === "Backspace" && !input.value && draft.baseTypes?.length) {
      draft.baseTypes.pop();
      if (!draft.baseTypes.length) delete draft.baseTypes;
      scheduleSave();
      rerender();
    }
  });
  box.append(input, toggle);
  box.addEventListener("click", (e) => {
    if (e.target !== box) return;
    input.focus();
    if (!basePick) open();
  });
  return el("div", "tg-field grow", k, box);
}

// ---- Search the trade site: tick the stats and bases to look for, then open the search
/** Ticks per slot and list ("custom:Ring 1"), for this session. Unset stats follow Must / Nice. */
const tradePicks = new Map();
function picksFor(slot) {
  const key = `${state.mode}:${slot}`;
  if (!tradePicks.has(key)) tradePicks.set(key, { stats: new Map(), bases: new Map() });
  return tradePicks.get(key);
}

/** The trade search's choices are open (kept while slots change). */
let tradeOpen = false;

/** A bar at the foot of the editor, always in sight: what a search would look for, Change to pick that, and the button. */
function tradeSection(info) {
  const box = el("section", "tg-trade");
  box.setAttribute("aria-labelledby", "tg-trade-h");
  const h = el("h3", "tg-trade-h", "Trade search");
  h.id = "tg-trade-h";
  const choices = el("div", "tg-trade-choices scroll-panel");
  choices.id = "tg-trade-choices";
  const picks = picksFor(info.slot);
  const isUnique = draft.unique !== undefined;
  const statOn = (s) => picks.stats.get(s.key) ?? s.priority !== "nice";
  const baseOn = (b) => picks.bases.get(b) ?? true;

  const toggle = (text, on, label, onFlip, focusKey) => {
    const b = button("", `tg-pick${on ? " on" : ""}`, () => {
      onFlip(!on);
      rerender();
    }, { "aria-pressed": String(on), title: label });
    b.dataset.focusKey = focusKey;
    b.append(el("span", "tg-pick-box", on ? svg("check", "icon sm") : null), ...text);
    return b;
  };

  const usable = draft.stats.filter((s) => !s.key.startsWith("text:"));
  if (usable.length) {
    const row = el("div", "tg-picks");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Stats to search for");
    for (const s of usable) {
      const c = catalogStat(s.key);
      const name = s.name ?? c?.name ?? s.label;
      const unit = s.unit ?? c?.unit ?? "";
      const range = s.min !== undefined && s.max !== undefined ? `${fmt(s.min)}–${fmt(s.max)}${unit}` : s.min !== undefined ? `${fmt(s.min)}${unit}+` : s.max !== undefined ? `up to ${fmt(s.max)}${unit}` : "";
      const on = statOn(s);
      row.append(toggle([el("span", "", name), range ? el("span", "tg-pick-val", range) : null], on, `${on ? "Searching for" : "Not searching for"} ${name}${range ? ` (${range})` : ""}`, (v) => picks.stats.set(s.key, v), `pick-stat-${s.key}`));
    }
    choices.append(el("div", "tg-trade-row", el("span", "tg-k", "Stats"), row));
  }
  const bases = isUnique ? [] : (draft.baseTypes ?? []);
  if (bases.length) {
    const row = el("div", "tg-picks");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Bases to search for");
    for (const b of bases) {
      const on = baseOn(b);
      row.append(toggle([el("span", "", b)], on, `${on ? "Searching" : "Not searching"} ${b}`, (v) => picks.bases.set(b, v), `pick-base-${b}`));
    }
    choices.append(el("div", "tg-trade-row", el("span", "tg-k", "Bases"), row));
  }

  const keys = usable.filter(statOn).map((s) => s.key);
  const tickedBases = bases.filter(baseOn);
  const searches = isUnique ? 1 : Math.min(5, tickedBases.length || 1);
  const ready = isUnique ? !!draft.unique?.trim() : keys.length > 0 || tickedBases.length > 0;
  const go = el("button", "btn primary tg-trade-go", svg("search", "icon"), searches > 1 ? `Open ${searches} searches` : "Open the trade site");
  go.type = "button";
  go.dataset.focusKey = "trade-go";
  go.disabled = !ready;
  go.title = ready ? "Opens the official trade site in your browser" : "Tick a stat or a base first";
  const note = el("p", "tg-trade-note", isUnique
    ? usable.length ? "Searches for this unique by name, with the rolls you ticked." : "Searches for this unique by name."
    : tickedBases.length > 5
      ? "The trade site searches one base at a time, so each base opens in its own tab: the first 5 ticked. Untick some to choose."
      : searches > 1
      ? "The trade site searches one base at a time, so each base opens in its own tab."
      : tickedBases.length ? "Every ticked stat must be on the item." : "No base ticked: any base for this slot. Every ticked stat must be on the item.");
  const showMsg = (text) => {
    box.querySelector(".tg-trade-msg")?.remove();
    if (text) bar.before(el("p", "tg-trade-msg bad", svg("warn", "icon"), text));
  };
  const status = statusField("tg-trade-status", () => summarise());
  const summary = el("span", "tg-trade-sum");
  const summarise = () => {
    const what = isUnique ? draft.unique?.trim() || "No unique named yet" : tickedBases.length > 1 ? `${tickedBases.length} bases` : (tickedBases[0] ?? "Any base");
    summary.textContent = summary.title = [what, keys.length ? `${keys.length} stat${keys.length === 1 ? "" : "s"}` : "", status.selectedOptions[0]?.textContent].filter(Boolean).join(" · ");
  };
  summarise();
  const change = button("Change", "btn", () => setOpen(!tradeOpen), { "aria-controls": choices.id });
  change.dataset.focusKey = "trade-change";
  const bar = el("div", "tg-trade-bar", h, summary, change, go);
  const setOpen = (open) => {
    tradeOpen = open;
    choices.hidden = !open;
    change.textContent = open ? "Done" : "Change";
    change.setAttribute("aria-expanded", String(open));
    change.setAttribute("aria-label", open ? "Done with the trade search's choices" : "Change the trade search");
    if (open) watchScroll(choices);
  };
  choices.append(
    fieldRow("Status", status, "tg-trade-status"),
    fieldRow("League", leagueControl(showMsg, "tg-trade-league"), "tg-trade-league"),
    note,
  );
  box.append(choices, bar);
  setOpen(tradeOpen);

  const run = async () => {
    if (saveTimer) await flushSave();
    const res = await api.tradeTargets(info.slot, keys, tickedBases);
    if (res.ok) return showMsg();
    if (res.needLeague) {
      showMsg("The trade site's league list couldn't be loaded: type your league's name above, then search again.");
      setOpen(true);
      box.querySelector(".tg-trade-league-field")?.focus();
    } else showMsg(res.error ?? "Couldn't open the trade site.");
  };
  go.addEventListener("click", () => void run());
  return box;
}

/** A labelled row of the trade box with one field (Status, League), lined up with Stats and Bases. */
function fieldRow(label, field, id) {
  const k = el("label", "tg-k", label);
  k.htmlFor = id;
  return el("div", "tg-trade-row is-field", k, field);
}

/** Which listings searches show (the trade site's Status filter): Instant Buyout unless the player picked another. `onPick` runs when it changes. */
function statusField(id, onPick) {
  const select = statusSelect(tradeStatus);
  select.classList.add("tg-trade-status");
  select.id = id;
  select.addEventListener("change", () => {
    tradeStatus = select.value;
    void api.tradeStatus(tradeStatus);
    onPick();
  });
  // Guide gap's dialog can change it too: check the saved pick (the cached one shows meanwhile).
  void api.tradeStatus().then((v) => {
    if (typeof v !== "string" || v === tradeStatus) return;
    tradeStatus = select.value = v;
    onPick();
  });
  return select;
}

/** Brings the League field on the page to `tradeLeague`. */
let followLeague = null;
// The price check's pop-up and Settings change it too (settings.js says so with every new state).
document.addEventListener("trade:league", (e) => {
  if (!tradeLeague || !e.detail || e.detail === tradeLeague.league) return;
  tradeLeague = { ...tradeLeague, league: e.detail };
  followLeague?.();
});
/**
 * The league searches use: a list of the trade site's leagues (the current one picked unless the
 * player chose another, see tradeLeagues.ts), or a name to type when the list can't be loaded.
 * A change is saved at once, for Guide gap's searches too.
 */
function leagueControl(showMsg, id) {
  const holder = el("div", "tg-trade-field");
  const fill = (l) => {
    const field = leagueField(l);
    field.classList.add("tg-trade-league-field");
    field.id = id;
    field.addEventListener("change", () => {
      void api.tradeLeague(field.value).then((res) => {
        if (res?.error) return showMsg(res.error);
        showMsg();
        if (res) tradeLeague = res;
      });
    });
    holder.replaceChildren(field);
  };
  if (tradeLeague) fill(tradeLeague);
  else {
    const wait = el("select", "", el("option", "", "Loading leagues…"));
    wait.disabled = true;
    holder.append(wait);
  }
  followLeague = () => {
    const field = holder.firstChild;
    if (holder.isConnected && !showLeague(field, tradeLeague.league) && field !== document.activeElement) fill(tradeLeague);
  };
  // The saved pick (Guide gap's dialog can change it too); redrawn only when it changed.
  void api.tradeLeague().then((res) => {
    const l = res ?? { league: null, leagues: [], current: null };
    const same = tradeLeague && tradeLeague.league === l.league && tradeLeague.leagues.join("\n") === l.leagues.join("\n");
    tradeLeague = l;
    if (!same && holder.isConnected) fill(l);
  });
  return holder;
}


// ---- Add a stat: one search field; its results open as a popover while typing
let placeResults = null;
window.addEventListener("resize", () => placeResults?.());
function addStatField(body) {
  const field = el("label", "tg-add");
  const search = el("input");
  search.id = "stat-search";
  search.type = "search";
  search.placeholder = "Add a stat: try life or cold res";
  search.autocomplete = "off";
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-label", "Add a stat");
  search.setAttribute("aria-autocomplete", "list");
  search.setAttribute("aria-expanded", "false");
  search.setAttribute("aria-controls", "stat-results");
  search.value = query;
  field.append(svg("search", "icon"), search);

  let hits = [];
  let active = -1;
  const add = (s) => {
    draft.stats.push({ key: s.key, label: s.label, name: s.name, unit: s.unit, priority: "must" });
    query = "";
    scheduleSave();
    renderEditor();
    const row = document.querySelector(".tg-stats .tg-row:last-child");
    row?.querySelector(".tg-num")?.focus();
    row?.scrollIntoView({ block: "nearest" });
  };
  const setActive = (i) => {
    active = i;
    const opts = results ? [...results.querySelectorAll("[role=option]")] : [];
    opts.forEach((o, j) => o.setAttribute("aria-selected", String(j === i)));
    if (opts[i]) {
      search.setAttribute("aria-activedescendant", opts[i].id);
      opts[i].scrollIntoView({ block: "nearest" });
    } else search.removeAttribute("aria-activedescendant");
  };
  const place = () => {
    if (!results) return;
    const r = field.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 10;
    const above = r.top - 10;
    const down = below >= 240 || below >= above;
    results.style.left = `${Math.round(r.left)}px`;
    results.style.width = `${Math.round(r.width)}px`;
    results.style.maxHeight = `${Math.max(120, Math.min(360, down ? below : above))}px`;
    results.style.top = down ? `${Math.round(r.bottom + 4)}px` : "";
    results.style.bottom = down ? "" : `${Math.round(window.innerHeight - r.top + 4)}px`;
  };
  /** Opens (or refreshes) the list; `browse` shows the first stats with no words typed (arrow down). */
  const open = (browse = false) => {
    query = search.value;
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length && !browse) return closeResults();
    const taken = new Set(draft.stats.map((s) => s.key));
    const all = (catalog?.stats ?? []).filter((s) => !taken.has(s.key));
    const found = words.length ? all.filter((s) => words.every((w) => `${s.name} ${s.label}`.toLowerCase().includes(w))) : all;
    hits = found.slice(0, words.length ? 40 : 12);
    if (!results) {
      results = el("ul", "tg-results scroll-panel");
      results.id = "stat-results";
      results.setAttribute("role", "listbox");
      results.setAttribute("aria-label", "Stats you can add");
      // Clicks in the list keep focus in the field.
      results.addEventListener("mousedown", (e) => e.preventDefault());
      document.body.append(results);
      search.setAttribute("aria-expanded", "true");
    }
    results.replaceChildren(
      ...hits.map((s, i) => {
        const li = el("li", "tg-result", svg("plus", "icon sm"), el("span", "tg-result-name", s.name), el("span", "tg-result-meta", statMeta(s)));
        li.id = `stat-opt-${i}`;
        li.setAttribute("role", "option");
        li.title = s.label;
        li.addEventListener("click", () => add(s));
        li.addEventListener("mousemove", () => active !== i && setActive(i));
        return li;
      }),
    );
    if (!hits.length) results.append(el("li", "tg-results-note", words.length ? "No stat matches that. Try fewer words." : "No stats for this slot."));
    if (!words.length && found.length > hits.length) results.append(el("li", "tg-results-note", `Type to search all ${found.length} stats that can roll here.`));
    place();
    setActive(hits.length ? 0 : -1);
  };
  search.addEventListener("input", () => open());
  search.addEventListener("focus", () => search.value && open());
  search.addEventListener("blur", () => closeResults());
  search.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!results) open(true);
      else setActive(Math.min(hits.length - 1, active + 1));
    } else if (e.key === "ArrowUp" && results) {
      e.preventDefault();
      setActive(Math.max(0, active - 1));
    } else if (e.key === "Enter" && results && hits[active]) {
      e.preventDefault();
      add(hits[active]);
    } else if (e.key === "Escape" && results) {
      e.preventDefault();
      e.stopPropagation();
      closeResults();
    }
  });
  placeResults = place;
  body.addEventListener("scroll", place, { passive: true });
  return field;
}

// Tooltips inside the editor's scrolling panel open upwards when there's no room below.
$("slot-editor").addEventListener("pointerover", flipTip);
$("slot-editor").addEventListener("focusin", flipTip);
function flipTip(e) {
  const wrap = e.target.closest?.(".has-tip");
  const panel = e.target.closest?.(".tg-ed-body");
  const tip = wrap?.querySelector(":scope > .tip");
  if (!tip || !panel) return;
  const r = wrap.getBoundingClientRect();
  const p = panel.getBoundingClientRect();
  tip.classList.toggle("up", p.bottom - r.bottom < 130 && r.top - p.top > p.bottom - r.bottom);
}
