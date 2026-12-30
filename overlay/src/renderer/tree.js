// Passive tree view: Path of Building's tree drawn on a canvas that fills the page, with the tools
// floating over it. Click passives to try changes; PoB recalculates, the numbers card and the
// change bar show what changed. Used by the main window's "Passive tree" tab and by the tree's own
// window (tree.html); `api` is poeSettings.tree or poeTree.
import { drawBrandMark } from "./brand.js";
import { svg } from "./icons.js";
import { infoTip, pinTip, watchScroll } from "./ui.js";

/**
 * The numbers the card shows, in order. `key` lists alternatives (the first the build has).
 * `group`: "res" resistances (one row of four), "attr" attributes (one row of three).
 */
const ROWS = [
  { key: ["FullDPS", "CombinedDPS", "TotalDPS"], label: "DPS", pct: true },
  { key: ["MinionCombinedDPS"], label: "Minion DPS", pct: true },
  { key: ["AverageHit"], label: "Average hit", pct: true },
  { key: ["TotalEHP"], label: "Effective HP", pct: true },
  { key: ["Life"], label: "Life" },
  { key: ["EnergyShield"], label: "Energy shield" },
  { key: ["Mana"], label: "Mana" },
  { key: ["Spirit"], label: "Spirit" },
  { key: ["Armour"], label: "Armour" },
  { key: ["Evasion"], label: "Evasion" },
  { key: ["DeflectionRating"], label: "Deflection" },
  { key: ["EffectiveBlockChance"], label: "Block", unit: "%", hideZero: true },
  { key: ["EffectiveSpellSuppressionChance"], label: "Spell suppression", unit: "%", hideZero: true },
  { key: ["FireResist"], label: "Fire resistance", short: "Fire", unit: "%", group: "res" },
  { key: ["ColdResist"], label: "Cold resistance", short: "Cold", unit: "%", group: "res" },
  { key: ["LightningResist"], label: "Lightning resistance", short: "Lightning", unit: "%", group: "res" },
  { key: ["ChaosResist"], label: "Chaos resistance", short: "Chaos", unit: "%", group: "res" },
  { key: ["Str"], label: "Strength", group: "attr", attr: "str" },
  { key: ["Dex"], label: "Dexterity", group: "attr", attr: "dex" },
  { key: ["Int"], label: "Intelligence", group: "attr", attr: "int" },
];

/** Node size (tree units) by type: n normal, N notable, K keystone, M mastery, J jewel, C class start, A ascendancy start, I group emblem. */
const RADIUS = { n: 26, N: 40, K: 58, M: 34, J: 40, C: 84, A: 30, I: 60 };
/** Not passives: class starts and group emblems (PoE2 1.0's pictures in the middle of a group) can't be hovered, clicked or found. */
const isPicture = (n) => n.t === "C" || n.t === "I";
const TYPE_NAME = { n: "Passive", N: "Notable", K: "Keystone", M: "Mastery", J: "Jewel socket", C: "Class start", A: "Ascendancy start" };
const COLORS = {
  bg: "#0a0907",
  rail: "#15120e", // the dark bed under every link
  line: "#3d3427", // a link nobody took
  removed: "#c2b9a8", // a dashed grey ring: red, green and blue belong to the attributes
  other: "#f2a83b", // only in the other tree: amber
  search: "#ffffff",
  hover: "#fff0c4",
  path: "rgba(246, 231, 193, 0.75)", // on the way to the passive the pointer is on
  pathFill: "#2a2215",
  pathFrame: "#f6e7c1",
  nodeFill: "#14110d",
  nodeEdge: "#4a3e2b",
  notableEdge: "#7d6740",
  notableRing: "#3d3427",
  jewelEdge: "#8c8578",
  jewelInner: "#5a554b",
  startRing: "#3a3023",
  startLit: "#e7c97f",
  startDark: "#5a4a30",
  plateIn: "rgba(40, 33, 24, 0.55)",
  plateOut: "rgba(24, 20, 15, 0.25)",
  plateEdge: "rgba(168, 141, 74, 0.16)",
  emblem: "rgba(201, 171, 108, 0.06)",
  emblemLit: "rgba(231, 201, 127, 0.12)",
  labelLit: "#f6e7c1",
  label: "#b3a68d",
  step: "#ffe9a8", // the leveling path's current step: ring
  // The leveling path's numbers: small cut-corner plates, like the app's buttons.
  tagFill: "rgba(14, 11, 8, 0.9)", // earlier steps
  tagEdge: "rgba(168, 141, 74, 0.7)",
  tagText: "#e2cf9f",
  tagOnTop: "#f6e3ae", // the step the slider is on: a gold plate
  tagOnBottom: "#c9a55e",
  tagOnEdge: "#fff4d6",
  tagOnText: "#1a1209",
};
/**
 * Allocated passives glow gold; ones you added, bright white. Small attribute passives take Path of
 * Building's (and the game's) attribute colours: Strength red, Dexterity green, Intelligence blue
 * (PoB's colorCodes MARAUDER / RANGER / WITCH). PoE2's weapon set passives take crimson (I), sky blue
 * (II) and violet (III): never gold, which is a normal allocated passive. Set I is a pinker red than
 * Strength and set II a lighter blue than Intelligence, and an attribute passive in a set has a dark
 * gap inside its ring, so a red ring still shows on a red face.
 */
const LIT = {
  alloc: { core: "#e7c97f", rim: "#fff0c4", deep: "#8a6a2e", glow: "rgba(242, 211, 140, 0.16)", halo: "rgba(242, 211, 140, 0.35)" },
  added: { core: "#fbf7ee", rim: "#ffffff", deep: "#8f8778", glow: "rgba(255, 250, 235, 0.18)", halo: "rgba(255, 250, 235, 0.38)" },
  set1: { core: "#ff4060", rim: "#ffd0d7", deep: "#8a1530", glow: "rgba(255, 64, 96, 0.22)", halo: "rgba(255, 64, 96, 0.42)" },
  set2: { core: "#38a8ff", rim: "#cfe9ff", deep: "#0f4a80", glow: "rgba(56, 168, 255, 0.22)", halo: "rgba(56, 168, 255, 0.42)" },
  set3: { core: "#c084fc", rim: "#ecdcff", deep: "#5b2a8f", glow: "rgba(192, 132, 252, 0.2)", halo: "rgba(192, 132, 252, 0.4)" },
  str: { core: "#e05030", rim: "#ffc4b4", deep: "#7a2210", halo: "rgba(224, 80, 48, 0.42)" },
  dex: { core: "#70ff70", rim: "#d4ffd4", deep: "#1f7a1f", halo: "rgba(112, 255, 112, 0.34)" },
  int: { core: "#7070ff", rim: "#d6d6ff", deep: "#24247a", halo: "rgba(112, 112, 255, 0.42)" },
};
const ATTR_NAME = { str: "Strength", dex: "Dexterity", int: "Intelligence" };
const ATTR_KEY = { Strength: "str", Dexterity: "dex", Intelligence: "int" };
/** A small passive whose only stat is "+10 to Strength" (PoE1) or "+8 to Dexterity" (PoE2): always that attribute. */
const FIXED_ATTR = /^\+\d+ to (Strength|Dexterity|Intelligence)$/;
/** Weapon sets as the game names them. */
const SET_NAME = ["Main tree", "I", "II", "III"];
/** Clusters up to this orbit radius sit on a plate (the big orbits are the tree's roads, not clusters). */
const PLATE_MAX_R = 340;
const TAU = Math.PI * 2;
/** Icons and emblems: the app downloads and caches them (poess-art://passive/…, see itemArt.ts). */
const artUrl = (path) => `poess-art://passive/${path.split("/").map(encodeURIComponent).join("/")}`;
/** Size of the cached grey copies of an icon. */
const ICON_PX = 96;

const wrapAngle = (d) => {
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
};

/**
 * The empty middle the class starts sit around (Path of Exile 2), where the app's logo goes:
 * its centre and how far the nearest start is. None when a passive is there (Path of Exile 1's
 * Scion starts in the middle).
 */
function hubOf(nodes) {
  const starts = nodes.filter((n) => n.t === "C");
  if (starts.length < 3) return undefined;
  const x = starts.reduce((a, n) => a + n.x, 0) / starts.length;
  const y = starts.reduce((a, n) => a + n.y, 0) / starts.length;
  const dist = starts.map((n) => Math.hypot(n.x - x, n.y - y));
  const near = Math.min(...dist);
  // The starts must ring the middle (in PoE1 one of them, the Scion's, is in it), with nothing else there.
  if (!(near > Math.max(...dist) * 0.5) || nodes.some((n) => n.t !== "I" && Math.hypot(n.x - x, n.y - y) < near * 0.6)) return undefined;
  return { x, y, near };
}

/** Links and groups of a tree, worked out once per node list (both panes of a comparison can share it). */
const graphs = new WeakMap();
function graphOf(nodes) {
  let g = graphs.get(nodes);
  if (g) return g;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map(nodes.map((n) => [n.id, []]));
  const groups = new Map();
  /** Passives that always give one attribute (their colour once allocated). */
  const fixedAttr = new Map();
  for (const n of nodes) {
    for (const id of n.l) {
      const o = byId.get(id);
      if (!o || n.t === "I" || o.t === "I") continue;
      adj.get(n.id).push(id);
      adj.get(id).push(n.id);
    }
    const m = n.t === "n" && !n.attr && n.s?.length === 1 ? FIXED_ATTR.exec(n.s[0]) : null;
    if (m) fixedAttr.set(n.id, ATTR_KEY[m[1]]);
    if (n.g === undefined || n.gx === undefined || n.t === "C" || n.a) continue;
    const gr = groups.get(n.g) ?? { x: n.gx, y: n.gy, maxR: 0, size: 0 };
    if (n.t !== "I") {
      gr.maxR = Math.max(gr.maxR, n.r ?? 0);
      gr.size++;
    }
    groups.set(n.g, gr);
  }
  const plates = [...groups.values()].filter((gr) => gr.size > 1 && gr.maxR > 0 && gr.maxR <= PLATE_MAX_R);
  g = { byId, adj, groups, plates, fixedAttr, hub: hubOf(nodes) };
  graphs.set(nodes, g);
  return g;
}

/**
 * The passives that would be added to reach `id` (shortest way from the allocated ones, `id` included), or undefined if it can't be reached.
 * PoE2 weapon sets (PoB's rules): pass `sets` (id -> set of allocated weapon set passives) and the set being allocated into;
 * the way then starts from normal passives and that set's own, never the other set's, and (for a weapon set) can't cross an
 * unallocated keystone or jewel socket.
 */
export function pathTo(graph, alloc, id, sets, set = 0) {
  if (alloc.has(id)) return [];
  const prev = new Map();
  const q = [];
  for (const a of alloc) {
    const m = sets?.get(a) ?? 0;
    if (m && m !== set) continue;
    prev.set(a, null);
    q.push(a);
  }
  for (let i = 0; i < q.length && !prev.has(id); i++) {
    for (const d of graph.adj.get(q[i]) ?? []) {
      if (prev.has(d)) continue;
      const t = graph.byId.get(d)?.t;
      if (t === "C" || t === "A" || t === "M") continue; // not through another class's start or a mastery
      if (alloc.has(d)) continue; // an allocated passive the start list left out: the other weapon set's
      if (set > 0 && (t === "K" || t === "J") && d !== id) continue; // keystones and jewel sockets always take normal points
      prev.set(d, q[i]);
      q.push(d);
    }
  }
  if (!prev.has(id)) return undefined;
  const out = [];
  for (let c = id; c !== null && !alloc.has(c); c = prev.get(c)) out.push(c);
  return out;
}

