// Passive tree view: Path of Building's tree drawn on a canvas. Click passives to try changes;
// PoB recalculates and the side panel shows what changed. Used by the main window's "Passive
// tree" tab and by the tree's own window (tree.html); `api` is poeSettings.tree or poeTree.
import { svg } from "./icons.js";

/** The numbers the side panel shows, in order. `key` lists alternatives (the first the build has). */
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
  { key: ["FireResist"], label: "Fire resistance", unit: "%" },
  { key: ["ColdResist"], label: "Cold resistance", unit: "%" },
  { key: ["LightningResist"], label: "Lightning resistance", unit: "%" },
  { key: ["ChaosResist"], label: "Chaos resistance", unit: "%" },
  { key: ["Str"], label: "Strength" },
  { key: ["Dex"], label: "Dexterity" },
  { key: ["Int"], label: "Intelligence" },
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
  removed: "#ec7b62",
  other: "#8fb2e6",
  search: "#ffffff",
  hover: "#fff0c4",
  path: "rgba(246, 231, 193, 0.75)", // on the way to the passive the pointer is on
  pathFill: "#2a2215",
  pathFrame: "#f6e7c1",
  nodeFill: "#14110d",
  nodeEdge: "#4a3e2b",
  notableEdge: "#7d6740",
  notableRing: "#3d3427",
  jewelEdge: "#5d7398",
  jewelInner: "#3a4a66",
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
};
/**
 * Allocated passives glow gold; ones you added, green. PoE2's weapon set passives take their set's
 * colour, as in game and PoB: set I red, set II green, set III blue.
 */
const LIT = {
  alloc: { core: "#e7c97f", rim: "#fff0c4", deep: "#8a6a2e", glow: "rgba(242, 211, 140, 0.16)", halo: "rgba(242, 211, 140, 0.35)" },
  added: { core: "#6fe0b2", rim: "#d6fbe9", deep: "#23795a", glow: "rgba(95, 214, 165, 0.16)", halo: "rgba(95, 214, 165, 0.35)" },
  set1: { core: "#e8506a", rim: "#ffd3da", deep: "#7a1426", glow: "rgba(232, 80, 106, 0.2)", halo: "rgba(232, 80, 106, 0.4)" },
  set2: { core: "#5fe048", rim: "#dcffd2", deep: "#1f6a18", glow: "rgba(95, 224, 72, 0.18)", halo: "rgba(95, 224, 72, 0.38)" },
  set3: { core: "#4aa6ff", rim: "#d6ebff", deep: "#144a80", glow: "rgba(74, 166, 255, 0.18)", halo: "rgba(74, 166, 255, 0.38)" },
};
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

