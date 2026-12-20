// Loot filter tab, "preview first": a ground scene shows how the build's items will drop in game
// (drawn from the looks lootFilter.ts resolves, so it matches the file), with a base picker that
// folds the scene down to a strip; the settings and the look of each kind of drop sit in one side panel.
import { el, infoTip, watchScroll } from "./ui.js";
import { svg } from "./icons.js";

const NS = "http://www.w3.org/2000/svg";
const DEFAULT_COLOUR = "#00dcdc";
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgba = (hex, alpha = 255) => `rgb(${rgbOf(hex).join(" ")} / ${(alpha / 255).toFixed(3)})`;
const validHex = (hex) => (/^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex.toLowerCase() : DEFAULT_COLOUR);

/** Minimap icon shapes, as the filter's MinimapIcon names them (24 x 24). */
const SHAPES = {
  Circle: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 1 0 0-17z",
  Diamond: "M12 3l7.5 9L12 21l-7.5-9z",
  Hexagon: "M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z",
  Square: "M4.5 4.5h15v15h-15z",
  Star: "M12 2.5l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.5 6.4-.8z",
  Triangle: "M12 4l9 16H3z",
  Cross: "M5.5 3.5L12 10l6.5-6.5 2 2L14 12l6.5 6.5-2 2L12 14l-6.5 6.5-2-2L10 12 3.5 5.5z",
  Moon: "M15.5 3a9 9 0 1 0 5.5 13.5A7.5 7.5 0 0 1 15.5 3z",
  Raindrop: "M12 2.5c3 4.6 6.5 7.8 6.5 12a6.5 6.5 0 0 1-13 0c0-4.2 3.5-7.4 6.5-12z",
  Kite: "M12 2.5l6.5 7-6.5 12-6.5-12z",
  Pentagon: "M12 2.8l9.2 6.7-3.5 10.8H6.3L2.8 9.5z",
  UpsideDownHouse: "M4.5 3.5h15v10L12 21l-7.5-7.5z",
};
const shapeLabel = (name) => (name === "UpsideDownHouse" ? "Upside-down house" : name);
function shape(name, cls = "icon sm fb-shape") {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", SHAPES[name] ?? SHAPES.Diamond);
  s.append(p);
  return s;
}

/** The three kinds of drop the filter styles: [id, tab label, what one of them is called]. */
const KINDS = [
  ["unique", "Build uniques", "Build unique"],
  ["base", "Build bases", "Build base"],
  ["similar", "Similar bases", "Similar base"],
];
const kindName = (id) => KINDS.find((k) => k[0] === id)?.[2] ?? id;
/** Armour's defence types, by the base's tag. */
const DEFENCES = [
  ["str_armour", "Armour"],
  ["dex_armour", "Evasion"],
  ["int_armour", "Energy Shield"],
  ["str_dex_armour", "Armour + Evasion"],
  ["str_int_armour", "Armour + Energy Shield"],
  ["dex_int_armour", "Evasion + Energy Shield"],
  ["str_dex_int_armour", "Armour + Evasion + Energy Shield"],
];

/** Each defence and attribute goes with a colour: Strength and Armour red, Dexterity and Evasion green, Intelligence and Energy Shield blue. */
const ATTR_OF = { Armour: "str", Str: "str", Strength: "str", Evasion: "dex", Dex: "dex", Dexterity: "dex", "Energy Shield": "int", "Energy shield": "int", Int: "int", Intelligence: "int" };
/** A defence or attribute name in its colour (plain text for anything else). */
const attrWord = (word) => (ATTR_OF[word] ? el("span", `attr-${ATTR_OF[word]}`, word) : word);
/** "Armour + Energy Shield" as coloured names with the " + " between them. */
const defenceName = (label) => label.split(" + ").flatMap((w, i) => (i ? [" + ", attrWord(w)] : [attrWord(w)]));
/** Names in a list ("A, B and C"), each in its colour. */
const defenceList = (labels) => labels.flatMap((l, i) => [...(i ? [i === labels.length - 1 ? " and " : ", "] : []), ...defenceName(l)]);

/** Where the minimap's icons sit, per kind. */
const MAP_AT = { unique: [30, 28], base: [70, 42], similar: [40, 68] };
/** A small minimap: a few corridors, the player's arrow and one icon per kind of build drop that has one. */
function minimap(kinds, looks) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 100 100");
  s.setAttribute("aria-hidden", "true");
  const add = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    s.append(e);
    return e;
  };
  add("circle", { cx: 50, cy: 50, r: 47, class: "mm-disc" });
  add("path", { d: "M12 62C28 44 46 70 88 42", class: "mm-path", "stroke-width": 12 });
  add("path", { d: "M30 16 58 40 52 86", class: "mm-path", "stroke-width": 9 });
  for (const k of kinds) {
    const l = looks[k];
    if (l.icon === "none") continue;
    const [x, y] = MAP_AT[k];
    const scale = [0.64, 0.5, 0.38][l.iconSize] ?? 0.5;
    add("path", { d: SHAPES[l.icon], class: "mm-i", fill: `rgb(${l.hueRgb.join(" ")})`, transform: `translate(${x - 12 * scale} ${y - 12 * scale}) scale(${scale})` });
  }
  add("path", { d: "M52 48l4 9-4-2-4 2z", class: "mm-me" });
  return s;
}

/** Where the scene's drops lie (percent of the ground) and how tall their beams are (percent of its height). */
const SPOTS = {
  unq1: { left: 20, top: 5, beam: 24 },
  rare2: { left: 47, top: 12, beam: 15 },
  unq2: { left: 70, top: 30, beam: 18 },
  rare1: { left: 30, top: 45, beam: 13 },
  sim: { left: 50, top: 78, beam: 11 },
  nrm: { left: 80, top: 74 },
  junk: { left: 13, top: 82 },
  // The base filter's own drops (Chaos Orb, Exalted Orb), in the chosen Style.
  base1: { left: 86, top: 8, beam: 14 },
  base2: { left: 12, top: 30, beam: 10 },
};
const rgbaCss = (c) => (c ? `rgb(${c[0]} ${c[1]} ${c[2]} / ${((c[3] ?? 255) / 255).toFixed(2)})` : undefined);
/** A junk base for the "hidden by the base filter" drop, per game (one the build doesn't use). */
const JUNK = { poe1: ["Rusted Sword", "Crude Bow", "Driftwood Wand"], poe2: ["Crude Bow", "Rusted Cuirass", "Withered Wand"] };