/**
 * A guide's levelling order (Maxroll's Leveling Path) cut into steps, as Maxroll lists them: a step
 * ends at each notable, keystone or jewel socket, and where the order moves between the main tree
 * and the ascendancy. Passives the tree doesn't have, class starts and masteries are left out.
 * Returns { ids, steps: [{ ids, end, total, asc }], stepOf: id -> step index, rank: id -> 1-based place }.
 */
export function pathSteps(order, byId) {
  const ids = [...new Set(order)].filter((id) => {
    const t = byId.get(id)?.t;
    return t && t !== "C" && t !== "I" && t !== "A" && t !== "M";
  });
  const steps = [];
  const stepOf = new Map();
  const rank = new Map();
  let run = [];
  const close = () => {
    if (!run.length) return;
    const end = run.at(-1);
    steps.push({ ids: run, end, total: rank.get(end), asc: !!byId.get(end).a });
    run = [];
  };
  ids.forEach((id, i) => {
    const n = byId.get(id);
    if (run.length && !!byId.get(run[0]).a !== !!n.a) close();
    run.push(id);
    rank.set(id, i + 1);
    stepOf.set(id, steps.length);
    if (n.t === "N" || n.t === "K" || n.t === "J") close();
  });
  close();
  return { ids, steps, stepOf, rank };
}