/** Links and groups of a tree, worked out once per node list (both panes of a comparison can share it). */
const graphs = new WeakMap();
function graphOf(nodes) {
  let g = graphs.get(nodes);
  if (g) return g;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map(nodes.map((n) => [n.id, []]));
  const groups = new Map();
  for (const n of nodes) {
    for (const id of n.l) {
      const o = byId.get(id);
      if (!o || n.t === "I" || o.t === "I") continue;
      adj.get(n.id).push(id);
      adj.get(id).push(n.id);
    }
    if (n.g === undefined || n.gx === undefined || n.t === "C" || n.a) continue;
    const gr = groups.get(n.g) ?? { x: n.gx, y: n.gy, maxR: 0, size: 0 };
    if (n.t !== "I") {
      gr.maxR = Math.max(gr.maxR, n.r ?? 0);
      gr.size++;
    }
    groups.set(n.g, gr);
  }
  const plates = [...groups.values()].filter((gr) => gr.size > 1 && gr.maxR > 0 && gr.maxR <= PLATE_MAX_R);
  g = { byId, adj, groups, plates };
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

/**
 * Mounts the tree view into `root`. Returns { activate }: the first activate() loads it (the
 * tab calls it when shown, so PoB only starts when the player opens the tree).
 */
export function mountTree(root, api, { standalone = false } = {}) {
  root.classList.add("tree-app");
  // ---- Layout
  const bar = el("header", "tree-bar");
  const title = el("div", "tree-title");
  title.append(svg("tree", "icon tree-title-icon"), el("h2", "", "Passive tree"));
  const sourceSwitch = el("div", "seg tree-source");
  sourceSwitch.setAttribute("role", "radiogroup");
  sourceSwitch.setAttribute("aria-label", "Which tree");
  const srcGuide = el("button", "seg-btn", "Guide's tree");
  const srcChar = el("button", "seg-btn", "My character's tree");
  for (const [b, s] of [[srcGuide, "guide"], [srcChar, "character"]]) {
    b.type = "button";
    b.dataset.source = s;
    b.setAttribute("role", "radio");
    sourceSwitch.append(b);
  }
  const compareBtn = el("button", "btn tree-compare");
  compareBtn.type = "button";
  compareBtn.append(svg("columns", "icon"), el("span", "", "Compare side by side"));
  compareBtn.setAttribute("aria-pressed", "false");
  const searchWrap = el("label", "tree-search");
  searchWrap.append(svg("search", "icon"));
  const search = el("input");
  search.type = "search";
  search.placeholder = "Find passives (e.g. life, Resolute Technique)";
  search.setAttribute("aria-label", "Find passives");
  const searchCount = el("span", "tree-search-count");
  searchWrap.append(search, searchCount);
  const windowBtn = el("button", "btn square tree-window");
  windowBtn.type = "button";
  windowBtn.title = "Open the tree in its own window";
  windowBtn.setAttribute("aria-label", "Open the tree in its own window");
  windowBtn.append(svg("window", "icon"));
  windowBtn.hidden = standalone;
  // The guide's set (loadout): the same choice as on Home, so the tree can step through a guide's stages.
  const setWrap = el("label", "tree-set");
  const setSelect = el("select");
  setWrap.title = "The guide's set. The same choice as on Home: the overlay compares items against it too.";
  setWrap.append(el("span", "tree-set-label", "Set"), setSelect);
  setWrap.hidden = true;
  bar.append(title, sourceSwitch, setWrap, compareBtn, searchWrap, windowBtn);

  const body = el("div", "tree-body");
  const stage = el("div", "tree-stage");
  const side = el("aside", "tree-side");
  side.setAttribute("aria-live", "polite");
  body.append(stage, side);
  const message = el("div", "tree-message");
  stage.append(message);
  root.append(bar, body);

  // ---- State
  let sources = {};
  /** "single" or "compare". */
  let mode = "single";
  let source = "character";
  /** Loaded trees by source: { label, hash, nodes, base, current } (see passiveTree.ts). */
  const data = {};
  /** Which source PoB has loaded for editing. */
  let editing;
  let panes = [];
  const camera = { x: 0, y: 0, scale: 0.05, fitted: false };
  /** Set when the set picker changes the guide build: keep the view where it is, to compare the stages. */
  let keepCamera = false;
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

  // ---- Panes (one canvas each; they share the camera so they pan and zoom together)
  function makePane(src, editable) {
    const d = data[src];
    const wrap = el("div", "tree-pane");
    const head = el("div", "tree-pane-head");
    const name = el("span", "tree-pane-name", src === "guide" ? "Guide" : "Your character");
    const sub = el("span", "tree-pane-sub", d?.label ?? "");
    head.append(name, sub);
    if (mode === "compare") head.append(el("span", `tree-pane-tag ${editable ? "on" : ""}`, editable ? "Click to try changes" : "View only"));
    const canvas = el("canvas", "tree-canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `${src === "guide" ? "The guide's" : "Your character's"} passive tree. Drag to move, scroll to zoom${editable ? ", click a passive to allocate or remove it" : ""}.`);
    const tip = el("div", "tree-tip");
    tip.hidden = true;
    wrap.append(head, canvas, tip);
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
  /** The build loaded for editing can put passives into weapon sets (PoE2's PoB). */
  const setsOn = () => !!data[editing]?.current?.weaponSetsOn;
  const baseOf = (src) => new Set(data[src]?.base?.allocated ?? []);
  const otherOf = (src) => (src === "guide" ? "character" : "guide");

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
    stage.classList.toggle("split", panes.length > 1);
    for (const p of panes) stage.append(p.wrap);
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
    camera.x = (minX + maxX) / 2;
    camera.y = (minY + maxY) / 2;
    camera.scale = clampScale(Math.min(p.w / (maxX - minX + pad * 2), p.h / (maxY - minY + pad * 2)));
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
    const alloc = allocOf(p.src);
    const base = baseOf(p.src);
    const sets = setsOf(p.src);
    // Previews (the way to the hovered passive) take the colour of the set clicks allocate into.
    const pathColor = p.editable && allocSet ? LIT[`set${allocSet}`].core : COLORS.path;
    const pathFrame = p.editable && allocSet ? LIT[`set${allocSet}`].rim : COLORS.pathFrame;
    const other = (mode === "compare" || showOther) && data[otherOf(p.src)] ? allocOf(otherOf(p.src)) : undefined;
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

    // Links, sorted by what they are, then drawn in layers: a dark rail under all, gold (green if new) with a glow on top.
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
    stroke([buckets.dep], lw * 0.75, COLORS.removed);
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
      const pal = set ? LIT[`set${set}`] : st === "added" ? LIT.added : LIT.alloc;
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
      const a = showArt && r > 4 ? picture(n.ic) : undefined;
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
          ctx.drawImage(lit ? a.img : greyed(a, preview === "path" ? "near" : "dim"), x - ir, y - ir, ir * 2, ir * 2);
          ctx.restore();
        }
        // Frame: one ring; notables two, keystones a heavier pair; jewel sockets a cut diamond.
        shape();
        ctx.lineWidth = Math.max(1, (t === "K" ? 8 : t === "N" ? 6 : 4) * s);
        ctx.strokeStyle = preview === "dep" || st === "removed" ? COLORS.removed : preview === "path" ? pathFrame : lit ? pal.rim : t === "J" ? COLORS.jewelEdge : big ? COLORS.notableEdge : COLORS.nodeEdge;
        ctx.setLineDash(st === "removed" && !preview ? [Math.max(2, 6 * s), Math.max(2, 4 * s)] : []);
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
      // The other tree's passives (comparison, or "show the other tree"): a blue ring when only it has them.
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
      if (n.n && ((t === "K" && s > 0.06) || (t === "N" && s > 0.15) || (t === "J" && s > 0.3) || (n === p.hover && t !== "n"))) labels.push({ x, y: y + r + Math.max(5, (big ? 14 : 6) * s), text: n.n, lit, key: t === "K" });
    }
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
    p.canvas.style.cursor = n && p.editable && n.t !== "C" ? "pointer" : "";
    // Path preview, at once from the links: what allocating it would add, or what would come off with it.
    // PoB's own answer replaces it when the hover numbers come back.
    p.preview = undefined;
    if (n && p.editable && !isPicture(n) && n.t !== "A") {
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
    p.tip.replaceChildren();
    const head = el("div", "tree-tip-head");
    head.append(el("span", "tree-tip-name", n.n || TYPE_NAME[n.t]), el("span", `tree-tip-type${inSet ? ` set${inSet}` : ""}`, `${TYPE_NAME[n.t] ?? "Passive"}${alloc ? (inSet ? ` · weapon set ${SET_NAME[inSet]}` : " · allocated") : ""}`));
    p.tip.append(head);
    const lines = el("ul", "tree-tip-stats");
    for (const line of n.s ?? []) lines.append(el("li", "", line));
    if (lines.childElementCount) p.tip.append(lines);
    const other = mode === "compare" || showOther ? data[otherOf(p.src)] : undefined;
    if (other && allocOf(otherOf(p.src)).has(n.id) !== alloc) p.tip.append(el("p", "tree-tip-other", allocOf(otherOf(p.src)).has(n.id) ? `${otherOf(p.src) === "guide" ? "The guide" : "Your character"} has this passive.` : `${otherOf(p.src) === "guide" ? "The guide" : "Your character"} doesn't have this passive.`));
    const impact = el("div", "tree-tip-impact");
    if (p.editable && n.t !== "C" && n.t !== "A") {
      impact.textContent = "Calculating…";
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
        const ul = el("ul", "tree-deltas");
        for (const c of ch.slice(0, 8)) {
          const li = el("li", c.good ? "up" : "down");
          li.append(el("span", "", c.label), el("b", "", c.text));
          ul.append(li);
        }
        wrap.append(ul);
      }
      box.append(wrap);
    };
    if (r.node) block(r.alloc ? "Removing it:" : "Allocating it:", r.node);
    if (r.path && r.pathLength > 1) block(r.alloc ? `Removing it and the ${r.pathLength - 1} that depend on it:` : `With the ${r.pathLength - 1} passives on the way:`, r.path);
    if (n.t !== "M") box.append(el("p", "tree-tip-hint", r.alloc ? "Click to remove." : allocSet ? `Click to allocate to weapon set ${SET_NAME[allocSet]}.` : "Click to allocate."));
  }

  let lastTipAt = { x: 0, y: 0 };
  function placeTip(p, mx, my) {
    if (mx !== undefined) lastTipAt = { x: mx, y: my };
    const tw = p.tip.offsetWidth;
    const th = p.tip.offsetHeight;
    let x = lastTipAt.x + 18;
    let y = lastTipAt.y + 18;
    if (x + tw > p.w - 8) x = lastTipAt.x - tw - 18;
    if (y + th > p.h - 8) y = Math.max(8, p.h - th - 8);
    p.tip.style.transform = `translate(${Math.max(8, x)}px, ${y + p.canvas.offsetTop}px)`;
  }

  // ---- Editing (only the build PoB has loaded)
  async function toggle(p, n) {
    if (!p.editable || busy || n.t === "C" || n.t === "A") return;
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
      renderSide();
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
    renderSide();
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
      renderSide();
    }
  }

  // ---- Side panel: points, the numbers and what the edits changed
  function renderSide() {
    side.replaceChildren();
    const d = data[editing];
    if (!d) return;
    const cur = d.current ?? {};
    const head = el("div", "tree-side-head");
    head.append(el("h3", "", editing === "guide" ? "Guide build" : "Your character"));
    const cls = [cur.className, cur.ascendancy].filter((x) => x && x !== "None").join(" · ");
    head.append(el("p", "hint", [d.label, cls].filter(Boolean).join(" · ")));
    const pts = cur.points ?? {};
    const normal = pts.weaponSets ? pts.normal : pts.used;
    if (normal !== undefined) head.append(el("p", "tree-points", `${normal} passive points${pts.ascendancy ? ` · ${pts.ascendancy} ascendancy` : ""}${cur.mainSkill ? ` · DPS for ${cur.mainSkill}` : ""}`));
    side.append(head);
    if (notice) side.append(el("p", "status bad", notice));
    if (cur.weaponSetsOn) side.append(weaponSetBlock(cur));

    const edited = changes(d.base?.stats, cur.stats);
    const base = baseOf(editing);
    const now = allocOf(editing);
    const added = [...now].filter((id) => !base.has(id)).length;
    const removed = [...base].filter((id) => !now.has(id)).length;
    const changesBox = el("section", "tree-block");
    const ch = el("div", "tree-block-head");
    ch.append(el("h4", "", "Your changes"));
    if (added || removed) {
      const resetBtn = el("button", "btn ghost", "Reset");
      resetBtn.type = "button";
      resetBtn.addEventListener("click", () => void reset());
      ch.append(resetBtn);
    }
    changesBox.append(ch);
    if (!added && !removed) changesBox.append(el("p", "hint", "Click passives on the tree to try changes. Path of Building recalculates, and what changed shows here. Nothing is saved to your build."));
    else {
      changesBox.append(el("p", "tree-counts", `${added ? `+${added} allocated` : ""}${added && removed ? " · " : ""}${removed ? `−${removed} removed` : ""}`));
      changesBox.append(deltaList(edited, "No change to the numbers shown here."));
    }
    side.append(changesBox);

    // A comparison: the other tree's numbers, and the edited build with the other tree.
    if (mode === "compare" && data[otherOf(editing)]) {
      const o = otherOf(editing);
      const box = el("section", "tree-block");
      box.append(el("h4", "", editing === "character" ? "With the guide's tree" : "With your character's tree"));
      const other = allocOf(o);
      const only = [...other].filter((id) => !now.has(id)).length;
      const mine = [...now].filter((id) => !other.has(id)).length;
      box.append(el("p", "tree-counts", `${only} passives only in ${o === "guide" ? "the guide" : "your character"}'s tree · ${mine} only in this one`));
      const clsOther = data[o].current?.className ?? data[o].base?.className;
      if (whatIf?.pending) box.append(el("p", "hint", "Calculating…"));
      else if (whatIf?.ok) {
        box.append(el("p", "hint", `If ${editing === "character" ? "your character" : "the guide build"} had ${o === "guide" ? "the guide's" : "your character's"} passives (same gear and skills):`));
        box.append(deltaList(changes(whatIf.base, whatIf.stats), "About the same."));
      } else if (whatIf?.error) box.append(el("p", "status bad", whatIf.error));
      if (clsOther && cur.className && clsOther !== cur.className) box.append(el("p", "hint", `Different classes (${cur.className} and ${clsOther}): passives the other class can't use, like its ascendancy, are left out.`));
      side.append(box);
    }

    // The numbers as they are now.
    const all = el("section", "tree-block");
    all.append(el("h4", "", "Numbers now"));
    const dl = el("dl", "tree-stats");
    for (const row of ROWS) {
      const k = rowKey(row, cur.stats, d.base?.stats);
      const v = k ? cur.stats?.[k] : undefined;
      if (v === undefined || (v === 0 && (!row.unit || row.hideZero))) continue;
      dl.append(el("dt", "", row.label), el("dd", "", `${formatNum(v)}${row.unit ?? ""}`));
    }
    all.append(dl);
    side.append(all);

    const legend = el("section", "tree-block tree-legend");
    legend.append(el("h4", "", "Key"));
    const ul = el("ul");
    const item = (cls, text) => {
      const li = el("li");
      li.append(el("span", `swatch ${cls}`), el("span", "", text));
      ul.append(li);
    };
    item("alloc", "Allocated");
    const anySets = [...panes.map((x) => x.src), editing].some((src) => src && setsOf(src).size);
    if (setsOn() || anySets) {
      item("set1", "Weapon set I");
      item("set2", "Weapon set II");
      if ([...panes.map((x) => x.src), editing].some((src) => src && [...setsOf(src).values()].includes(3))) item("set3", "Weapon set III");
    }
    item("added", "Added by you");
    item("removed", "Removed by you");
    if (editing) item("path", "On the way to the passive you point at");
    if (mode === "compare" || showOther) item("other", `Only in ${otherOf(editing) === "guide" ? "the guide's" : "your character's"} tree`);
    legend.append(ul);
    if (mode === "single" && sources[otherOf(source)]) {
      const lab = el("label", "check");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = showOther;
      cb.addEventListener("change", () => void setShowOther(cb.checked));
      lab.append(cb, el("span", "", `Show ${otherOf(source) === "guide" ? "the guide's" : "my character's"} passives`));
      legend.append(lab);
    }
    legend.append(el("p", "hint", "Drag to move · scroll to zoom · 0 to fit"));
    side.append(legend);
  }

  /**
   * PoE2's weapon set passives: points per set, and where clicks allocate. Like the game, a weapon
   * set point buys a passive in each set, and a set's passives only work while that set is in use,
   * so the numbers follow the set picked here (its weapons too).
   */
  function weaponSetBlock(cur) {
    const pts = cur.points ?? {};
    const used = pts.weaponSets ?? [0, 0, 0];
    const count = Math.max(pts.weaponSetCount ?? 2, used[2] > 0 ? 3 : 2);
    const box = el("section", "tree-block tree-wsets");
    box.append(el("h4", "", "Weapon set passives"));
    const counts = el("p", "tree-wset-counts");
    for (let i = 1; i <= count; i++) {
      const c = el("span", `tree-wset-count set${i}`);
      c.append(el("b", "", SET_NAME[i]), el("span", "", ` ${used[i - 1] ?? 0}${pts.weaponSetMax !== undefined ? ` / ${pts.weaponSetMax}` : ""}`));
      if (pts.weaponSetMax !== undefined && (used[i - 1] ?? 0) > pts.weaponSetMax) c.classList.add("over");
      counts.append(c);
    }
    box.append(counts);
    const seg = el("div", "seg small fill tree-wset-seg");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "Clicks allocate to");
    for (let i = 0; i <= count; i++) {
      const b = el("button", `seg-btn${i ? ` set${i}` : ""}`, i ? `Set ${SET_NAME[i]}` : "Main tree");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(i === allocSet));
      b.disabled = busy;
      b.title = i ? `Clicks allocate passives to weapon set ${SET_NAME[i]}. The numbers are for weapon set ${SET_NAME[i]}, with its weapons.` : "Clicks allocate passives with normal points.";
      b.addEventListener("click", () => void setAllocSet(i));
      seg.append(b);
    }
    box.append(el("p", "tree-wset-label", "Clicks allocate to"), seg);
    const shown = cur.activeWeaponSet;
    box.append(
      el(
        "p",
        "hint",
        allocSet
          ? `Weapon set ${SET_NAME[allocSet]} passives work only while you use weapon set ${SET_NAME[allocSet]}. The numbers are for that set, with its weapons.`
          : `Each weapon set point buys a passive in every set. Keystones, jewel sockets and ascendancy passives always use normal points.${shown ? ` Numbers are for weapon set ${SET_NAME[shown] ?? shown}.` : ""}`,
      ),
    );
    return box;
  }

  /** Where clicks allocate; PoB then calculates with that weapon set (0: the build's own). */
  async function setAllocSet(set) {
    if (busy || set === allocSet) return;
    allocSet = set;
    busy = true;
    renderSide();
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
      renderSide();
    }
  }

  function deltaList(list, empty) {
    if (!list.length) return el("p", "hint", empty);
    const ul = el("ul", "tree-deltas");
    for (const c of list) {
      const li = el("li", c.good ? "up" : "down");
      li.append(el("span", "", c.label), el("b", "", c.text));
      ul.append(li);
    }
    return ul;
  }

  async function runWhatIf() {
    const o = otherOf(editing);
    if (!data[o]) return;
    whatIf = { pending: true };
    renderSide();
    const sets = Object.fromEntries([...setsOf(o)].map(([id, set]) => [String(id), set]));
    const r = await api.whatIf([...allocOf(o)], Object.keys(sets).length ? sets : undefined);
    whatIf = r?.ok ? r : { ok: false, error: r?.error ?? "Couldn't calculate." };
    renderSide();
  }

  // ---- Loading
  function showMessage(text, kind = "") {
    for (const p of panes) p.wrap.remove();
    panes = [];
    message.className = `tree-message ${kind}`;
    message.textContent = text;
    message.hidden = false;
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
    renderControls();
    if (!sources.pob) return showMessage("Path of Building is still being set up. The tree shows once it's ready.");
    if (!sources.guide && !sources.character) return showMessage("Import a guide or add your character on the Home tab first.");
    if (!sources[source]) source = sources.character ? "character" : "guide";
    loading = true;
    renderControls();
    showMessage(started || sources.warm ? "Loading the tree…" : "Starting Path of Building… The first time takes a few seconds.", "loading");
    side.replaceChildren();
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
      renderSets();
    }
    started = true;
    layoutPanes();
    renderSide();
    if (mode === "compare") void runWhatIf();
  }

  async function setShowOther(on) {
    showOther = on;
    if (on && !data[otherOf(source)]) await show();
    else {
      redraw();
      renderSide();
    }
  }

  function renderControls() {
    for (const b of [srcGuide, srcChar]) {
      const s = b.dataset.source;
      b.disabled = !sources[s] || mode === "compare";
      b.setAttribute("aria-checked", String(s === source));
      b.title = !sources[s] ? (s === "guide" ? "Import a guide first" : "Add your character first") : sources[s].label;
    }
    compareBtn.disabled = !(sources.guide && sources.character);
    compareBtn.title = compareBtn.disabled ? "Needs a guide and your character" : "";
    compareBtn.setAttribute("aria-pressed", String(mode === "compare"));
    compareBtn.classList.toggle("on", mode === "compare");
    renderSets();
  }

  const levels = (l) => (l.levelRange ? `Lv ${l.levelRange.min}${l.levelRange.max ? `–${l.levelRange.max}` : "+"}` : "");
  function renderSets() {
    const gs = sources.guideSets;
    const show = !!(sources.guide && gs && (gs.loadouts.length > 1 || !gs.selected) && (source === "guide" || mode === "compare"));
    setWrap.hidden = !show;
    if (!show) return;
    setSelect.replaceChildren();
    if (!gs.selected) {
      // Sets picked one by one on Home: shown, but only named sets can be picked here.
      const o = el("option", "", `${gs.current} (picked on Home)`);
      o.value = "";
      o.disabled = true;
      o.selected = true;
      setSelect.append(o);
    }
    for (const l of gs.loadouts) {
      const o = el("option", "", [l.label, levels(l)].filter(Boolean).join(" · "));
      o.value = l.key;
      o.selected = l.key === gs.selected;
      setSelect.append(o);
    }
    setSelect.disabled = loading || busy;
  }

  setSelect.addEventListener("change", async () => {
    const key = setSelect.value;
    if (!key || key === sources.guideSets?.selected) return;
    keepCamera = camera.fitted;
    setSelect.disabled = true;
    const r = await api.selectSet(key);
    if (!r?.ok) keepCamera = false;
    await activate();
  });

  for (const b of [srcGuide, srcChar]) {
    b.addEventListener("click", () => {
      if (b.disabled || b.dataset.source === source) return;
      source = b.dataset.source;
      camera.fitted = false;
      void show();
    });
  }
  compareBtn.addEventListener("click", () => {
    mode = mode === "compare" ? "single" : "compare";
    void show();
  });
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
      searchCount.textContent = q.length >= 2 ? `${searchHits.size}` : "";
      redraw();
    }, 120);
  });
  new ResizeObserver(() => {
    resize();
    if (!camera.fitted) fit();
    redraw();
  }).observe(stage);

  /** Shows the tree (loads it the first time, and again when the guide, its set or the character changed). */
  async function activate() {
    const next = (await api.sources()) ?? {};
    const key = (x) => JSON.stringify([x.guide?.hash, x.character?.hash, x.pob]);
    const changed = !activated || key(next) !== key(sources);
    sources = next;
    if (changed) {
      activated = true;
      for (const k of Object.keys(data)) delete data[k];
      editing = undefined;
      if (!keepCamera) camera.fitted = false;
      keepCamera = false;
      await show();
    } else {
      renderControls();
      resize();
      redraw();
    }
  }

  return { activate };
}