/** What a look adds to a label, in words: "a beam, a star map icon and a drop sound". */
function traits(l) {
  const parts = [];
  if (l.beam === "on") parts.push("a beam");
  if (l.beam === "temp") parts.push("a short beam");
  if (l.icon !== "none") parts.push(`a ${shapeLabel(l.icon).toLowerCase()} map icon`);
  if (l.sound) parts.push("a drop sound");
  if (!parts.length) return "no beam, map icon or sound";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** A base's numbers in a line or two: defences, block, weapon damage. */
function baseStats(b) {
  const out = [];
  const range = ([min, max]) => (min === max ? String(min) : `${min}–${max}`);
  for (const [key, label] of [["ar", "Armour"], ["ev", "Evasion"], ["es", "Energy Shield"], ["wd", "Ward"]]) if (b.p?.[key]) out.push([label, range(b.p[key])]);
  if (b.bl) out.push(["Block", `${b.bl}%`]);
  if (b.w) {
    const [min, max, time, crit] = b.w;
    const aps = 1000 / time;
    out.push(["Physical damage", `${min}–${max}`], ["Attacks per second", aps.toFixed(2)], ["Critical chance", `${(crit / 100).toFixed(crit % 100 ? 2 : 0)}%`], ["Physical DPS", (((min + max) / 2) * aps).toFixed(1)]);
  }
  return out;
}
const SHORT = { Armour: "AR", Evasion: "EV", "Energy Shield": "ES", Ward: "Ward", Block: "Block", "Physical damage": "Phys", "Attacks per second": "APS", "Critical chance": "Crit", "Physical DPS": "pDPS" };
/** What a base needs to be worn: "37 Int", "45 Str · 45 Dex". */
function baseNeeds(b) {
  const [, str, dex, int] = b.r ?? [];
  return [str && `${str} Str`, dex && `${dex} Dex`, int && `${int} Int`].filter(Boolean).join(" · ");
}
/** The same, with Str, Dex and Int in their colours. */
function baseNeedsNodes(b) {
  const [, str, dex, int] = b.r ?? [];
  const parts = [[str, "Str"], [dex, "Dex"], [int, "Int"]].filter(([n]) => n).map(([n, a]) => [`${n} `, attrWord(a)]);
  return parts.flatMap((p, i) => (i ? [" · ", ...p] : p));
}

/** Mounts the tab into `root`; `api` is window.poeSettings, `game()` the current game info. */
export function mountFilter(root, api, game) {
  const view = root.closest(".view") ?? root;
  let state;
  /** The looks on screen: the saved ones, or a colour that is still being dragged. */
  let looksNow;
  /** The base catalogue of `catalogueGame`, and its rows by name. */
  let catalogue;
  let catalogueGame;
  let byName = new Map();
  let kind = "base";
  /** A look control that is being dragged: it reads as the player's own before it is saved. */
  let dragging;
  const pick = { cls: "", def: "", q: "" };

  const tabs = (label, items, onPick) => {
    const seg = el("div", "seg small fb-tabs");
    seg.setAttribute("role", "tablist");
    seg.setAttribute("aria-label", label);
    const btns = items.map(([id, text]) => {
      const b = el("button", "seg-btn", text);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.dataset.id = id;
      b.addEventListener("click", () => onPick(id));
      return b;
    });
    seg.append(...btns);
    // Arrow keys move between tabs, as tabs do.
    seg.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const at = btns.indexOf(document.activeElement);
      if (!step || at < 0) return;
      e.preventDefault();
      const next = btns[(at + step + btns.length) % btns.length];
      next.focus();
      onPick(next.dataset.id);
    });
    return {
      seg,
      btns,
      show(id) {
        for (const b of btns) {
          const on = b.dataset.id === id;
          b.setAttribute("aria-selected", String(on));
          b.tabIndex = on ? 0 : -1;
        }
      },
    };
  };

  // ---- hero: what drops will look like, or the base picker under a strip of it
  const counts = el("div", "fb-counts");
  const seeAllBtn = el("button", "btn sm fb-see", "See all", svg("chevron", "icon sm fb-chev"));
  seeAllBtn.type = "button";
  seeAllBtn.setAttribute("aria-expanded", "false");
  seeAllBtn.setAttribute("aria-controls", "fb-all");
  seeAllBtn.setAttribute("aria-haspopup", "dialog");
  const allBody = el("div", "fb-all-body scroll-panel");
  const allPop = el("div", "fb-all", allBody);
  allPop.id = "fb-all";
  allPop.hidden = true;
  allPop.setAttribute("role", "dialog");
  allPop.setAttribute("aria-label", "Everything the filter highlights");
  const seeAll = el("div", "fb-see-wrap", seeAllBtn, allPop);
  const ground = el("div", "ground fb-ground");
  ground.setAttribute("role", "group");
  const heroH = el("h2", "", "Your drops in game");
  heroH.id = "fb-hero-h";
  const legendKeys = el("span", "fb-keys");
  const plainNote = el("p");
  const legend = el(
    "footer",
    "fb-legend",
    legendKeys,
    el("span", "dim", "map icons"),
    el("span", "dim fb-hint", "Click a drop to change how it looks."),
    infoTip(
      "About uniques and drop sounds",
      [
        el("p", "", "Filters can't tell uniques apart by name, so ", el("strong", "", "other uniques on the same bases"), " light up too."),
        plainNote,
      ],
      { side: "right", up: true, cls: "fb-uq" },
    ),
  );

  // The base picker: every base a filter can name, by item level.
  const pClass = el("select");
  pClass.id = "fb-p-class";
  pClass.setAttribute("aria-label", "Item type");
  const pDef = el("select");
  pDef.id = "fb-p-def";
  pDef.setAttribute("aria-label", "Defence type");
  const pSearch = el("input");
  pSearch.type = "text";
  pSearch.id = "fb-p-search";
  pSearch.placeholder = "Search every base…";
  pSearch.setAttribute("aria-label", "Search every base by name");
  pSearch.spellcheck = false;
  const pClear = el("button", "btn ghost fb-p-clear", "Undo my picks");
  pClear.type = "button";
  const pList = el("div", "fb-p-list scroll-panel");
  pList.setAttribute("role", "list");
  const pNote = el("p", "fb-p-note");
  const picker = el(
    "div",
    "fb-picker",
    el("div", "fb-p-bar", pClass, pDef, el("span", "fb-p-search", svg("search", "icon sm"), pSearch), pClear),
    el("div", "fb-p-head", el("span"), el("span", "", "Base"), el("span", "fb-p-lv", "Item level"), el("span", "", "Base stats"), el("span", "", "Needs")),
    pList,
    pNote,
  );
  picker.hidden = true;
  const heroTabs = tabs("What the left side shows", [["scene", "Preview"], ["bases", "Pick bases"]], (id) => showHero(id));
  const hero = el("section", "plate fb-hero", el("header", "plate-head", heroH, heroTabs.seg, counts, seeAll), ground, legend, picker);
  hero.setAttribute("aria-labelledby", "fb-hero-h");

  // ---- side panel: the filter's settings, and the look of each kind of drop
  const field = (key, ...body) => el("div", "fb-field", el("div", "fb-field-k", ...key), ...body);
  const eyebrow = (text, forId) => {
    const l = el(forId ? "label" : "span", "fb-eyebrow", text);
    if (forId) l.htmlFor = forId;
    return l;
  };
  const check = (id, text) => {
    const i = el("input");
    i.type = "checkbox";
    i.id = id;
    return { input: i, label: el("label", "fb-pick", i, text) };
  };
  const fromGuide = check("filter-guide", "The guide's gear");
  const fromChar = check("filter-char", "My character's gear");
  const sourceNow = el("strong");
  const fromField = field(
    [
      el("span", "fb-eyebrow", "Highlight items from"),
      infoTip("About where the items come from", [
        el("p", "", el("strong", "", "The guide's gear"), " is the gear for the guide stage picked in the ", el("strong", "", "Guide"), " menu at the top. ", el("strong", "", "My character's gear"), " is what your character wears now."),
        el("p", "", "A ", el("strong", "", "base"), " is an item type, like Silk Robe or Iron Ring. Add or remove single bases under ", el("strong", "", "Pick bases"), "."),
        el("p", "", "Now: ", sourceNow, "."),
      ], { side: "right" }),
    ],
    el("div", "fb-picks", fromGuide.label, fromChar.label),
  );

  // Similar bases: lower-level tiers and higher-level tiers are picked apart, one of each.
  const tiersLabel = el("span", "fb-eyebrow", "Also highlight similar bases");
  tiersLabel.id = "fb-tiers-l";
  const tiersTipText = el("span");
  const tiers = el("div", "seg fill small fb-tiers");
  tiers.setAttribute("role", "group");
  tiers.setAttribute("aria-labelledby", "fb-tiers-l");
  const tiersNow = el("span", "fb-tiers-now");
  let tierBtns = [];
  function buildTiers(max) {
    if (tierBtns.length === 2 * max + 1) return;
    const btn = (text, label, side, n) => {
      const b = el("button", "seg-btn", text);
      b.type = "button";
      b.setAttribute("aria-label", label);
      b.title = label;
      b.dataset.side = side;
      b.dataset.n = String(n);
      b.addEventListener("click", () => {
        const o = state.options;
        if (side === "off") return void setFilter({ tiersBelow: 0, tiersAbove: 0 });
        // Clicking the one that's on switches that side off.
        if (side === "below") return void setFilter({ tiersBelow: o.tiersBelow === n ? 0 : n });
        return void setFilter({ tiersAbove: o.tiersAbove === n ? 0 : n });
      });
      return b;
    };
    const steps = Array.from({ length: max }, (_, i) => i + 1);
    tierBtns = [
      ...steps.toReversed().map((n) => btn(`−${n}`, `Also the ${n === 1 ? "next weaker base" : `${n} next weaker bases`} (they drop earlier)`, "below", n)),
      btn("Off", "Only your build's own bases", "off", 0),
      ...steps.map((n) => btn(`+${n}`, `Also the ${n === 1 ? "next stronger base" : `${n} next stronger bases`} (they drop later)`, "above", n)),
    ];
    tiers.replaceChildren(...tierBtns);
  }
  const tiersField = field(
    [
      tiersLabel,
      infoTip(
        "About similar bases",
        [
          el("p", "", el("strong", "", "The same kind of item as your build's, one step weaker or stronger. "), "−1 also lights up the next weaker base (it drops earlier in the game), +1 the next stronger one (it drops later). You can pick one side or both."),
          el("p", "", tiersTipText),
        ],
        { side: "right" },
      ),
      tiersNow,
    ],
    tiers,
  );

  // Normal and magic items on the build's own bases: while levelling and as crafting bases, as crafting bases only, or always.
  const plainLabel = el("span", "fb-eyebrow", "Normal and magic build bases");
  plainLabel.id = "fb-plain-l";
  const plainTipText = el("span");
  const plainSeg = el("div", "seg fill small fb-plain");
  plainSeg.setAttribute("role", "group");
  plainSeg.setAttribute("aria-labelledby", "fb-plain-l");
  const plainBtns = [
    ["levelling", "Levelling and crafting"],
    ["crafting", "Crafting only"],
    ["always", "Always"],
  ].map(([id, text]) => {
    const b = el("button", "seg-btn", text);
    b.type = "button";
    b.dataset.plain = id;
    b.addEventListener("click", () => void setFilter({ plain: id }));
    return b;
  });
  plainSeg.append(...plainBtns);
  // What the picked choice does, in plain words (read out when it changes).
  const plainNow = el("p", "fb-field-note");
  plainNow.setAttribute("aria-live", "polite");
  const plainField = field(
    [
      plainLabel,
      infoTip(
        "About normal and magic build bases",
        [
          el("p", "", el("strong", "", "Normal items drop with white names, magic items with blue ones. "), "This setting is only for those. Rare (yellow) items on your build's bases always light up."),
          el("p", "", plainTipText),
          el("p", "", el("strong", "", "Item level 82 or higher"), " is what makes a base worth crafting on, so that's when white and blue ones light up in maps."),
          el("p", "", "Similar bases follow the same choice. With Always, they still only light up while levelling and from item level 82."),
        ],
        { side: "right" },
      ),
    ],
    plainSeg,
    plainNow,
  );
  plainField.classList.add("fb-plain-field");

  // With Crafting only: which normal and magic bases lose their levelling highlight.
  const hideLabel = el("span", "fb-eyebrow", "Hide while levelling");
  hideLabel.id = "fb-hide-l";
  const hideSeg = el("div", "seg fill small fb-hide-by");
  hideSeg.setAttribute("role", "group");
  hideSeg.setAttribute("aria-labelledby", "fb-hide-l");
  const hideBtns = [
    ["none", "None"],
    ["names", "By base"],
    ["defence", "By armour type"],
  ].map(([id, text]) => {
    const b = el("button", "seg-btn", text);
    b.type = "button";
    b.dataset.by = id;
    b.addEventListener("click", () => void setFilter({ levellingHide: { by: id } }));
    return b;
  });
  hideSeg.append(...hideBtns);
  const hidePicks = el("div", "fb-hide-picks");
  const hideNow = el("p", "fb-field-note");
  hideNow.setAttribute("aria-live", "polite");
  const hideField = field(
    [
      hideLabel,
      infoTip(
        "About hiding bases while levelling",
        [
          el("p", "", el("strong", "", "Hides white and blue items while you level"), " (the campaign, before maps), even ones your base filter would show. Rare and unique items always show, and nothing is hidden in maps."),
          el("p", "", el("strong", "", "By base"), " hides the bases you tick. ", el("strong", "", "By armour type"), " hides every helmet, body armour, pair of gloves or boots, shield and focus with the defences you tick, whatever its base. Weapons and jewellery have no armour type: hide those By base."),
          el("p", "", "Each defence goes with an attribute and is coloured to match: ", attrWord("Armour"), " with ", attrWord("Strength"), ", ", attrWord("Evasion"), " with ", attrWord("Dexterity"), ", ", attrWord("Energy Shield"), " with ", attrWord("Intelligence"), "."),
        ],
        { side: "right" },
      ),
    ],
    hideSeg,
    hidePicks,
    hideNow,
  );
  hideField.classList.add("fb-subfield");
  // It only matters with Crafting only, so it sits inside that setting.
  plainField.append(hideField);

  /** A checkbox chip that hides one base or armour type while levelling. `key` keeps focus on it across re-renders. */
  const hideChip = (key, content, on, onFlip, a11y) => {
    const i = el("input");
    i.type = "checkbox";
    i.checked = on;
    i.dataset.key = key;
    if (a11y) i.setAttribute("aria-label", a11y);
    i.addEventListener("change", () => onFlip(i.checked));
    return el("label", "fb-pick", i, ...content);
  };
  /** A labelled set of chips. */
  const chipGroup = (id, title, chips) => {
    const h = el("span", "fb-hide-group-h", title);
    h.id = id;
    const g = el("div", "fb-picks");
    g.setAttribute("role", "group");
    g.setAttribute("aria-labelledby", id);
    g.append(...chips);
    return el("div", "fb-hide-group", h, g);
  };

  function renderHide(s) {
    const o = s.options;
    const h = o.levellingHide;
    hideField.hidden = o.plain !== "crafting";
    if (hideField.hidden) return;
    for (const b of hideBtns) b.setAttribute("aria-pressed", String(b.dataset.by === h.by));
    const p = s.plan;
    const names = [...p.exact, ...p.similar];
    // The chip that had focus gets it back after the chips are drawn again.
    const focused = hidePicks.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
    const groups = [];
    if (h.by === "names") {
      const picked = new Set(h.names);
      const flip = (n) => (on) => void setFilter({ levellingHide: { names: on ? [...picked, n] : [...picked].filter((x) => x !== n) } });
      const chips = (list) => list.map((n) => hideChip(`base:${n}`, [n], picked.has(n), flip(n)));
      if (p.exact.length) groups.push(chipGroup("fb-hide-own", "Your build's bases", chips(p.exact)));
      if (p.similar.length) groups.push(chipGroup("fb-hide-similar", "Similar bases", chips(p.similar)));
    } else if (h.by === "defence") {
      const picked = new Set(h.defences);
      const chips = s.defences.map((d) => {
        const n = names.filter((x) => s.planDefences[x] === d.id).length;
        const chip = hideChip(
          `defence:${d.id}`,
          [...defenceName(d.label), el("span", "fb-pick-n", String(n))],
          picked.has(d.id),
          (on) => void setFilter({ levellingHide: { defences: on ? [...picked, d.id] : [...picked].filter((x) => x !== d.id) } }),
          `${d.label}: ${n ? `${n} of your bases` : "none of your bases"}`,
        );
        // Types none of the bases have stay pickable (the build may change), just quieter.
        if (!n) chip.classList.add("is-empty");
        return chip;
      });
      groups.push(chipGroup("fb-hide-types", "Armour types (how many of your bases are that type)", chips));
    }
    hidePicks.replaceChildren(...groups);
    hidePicks.hidden = !groups.length;
    if (focused) hidePicks.querySelector(`input[data-key="${CSS.escape(focused)}"]`)?.focus();

    const total = names.length;
    const ownHidden = s.levellingHidden.length;
    const typeLabels = s.defences.filter((d) => h.defences.includes(d.id)).map((d) => d.label);
    hideNow.replaceChildren(
      ...(h.by === "none"
        ? ["Nothing is hidden: while levelling, your base filter decides what shows."]
        : h.by === "names"
          ? [h.names.length ? `${h.names.length === 1 ? "1 base is" : `${h.names.length} bases are`} hidden while levelling, white and blue only.` : "Nothing hidden yet: tick the bases to hide while levelling."]
          : !typeLabels.length
            ? ["Nothing hidden yet: tick the armour types to hide while levelling."]
            : [
                `Hiding white and blue armour of ${typeLabels.length === 1 ? "this type" : "these types"} while levelling: `,
                ...defenceList(typeLabels),
                `.${ownHidden ? ` ${ownHidden} of your ${total} bases are among them.` : ""}`,
              ]),
    );
  }

  const base = el("select");
  base.id = "filter-base";
  const style = el("select");
  style.id = "filter-style";
  const baseField = field(
    [
      eyebrow("Base filter", "filter-base"),
      infoTip(
        "What is a base filter",
        [
          el("p", "", el("strong", "", "Your build's items are only a small part of what drops. "), "The base filter decides everything else: how currency, gems and other items look, and which low-value drops are hidden. PoEssential's rules come first, so your build's items always show, even where the base filter would hide them."),
          el("p", "", "NeverSink's filter is the one most players use, and it comes with PoEssential (MIT licence). ", el("strong", "", "Stricter hides more"), ": Semi-strict is a good start."),
        ],
        { side: "right", cls: "fb-tip-wide" },
      ),
    ],
    base,
  );
  const styleField = field(
    [eyebrow("Style", "filter-style"), infoTip("About colour styles", [el("p", "", el("strong", "", "How everything that isn't your build's looks"), ": currency, other gear and so on. These are NeverSink's own colour styles, the same ones the FilterBlade website offers."), el("p", "", "The Chaos Orb and Exalted Orb in the preview show the style. Your build's own drops keep the colours under Customize.")], { side: "right" })],
    style,
  );
  const baseRow = el("div", "fb-base", baseField, styleField);

  const fileName = el("input");
  fileName.type = "text";
  fileName.id = "filter-name";
  fileName.maxLength = 60;
  fileName.spellcheck = false;
  fileName.autocomplete = "off";
  const nameField = field(
    [
      eyebrow("Filter name", "filter-name"),
      infoTip("About the filter's name", "The file's name, and what the game lists it as under Options › Game › Item Filter. A filter PoEssential made earlier under another name stays in the folder: delete it there if you don't want it.", { side: "right" }),
    ],
    el("div", "fb-name", fileName, el("span", "fb-ext", ".filter")),
  );

  const folderText = el("span", "fb-folder-text");
  const folderTipText = el("span");
  const locate = el("button", "btn ghost fb-locate", "Change folder");
  locate.type = "button";
  const folderIcon = el("span", "fb-folder-icon");
  const openFolder = el("button", "btn ghost fb-open", "Open folder");
  openFolder.type = "button";
  const folder = el(
    "div",
    "fb-folder",
    folderIcon,
    folderText,
    infoTip("About the filter folder", [el("p", "", folderTipText), el("p", "", "Filters you follow on the Path of Exile website aren't files on your computer, so they can't be used here. Download yours from FilterBlade into this folder, or use NeverSink's.")], { side: "right", up: true }),
    el("span", "fb-folder-btns", openFolder, locate),
  );
  const paneFilter = el("div", "fb-pane", fromField, tiersField, plainField, baseRow, nameField, folder);
  paneFilter.id = "fb-pane-filter";

  // The look of a kind of drop: everything a filter can set on a label.
  const row = (key, ...body) => el("div", "fb-row", key, el("div", "fb-row-v", ...body));
  const rowKey = (text, forId) => {
    const l = el(forId ? "label" : "span", "fb-row-k", text);
    if (forId) l.htmlFor = forId;
    return l;
  };
  /** A colour swatch with what it is now: the automatic choice by name, or the player's own as hex with a Reset. */
  const colourPick = (id, autoText, resetLabel) => {
    const input = el("input");
    input.type = "color";
    input.id = id;
    const text = el("span", "fb-hex");
    const reset = el("button", "btn ghost fb-reset", "Reset");
    reset.type = "button";
    reset.setAttribute("aria-label", resetLabel);
    return {
      input,
      reset,
      nodes: [input, text, reset],
      show(hexValue, auto) {
        if (input.value.toLowerCase() !== hexValue) input.value = hexValue;
        text.textContent = auto ? autoText : hexValue.toUpperCase();
        text.classList.toggle("auto", auto);
        reset.hidden = auto;
      },
    };
  };
  const range = (id, min, max, step = 1) => {
    const i = el("input");
    i.type = "range";
    i.id = id;
    i.min = String(min);
    i.max = String(max);
    i.step = String(step);
    return i;
  };
  const select = (id, label) => {
    const s = el("select");
    s.id = id;
    if (label) s.setAttribute("aria-label", label);
    return s;
  };
  const opt = (value, label) => {
    const x = el("option", "", label);
    x.value = value;
    return x;
  };

  const master = colourPick("filter-colour", "", "Reset the highlight colour to cyan");
  const colourField = row(
    rowKey("Highlight", "filter-colour"),
    ...master.nodes,
    infoTip(
      "About the highlight colour",
      [
        el("p", "", el("strong", "", "The border colour of every item PoEssential highlights"), ", with a dark tint of it behind the name. Each kind of drop below can have its own colours instead."),
        el("p", "", "Beams and minimap icons only come in the game's own eleven colours. Left on Match the border, they take the one nearest the border colour."),
        el("p", "", "White and blue items on your bases get the same colours on a smaller label, without a beam or sound."),
      ],
      { side: "right", cls: "fb-tip-wide" },
    ),
  );
  colourField.classList.add("fb-master");
  const kindTabs = tabs("Which drops to style", KINDS.map(([id, label]) => [id, label]), (id) => showKind(id));
  kindTabs.seg.classList.add("fill", "fb-kinds");
  const lText = colourPick("fb-l-text", "Rarity colour", "Back to the rarity's own text colour");
  const lBorder = colourPick("fb-l-border", "Highlight colour", "Back to the highlight colour");
  const lBg = colourPick("fb-l-bg", "Dark tint", "Back to a dark tint of the border");
  const lBgAlpha = range("fb-l-bga", 0, 255, 5);
  lBgAlpha.setAttribute("aria-label", "How solid the background is");
  lBgAlpha.title = "How solid the background is";
  const lSize = range("fb-l-size", 18, 45);
  const lSizeNow = el("output", "fb-num");
  lSizeNow.htmlFor = "fb-l-size";
  const beamLabel = el("span", "fb-row-k", "Beam");
  beamLabel.id = "fb-l-beam-l";
  const lBeam = el("div", "seg fill small fb-beam-seg");
  lBeam.setAttribute("role", "group");
  lBeam.setAttribute("aria-labelledby", "fb-l-beam-l");
  const beamBtns = [
    ["off", "Off", "No beam"],
    ["temp", "On drop", "A beam only as the item drops"],
    ["on", "Always", "A beam for as long as the item lies there"],
  ].map(([value, text, label]) => {
    const b = el("button", "seg-btn", text);
    b.type = "button";
    b.dataset.beam = value;
    b.title = label;
    b.setAttribute("aria-label", label);
    return b;
  });
  lBeam.append(...beamBtns);
  const lHue = select("fb-l-hue");
  const lIcon = select("fb-l-icon");
  const lIconSize = select("fb-l-icon-size", "Map icon size");
  lIconSize.append(opt("0", "Large"), opt("1", "Medium"), opt("2", "Small"));
  const lSound = select("fb-l-sound");
  const lVolume = range("fb-l-volume", 0, 300, 10);
  lVolume.setAttribute("aria-label", "Sound volume");
  lVolume.title = "Sound volume";
  const lReset = el("button", "btn ghost fb-look-reset", "Reset this look");
  lReset.type = "button";
  const lookRows = el(
    "div",
    "fb-rows",
    row(rowKey("Text", "fb-l-text"), ...lText.nodes),
    row(rowKey("Border", "fb-l-border"), ...lBorder.nodes),
    row(rowKey("Background", "fb-l-bg"), ...lBg.nodes, lBgAlpha),
    row(rowKey("Label size", "fb-l-size"), lSize, lSizeNow),
    row(beamLabel, lBeam),
    row(rowKey("Beam and icon", "fb-l-hue"), lHue),
    row(rowKey("Map icon", "fb-l-icon"), lIcon, lIconSize),
    row(rowKey("Drop sound", "fb-l-sound"), lSound, lVolume),
  );
  lHue.title = "The game colour of the beam and the minimap icon";
  const paneLook = el("div", "fb-pane fb-look", colourField, kindTabs.seg, lookRows, el("div", "fb-look-foot", lReset));
  paneLook.id = "fb-pane-look";
  paneLook.hidden = true;

  const create = el("button", "btn primary fb-create", "Create loot filter");
  create.type = "button";
  const status = el("p", "fb-status");
  status.setAttribute("role", "status");
  const howTo = el("button", "btn ghost fb-how", "How to turn it on");
  howTo.type = "button";
  const howName = el("strong");
  const howTip = el(
    "span",
    "has-tip fb-how-wrap",
    howTo,
    el("span", "tip right up", "In game: ", howName, ". After you change your build, create it again here and press ", el("strong", "", "Reload"), " next to the filter list."),
  );
  howTip.lastChild.setAttribute("role", "tooltip");
  howTip.lastChild.id = "fb-how-tip";
  howTo.setAttribute("aria-describedby", "fb-how-tip");
  const go = el("div", "fb-go", create, el("div", "fb-go-row", status, howTip));

  const sideH = el("h2", "", "Settings");
  sideH.id = "fb-side-h";
  const sideTabs = tabs("Settings", [["filter", "Filter"], ["look", "Customize"]], (id) => showSide(id));
  sideTabs.seg.classList.add("fill", "fb-side-tabs");
  const sideBody = el("div", "plate-body fb-side-body", sideTabs.seg, paneFilter, paneLook, go);
  const side = el("section", "plate fb-side", el("header", "plate-head", sideH), sideBody);
  side.setAttribute("aria-labelledby", "fb-side-h");

  // One hover card for every base name on the page: its level, what it needs and its stats.
  const card = el("div", "fb-card");
  card.hidden = true;
  card.setAttribute("role", "tooltip");
  card.id = "fb-card";

  root.classList.add("fb-root");
  root.replaceChildren(el("div", "fb-grid", hero, side), card);

  // ---- which part shows
  function showHero(id) {
    const picking = id === "bases";
    heroTabs.show(id);
    hero.classList.toggle("picking", picking);
    picker.hidden = !picking;
    if (picking) renderPicker(true);
  }
  function showSide(id) {
    sideTabs.show(id);
    paneFilter.hidden = id !== "filter";
    paneLook.hidden = id !== "look";
    side.classList.toggle("looking", id === "look");
  }
  function showKind(id) {
    kind = id;
    kindTabs.show(id);
    if (state) renderLook();
  }
  heroTabs.show("scene");
  sideTabs.show("filter");
  kindTabs.show(kind);

  // ---- the looks: the scene and the controls follow a picker while it is dragged; saved when it closes
  function applyLooks(looks) {
    looksNow = looks;
    renderLook();
    renderLegend();
    renderScene(state);
  }
  function renderLook() {
    const o = state.options;
    const own = o.looks[kind] ?? {};
    const l = looksNow[kind];
    const custom = (key) => own[key] !== undefined || dragging === key;
    lText.show(l.text, !custom("text"));
    lBorder.show(l.border, !custom("border"));
    lBg.show(l.bg, !custom("bg"));
    lBgAlpha.value = String(l.bgAlpha);
    lSize.value = String(l.size);
    lSizeNow.textContent = String(l.size);
    for (const b of beamBtns) b.setAttribute("aria-pressed", String(b.dataset.beam === l.beam));
    const auto = state.palette.colours.find((c) => c[0] === l.hue);
    // Default: the game colour nearest the border, named so it's clear what it is.
    lHue.replaceChildren(opt("", `Match the border${own.hue ? "" : ` (${auto?.[0] ?? l.hue})`}`), ...state.palette.colours.map((c) => opt(c[0], c[0])));
    lHue.value = own.hue ?? "";
    lIcon.replaceChildren(opt("none", "None"), ...state.palette.shapes.map((s) => opt(s, shapeLabel(s))));
    lIcon.value = l.icon;
    lIconSize.value = String(l.iconSize);
    lIconSize.disabled = l.icon === "none";
    lSound.replaceChildren(opt("0", "None"), ...Array.from({ length: state.palette.limits.sounds }, (_, i) => opt(String(i + 1), `Sound ${i + 1}`)));
    lSound.value = String(l.sound);
    lVolume.value = String(l.volume);
    lVolume.disabled = !l.sound;
    lReset.hidden = !Object.keys(own).length;
  }
  function renderLegend() {
    legendKeys.replaceChildren(
      ...KINDS.filter(([id]) => looksNow[id].icon !== "none").map(([id, , one]) => {
        const s = shape(looksNow[id].icon);
        s.style.fill = `rgb(${looksNow[id].hueRgb.join(" ")})`;
        return el("span", "fb-key", s, one);
      }),
    );
  }
  function showMaster(value) {
    const h = validHex(value);
    master.show(h, false);
    master.reset.hidden = h === DEFAULT_COLOUR;
    view.style.setProperty("--hl", rgbOf(h).join(" "));
  }
  let previewSeq = 0;
  async function preview(patch) {
    const seq = ++previewSeq;
    const looks = await api.previewFilterLooks(patch);
    // A later drag step, or a save, already drew something newer.
    if (seq === previewSeq && looks) applyLooks(looks);
  }

  // ---- render from main's state
  function render(s) {
    state = s;
    previewSeq++;
    dragging = undefined;
    const o = s.options;
    const p = s.plan;
    const g = game();
    fromGuide.input.checked = o.fromGuide;
    fromChar.input.checked = o.fromCharacter;
    sourceNow.textContent = s.sourceLabel;
    buildTiers(s.maxTiers);
    for (const b of tierBtns) {
      const n = Number(b.dataset.n);
      const picked = b.dataset.side === "off" ? !o.tiersBelow && !o.tiersAbove : (b.dataset.side === "below" ? o.tiersBelow : o.tiersAbove) === n;
      b.setAttribute("aria-pressed", String(picked));
      // The steps between Off and the picked one are covered too.
      b.classList.toggle("in", b.dataset.side !== "off" && n < (b.dataset.side === "below" ? o.tiersBelow : o.tiersAbove));
    }
    tiersNow.textContent = !o.tiersBelow && !o.tiersAbove ? "" : [o.tiersBelow && `${o.tiersBelow} weaker`, o.tiersAbove && `${o.tiersAbove} stronger`].filter(Boolean).join(", ");
    // The example matches the game: PoE2's bases, PoE1's.
    tiersTipText.textContent =
      g.id === "poe2"
        ? "For example, with a Silk Robe in your build, −1 adds Bone Raiment and +1 adds Keth Raiment. Runeforged bases only go with Runeforged ones. Rings, amulets and belts have no similar bases: only the exact one lights up."
        : "For example, with a Vaal Regalia in your build, −1 adds Widowsilk Robe. Rings, amulets and belts have no similar bases: only the exact one lights up.";
    for (const b of plainBtns) b.setAttribute("aria-pressed", String(b.dataset.plain === o.plain));
    plainNow.textContent = {
      levelling: `White and blue items on your bases light up while levelling (areas below level ${s.mapsAreaLevel}), and in maps from item level 82.`,
      crafting: "White and blue items on your bases light up only in maps, from item level 82. While levelling, your base filter decides, unless you hide them below.",
      always: "White and blue items on your bases light up everywhere, whatever their item level.",
    }[o.plain] ?? "";
    renderHide(s);
    plainTipText.replaceChildren(
      el("strong", "", "Levelling and crafting"),
      `: while levelling (the campaign, areas below level ${s.mapsAreaLevel}), and in maps from item level 82. `,
      el("strong", "", "Crafting only"),
      ": only in maps, from item level 82. While levelling, your base filter decides, as for any other drop. ",
      el("strong", "", "Always"),
      ": everywhere, whatever their item level.",
    );
    plainNote.textContent =
      o.plain === "always"
        ? "White and blue items on your bases show everywhere, with a smaller label and no beam or sound."
        : o.plain === "crafting"
          ? "White and blue items on your bases show in maps from item level 82, with a smaller label and no beam or sound. While levelling, your base filter decides. Change this under Filter."
          : "White and blue items on your bases show while levelling, and in maps from item level 82, with a smaller label and no beam or sound. Change this under Filter.";
    showMaster(o.colour);

    // Base filter: NeverSink's (included) and the player's own filters in the game's folder.
    const included = el("optgroup", "", ...s.bundled.map((b) => opt(b.id, `NeverSink · ${b.label.replace(/^NeverSink's filter: /, "")}`)));
    included.label = "Included: NeverSink's filter";
    const groups = [included];
    if (s.files.length) {
      const own = el("optgroup", "", ...s.files.map((f) => opt(f, f.replace(/\.filter$/i, ""))));
      own.label = "Your filters";
      groups.push(own);
    }
    base.replaceChildren(...groups);
    if (![...base.options].some((x) => x.value === o.base)) base.append(opt(o.base, `${o.base} (not found)`));
    base.value = o.base;
    // Colour style: only for the included filters, and only where the game bundles more than one.
    const styled = s.styles.length > 1 && s.bundled.some((b) => b.id === o.base);
    styleField.hidden = !styled;
    baseRow.classList.toggle("one", !styled);
    style.replaceChildren(...s.styles.map((x) => opt(x.id, x.label)));
    style.value = o.style;
    if (document.activeElement !== fileName) fileName.value = o.fileName;
    howName.textContent = `Options › Game › Item Filter › ${o.fileName}`;

    // Folder: quiet when it's right, a clear warning when it isn't.
    const where = `My Games › ${g.filterFolder}`;
    folder.classList.toggle("bad", !s.folderLooksRight);
    folderIcon.replaceChildren(svg(s.folderLooksRight ? "folder" : "warn", "icon sm"));
    folderText.replaceChildren(...(s.folderLooksRight ? ["Own filters from ", el("span", "note", where)] : [el("strong", "", "Game folder not found")]));
    folderTipText.textContent = s.folderLooksRight
      ? `Filters in ${s.folder} appear in the base filter list, and ${s.outputFile} is saved there.`
      : `${g.name}'s folder wasn't found at ${s.folder}. Pick it (${g.folderHint ?? `Documents › My Games › ${g.filterFolder}`}).`;
    locate.classList.toggle("ghost", s.folderLooksRight);
    locate.classList.toggle("sm", !s.folderLooksRight);

    // Create, and what happened last.
    const nothing = !p.exact.length && !p.uniques.length;
    create.disabled = nothing;
    if (s.message) {
      status.className = `fb-status ${s.message.tone}`;
      // Success: the first sentence ("Saved PoEssential.filter.") shows, the rest (how to turn it
      // on, which the How-to tip also says) sits in a tooltip. Errors show in full.
      const text = s.message.text;
      const cut = s.message.tone === "ok" ? text.indexOf(". In game") : -1;
      status.replaceChildren(
        svg(s.message.tone === "ok" ? "check" : "warn", "icon sm"),
        el("span", "", cut > 0 ? text.slice(0, cut + 1) : text),
        ...(cut > 0 ? [infoTip("More about the saved filter", text.slice(cut + 2), { side: "right", up: true, cls: "fb-more" })] : []),
      );
    } else {
      status.className = "fb-status";
      status.replaceChildren(s.lastAt ? `Last created ${new Date(s.lastAt).toLocaleString()}` : "Not created yet");
    }

    renderCounts(s);
    renderList(s);
    applyLooks(s.looks);
    if (!picker.hidden) renderPicker();
  }

  function renderCounts(s) {
    const p = s.plan;
    const n = (num, cls, word) => el("span", "fb-count", el("b", cls, String(num)), word);
    const parts = [n(p.uniques.length, "unique", "uniques"), n(p.exact.length, "", "bases"), n(p.similar.length, "", "similar")];
    if (p.unknown.length) {
      const sk = el("span", "fb-skipped", svg("warn", "icon sm"), `${p.unknown.length} skipped`);
      sk.tabIndex = 0;
      const tip = el("span", "tip right", "Not real base types, so a filter can't use them: ", el("strong", "", p.unknown.join(", ")), ".");
      tip.setAttribute("role", "tooltip");
      tip.id = "fb-skipped-tip";
      sk.setAttribute("aria-describedby", tip.id);
      parts.push(el("span", "has-tip", sk, tip));
    }
    counts.replaceChildren(...parts);
    const total = p.uniques.length + p.exact.length + p.similar.length;
    seeAllBtn.firstChild.textContent = `See all ${total}`;
    seeAllBtn.disabled = !total && !p.unknown.length;
    if (seeAllBtn.disabled) closeAll();
  }

  const levelOf = (name) => byName.get(name)?.lv ?? 0;
  /** By item level, then name: how every list of bases here is ordered. */
  const byLevel = (a, b) => levelOf(a) - levelOf(b) || a.localeCompare(b);

  function renderList(s) {
    const p = s.plan;
    const o = s.options;
    /** A name that opens the base's card on hover or keyboard focus. */
    const chip = (cls, baseName, ...content) => {
      const li = el("li", cls, ...content);
      li.dataset.base = baseName;
      li.tabIndex = 0;
      li.setAttribute("aria-describedby", "fb-card");
      return li;
    };
    const lv = (name) => (byName.has(name) ? el("span", "fb-lv", String(levelOf(name))) : undefined);
    const group = (title, items, empty) => [el("p", "fb-eyebrow", `${title} · ${items.length}`), items.length ? el("ul", "fb-chips", ...items) : el("p", "fb-none", empty)];
    const picked = new Set(p.picked);
    allBody.replaceChildren(
      el("p", "fb-from", `From ${s.sourceLabel}. Bases are in item level order: hover one for its stats.`),
      ...group("Build uniques", p.uniques.map((u) => chip("u", u.base, u.name, " ", el("span", "dim", u.base))), "None."),
      ...group("Build bases", [...p.exact].sort(byLevel).map((n) => chip(`b${picked.has(n) ? " mine" : ""}`, n, lv(n), n)), "None: import a guide, add a character or pick bases."),
      ...group("Similar bases", [...p.similar].sort(byLevel).map((n) => chip("s", n, lv(n), n)), o.tiersBelow || o.tiersAbove ? "None for these bases." : "Off."),
      ...(p.unknown.length ? [el("p", "fb-none", svg("warn", "icon sm"), `Not real base types, left out: ${p.unknown.join(", ")}.`)] : []),
      ...(p.uniques.length ? [el("p", "fb-none", "Filters can't tell uniques apart by name, so other uniques on the same bases light up too.")] : []),
    );
  }

  // ---- the base picker
  /** How the plan treats a base: "build", "mine" (picked by hand), "similar", "off" (switched off by hand) or "". */
  function baseState(name, sets) {
    if (sets.picked.has(name)) return "mine";
    if (sets.exact.has(name)) return "build";
    if (sets.similar.has(name)) return "similar";
    return sets.skipped.has(name) ? "off" : "";
  }
  const STATE_TAG = { build: "build", mine: "picked", similar: "similar", off: "off" };
  const STATE_SAYS = { build: "Your build uses it", mine: "Picked by you", similar: "Similar to a build base", off: "Switched off by you" };
  const planSets = () => ({ exact: new Set(state.plan.exact), similar: new Set(state.plan.similar), picked: new Set(state.plan.picked), skipped: new Set(state.plan.skipped) });

  function renderPicker(first) {
    if (!state || !catalogue) return;
    const p = state.plan;
    const sets = planSets();
    const shown = p.exact.length + p.similar.length + p.skipped.length;
    // The first look is at what's highlighted now; with nothing yet, at the first item type.
    if (first && !pick.cls) pick.cls = shown ? "__on" : (catalogue.classes[0]?.id ?? "");
    if (pick.cls === "__on" && !shown) pick.cls = catalogue.classes[0]?.id ?? "";

    const groups = ["Armour", "Weapons", "Jewellery"].map((name) => {
      const g = el("optgroup", "", ...catalogue.classes.filter((c) => c.group === name).map((c) => opt(c.id, c.name)));
      g.label = name;
      return g;
    });
    pClass.replaceChildren(...(shown ? [opt("__on", `Highlighted now (${p.exact.length + p.similar.length})`)] : []), ...groups);
    pClass.value = pick.cls;
    const cls = catalogue.classes.find((c) => c.id === pick.cls);
    const inClass = catalogue.rows.filter((b) => b.gear && b.c === pick.cls);
    const defs = DEFENCES.filter(([tag]) => inClass.some((b) => b.def === tag));
    if (!defs.some(([tag]) => tag === pick.def)) pick.def = "";
    pDef.replaceChildren(opt("", "Any defence"), ...defs.map(([tag, label]) => opt(tag, label)));
    pDef.value = pick.def;
    const q = pick.q.trim().toLowerCase();
    pDef.hidden = cls?.group !== "Armour" || defs.length < 2 || !!q;
    pClass.disabled = !!q;
    pClear.hidden = !state.options.extra.length && !state.options.skipped.length;

    // A search looks through every item type; otherwise the picked type (and defence).
    let rows;
    if (q) rows = catalogue.rows.filter((b) => b.gear && b.n.toLowerCase().includes(q));
    else if (pick.cls === "__on") rows = [...p.exact, ...p.similar, ...p.skipped].map((n) => byName.get(n) ?? { n, c: "", lv: 0 }).sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n));
    else rows = inClass.filter((b) => !pick.def || b.def === pick.def);
    const MOST = 400;
    const mixed = !!q || pick.cls === "__on";
    const focused = pList.contains(document.activeElement) ? document.activeElement.closest("[data-base]")?.dataset.base : undefined;
    const top = pList.scrollTop;
    pList.replaceChildren(
      ...rows.slice(0, MOST).map((b) => {
        const st = baseState(b.n, sets);
        const box = el("input");
        box.type = "checkbox";
        box.checked = st === "build" || st === "mine" || st === "similar";
        box.setAttribute("aria-describedby", "fb-card");
        const stats = baseStats(b).filter(([k]) => k !== "Attacks per second" && k !== "Critical chance");
        const line = el(
          "label",
          `fb-b ${st}`,
          box,
          el("span", "fb-b-n", el("span", "fb-b-name", b.n), st ? el("span", `fb-tag ${st}`, STATE_TAG[st]) : undefined, mixed && b.c ? el("span", "fb-b-c", catalogue.names[b.c] ?? b.c) : undefined),
          el("span", "fb-b-lv", b.lv ? String(b.lv) : "–"),
          // Jewellery has no numbers of its own: its implicit says what it is.
          el("span", "fb-b-st", ...(stats.length ? stats.map(([k, v]) => el("span", "", el("i", ATTR_OF[k] ? `attr-${ATTR_OF[k]}` : "", SHORT[k]), ` ${v}`)) : b.i?.length ? [el("span", "imp", b.i.join(", "))] : [])),
          el("span", "fb-b-rq", ...(baseNeeds(b) ? baseNeedsNodes(b) : ["–"])),
        );
        line.dataset.base = b.n;
        line.dataset.card = "side";
        line.setAttribute("role", "listitem");
        return line;
      }),
    );
    if (first) pList.scrollTop = 0;
    else pList.scrollTop = top;
    if (focused) [...pList.querySelectorAll("[data-base]")].find((x) => x.dataset.base === focused)?.querySelector("input")?.focus({ preventScroll: true });
    watchScroll(pList);
    const more = rows.length > MOST ? ` Showing the first ${MOST} of ${rows.length}: narrow the search.` : "";
    pNote.textContent = !rows.length
      ? q
        ? "No base has that in its name."
        : "No bases here."
      : `${rows.length} base${rows.length === 1 ? "" : "s"}, lowest item level first. Tick one to highlight it like your build's own; untick one to leave it out.${more}`;
  }

  /** Draws a sample of the plan on the ground, each drop the way the filter's blocks show it. */
  function renderScene(s) {
    const p = s.plan;
    const g = game();
    const L = looksNow;
    const drops = [];
    const add = (spot, of, name, cap, rule, opts = {}) => drops.push({ spot, of, name, cap, rule, ...opts });
    const uBases = [...new Map(p.uniques.map((u) => [u.base, u])).values()];
    const first = (list) => [...list].sort(byLevel);
    const exact = first(p.exact);
    const similar = first(p.similar);
    if (uBases[0]) add("unq1", "unique", uBases[0].base, "Build unique", `${uBases[0].name} (${uBases[0].base}): ${traits(L.unique)}.`);
    if (exact[0]) add("rare1", "base", exact[0], "Build base", `A rare ${exact[0]}: ${traits(L.base)}.`);
    if (similar[0]) add("sim", "similar", similar[0], "Similar base", `A rare ${similar[0]}: ${traits(L.similar)}.`);
    // The rest only shows when there's room (see filter.css: .minor steps out of short scenes).
    if (uBases[1]) add("unq2", "unique", uBases[1].base, "Build unique", `${uBases[1].name} (${uBases[1].base}): ${traits(L.unique)}.`, { minor: true });
    if (exact[1]) add("rare2", "base", exact[1], "Build base", `A rare ${exact[1]}: ${traits(L.base)}.`, { minor: true });
    const plain = exact[2] ?? exact[0];
    if (plain) add("nrm", "base", plain, "Build base, white or blue", `A white or blue ${plain}: ${({ always: "shows everywhere", crafting: "shows in maps from item level 82; while levelling, your base filter decides" })[state.options.plain] ?? "shows while levelling, and in maps from item level 82"}.`, { minor: true, plain: true });
    const used = new Set([...p.exact, ...p.similar, ...p.uniques.map((u) => u.base)]);
    const junk = (JUNK[g.id] ?? JUNK.poe1).find((n) => !used.has(n));
    if (drops.length && junk) add("junk", "", junk, "Junk: hidden by base filter", "Low-value drops are up to your base filter. At the strictness you picked, this one is hidden.", { minor: true });
    // Everything else follows the base filter and its Style: two common drops show that look.
    const styled = s.styles.length > 1 && s.bundled.some((b) => b.id === s.options.base);
    const styleName = styled ? s.styles.find((x) => x.id === s.options.style)?.label : undefined;
    if (drops.length) {
      for (const [i, b] of (s.baseSamples ?? []).entries()) {
        add(`base${i + 1}`, "", b.name, styleName ? `Base filter · ${styleName}` : "Base filter", `${b.name}, as the base filter shows it${styleName ? ` in the ${styleName} style` : ""}. Your build's own drops keep the looks you set under Customize.`, { minor: i > 0, sample: b });
      }
    }

    if (!drops.length) {
      const neither = !s.options.fromGuide && !s.options.fromCharacter;
      ground.setAttribute("aria-label", "Nothing to highlight yet");
      ground.replaceChildren(
        el(
          "div",
          "fb-empty",
          svg("maybe", "icon lg"),
          el("p", "fb-empty-h", "Nothing to highlight yet"),
          el("p", "", neither ? "Tick The guide's gear or My character's gear, or pick bases yourself." : "Import a guide or add a character in the bar above, or pick bases yourself."),
        ),
      );
      return;
    }
    const kinds = KINDS.map(([id]) => id).filter((id) => drops.some((d) => d.of === id));
    ground.setAttribute("aria-label", `Preview of the ground: ${drops.map((d) => `${d.name}, ${d.cap.toLowerCase()}`).join("; ")}; and the minimap icons.`);
    ground.replaceChildren(
      ...drops.map((d) => {
        const spot = SPOTS[d.spot];
        const look = d.of ? (d.plain ? L[d.of].plain : L[d.of]) : undefined;
        const label = el("span", `gl${d.of || d.sample ? "" : " gone"}`, d.name);
        if (d.sample) {
          const b = d.sample;
          label.style.fontSize = `${((b.size ?? 32) * 0.366).toFixed(2)}px`;
          label.style.color = rgbaCss(b.text) ?? "#d8d4cc";
          label.style.borderColor = rgbaCss(b.border) ?? "transparent";
          label.style.background = b.bg ? `linear-gradient(${rgbaCss(b.bg)}, ${rgbaCss(b.bg)}), #000` : "rgb(0 0 0 / 0.72)";
        }
        if (look) {
          // 45 is the game's biggest label: the scene draws it at about 16.5px.
          label.style.fontSize = `${(look.size * 0.366).toFixed(2)}px`;
          // Normal and magic items keep the game's own text colour unless the player picked one.
          label.style.color = look.text ?? "#d8d4cc";
          label.style.borderColor = rgba(look.border, look.borderAlpha);
          label.style.background = look.bg ? `linear-gradient(${rgba(look.bg, look.bgAlpha)}, ${rgba(look.bg, look.bgAlpha)}), #000` : "rgb(0 0 0 / 0.72)";
        }
        const sampleBeam = d.sample?.beam ? state.palette.colours.find((c) => c[0] === d.sample.beam) : undefined;
        const beam = look && !d.plain && look.beam !== "off" ? el("span", `beam${look.beam === "temp" ? " temp" : ""}`) : sampleBeam ? el("span", "beam") : undefined;
        // A drop is a button: it opens that kind's look. Junk isn't ours to style.
        const node = el(d.of ? "button" : "div", `drop${d.minor ? " minor" : ""}`, beam, label, el("span", "cap", d.cap));
        if (d.of) {
          node.type = "button";
          node.setAttribute("aria-label", `${d.rule} Change how ${kindName(d.of).toLowerCase()}s look.`);
          node.addEventListener("click", () => {
            showSide("look");
            showKind(d.of);
          });
        }
        node.style.left = `${spot.left}%`;
        node.style.top = `${spot.top}%`;
        if (beam) {
          node.style.setProperty("--beam", (look ? look.hueRgb : sampleBeam.slice(1)).join(" "));
          node.style.setProperty("--bh", `${spot.beam ?? 12}cqh`);
        }
        node.title = d.rule;
        return node;
      }),
      el("div", "minimap", minimap(kinds, L), el("span", "cap", "Minimap")),
    );
  }

  // ---- the hover card: a base's level, what it needs, its stats and implicits
  function fillCard(target) {
    const name = target.dataset.base;
    const b = byName.get(name);
    const sets = planSets();
    const st = baseState(name, sets);
    const stats = b ? baseStats(b) : [];
    const level = b?.r?.[0] > 1 ? `Level ${b.r[0]}` : "";
    const needs = b && (level || baseNeeds(b)) ? [level, ...(level && baseNeeds(b) ? [" · "] : []), ...(baseNeeds(b) ? baseNeedsNodes(b) : [])].filter(Boolean) : undefined;
    const lines = [
      el("p", "fb-card-h", el("strong", "", name), b ? el("span", "", catalogue.names[b.c] ?? b.c) : undefined),
      ...(b
        ? [
            el("p", "fb-card-lv", "Drops from item level ", el("b", "", String(b.lv || 1))),
            needs ? el("p", "fb-card-rq", "Requires ", ...needs) : undefined,
            stats.length ? el("dl", "fb-card-st", ...stats.flatMap(([k, v]) => [el("dt", "", attrWord(k)), el("dd", "", v)])) : undefined,
            ...(b.i ?? []).map((line) => el("p", "fb-card-imp", line)),
          ]
        : [el("p", "fb-card-rq", "No stats for this base in PoEssential's data.")]),
      st ? el("p", `fb-card-state ${st}`, STATE_SAYS[st]) : undefined,
    ];
    card.replaceChildren(...lines.filter(Boolean));
  }
  function showCard(target) {
    if (!catalogue) return;
    fillCard(target);
    card.hidden = false;
    const r = target.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const fits = (x) => x >= 8 && x + c.width <= window.innerWidth - 8;
    let x = r.left;
    let y = r.bottom + 6;
    // A picker row keeps the rows around it readable: its card opens beside the list.
    if (target.dataset.card === "side" && fits(r.right + 10)) {
      x = r.right + 10;
      y = r.top - 6;
    } else if (y + c.height > window.innerHeight - 8) y = r.top - c.height - 6;
    card.style.left = `${Math.max(8, Math.min(x, window.innerWidth - c.width - 8))}px`;
    card.style.top = `${Math.max(8, Math.min(y, window.innerHeight - c.height - 8))}px`;
  }
  const hideCard = () => {
    card.hidden = true;
  };
  const cardTarget = (e) => (e.target instanceof Element ? e.target.closest("[data-base]") : null);
  root.addEventListener("pointerover", (e) => {
    const t = cardTarget(e);
    if (t) showCard(t);
  });
  root.addEventListener("pointerout", (e) => {
    const t = cardTarget(e);
    if (t && !t.contains(e.relatedTarget)) hideCard();
  });
  root.addEventListener("focusin", (e) => {
    const t = cardTarget(e);
    if (t) showCard(t);
    else hideCard();
  });
  root.addEventListener("focusout", hideCard);
  for (const panel of [allBody, pList]) panel.addEventListener("scroll", hideCard, { passive: true });

  // ---- "See all": a popover with every name, closed by Esc, a click outside or the button
  function openAll() {
    allPop.hidden = false;
    seeAllBtn.setAttribute("aria-expanded", "true");
    watchScroll(allBody);
  }
  function closeAll(focus) {
    if (allPop.hidden) return;
    allPop.hidden = true;
    hideCard();
    seeAllBtn.setAttribute("aria-expanded", "false");
    if (focus) seeAllBtn.focus();
  }
  seeAllBtn.addEventListener("click", () => (allPop.hidden ? openAll() : closeAll()));
  seeAll.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !allPop.hidden) {
      e.stopPropagation();
      closeAll(true);
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!seeAll.contains(e.target)) closeAll();
  });

  // ---- controls
  const setFilter = async (patch) => render(await api.setFilterOptions(patch));
  const lookPatch = (set) => ({ look: { kind, set } });
  /** A control that is dragged (a colour, a slider): the scene follows, and it is saved when let go. */
  const dragged = (input, key, patch) => {
    input.addEventListener("input", () => {
      dragging = key;
      void preview(patch());
    });
    input.addEventListener("change", () => void setFilter(patch()));
  };
  dragged(master.input, "colour", () => ({ colour: master.input.value }));
  master.input.addEventListener("input", () => showMaster(master.input.value));
  master.reset.addEventListener("click", () => void setFilter({ colour: DEFAULT_COLOUR }));
  for (const [ctl, key] of [[lText, "text"], [lBorder, "border"], [lBg, "bg"]]) {
    dragged(ctl.input, key, () => lookPatch({ [key]: ctl.input.value }));
    ctl.reset.addEventListener("click", () => void setFilter(lookPatch({ [key]: null, ...(key === "bg" ? { bgAlpha: null } : {}) })));
  }
  dragged(lBgAlpha, "bgAlpha", () => lookPatch({ bgAlpha: Number(lBgAlpha.value) }));
  dragged(lSize, "size", () => lookPatch({ size: Number(lSize.value) }));
  dragged(lVolume, "volume", () => lookPatch({ volume: Number(lVolume.value) }));
  for (const b of beamBtns) b.addEventListener("click", () => void setFilter(lookPatch({ beam: b.dataset.beam })));
  lHue.addEventListener("change", () => void setFilter(lookPatch({ hue: lHue.value || null })));
  lIcon.addEventListener("change", () => void setFilter(lookPatch({ icon: lIcon.value })));
  lIconSize.addEventListener("change", () => void setFilter(lookPatch({ iconSize: Number(lIconSize.value) })));
  lSound.addEventListener("change", () => void setFilter(lookPatch({ sound: Number(lSound.value) })));
  lReset.addEventListener("click", () => void setFilter({ look: { kind, reset: true } }));

  fromGuide.input.addEventListener("change", () => void setFilter({ fromGuide: fromGuide.input.checked }));
  fromChar.input.addEventListener("change", () => void setFilter({ fromCharacter: fromChar.input.checked }));
  base.addEventListener("change", () => void setFilter({ base: base.value }));
  style.addEventListener("change", () => void setFilter({ style: style.value }));
  // The name is saved when the field is left or Enter is pressed; an empty one goes back to PoEssential.
  fileName.addEventListener("change", async () => {
    await setFilter({ fileName: fileName.value.trim() });
    fileName.value = state.options.fileName;
  });
  fileName.addEventListener("keydown", (e) => {
    if (e.key === "Enter") fileName.blur();
  });
  pClass.addEventListener("change", () => {
    pick.cls = pClass.value;
    pick.def = "";
    renderPicker(true);
  });
  pDef.addEventListener("change", () => {
    pick.def = pDef.value;
    renderPicker(true);
  });
  pSearch.addEventListener("input", () => {
    pick.q = pSearch.value;
    renderPicker(true);
  });
  pList.addEventListener("change", async (e) => {
    const line = e.target.closest?.("[data-base]");
    if (line) render(await api.setFilterBase(line.dataset.base, e.target.checked));
  });
  pClear.addEventListener("click", async () => render(await api.clearFilterPicks()));
  create.addEventListener("click", async () => {
    create.disabled = true;
    render(await api.writeFilter());
  });
  openFolder.addEventListener("click", async () => render(await api.openFilterFolder()));
  locate.addEventListener("click", async () => render(await api.locateFilterFolder()));

  async function activate() {
    const id = game().id;
    if (catalogueGame !== id) {
      catalogue = await api.filterBases();
      catalogueGame = id;
      byName = new Map(catalogue.rows.map((b) => [b.n, b]));
      pick.cls = pick.def = "";
    }
    render(await api.filterState());
  }
  return { activate };
}