/** The allocated passives that come off with `id` (no longer joined to a start). Masteries are left to PoB's answer. */
export function dependentsOf(graph, alloc, id) {
  if (!alloc.has(id)) return [];
  const keep = new Set();
  const q = [];
  for (const a of alloc) {
    const t = graph.byId.get(a)?.t;
    if ((t === "C" || t === "A") && a !== id) (keep.add(a), q.push(a));
  }
  if (!q.length) return [];
  for (let i = 0; i < q.length; i++) for (const d of graph.adj.get(q[i]) ?? []) if (alloc.has(d) && d !== id && !keep.has(d)) (keep.add(d), q.push(d));
  return [...alloc].filter((x) => x !== id && !keep.has(x) && graph.byId.get(x)?.t !== "M");
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (cls, text) => {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
};
/** Small inline icons this page needs beyond icons.js (24 grid). */
const NS = "http://www.w3.org/2000/svg";
function glyph(paths, cls = "icon") {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    s.append(p);
  }
  return s;
}
const tri = (up) => glyph([up ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"], "icon tri");
const MOUSE = ["M12 3a6 6 0 0 1 6 6v6a6 6 0 0 1-12 0V9a6 6 0 0 1 6-6z", "M12 7v4"];

export function formatNum(v) {
  if (v === undefined || v === null || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(1)}k`;
  if (a >= 100 || Number.isInteger(v)) return String(Math.round(v));
  return v.toFixed(1);
}

/** The stat key a row uses for this build (DPS: whichever PoB fills). */
function rowKey(row, ...statsList) {
  for (const k of row.key) if (statsList.some((s) => s && Number(s[k]) > 0)) return k;
  for (const k of row.key) if (statsList.some((s) => s && s[k] !== undefined)) return k;
  return undefined;
}

/** "+2.1%" / "+24" / "−3%": what changed between two stat sets, row by row (only real changes). */
export function changes(base, next, { min = 0.05 } = {}) {
  const out = [];
  if (!base || !next) return out;
  for (const row of ROWS) {
    const k = rowKey(row, base, next);
    if (!k) continue;
    const a = Number(base[k] ?? 0);
    const b = Number(next[k] ?? 0);
    const d = b - a;
    if (Math.abs(d) < min || (row.pct && a > 0 && Math.abs(d / a) < 0.0005)) continue;
    const sign = d > 0 ? "+" : "−";
    const text = row.pct && a > 0 ? `${sign}${Math.abs((d / a) * 100).toFixed(1)}%` : `${sign}${formatNum(Math.abs(d))}${row.unit ?? ""}`;
    out.push({ label: row.label, text, good: d > 0, value: b, unit: row.unit ?? "" });
  }
  return out;
}

/** One change, never by colour alone: an arrow and the signed number. */
function delta(c, withLabel = true) {
  const s = el("span", `d ${c.good ? "up" : "down"}`);
  s.append(tri(c.good), el("span", "", withLabel ? `${c.label} ${c.text}` : c.text));
  return s;
}

/**
 * Mounts the tree view into `root`. Returns { activate }: the first activate() loads it (the
 * tab calls it when shown, so PoB only starts when the player opens the tree).
 */
export function mountTree(root, api, { standalone = false } = {}) {
  root.classList.add("tree-app");
  // ---- Layout: the stage fills the page; tools, numbers, change bar and key float over it.
  const stage = el("section", "tree-stage");
  stage.setAttribute("aria-label", "Passive tree");
  const panesBox = el("div", "tree-panes");
  const message = el("div", "tree-message");
  message.hidden = true;

  // Tools (top left): which tree, search, the other tree's passives, own window.
  const tools = el("div", "tree-tools");
  const viewSwitch = el("div", "seg tree-view-seg");
  viewSwitch.setAttribute("role", "radiogroup");
  viewSwitch.setAttribute("aria-label", "Which tree");
  const viewChar = button("seg-btn", "Your tree");
  const viewGuide = button("seg-btn", "Guide's tree");
  const viewCompare = button("seg-btn");
  viewCompare.append(svg("columns", "icon"), el("span", "lbl", "Side by side"));
  viewCompare.setAttribute("aria-label", "Side by side");
  for (const [b, v] of [[viewChar, "character"], [viewGuide, "guide"], [viewCompare, "compare"]]) {
    b.dataset.view = v;
    b.setAttribute("role", "radio");
    viewSwitch.append(b);
  }
  const searchWrap = el("label", "tree-search");
  searchWrap.append(svg("search", "icon"));
  const search = el("input");
  search.type = "search";
  search.placeholder = "Find passives, e.g. life";
  search.setAttribute("aria-label", "Find passives, e.g. life or Resolute Technique");
  const searchCount = el("span", "tree-search-count");
  searchCount.setAttribute("aria-live", "polite");
  searchWrap.append(search, searchCount);
  const otherWrap = el("label", "check tree-other");
  const otherBox = el("input");
  otherBox.type = "checkbox";
  const otherText = el("span", "", "Show the guide's passives");
  otherWrap.append(otherBox, otherText);
  // The guide's levelling order (Maxroll guides): shown only when the loaded guide has one.
  const pathWrap = el("label", "check tree-path-toggle");
  const pathBox = el("input");
  pathBox.type = "checkbox";
  pathWrap.append(pathBox, el("span", "", "Leveling path"));
  pathWrap.title = "The order the guide takes its passives in, step by step";
  pathWrap.hidden = true;
  const windowBtn = button("btn square tree-window");
  windowBtn.title = "Open the tree in its own window";
  windowBtn.setAttribute("aria-label", "Open the tree in its own window");
  windowBtn.append(svg("window", "icon"));
  windowBtn.hidden = standalone;
  tools.append(viewSwitch, searchWrap, otherWrap, pathWrap, windowBtn);

  // Leveling path card (left): a step slider and the steps, like the guide's own Leveling Path.
  const pathCard = el("aside", "tree-path");
  pathCard.setAttribute("aria-label", "Leveling path");
  const pathHead = el("div", "path-head");
  const pathTitle = el("h2", "", "Leveling path");
  const pathCount = el("span", "path-count");
  const pathClose = button("btn ghost path-close");
  pathClose.append(svg("cross", "icon sm"));
  pathClose.setAttribute("aria-label", "Hide the leveling path");
  pathClose.title = "Hide the leveling path";
  pathHead.append(pathTitle, pathCount, pathClose);
  const pathNav = el("div", "path-nav");
  const pathPrev = button("btn sm square path-prev");
  pathPrev.append(svg("chevron", "icon sm"));
  pathPrev.setAttribute("aria-label", "Previous step");
  pathPrev.title = "Previous step";
  const pathNow = el("output", "path-now");
  pathNow.setAttribute("aria-live", "polite");
  const pathNext = button("btn sm square path-next");
  pathNext.append(svg("chevron", "icon sm"));
  pathNext.setAttribute("aria-label", "Next step");
  pathNext.title = "Next step";
  pathNav.append(pathPrev, pathNow, pathNext);
  const pathRange = el("input", "path-range");
  pathRange.type = "range";
  pathRange.min = "0";
  pathRange.step = "1";
  pathRange.setAttribute("aria-label", "Leveling path: steps shown on the tree");
  const pathList = el("ol", "path-list");
  pathCard.append(pathHead, pathNav, pathRange, pathList);
  pathCard.hidden = true;

  // Numbers card (top right): points, PoB's numbers, weapon sets. Folds to its title on small windows.
  const hud = el("aside", "tree-hud");
  hud.setAttribute("aria-label", "Your numbers");
  const hudHead = el("div", "hud-head");
  const hudTitle = el("h2", "", "Your numbers");
  const hudInfo = el("span", "hud-info");
  const hudFold = button("btn ghost hud-fold");
  hudFold.append(svg("chevron", "icon sm"));
  hudHead.append(hudTitle, hudInfo, hudFold);
  const hudBody = el("div", "hud-body");
  hud.append(hudHead, hudBody);
  hud.hidden = true;

  // Bottom centre: a notice when PoB refused a click, and the change bar while there are test changes.
  const bottom = el("div", "tree-bottom");
  const noticeBox = el("p", "tree-notice");
  noticeBox.setAttribute("role", "alert");
  noticeBox.hidden = true;
  const changeBar = el("div", "tree-changes");
  changeBar.setAttribute("role", "status");
  changeBar.setAttribute("aria-label", "Your test changes");
  changeBar.hidden = true;
  bottom.append(noticeBox, changeBar);

  // Bottom left: the colour key (a popover) and one line of mouse help.
  const corner = el("div", "tree-corner");
  const keyWrap = el("span", "has-tip tree-key");
  const keyBtn = button("btn sm tree-key-btn");
  keyBtn.setAttribute("aria-label", "Key: what the colours on the tree mean");
  for (const c of ["str", "dex", "int", "alloc"]) keyBtn.append(el("span", `sw ${c}`));
  keyBtn.append(el("span", "", "Key"));
  const keyTip = el("span", "tip up tree-key-tip");
  keyTip.setAttribute("role", "tooltip");
  keyTip.id = `tree-key-${Math.random().toString(36).slice(2, 8)}`;
  keyBtn.setAttribute("aria-describedby", keyTip.id);
  keyWrap.append(keyBtn, keyTip);
  // While the key is open, the leveling path card stops above it (its list scrolls), so the two
  // never cover each other.
  const fitPathToKey = () => {
    // A short tree takes the two-column key.
    keyTip.classList.toggle("wide", stage.clientHeight > 0 && stage.clientHeight < 900);
    const open = keyTip.matches(":popover-open") && keyTip.getBoundingClientRect().height > 0;
    if (!open || pathCard.hidden) return void pathCard.style.removeProperty("max-height");
    const top = pathCard.getBoundingClientRect().top;
    const room = keyTip.getBoundingClientRect().top - 10 - top;
    pathCard.style.maxHeight = `${Math.max(150, Math.floor(room))}px`;
  };
  keyTip.addEventListener("toggle", () => requestAnimationFrame(fitPathToKey));
  new ResizeObserver(() => requestAnimationFrame(fitPathToKey)).observe(keyTip);
  window.addEventListener("resize", () => requestAnimationFrame(fitPathToKey));
  // Hover shows the key; a click keeps it open (like the numbers card) until it's clicked again.
  keyBtn.setAttribute("aria-expanded", "false");
  keyBtn.title = "Click to keep the key open";
  keyBtn.addEventListener("click", () => {
    const on = !keyWrap.classList.contains("pinned");
    pinTip(keyWrap, on);
    keyBtn.setAttribute("aria-expanded", String(on));
    keyBtn.classList.toggle("on", on);
    keyBtn.title = on ? "Click to close the key" : "Click to keep the key open";
  });
  const hint = el("p", "tree-hint");
  const hintMain = el("span", "");
  hintMain.append(el("strong", "", "Click a passive"), " to try it");
  const hintMore = el("span", "hint-more");
  for (const [i, t] of ["drag to move", "scroll to zoom"].entries()) hintMore.append(el("span", "sep", "·"), t, ...(i === 1 ? [el("span", "sep", "·"), el("span", "kbd", "0"), " shows the whole tree"] : []));
  hint.append(glyph(MOUSE, "icon sm"), hintMain, hintMore);
  corner.append(keyWrap, hint);

  stage.append(panesBox, message, tools, pathCard, hud, bottom, corner);
  root.append(stage);

  // ---- State
  let sources = {};
  /** "single" or "compare". */
  let mode = "single";
  /** Which tree shows: the guide's first (what you're building towards), yours when there's no guide. */
  let source = "guide";
  /** Loaded trees by source: { label, hash, nodes, base, current } (see passiveTree.ts). */
  const data = {};
  /** Which source PoB has loaded for editing. */
  let editing;
  let panes = [];
  const camera = { x: 0, y: 0, scale: 0.05, fitted: false };
  let loading = false;
  /** PoB has loaded a tree once (later loads say "Loading", not "Starting"). */
  let started = false;
  let searchHits = new Set();
  let busy = false;
  let notice = "";
  let whatIf;
  let activated = false;
  let showOther = false;
  /** PoE2: where clicks allocate (0 normal points, 1-3 weapon set I-III); the numbers are for that weapon set too. */
  let allocSet = 0;
  /** The numbers card: folded by the player (true / false), or undefined to fold on small windows only. */
  let hudFolded;
  /** The numbers card shows every number even where it's compact. */
  let hudAll = false;
  /** The guide's leveling path is shown (when it has one). */
  let pathOn = false;
  /** How many of its steps the tree shows (0: none yet); undefined: all of them. */
  let pathShown;

  // ---- Panes (one canvas each; they share the camera so they pan and zoom together)
  function makePane(src, editable) {
    const d = data[src];
    const wrap = el("div", "tree-pane");
    const canvas = el("canvas", "tree-canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `${src === "guide" ? "The guide's" : "Your character's"} passive tree. Drag to move, scroll to zoom, press 0 to see the whole tree${editable ? ", click a passive to allocate or remove it" : ""}.`);
    const tip = el("div", "tree-tip");
    tip.hidden = true;
    wrap.append(canvas, tip);
    // Side by side: which tree is which, and which one takes clicks.
    if (mode === "compare") {
      const tag = el("div", `tree-pane-tag${editable ? " on" : ""}`);
      tag.append(el("b", "", src === "guide" ? "Guide's tree" : "Your tree"));
      if (editable) tag.append(el("span", "", "Click to try changes"));
      else {
        const b = button("btn ghost tree-pane-edit", "Try changes here");
        b.addEventListener("click", () => {
          if (busy || loading) return;
          source = src;
          void show();
        });
        tag.append(el("span", "", "View only"), b);
      }
      wrap.append(tag);
    }
    const nodes = d?.nodes ?? [];
    const graph = graphOf(nodes);
    const pane = { src, editable, wrap, canvas, tip, ctx: canvas.getContext("2d"), nodes, byId: graph.byId, graph, w: 0, h: 0, hover: undefined, preview: undefined, dirty: true };
    attachInput(pane);
    return pane;
  }

  const allocOf = (src) => new Set(data[src]?.current?.allocated ?? data[src]?.base?.allocated ?? []);
  /** PoE2: the weapon set of each allocated weapon set passive (id -> 1-3). */
  const setsOf = (src) => {
    const m = new Map();
    for (const [k, ids] of Object.entries(data[src]?.current?.weaponSets ?? {})) for (const id of ids) m.set(id, Number(k));
    return m;
  };
  /** PoE2: the attribute picked for each allocated "+5 to any Attribute" passive (id -> str / dex / int). */
  const attrsOf = (src) => {
    const m = new Map();
    for (const [k, ids] of Object.entries(data[src]?.current?.attributes ?? {})) if (ATTR_NAME[k]) for (const id of ids) m.set(id, k);
    return m;
  };
  /** PoE2: the option picked on each allocated passive that offers several (id -> { e, n, s, ic }). */
  const picksOf = (src) => {
    const m = new Map();
    const picked = Object.entries(data[src]?.current?.options ?? {});
    if (!picked.length) return m;
    const { byId } = graphOf(data[src].nodes);
    for (const [k, e] of picked) {
      const option = byId.get(Number(k))?.opts?.find((o) => o.e === e);
      if (option) m.set(Number(k), option);
    }
    return m;
  };
  /** The build loaded for editing can put passives into weapon sets (PoE2's PoB). */
  const setsOn = () => !!data[editing]?.current?.weaponSetsOn;
  const baseOf = (src) => new Set(data[src]?.base?.allocated ?? []);
  const otherOf = (src) => (src === "guide" ? "character" : "guide");

  // ---- Leveling path: the guide's passives in the order it takes them (Maxroll guides)
  const paths = new WeakMap();
  /** The loaded guide's path, cut into steps (see pathSteps); undefined when it has none. */
  function pathOf() {
    const d = data.guide;
    if (!d?.order?.length || !d.nodes) return undefined;
    let p = paths.get(d);
    if (!p) {
      p = pathSteps(d.order, graphOf(d.nodes).byId);
      paths.set(d, p);
    }
    return p.steps.length ? p : undefined;
  }
  /** Steps the tree shows. */
  const stepsShown = (p) => Math.min(pathShown ?? p.steps.length, p.steps.length);
  /** The path is on and stops before its end: the guide's later passives are hidden. */
  const pathPartial = () => {
    const p = pathOn ? pathOf() : undefined;
    return !!p && stepsShown(p) < p.steps.length;
  };
  /** A source's passives as drawn: the guide's without those later on its path. */
  function shown(src, set) {
    if (src !== "guide" || !pathPartial()) return set;
    const p = pathOf();
    const k = stepsShown(p);
    return new Set([...set].filter((id) => !(p.stepOf.get(id) >= k)));
  }
  /** This pane carries the path's numbers: the guide's tree, or yours with the guide's passives over it (side by side, the guide's own pane has them). */
  const marksPath = (p) => p.src === "guide" || (mode !== "compare" && showOther && !!data.guide);
  /** Clicks change this pane's tree (not the guide's while its path stops part way). */
  const canEdit = (p) => p.editable && !(p.src === "guide" && pathPartial());

  function layoutPanes() {
    for (const p of panes) p.wrap.remove();
    panes = [];
    message.hidden = true;
    if (mode === "compare") {
      const left = data.guide ? makePane("guide", editing === "guide") : undefined;
      const right = data.character ? makePane("character", editing === "character") : undefined;
      panes = [left, right].filter(Boolean);
    } else if (data[source]) {
      panes = [makePane(source, editing === source)];
    }
    panesBox.classList.toggle("split", panes.length > 1);
    for (const p of panes) panesBox.append(p.wrap);
    resize();
    if (!camera.fitted) fit();
    redraw();
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    for (const p of panes) {
      const r = p.canvas.getBoundingClientRect();
      p.w = Math.max(1, r.width);
      p.h = Math.max(1, r.height);
      p.canvas.width = Math.round(p.w * dpr);
      p.canvas.height = Math.round(p.h * dpr);
      p.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      p.dirty = true;
    }
  }

  /** Fits the allocated passives (or the whole tree) into the view. */
  function fit() {
    const p = panes[0];
    if (!p || !p.nodes.length) return;
    const alloc = allocOf(p.src);
    let pts = p.nodes.filter((n) => alloc.has(n.id) && n.t !== "C");
    if (pts.length < 3) pts = p.nodes;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of pts) {
      minX = Math.min(minX, n.x);
      maxX = Math.max(maxX, n.x);
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y);
    }
    if (p.w < 20 || p.h < 20) return; // not laid out yet (fitted on the next resize)
    const pad = 600;
    // One tree: fit it into the room the numbers card (top right) and the tools (top, bottom) leave.
    const card = panes.length === 1 && !hud.hidden && !hud.classList.contains("folded") ? hud.offsetWidth + 24 : 0;
    // And the leveling path card on the left.
    const left = pathCard.hidden ? 0 : pathCard.offsetWidth + 24;
    const w = Math.max(200, p.w - card - left);
    const h = Math.max(200, p.h - 100);
    camera.scale = clampScale(Math.min(w / (maxX - minX + pad * 2), h / (maxY - minY + pad * 2)));
    camera.x = (minX + maxX) / 2 + (card - left) / 2 / camera.scale;
    camera.y = (minY + maxY) / 2;
    camera.fitted = true;
    redraw();
  }

  const clampScale = (s) => Math.min(0.9, Math.max(0.012, s));

  // ---- Drawing
  let frame = 0;
  function redraw() {
    for (const p of panes) p.dirty = true;
    if (!frame) frame = requestAnimationFrame(drawAll);
  }
  function drawAll() {
    frame = 0;
    for (const p of panes) if (p.dirty) draw(p);
  }

  // ---- Pictures: each icon loads once (the app downloads and caches it); until then the passive is drawn without.
  const art = new Map();
  function picture(path) {
    if (!path) return undefined;
    let a = art.get(path);
    if (!a) {
      a = { ok: false };
      art.set(path, a);
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        a.img = img;
        a.ok = true;
        redraw();
      };
      img.src = artUrl(path);
    }
    return a.ok ? a : undefined;
  }
  /** A grey copy of an icon, made once: "dim" for passives nobody took, "near" for ones on the hovered path. */
  function greyed(a, kind) {
    if (a[kind]) return a[kind];
    const c = document.createElement("canvas");
    c.width = c.height = ICON_PX;
    const x = c.getContext("2d");
    x.filter = kind === "near" ? "grayscale(0.4) brightness(0.85)" : "grayscale(0.9) brightness(0.5)";
    x.drawImage(a.img, 0, 0, ICON_PX, ICON_PX);
    return (a[kind] = c);
  }

  // ---- Drawing: plates and emblems, links, passives, names (like PoB: lit when allocated, grey otherwise)
  function draw(p) {
    p.dirty = false;
    const { ctx, w, h, graph } = p;
    const s = camera.scale;
    const ox = w / 2 - camera.x * s;
    const oy = h / 2 - camera.y * s;
    const sx = (x) => x * s + ox;
    const sy = (y) => y * s + oy;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);
    // The guide's leveling path stopped part way: its later passives are drawn as not taken yet.
    const alloc = shown(p.src, allocOf(p.src));
    const base = shown(p.src, baseOf(p.src));
    const sets = setsOf(p.src);
    const picked = attrsOf(p.src);
    const picks = picksOf(p.src);
    const attrOf = (id) => picked.get(id) ?? graph.fixedAttr.get(id);
    // Previews (the way to the hovered passive) take the colour of the set clicks allocate into.
    const pathColor = p.editable && allocSet ? LIT[`set${allocSet}`].core : COLORS.path;
    const pathFrame = p.editable && allocSet ? LIT[`set${allocSet}`].rim : COLORS.pathFrame;
    const other = (mode === "compare" || showOther) && data[otherOf(p.src)] ? shown(otherOf(p.src), allocOf(otherOf(p.src))) : undefined;
    const margin = 120 * s + 40;
    const onScreen = (x, y, m = margin) => x > -m && x < w + m && y > -m && y < h + m;
    const visible = (n) => onScreen(sx(n.x), sy(n.y));
    const state = (id) => (alloc.has(id) ? (base.has(id) ? "alloc" : "added") : base.has(id) ? "removed" : "none");
    // The hovered passive's path (or what comes off with it), the passive itself included.
    const pv = p.preview && p.hover?.id === p.preview.id ? p.preview : undefined;
    const pathSet = pv && !pv.remove ? new Set([...pv.ids, pv.id]) : new Set();
    const depSet = pv && pv.remove ? new Set([...pv.ids, pv.id]) : new Set();
    const showArt = s > 0.04;

    // Plates behind clusters, and the groups' emblems (PoE2 1.0), brighter once a notable of the group is taken.
    for (const gr of graph.plates) {
      const x = sx(gr.x), y = sy(gr.y), r = (gr.maxR + 70) * s;
      if (r < 6 || !onScreen(x, y, r)) continue;
      const fill = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
      fill.addColorStop(0, COLORS.plateIn);
      fill.addColorStop(1, COLORS.plateOut);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = Math.max(1, 3 * s);
      ctx.strokeStyle = COLORS.plateEdge;
      ctx.stroke();
    }
    // The logo in the empty middle, where the game shows the class.
    if (graph.hub) {
      const width = graph.hub.near * 1.15 * s;
      if (width > 12) drawBrandMark(ctx, sx(graph.hub.x), sy(graph.hub.y), width, 0.9);
    }
    const litGroups = new Set();
    for (const id of alloc) {
      const n = graph.byId.get(id);
      if (n && (n.t === "N" || n.t === "K") && n.g !== undefined) litGroups.add(n.g);
    }
    for (const n of p.nodes) {
      if (n.t !== "I") continue;
      const x = sx(n.x), y = sy(n.y);
      const size = ((graph.groups.get(n.g)?.maxR || 140) + 60) * 2 * s;
      if (!onScreen(x, y, size)) continue;
      const lit = litGroups.has(n.g);
      const a = showArt ? picture(n.ic) : undefined;
      if (a) {
        ctx.globalAlpha = lit ? 0.32 : 0.15;
        ctx.drawImage(a.img, x - size / 2, y - size / 2, size, size);
        ctx.globalAlpha = 1;
      } else {
        ctx.beginPath();
        ctx.arc(x, y, Math.max(2, RADIUS.I * s), 0, TAU);
        ctx.fillStyle = lit ? COLORS.emblemLit : COLORS.emblem;
        ctx.fill();
      }
    }

    // Links, sorted by what they are, then drawn in layers: a dark rail under all, gold (white if new) with a glow on top.
    const buckets = { none: [], removed: [], alloc: [], added: [], path: [], dep: [], set1: [], set2: [], set3: [] };
    for (const n of p.nodes) {
      if (isPicture(n) || n.t === "M") continue;
      for (const id of n.l) {
        const o = graph.byId.get(id);
        if (!o || isPicture(o) || o.t === "M") continue;
        if (!visible(n) && !visible(o)) continue;
        // PoB: a link is lit when both ends are, unless they're in different weapon sets; it takes the set's colour.
        const m1 = sets.get(n.id) ?? 0, m2 = sets.get(o.id) ?? 0;
        const on = alloc.has(n.id) && alloc.has(o.id) && (!m1 || !m2 || m1 === m2);
        const was = base.has(n.id) && base.has(o.id);
        let kind = on ? (was ? "alloc" : "added") : was ? "removed" : "none";
        const near = (x) => pathSet.has(x) || alloc.has(x);
        if (kind === "none" && (pathSet.has(n.id) || pathSet.has(o.id)) && near(n.id) && near(o.id)) kind = "path";
        else if (on && (depSet.has(n.id) || depSet.has(o.id))) kind = "dep";
        else if (on && (m1 || m2)) kind = `set${m1 || m2}`;
        buckets[kind].push(n, o);
      }
    }
    const link = (n, o) => {
      // PoE2's bent links: an arc of the given radius through both ends (as PoB builds them).
      const bend = n.c?.[o.id];
      if (bend) {
        const r = Math.abs(bend);
        const dx = o.x - n.x, dy = o.y - n.y, dist = Math.hypot(dx, dy);
        if (dist > 0 && dist < r * 2) {
          const perp = Math.sqrt(r * r - (dist * dist) / 4) * Math.sign(bend);
          const cx = n.x + dx / 2 + perp * (dy / dist), cy = n.y + dy / 2 - perp * (dx / dist);
          const a1 = Math.atan2(n.y - cy, n.x - cx);
          const d = wrapAngle(Math.atan2(o.y - cy, o.x - cx) - a1);
          ctx.moveTo(sx(n.x), sy(n.y));
          ctx.arc(sx(cx), sy(cy), r * s, a1, a1 + d, d < 0);
          return;
        }
      }
      // Along a group's orbit, as in game; straight otherwise.
      if (n.r && o.r && n.g === o.g && n.o === o.o) {
        const cx = sx(n.gx), cy = sy(n.gy), r = n.r * s;
        const a1 = Math.atan2(n.y - n.gy, n.x - n.gx);
        const d = wrapAngle(Math.atan2(o.y - o.gy, o.x - o.gx) - a1);
        ctx.moveTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
        ctx.arc(cx, cy, r, a1, a1 + d, d < 0);
        return;
      }
      ctx.moveTo(sx(n.x), sy(n.y));
      ctx.lineTo(sx(o.x), sy(o.y));
    };
    const stroke = (lists, width, color, dash) => {
      let any = false;
      ctx.beginPath();
      for (const list of lists) for (let i = 0; i < list.length; i += 2) (link(list[i], list[i + 1]), (any = true));
      if (!any) return;
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.setLineDash(dash ?? []);
      ctx.stroke();
    };
    const lw = Math.max(1, Math.min(7, 10 * s));
    stroke(Object.values(buckets), lw * 1.25, COLORS.rail);
    stroke([buckets.none], lw * 0.5, COLORS.line);
    stroke([buckets.removed], lw * 0.6, COLORS.removed, [lw * 1.6, lw * 1.2]);
    stroke([buckets.alloc, buckets.dep], lw * 2.6, LIT.alloc.glow);
    stroke([buckets.added], lw * 2.6, LIT.added.glow);
    for (const k of ["set1", "set2", "set3"]) stroke([buckets[k]], lw * 2.6, LIT[k].glow);
    stroke([buckets.alloc], lw * 0.75, LIT.alloc.core);
    stroke([buckets.added], lw * 0.75, LIT.added.core);
    for (const k of ["set1", "set2", "set3"]) stroke([buckets[k]], lw * 0.75, LIT[k].core);
    stroke([buckets.path], lw * 0.6, pathColor);
    stroke([buckets.dep], lw * 0.75, COLORS.removed, [lw * 1.6, lw * 1.2]);
    ctx.setLineDash([]);

    // Passives.
    const labels = [];
    for (const n of p.nodes) {
      if (n.t === "I" || !visible(n)) continue;
      const t = n.t;
      const x = sx(n.x), y = sy(n.y);
      const r = Math.max(t === "n" ? 1.4 : 2.2, (RADIUS[t] ?? 26) * (n.attr ? 0.85 : 1) * s);
      const st = state(n.id);
      const lit = st === "alloc" || st === "added";
      const set = lit ? (sets.get(n.id) ?? 0) : 0;
      // A small attribute passive shows its attribute's colour once allocated; its ring keeps the
      // weapon set's colour, or white when you added it.
      const attr = lit && t === "n" ? attrOf(n.id) : undefined;
      const status = set ? LIT[`set${set}`] : st === "added" ? LIT.added : LIT.alloc;
      const pal = attr ? LIT[attr] : status;
      const preview = pathSet.has(n.id) ? "path" : depSet.has(n.id) ? "dep" : undefined;
      const big = t === "N" || t === "K";
      if (t === "C") {
        // Class start: a heavy ring, its inner ring lit when it's the build's.
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = COLORS.bg;
        ctx.fill();
        ctx.lineWidth = Math.max(2, 14 * s);
        ctx.strokeStyle = COLORS.startRing;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, r * 0.78, 0, TAU);
        ctx.lineWidth = Math.max(1.5, 6 * s);
        ctx.strokeStyle = n.start ? COLORS.startLit : COLORS.startDark;
        ctx.stroke();
        continue;
      }
      const pick = n.opts && picks.get(n.id);
      const a = showArt && r > 4 ? picture(pick?.ic ?? n.ic) : undefined;
      if (t === "M") {
        // PoE1 masteries: the icon alone, faint until taken.
        ctx.globalAlpha = lit ? 1 : 0.45;
        if (a) ctx.drawImage(lit ? a.img : greyed(a, "dim"), x - r, y - r, r * 2, r * 2);
        else {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.lineWidth = Math.max(1, 5 * s);
          ctx.strokeStyle = lit ? pal.rim : COLORS.nodeEdge;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else {
        if (lit && r > 3) {
          const glow = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 1.9);
          glow.addColorStop(0, pal.halo);
          glow.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.beginPath();
          ctx.arc(x, y, r * 1.9, 0, TAU);
          ctx.fillStyle = glow;
          ctx.fill();
        }
        const shape = () => {
          ctx.beginPath();
          if (t === "J") {
            const d = r * 1.1;
            ctx.moveTo(x, y - d);
            ctx.lineTo(x + d, y);
            ctx.lineTo(x, y + d);
            ctx.lineTo(x - d, y);
            ctx.closePath();
          } else ctx.arc(x, y, r, 0, TAU);
        };
        // Face: the icon, or a lit / dark disc while it loads (or with pictures off).
        shape();
        if (lit) {
          const face = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
          face.addColorStop(0, pal.rim);
          face.addColorStop(0.45, pal.core);
          face.addColorStop(1, pal.deep);
          ctx.fillStyle = face;
        } else ctx.fillStyle = preview === "path" ? COLORS.pathFill : COLORS.nodeFill;
        ctx.fill();
        if (a) {
          ctx.save();
          shape();
          ctx.clip();
          const ir = r * (t === "n" ? 1.15 : 1);
          // Attribute passives keep their colour readable: the icon only shades the coloured face.
          if (attr) ctx.globalAlpha = 0.3;
          ctx.drawImage(lit ? a.img : greyed(a, preview === "path" ? "near" : "dim"), x - ir, y - ir, ir * 2, ir * 2);
          ctx.restore();
        }
        if (attr && set && r > 3) {
          ctx.beginPath();
          ctx.arc(x, y, r - Math.max(1, 5 * s), 0, TAU);
          ctx.lineWidth = Math.max(1, 5 * s);
          ctx.strokeStyle = COLORS.bg;
          ctx.stroke();
        }
        // Frame: one ring; notables two, keystones a heavier pair; jewel sockets a cut diamond.
        shape();
        ctx.lineWidth = Math.max(1, (t === "K" ? 8 : t === "N" ? 6 : attr && status !== LIT.alloc ? 6 : 4) * s);
        ctx.strokeStyle = preview === "dep" || st === "removed" ? COLORS.removed : preview === "path" ? pathFrame : lit ? (attr && status !== LIT.alloc ? status.core : pal.rim) : t === "J" ? COLORS.jewelEdge : big ? COLORS.notableEdge : COLORS.nodeEdge;
        ctx.setLineDash(st === "removed" || preview === "dep" ? [Math.max(2, 6 * s), Math.max(2, 4 * s)] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        if (big && r > 5) {
          ctx.beginPath();
          ctx.arc(x, y, r + Math.max(2, (t === "K" ? 12 : 9) * s), 0, TAU);
          ctx.lineWidth = Math.max(1, (t === "K" ? 6 : 3.5) * s);
          ctx.strokeStyle = lit ? pal.core : preview === "path" ? pathColor : COLORS.notableRing;
          ctx.stroke();
        }
        if (t === "J" && r > 5 && !a) {
          ctx.beginPath();
          ctx.moveTo(x, y - r * 0.5);
          ctx.lineTo(x + r * 0.5, y);
          ctx.lineTo(x, y + r * 0.5);
          ctx.lineTo(x - r * 0.5, y);
          ctx.closePath();
          ctx.lineWidth = Math.max(1, 3 * s);
          ctx.strokeStyle = lit ? pal.deep : COLORS.jewelInner;
          ctx.stroke();
        }
      }
      // The other tree's passives (side by side, or "show the guide's passives"): an amber ring when only it has them.
      if (other && other.has(n.id) && !alloc.has(n.id)) {
        ctx.beginPath();
        ctx.arc(x, y, r + Math.max(2.5, (big ? 18 : 9) * s), 0, TAU);
        ctx.lineWidth = Math.max(1.5, 6 * s);
        ctx.strokeStyle = COLORS.other;
        ctx.stroke();
      }
      if (searchHits.has(n.id)) {
        ctx.beginPath();
        ctx.arc(x, y, r + Math.max(4, (big ? 26 : 16) * s), 0, TAU);
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS.search;
        ctx.stroke();
      }
      if (n === p.hover) {
        ctx.beginPath();
        ctx.arc(x, y, r + Math.max(3, (big ? 18 : 8) * s), 0, TAU);
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS.hover;
        ctx.stroke();
      }
      if (n.n && ((t === "K" && s > 0.06) || (t === "N" && s > 0.15) || (t === "J" && s > 0.3) || (n === p.hover && t !== "n"))) labels.push({ x, y: y + r + Math.max(5, (big ? 14 : 6) * s), text: pick?.n ?? n.n, lit, key: t === "K" });
    }
    drawPathMarks(p, { sx, sy, visible, alloc, other });
    // Names of keystones and notables once zoomed in far enough to read them.
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    for (const l of labels) {
      ctx.font = `700 ${Math.round(Math.min(l.key ? 17 : 15, Math.max(12, 34 * s)))}px "Alegreya Sans SC", "Alegreya Sans", Georgia, serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(6, 5, 4, 0.9)";
      ctx.strokeText(l.text, l.x, l.y);
      ctx.fillStyle = l.lit ? COLORS.labelLit : COLORS.label;
      ctx.fillText(l.text, l.x, l.y);
    }
  }

  /**
   * The leveling path on a tree that shows the guide's passives (its own, or as the other tree's):
   * each passive's place in the order, and a ring round the step the slider is on. Zoomed out, only
   * the ends of steps carry their number, so the numbers stay readable.
   */
  function drawPathMarks(p, { sx, sy, visible }) {
    const path = pathOn ? pathOf() : undefined;
    if (!path || !marksPath(p)) return;
    const { ctx } = p;
    const s = camera.scale;
    const k = stepsShown(path);
    const current = new Set(path.steps[k - 1]?.ids ?? []);
    const ends = new Set(path.steps.map((st) => st.end));
    // Zoomed out, only the ends of steps (notables, keystones) and the current step are numbered.
    const every = s >= 0.16;
    const some = s >= 0.035;
    const rad = (n) => Math.max(n.t === "n" ? 1.4 : 2.2, (RADIUS[n.t] ?? 26) * (n.attr ? 0.85 : 1) * s);
    // The step the slider is on: a bright ring round each of its passives.
    for (const id of current) {
      const n = p.byId.get(id);
      if (!n || !visible(n)) continue;
      const x = sx(n.x), y = sy(n.y), big = n.t === "N" || n.t === "K";
      ctx.beginPath();
      ctx.arc(x, y, rad(n) + Math.max(3.5, (big ? 22 : 12) * s), 0, TAU);
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = "rgba(6, 5, 4, 0.85)";
      ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = COLORS.step;
      ctx.stroke();
    }
    if (!some) return;
    const big = s >= 0.3;
    ctx.font = `700 ${big ? 12.5 : 11}px "Alegreya Sans", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const id of path.ids) {
      const step = path.stepOf.get(id);
      if (step >= k) break;
      const on = current.has(id);
      if (!every && !on && !ends.has(id)) continue;
      const n = p.byId.get(id);
      if (!n || !visible(n)) continue;
      const r = rad(n);
      const text = String(path.rank.get(id));
      const h = big ? 16 : 14;
      const w = Math.max(h + 2, ctx.measureText(text).width + 10);
      // Tucked against the passive's upper right, clear of its icon.
      const x = sx(n.x) + r * 0.7 + w / 2 - 1;
      const y = sy(n.y) - r * 0.7 - h / 2 + 2;
      tag(ctx, x, y, w, h, on);
      ctx.fillStyle = on ? COLORS.tagOnText : COLORS.tagText;
      ctx.fillText(text, x, y + 0.5);
    }
  }

  /** A number plate with cut corners (the shape of the app's buttons); gold for the current step. */
  function tag(ctx, x, y, w, h, on) {
    const c = 3.5;
    const l = x - w / 2, t = y - h / 2, r = x + w / 2, b = y + h / 2;
    ctx.beginPath();
    ctx.moveTo(l + c, t);
    ctx.lineTo(r - c, t);
    ctx.lineTo(r, t + c);
    ctx.lineTo(r, b - c);
    ctx.lineTo(r - c, b);
    ctx.lineTo(l + c, b);
    ctx.lineTo(l, b - c);
    ctx.lineTo(l, t + c);
    ctx.closePath();
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
    if (on) {
      const g = ctx.createLinearGradient(0, t, 0, b);
      g.addColorStop(0, COLORS.tagOnTop);
      g.addColorStop(1, COLORS.tagOnBottom);
      ctx.fillStyle = g;
    } else ctx.fillStyle = COLORS.tagFill;
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1;
    ctx.strokeStyle = on ? COLORS.tagOnEdge : COLORS.tagEdge;
    ctx.stroke();
  }

  // ---- Input: drag to move, wheel to zoom, click to allocate, hover for details
  function nodeAt(p, mx, my) {
    const s = camera.scale;
    const ox = p.w / 2 - camera.x * s;
    const oy = p.h / 2 - camera.y * s;
    let best, bestD = Infinity;
    for (const n of p.nodes) {
      if (isPicture(n)) continue;
      const dx = n.x * s + ox - mx;
      const dy = n.y * s + oy - my;
      const d = dx * dx + dy * dy;
      const r = Math.max(7, (RADIUS[n.t] ?? 26) * s + 3);
      if (d < r * r && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  function attachInput(p) {
    let down;
    p.canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      try {
        p.canvas.setPointerCapture(e.pointerId);
      } catch {
        /* not a real pointer (tests): dragging still works while over the canvas */
      }
      down = { x: e.clientX, y: e.clientY, cx: camera.x, cy: camera.y, moved: false };
    });
    p.canvas.addEventListener("pointermove", (e) => {
      const r = p.canvas.getBoundingClientRect();
      if (down) {
        const dx = e.clientX - down.x;
        const dy = e.clientY - down.y;
        if (!down.moved && dx * dx + dy * dy > 16) {
          down.moved = true;
          setHover(p, undefined);
          p.canvas.classList.add("dragging");
        }
        if (down.moved) {
          camera.x = down.cx - dx / camera.scale;
          camera.y = down.cy - dy / camera.scale;
          redraw();
        }
        return;
      }
      setHover(p, nodeAt(p, e.clientX - r.left, e.clientY - r.top), e.clientX - r.left, e.clientY - r.top);
    });
    p.canvas.addEventListener("pointerup", (e) => {
      const was = down;
      down = undefined;
      p.canvas.classList.remove("dragging");
      if (!was || was.moved) return;
      const r = p.canvas.getBoundingClientRect();
      const n = nodeAt(p, e.clientX - r.left, e.clientY - r.top);
      if (n) void toggle(p, n);
    });
    p.canvas.addEventListener("pointerleave", () => {
      if (!down) setHover(p, undefined);
    });
    p.canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const r = p.canvas.getBoundingClientRect();
        const mx = e.clientX - r.left - p.w / 2;
        const my = e.clientY - r.top - p.h / 2;
        const before = { x: camera.x + mx / camera.scale, y: camera.y + my / camera.scale };
        camera.scale = clampScale(camera.scale * Math.pow(1.0015, -e.deltaY));
        camera.x = before.x - mx / camera.scale;
        camera.y = before.y - my / camera.scale;
        redraw();
      },
      { passive: false },
    );
    p.canvas.addEventListener("keydown", (e) => {
      const step = 80 / camera.scale;
      if (e.key === "+" || e.key === "=") camera.scale = clampScale(camera.scale * 1.25);
      else if (e.key === "-") camera.scale = clampScale(camera.scale / 1.25);
      else if (e.key === "0") return fit();
      else if (e.key === "ArrowLeft") camera.x -= step;
      else if (e.key === "ArrowRight") camera.x += step;
      else if (e.key === "ArrowUp") camera.y -= step;
      else if (e.key === "ArrowDown") camera.y += step;
      else return;
      e.preventDefault();
      redraw();
    });
  }

  // ---- Tooltip: the passive's text, then what PoB says (de)allocating it does
  let hoverTimer;
  let hoverSeq = 0;
  function setHover(p, n, mx, my) {
    if (p.hover === n) {
      if (n) placeTip(p, mx, my);
      return;
    }
    p.hover = n;
    p.canvas.style.cursor = n && canEdit(p) && n.t !== "C" ? "pointer" : "";
    // Path preview, at once from the links: what allocating it would add, or what would come off with it.
    // PoB's own answer replaces it when the hover numbers come back.
    p.preview = undefined;
    if (n && canEdit(p) && !isPicture(n) && n.t !== "A") {
      const al = allocOf(p.src);
      const ids = al.has(n.id) ? dependentsOf(p.graph, al, n.id) : pathTo(p.graph, al, n.id, setsOf(p.src), allocSet);
      if (ids) p.preview = { id: n.id, ids: new Set(ids), remove: al.has(n.id) };
    }
    redraw();
    clearTimeout(hoverTimer);
    if (!n) {
      p.tip.hidden = true;
      return;
    }
    const alloc = allocOf(p.src).has(n.id);
    const inSet = alloc ? (setsOf(p.src).get(n.id) ?? 0) : 0;
    // PoE2's attribute passives: the attribute picked for it, once allocated.
    const picked = n.attr && alloc ? attrsOf(p.src).get(n.id) : undefined;
    const option = n.opts && alloc ? picksOf(p.src).get(n.id) : undefined;
    p.tip.replaceChildren();
    const head = el("div", "tree-tip-head");
    const typeText = `${TYPE_NAME[n.t] ?? "Passive"}${alloc ? (inSet ? ` · weapon set ${SET_NAME[inSet]}` : " · allocated") : ""}`;
    head.append(el("span", "tree-tip-name", n.attr ? (picked ? ATTR_NAME[picked] : "Attribute") : option?.n || n.n || TYPE_NAME[n.t]), el("span", `tree-tip-type${inSet ? ` set${inSet}` : ""}`, typeText));
    p.tip.append(head);
    const lines = el("ul", "tree-tip-stats");
    for (let line of n.opts ? [] : (n.s ?? [])) {
      // The tree data may carry the attribute picked when the build was loaded: show the current choice.
      if (n.attr) line = line.replace(/to (any Attribute|Strength|Dexterity|Intelligence)$/, `to ${picked ? ATTR_NAME[picked] : "any Attribute"}`);
      lines.append(el("li", "", line));
    }
    if (lines.childElementCount) p.tip.append(lines);
    if (n.opts) p.tip.append(...optionList(n, alloc, option));
    // Its place on the guide's leveling path.
    const path = pathOn && marksPath(p) ? pathOf() : undefined;
    if (path?.rank.has(n.id)) {
      const st = path.stepOf.get(n.id);
      const later = st >= stepsShown(path);
      p.tip.append(el("p", "tree-tip-path", `Leveling path: point ${path.rank.get(n.id)}, step ${st + 1}${later ? " (later)" : ""}`));
    }
    const other = mode === "compare" || showOther ? data[otherOf(p.src)] : undefined;
    if (other && allocOf(otherOf(p.src)).has(n.id) !== alloc) p.tip.append(el("p", "tree-tip-other", allocOf(otherOf(p.src)).has(n.id) ? `${otherOf(p.src) === "guide" ? "The guide" : "Your character"} has this passive.` : `${otherOf(p.src) === "guide" ? "The guide" : "Your character"} doesn't have this passive.`));
    // Both have it: which option the other one picked, when it's another.
    else if (other && option) {
      const theirs = picksOf(otherOf(p.src)).get(n.id);
      if (theirs && theirs.e !== option.e) p.tip.append(el("p", "tree-tip-other", `${otherOf(p.src) === "guide" ? "The guide" : "Your character"} has ${theirs.n} here.`));
    }
    const impact = el("div", "tree-tip-impact");
    if (p.editable && !canEdit(p) && n.t !== "C" && n.t !== "A") impact.append(el("p", "tree-tip-note", "Move the leveling path to its last step to try changes."));
    else if (canEdit(p) && n.t !== "C" && n.t !== "A") {
      impact.append(el("p", "tree-tip-note", "Calculating…"));
      const seq = ++hoverSeq;
      hoverTimer = setTimeout(async () => {
        let r;
        try {
          r = await api.hover(n.id, allocSet);
        } catch {
          r = undefined;
        }
        if (seq !== hoverSeq || p.hover !== n) return;
        if (r?.ok && Array.isArray(r.pathIds)) {
          p.preview = r.reachable ? { id: n.id, ids: new Set(r.pathIds.map(Number)), remove: !!r.alloc } : undefined;
          redraw();
        }
        renderImpact(impact, r, n);
        placeTip(p);
      }, 140);
    }
    p.tip.append(impact);
    p.tip.hidden = false;
    placeTip(p, mx, my);
  }

  /** A passive that offers several options, as in game: all of them, the picked one marked. */
  function optionList(n, alloc, picked) {
    const list = el("ol", "tree-tip-options");
    for (const o of n.opts) {
      const on = o === picked || o.e === picked?.e;
      const li = el("li", on ? "on" : picked ? "off" : "");
      const head = el("p", "tree-tip-option", o.n);
      if (on) head.append(el("span", "tree-tip-picked", "Picked"));
      li.append(head, ...o.s.map((line) => el("p", "", line)));
      list.append(li);
    }
    if (picked) return [list];
    return [el("p", "tree-tip-pick", alloc ? "This build doesn't say which option is picked." : "Gives one of these:"), list];
  }

  function renderImpact(box, r, n) {
    box.replaceChildren();
    if (!r?.ok) return;
    if (r.blocked) {
      box.append(el("p", "tree-tip-note", r.blocked));
      return;
    }
    if (!r.reachable) {
      box.append(el("p", "tree-tip-note", n.t === "M" ? "Mastery effects are picked in Path of Building." : "Can't be reached from your tree yet."));
      return;
    }
    const block = (title, stats) => {
      const ch = changes(r.base, stats);
      const wrap = el("div", "tree-tip-block");
      wrap.append(el("p", "tree-tip-when", title));
      if (!ch.length) wrap.append(el("p", "tree-tip-note", "No change to the numbers shown here."));
      else {
        const list = el("p", "deltas");
        for (const c of ch.slice(0, 8)) list.append(delta(c));
        wrap.append(list);
      }
      box.append(wrap);
    };
    // A click picks the option the build had, or the first one.
    const option = n.opts?.find((o) => o.e === r.option);
    if (r.node) block(r.alloc ? "Removing it" : option ? `Allocating it with ${option.n}` : "Allocating it", r.node);
    if (r.path && r.pathLength > 1) block(r.alloc ? `With the ${r.pathLength - 1} that depend on it` : `With the ${r.pathLength - 1} passives on the way`, r.path);
    if (n.t !== "M") box.append(el("p", "tree-tip-hint", r.alloc ? "Click to remove" : allocSet ? `Click to allocate to weapon set ${SET_NAME[allocSet]}` : "Click to allocate"));
  }

  let lastTipAt = { x: 0, y: 0 };
  function placeTip(p, mx, my) {
    if (mx !== undefined) lastTipAt = { x: mx, y: my };
    const tw = p.tip.offsetWidth;
    const th = p.tip.offsetHeight;
    let x = lastTipAt.x + 18;
    let y = lastTipAt.y + 18;
    if (y + th > p.h - 8) y = Math.max(8, p.h - th - 8);
    // Opens leftwards at the pane's edge, and before it would run under the numbers card.
    let right = p.w - 8;
    if (!hud.hidden) {
      const hr = hud.getBoundingClientRect();
      const pr = p.wrap.getBoundingClientRect();
      const left = hr.left - pr.left;
      if (left > 0 && left < p.w && y < hr.bottom - pr.top && y + th > hr.top - pr.top) right = Math.min(right, left - 8);
    }
    if (x + tw > right) x = lastTipAt.x - tw - 18;
    p.tip.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`;
  }

  // ---- Editing (only the build PoB has loaded)
  async function toggle(p, n) {
    if (!canEdit(p) || busy || n.t === "C" || n.t === "A") return;
    busy = true;
    root.classList.add("busy");
    try {
      const r = await api.toggle(n.id, allocSet);
      if (!r?.ok) notice = r?.error ?? "Path of Building couldn't change that.";
      else {
        notice = "";
        applySpec(r);
      }
    } finally {
      busy = false;
      root.classList.remove("busy");
      renderInfo();
      if (p.hover === n) {
        p.hover = undefined;
        setHover(p, n);
      }
    }
  }

  function applySpec(spec) {
    const d = data[editing];
    if (!d || (spec.hash && spec.hash !== d.hash)) return;
    d.current = spec;
    redraw();
    if (mode === "compare") void runWhatIf();
  }

  api.onChanged?.((spec) => {
    if (!spec?.ok || !editing) return;
    applySpec(spec);
    renderInfo();
  });

  async function reset() {
    if (busy) return;
    busy = true;
    try {
      const r = await api.reset();
      if (r?.ok) applySpec(r);
      notice = "";
    } finally {
      busy = false;
      renderInfo();
    }
  }

  // ---- Numbers card, change bar and key
  function renderInfo() {
    renderHud();
    renderPath();
    renderChanges();
    renderKey();
  }

  /** A tree on screen shows the guide's passives: the guide's own, or as the other tree's. */
  const guideShown = () => !!data.guide && (mode === "compare" || source === "guide" || showOther);

  /** The leveling path card: its toggle in the tools, the step slider and the list of steps. */
  let pathRows;
  function renderPath() {
    const path = pathOf();
    // Offered whenever the guide has a leveling path: on your tree, turning it on brings the
    // guide's passives in too (it's drawn over them), no separate "Show the guide's passives" first.
    pathWrap.hidden = !(path || (sources.guide?.hasPath && !data.guide));
    pathBox.checked = pathOn && guideShown();
    const open = !!path && guideShown() && pathOn;
    pathCard.hidden = !open;
    pathCard.classList.toggle("below-tag", mode === "compare");
    fitPathToKey();
    if (!open) return;
    const total = path.steps.length;
    const k = stepsShown(path);
    const points = k ? path.steps[k - 1].total : 0;
    pathCount.textContent = `${path.ids.length} points`;
    pathRange.max = String(total);
    pathRange.value = String(k);
    pathRange.setAttribute("aria-valuetext", k ? `Step ${k} of ${total}, ${points} points` : "Empty tree");
    pathNow.replaceChildren(...(k ? [el("b", "", `Step ${k}`), ` of ${total}`, el("span", "sep", "·"), `${points} points`] : [el("b", "", "Empty tree")]));
    pathPrev.disabled = k <= 0;
    pathNext.disabled = k >= total;
    // The list is built once per path; moving the slider only marks the rows.
    if (pathRows?.path !== path) {
      const byId = graphOf(data.guide.nodes).byId;
      const rows = [];
      const row = (k, name, sub, ic) => {
        const li = el("li");
        const b = button("path-row");
        b.dataset.k = String(k);
        const face = ic ? el("img", "path-ic") : el("span", "path-ic none");
        if (ic) {
          face.src = artUrl(ic);
          face.alt = "";
          face.decoding = "async";
        }
        const txt = el("span", "path-txt");
        txt.append(el("span", "path-name", name), ...(sub ? [el("span", "path-sub", sub)] : []));
        b.append(el("span", "path-idx", k ? String(k) : ""), face, txt);
        li.append(b);
        pathList.append(li);
        rows.push(b);
      };
      pathList.replaceChildren();
      row(0, "Empty tree");
      path.steps.forEach((st, i) => {
        const n = byId.get(st.end);
        const name = n?.attr ? "Attribute" : n?.n || TYPE_NAME[n?.t] || "Passive";
        row(i + 1, name, `${st.ids.length} point${st.ids.length === 1 ? "" : "s"}, ${st.total} total${st.asc ? " · Ascendancy" : ""}`, n?.ic);
      });
      pathRows = { path, rows };
      pathList.classList.add("scroll-panel");
      watchScroll(pathList);
    }
    for (const b of pathRows.rows) {
      const i = Number(b.dataset.k);
      b.classList.toggle("on", i === k);
      b.classList.toggle("later", i > k);
      if (i === k) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
    }
  }

  /** Shows the path up to step k (0: none). `focus`: "always" moves the view to that step, "offscreen" only when it's off screen. */
  function setPathStep(k, focus) {
    const path = pathOf();
    if (!path) return;
    k = Math.max(0, Math.min(path.steps.length, k));
    pathShown = k >= path.steps.length ? undefined : k;
    const step = path.steps[k - 1];
    if (step && focus) focusStep(step, focus === "offscreen");
    // Hover previews and tips were for the tree as it was.
    for (const p of panes) if (p.hover) {
      const n = p.hover;
      p.hover = undefined;
      setHover(p, n);
    }
    redraw();
    renderPath();
    renderKey();
    pathRows?.rows[k]?.scrollIntoView({ block: "nearest" });
  }

  /** Moves the view to a step of the path: all its passives in view, zoomed in enough to see them. */
  function focusStep(step, onlyIfOff) {
    const byId = graphOf(data.guide.nodes).byId;
    const pts = step.ids.map((id) => byId.get(id)).filter(Boolean);
    const pane = panes.find((p) => p.src === "guide") ?? panes[0];
    if (!pts.length || !pane) return;
    // The room the cards leave: the path card on the left, the numbers card on the right.
    const left = pathCard.hidden ? 0 : pathCard.offsetWidth + 24;
    const right = panes.length === 1 && !hud.hidden && !hud.classList.contains("folded") ? hud.offsetWidth + 24 : 0;
    const top = 70, bottom = 70;
    const inView = (n) => {
      const x = (n.x - camera.x) * camera.scale + pane.w / 2;
      const y = (n.y - camera.y) * camera.scale + pane.h / 2;
      return x > left + 20 && x < pane.w - right - 20 && y > top && y < pane.h - bottom;
    };
    if (onlyIfOff && pts.every(inView)) return;
    const xs = pts.map((n) => n.x), ys = pts.map((n) => n.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const w = Math.max(200, pane.w - left - right), h = Math.max(200, pane.h - top - bottom);
    const pad = 500;
    camera.scale = clampScale(Math.min(0.2, w / (maxX - minX + pad * 2), h / (maxY - minY + pad * 2)));
    camera.x = (minX + maxX) / 2 - (left - right) / 2 / camera.scale;
    camera.y = (minY + maxY) / 2;
    camera.fitted = true;
  }

  pathBox.addEventListener("change", () => {
    pathOn = pathBox.checked;
    // On your own tree the path needs the guide's passives: show them with it.
    if (pathOn && !guideShown() && mode !== "compare" && sources.guide) return void setShowOther(true).then(() => renderControls());
    redraw();
    renderInfo();
  });
  pathClose.addEventListener("click", () => {
    pathOn = false;
    redraw();
    renderInfo();
    pathBox.focus();
  });
  pathRange.addEventListener("input", () => setPathStep(Number(pathRange.value)));
  pathPrev.addEventListener("click", () => {
    const p = pathOf();
    if (p) setPathStep(stepsShown(p) - 1, "offscreen");
  });
  pathNext.addEventListener("click", () => {
    const p = pathOf();
    if (p) setPathStep(stepsShown(p) + 1, "offscreen");
  });
  pathList.addEventListener("click", (e) => {
    const b = e.target.closest(".path-row");
    if (b) setPathStep(Number(b.dataset.k), "always");
  });

  /** "Your numbers": points, PoB's numbers (▲/▼ where your test changed them), weapon sets, a comparison. */
  function renderHud() {
    const d = data[editing];
    hud.hidden = !d;
    if (!d) return;
    const cur = d.current ?? {};
    const base = d.base?.stats;
    hudTitle.textContent = editing === "guide" ? "Guide's numbers" : "Your numbers";
    hud.setAttribute("aria-label", hudTitle.textContent);
    // What the numbers are: one tip instead of a paragraph.
    const shownSet = cur.weaponSetsOn ? allocSet || cur.activeWeaponSet : 0;
    const about = [
      el("strong", "", "Path of Building's numbers"),
      ` for ${editing === "guide" ? "the guide build" : "your character"} with the tree as it is now.`,
      ...(shownSet ? [` They are for weapon set ${SET_NAME[shownSet] ?? shownSet}, with its weapons.`] : []),
      ...(cur.mainSkill ? [" DPS is for ", el("strong", "", cur.mainSkill), "."] : []),
    ];
    hudInfo.replaceChildren(infoTip("About these numbers", about, { side: "right" }));

    hudBody.replaceChildren();
    const pts = cur.points ?? {};
    const normal = pts.weaponSets ? pts.normal : pts.used;
    if (normal !== undefined) {
      const line = el("p", "hud-pts", `${normal} passive points`);
      if (pts.ascendancy) line.append(el("span", "sep", "·"), `${pts.ascendancy} ascendancy`);
      hudBody.append(line);
    }
    const moved = new Map(changes(base, cur.stats).map((c) => [c.label, c]));
    const cell = (row, label) => {
      const k = rowKey(row, cur.stats, base);
      const v = k ? cur.stats?.[k] : undefined;
      if (v === undefined || (v === 0 && (!row.unit || row.hideZero))) return undefined;
      const c = moved.get(row.label);
      const wrap = el("div", `hr${c ? " chg" : ""}`);
      const dt = el("dt");
      if (row.attr) dt.append(el("span", `sw sm ${row.attr}`));
      if (label) {
        const ab = el("abbr", "", label);
        ab.title = row.label;
        dt.append(ab);
      } else dt.append(row.label);
      const dd = el("dd", "", `${formatNum(v)}${row.unit ?? ""}`);
      if (c) {
        const m = el("span", `d ${c.good ? "up" : "down"}`);
        m.append(tri(c.good));
        m.setAttribute("role", "img");
        m.setAttribute("aria-label", `${c.good ? "up" : "down"} ${c.text} with your test`);
        m.title = `${c.text} with your test`;
        dd.append(m);
      }
      wrap.append(dt, dd);
      return wrap;
    };
    const grid = (cls, rows, label) => {
      const dl = el("dl", cls);
      if (label) dl.setAttribute("aria-label", label);
      for (const row of rows) {
        const c = cell(row, row.group === "res" ? row.short : undefined);
        if (c) dl.append(c);
      }
      if (dl.childElementCount) hudBody.append(dl);
    };
    grid("hud-grid", ROWS.filter((r) => !r.group));
    grid("hud-res", ROWS.filter((r) => r.group === "res"), "Resistances");
    grid("hud-attr", ROWS.filter((r) => r.group === "attr"), "Attributes");
    // Where the card is compact, the less used numbers wait behind this.
    const all = button("btn ghost hud-all", hudAll ? "Fewer numbers" : "All numbers");
    all.setAttribute("aria-expanded", String(hudAll));
    all.addEventListener("click", () => {
      hudAll = !hudAll;
      hud.classList.toggle("all", hudAll);
      renderHud();
    });
    hudBody.append(all);
    hud.classList.toggle("all", hudAll);
    if (cur.weaponSetsOn) hudBody.append(weaponSetBlock(cur));
    if (mode === "compare" && data[otherOf(editing)]) hudBody.append(compareBlock(cur));
    applyFold();
  }

  /**
   * PoE2's weapon set passives: where clicks allocate, with each set's points. Like the game, a weapon
   * set point buys a passive in each set, and a set's passives only work while that set is in use,
   * so the numbers follow the set picked here (its weapons too).
   */
  function weaponSetBlock(cur) {
    const pts = cur.points ?? {};
    const used = pts.weaponSets ?? [0, 0, 0];
    const count = Math.max(pts.weaponSetCount ?? 2, used[2] > 0 ? 3 : 2);
    const box = el("section", "hud-sets");
    const head = el("div", "hud-sets-k");
    const shown = cur.activeWeaponSet;
    head.append(
      el("span", "eyebrow", "Clicks allocate to"),
      infoTip(
        "About weapon set passives",
        [
          el("strong", "", "Weapon set passives"),
          " only work while that weapon set is in use. Each weapon set point buys a passive in every set. Keystones, jewel sockets and ascendancy passives always use normal points.",
          ` The numbers follow the set you pick here${shown && !allocSet ? ` (now weapon set ${SET_NAME[shown] ?? shown})` : ""}.`,
        ],
        { side: "right" },
      ),
    );
    const seg = el("div", "seg fill hud-wset");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Clicks allocate to");
    for (let i = 0; i <= count; i++) {
      const b = button(`seg-btn${i ? ` set${i}` : ""}`);
      if (i) {
        const n = used[i - 1] ?? 0;
        const over = pts.weaponSetMax !== undefined && n > pts.weaponSetMax;
        b.append(el("span", `mk set${i}`), SET_NAME[i]);
        const cnt = el("span", `cnt${over ? " over" : ""}`, `${n}${pts.weaponSetMax !== undefined ? `/${pts.weaponSetMax}` : ""}`);
        if (over) cnt.prepend(svg("warn", "icon sm"));
        b.append(cnt);
        b.setAttribute("aria-label", `Weapon set ${SET_NAME[i]}: ${n}${pts.weaponSetMax !== undefined ? ` of ${pts.weaponSetMax}` : ""} points${over ? ", more than the build has" : ""}`);
        b.title = `Clicks allocate passives to weapon set ${SET_NAME[i]}. The numbers are for weapon set ${SET_NAME[i]}, with its weapons.`;
      } else {
        b.textContent = "Main tree";
        b.title = "Clicks allocate passives with normal points.";
      }
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(i === allocSet));
      b.disabled = busy;
      b.addEventListener("click", () => void setAllocSet(i));
      seg.append(b);
    }
    box.append(head, seg);
    return box;
  }

  /** Side by side: how the trees differ, and the edited build with the other tree's passives. */
  function compareBlock(cur) {
    const o = otherOf(editing);
    const box = el("section", "hud-compare");
    const head = el("div", "hud-sets-k");
    head.append(el("span", "eyebrow", o === "guide" ? "With the guide's passives" : "With your passives"));
    const clsOther = data[o].current?.className ?? data[o].base?.className;
    head.append(
      infoTip(
        "About this comparison",
        [
          `${editing === "character" ? "Your character" : "The guide build"} with ${o === "guide" ? "the guide's" : "your character's"} passives instead, same gear and skills.`,
          ...(clsOther && cur.className && clsOther !== cur.className ? [` Different classes (${cur.className} and ${clsOther}): passives the other class can't use, like its ascendancy, are left out.`] : []),
        ],
        { side: "right" },
      ),
    );
    box.append(head);
    const now = allocOf(editing);
    const other = allocOf(o);
    const only = [...other].filter((id) => !now.has(id)).length;
    const mine = [...now].filter((id) => !other.has(id)).length;
    const counts = el("p", "hud-cmp-counts");
    counts.append(el("span", "sw sm other"), `${only} only in ${o === "guide" ? "the guide's" : "your"} tree`, el("span", "sep", "·"), `${mine} only in this one`);
    box.append(counts);
    if (whatIf?.pending) box.append(el("p", "hud-note", "Calculating…"));
    else if (whatIf?.ok) {
      const ch = changes(whatIf.base, whatIf.stats);
      if (!ch.length) box.append(el("p", "hud-note", "About the same."));
      else {
        const list = el("p", "deltas");
        for (const c of ch) list.append(delta(c));
        box.append(list);
      }
    } else if (whatIf?.error) box.append(el("p", "hud-note bad", whatIf.error));
    return box;
  }

  /**
   * The card's body scrolls only when it must: a scrolling panel would clip the info tips inside it.
   */
  function fitHud() {
    hudBody.classList.remove("scroll-panel");
    const needs = !hud.hidden && !hud.classList.contains("folded") && hudBody.scrollHeight > hudBody.clientHeight + 1;
    hudBody.classList.toggle("scroll-panel", needs);
    if (needs) watchScroll(hudBody);
  }

  /** The numbers card folds to its title: when the player folds it, or by default on small windows. */
  function applyFold() {
    const small = stage.clientWidth < 860 || stage.clientHeight < 440;
    const folded = hudFolded ?? small;
    hud.classList.toggle("folded", folded);
    hudFold.setAttribute("aria-expanded", String(!folded));
    hudFold.setAttribute("aria-label", folded ? "Show the numbers" : "Hide the numbers");
    hudFold.title = folded ? "Show the numbers" : "Hide the numbers";
    fitHud();
  }
  hudFold.addEventListener("click", () => {
    hudFolded = !hud.classList.contains("folded");
    applyFold();
  });
  hudHead.addEventListener("click", (e) => {
    // A folded card opens from anywhere on its title.
    if (hud.classList.contains("folded") && !e.target.closest(".has-tip, .hud-fold")) {
      hudFolded = false;
      applyFold();
    }
  });

  /** The change bar: only while there are test changes. Count, the main number changes, Reset. */
  function renderChanges() {
    noticeBox.hidden = !notice;
    noticeBox.replaceChildren();
    if (notice) noticeBox.append(svg("warn", "icon sm"), el("span", "", notice));
    const d = data[editing];
    const base = baseOf(editing);
    const now = allocOf(editing);
    const added = [...now].filter((id) => !base.has(id)).length;
    const removed = [...base].filter((id) => !now.has(id)).length;
    changeBar.hidden = !d || (!added && !removed);
    changeBar.replaceChildren();
    if (changeBar.hidden) return;
    const counts = [added ? `+${added}` : "", removed ? `−${removed}` : ""].filter(Boolean).join(" ");
    const n = el("b", "cb-n", `${counts} passive${added + removed === 1 ? "" : "s"}`);
    n.setAttribute("aria-label", [added ? `${added} added` : "", removed ? `${removed} removed` : ""].filter(Boolean).join(", "));
    changeBar.append(el("span", "cb-k", "Your test"), n, el("span", "cb-div"));
    const edited = changes(d.base?.stats, d.current?.stats);
    const list = el("span", "deltas cb-deltas");
    if (!edited.length) list.append(el("span", "cb-none", "No change to the numbers"));
    for (const c of edited.slice(0, 3)) list.append(delta(c));
    changeBar.append(list);
    if (edited.length > 3) {
      // Every change, in a tip (the bar keeps the main ones).
      const full = el("span", "deltas col");
      for (const c of edited) full.append(delta(c));
      const more = el("span", "has-tip cb-more-wrap");
      const mb = button("btn ghost cb-more", `+${edited.length - 3} more`);
      const tip = el("span", "tip up", full);
      tip.setAttribute("role", "tooltip");
      tip.id = `tree-more-${Math.random().toString(36).slice(2, 8)}`;
      mb.setAttribute("aria-describedby", tip.id);
      more.append(mb, tip);
      changeBar.append(more);
    }
    const resetBtn = button("btn sm cb-reset");
    resetBtn.append(svg("undo", "icon sm"), el("span", "", "Reset"));
    resetBtn.disabled = busy;
    resetBtn.addEventListener("click", () => void reset());
    changeBar.append(
      resetBtn,
      infoTip("About test changes", ["Click passives on the tree to try changes. ", el("strong", "", "Path of Building"), " recalculates, and the difference shows here. Reset puts the tree back as it was loaded. ", el("strong", "", "Nothing is saved to your build.")], { side: "right", up: true }),
    );
  }

  /** The colour key: attribute colours first, then what the other colours mean (only those this view can show). */
  function renderKey() {
    keyTip.replaceChildren();
    const ul = el("ul", "key");
    const item = (cls, text) => {
      const li = el("li");
      li.append(el("span", `sw ${cls}`), el("span", "", text));
      ul.append(li);
    };
    item("str", "Strength passive");
    item("dex", "Dexterity passive");
    item("int", "Intelligence passive");
    ul.append(el("li", "key-sub", "Other passives"));
    item("alloc", "Allocated");
    const srcs = [...panes.map((x) => x.src), editing].filter(Boolean);
    if (setsOn() || srcs.some((src) => setsOf(src).size)) {
      item("set1", "Weapon set I");
      item("set2", "Weapon set II");
      if (srcs.some((src) => [...setsOf(src).values()].includes(3)) || (data[editing]?.current?.points?.weaponSetCount ?? 2) > 2) item("set3", "Weapon set III");
    }
    item("added", "Added by you");
    item("removed", "Removed by you");
    if (editing) item("path", "On the way to the passive you point at");
    if (mode === "compare" || showOther) item("other", `Only in ${otherOf(editing) === "guide" ? "the guide's" : "your"} tree`);
    item("jewel", "Jewel socket");
    if (searchHits.size) item("search", "Matches your search");
    if (!pathCard.hidden) item("step", "Leveling path: the step it's on");
    keyTip.append(ul);
  }

  /** Where clicks allocate; PoB then calculates with that weapon set (0: the build's own). */
  async function setAllocSet(set) {
    if (busy || set === allocSet) return;
    allocSet = set;
    busy = true;
    renderInfo();
    try {
      const r = await api.weaponSet?.(set);
      if (r?.ok) applySpec(r);
      else if (r?.error) notice = r.error;
    } finally {
      busy = false;
      for (const p of panes) if (p.hover) {
        const n = p.hover;
        p.hover = undefined;
        setHover(p, n);
      }
      redraw();
      renderInfo();
    }
  }

  async function runWhatIf() {
    const o = otherOf(editing);
    if (!data[o]) return;
    whatIf = { pending: true };
    renderHud();
    const sets = Object.fromEntries([...setsOf(o)].map(([id, set]) => [String(id), set]));
    const r = await api.whatIf([...allocOf(o)], Object.keys(sets).length ? sets : undefined, data[o].current?.options);
    whatIf = r?.ok ? r : { ok: false, error: r?.error ?? "Couldn't calculate." };
    renderHud();
  }

  // ---- Loading
  function showMessage(text, kind = "") {
    for (const p of panes) p.wrap.remove();
    panes = [];
    message.className = `tree-message ${kind}`;
    // "Path of Building couldn't load this build: Modules/ItemTools.lua:262: …": the reason
    // goes on a smaller line of its own.
    const cut = kind === "bad" ? text.indexOf(": ") : -1;
    if (cut > 0) message.replaceChildren(el("span", "", `${text.slice(0, cut)}.`), el("span", "tree-message-detail", text.slice(cut + 2)));
    else message.textContent = text;
    message.hidden = false;
    hud.hidden = true;
    pathCard.hidden = true;
    changeBar.hidden = true;
    noticeBox.hidden = true;
    corner.hidden = true;
  }

  async function load(src) {
    const r = await api.load(src);
    if (!r?.ok) throw new Error(r?.error ?? "Path of Building couldn't load this tree.");
    data[src] = r;
    editing = src;
    return r;
  }

  async function show() {
    whatIf = undefined;
    notice = "";
    allocSet = 0; // PoB loads each build with its own weapon set
    if (!sources.pob) return (renderControls(), showMessage("Path of Building is still being set up. The tree shows once it's ready."));
    if (!sources.guide && !sources.character) return (renderControls(), showMessage(standalone ? "Pick a guide or your character in the main window first." : "Pick a guide or your character at the top of the window first."));
    if (!sources[source]) source = sources.guide ? "guide" : "character";
    if (mode === "compare" && !(sources.guide && sources.character)) mode = "single";
    loading = true;
    renderControls();
    showMessage(started || sources.warm ? "Loading the tree…" : "Starting Path of Building… The first time takes a few seconds.", "loading");
    try {
      if (mode === "compare") {
        // The side that gets edited is loaded last (PoB keeps one build loaded for editing).
        const first = otherOf(source);
        if (sources[first]) await load(first);
        await load(source);
      } else {
        await load(source);
        if (showOther && sources[otherOf(source)] && !data[otherOf(source)]) {
          await load(otherOf(source));
          await load(source);
        }
      }
    } catch (err) {
      return showMessage(err instanceof Error ? err.message : String(err), "bad");
    } finally {
      loading = false;
      renderControls();
    }
    started = true;
    corner.hidden = false;
    renderHud(); // before the first fit, which leaves room for the cards
    renderPath();
    layoutPanes();
    renderInfo();
    if (mode === "compare") void runWhatIf();
  }

  async function setShowOther(on) {
    showOther = on;
    if (on && !data[otherOf(source)]) await show();
    else {
      redraw();
      renderInfo();
    }
  }

  function renderControls() {
    const view = mode === "compare" ? "compare" : source;
    for (const b of [viewChar, viewGuide, viewCompare]) {
      const v = b.dataset.view;
      const ok = v === "compare" ? !!(sources.guide && sources.character) : !!sources[v];
      b.disabled = !ok || loading;
      b.setAttribute("aria-checked", String(v === view));
      b.title = ok ? (v === "compare" ? "Both trees side by side" : (sources[v]?.label ?? "")) : v === "guide" ? "Pick a guide first" : v === "character" ? "Pick your character first" : "Needs a guide and your character";
    }
    const other = otherOf(source);
    otherWrap.hidden = mode === "compare" || !sources[other];
    otherText.textContent = other === "guide" ? "Show the guide's passives" : "Show your passives";
    otherBox.checked = showOther;
    otherBox.disabled = loading;
  }

  for (const b of [viewChar, viewGuide, viewCompare]) {
    b.addEventListener("click", () => {
      const v = b.dataset.view;
      if (b.disabled || v === (mode === "compare" ? "compare" : source)) return;
      if (v === "compare") mode = "compare";
      else {
        // Back to one tree: the side that was being edited, or the one picked.
        mode = "single";
        if (source !== v) camera.fitted = false;
        source = v;
      }
      void show();
    });
  }
  // Arrow keys move along the switch, as in any radio group.
  viewSwitch.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const list = [viewChar, viewGuide, viewCompare].filter((b) => !b.disabled);
    const i = list.indexOf(document.activeElement);
    const next = list[(i + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length];
    if (next) (next.focus(), next.click(), e.preventDefault());
  });
  otherBox.addEventListener("change", () => void setShowOther(otherBox.checked));
  windowBtn.addEventListener("click", () => void api.openWindow());
  let searchTimer;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const q = search.value.trim().toLowerCase();
      searchHits = new Set();
      if (q.length >= 2) {
        for (const p of panes) for (const n of p.nodes) if (!isPicture(n) && ((n.n ?? "").toLowerCase().includes(q) || (n.s ?? []).some((l) => l.toLowerCase().includes(q)))) searchHits.add(n.id);
      }
      searchCount.textContent = q.length >= 2 ? `${searchHits.size} found` : "";
      redraw();
      renderKey();
    }, 120);
  });
  new ResizeObserver(() => {
    resize();
    if (!camera.fitted) fit();
    redraw();
    if (!hud.hidden) applyFold();
  }).observe(stage);

  /** Shows the tree (loads it the first time, and again when the guide, its set or the character changed). */
  async function activate() {
    const next = (await api.sources()) ?? {};
    const key = (x) => JSON.stringify([x.guide?.hash, x.character?.hash, x.pob]);
    const changed = !activated || key(next) !== key(sources);
    // The same character, a new guide loadout: keep the view where it is, to compare the stages.
    const keepView = activated && camera.fitted && next.character?.hash === sources.character?.hash && next.guide && sources.guide;
    sources = next;
    if (changed) {
      activated = true;
      for (const k of Object.keys(data)) delete data[k];
      editing = undefined;
      pathShown = undefined;
      if (!keepView) camera.fitted = false;
      await show();
    } else {
      renderControls();
      resize();
      redraw();
    }
  }

  return { activate };
}
