// Loot filter tab, two halves: on the left the build's items (what stands out, and how), on the right
// everything else (what the main filter does with it), and below them the file. The build's drops are
// drawn from the looks lootFilter.ts resolves, the others from the main filter's own text
// (filterExamples.ts), so both match the file. The panels keep their size whatever is picked or opened.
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

/** The three kinds of drop the filter styles: [id, tab label]. */
const KINDS = [
  ["unique", "Build uniques"],
  ["base", "Build bases"],
  ["similar", "Similar bases"],
];
const kindName = (id) => (KINDS.find((k) => k[0] === id)?.[1] ?? id).toLowerCase();
/** The rarities a base's look can be picked for: [the filter's name, button]. Magic and normal items copy the rare look until theirs is changed. */
const LOOK_RARITIES = [["Rare", "Rare"], ["Magic", "Blue"], ["Normal", "White"]];
/** The look of a kind and rarity, as lootFilter.ts's LOOK_KINDS names it: "base", "baseMagic"... */
const lookKey = (kind, rarity) => (kind === "unique" || rarity === "Rare" ? kind : kind + rarity);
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

/** Item types whose icon isn't the weapon one, by item class. */
const TYPE_ICON = {
  Helmet: "helmet", "Body Armour": "body", Gloves: "gloves", Boots: "boots", Belt: "belt", Ring: "ring", Amulet: "amulet", UtilityFlask: "charm",
  Bow: "bow", Crossbow: "bow", Quiver: "quiver", Focus: "jewel", Shield: "shield", TowerShield: "shield", Targe: "shield", CrestShield: "shield", Buckler: "shield",
};
/** The order item types come in when a list has several, by their group. */
const TYPE_GROUPS = ["Weapons", "Off-hand", "Armour", "Jewellery", "Other"];

/** Each defence and attribute goes with a colour: Strength and Armour red, Dexterity and Evasion green, Intelligence and Energy Shield blue. */
const ATTR_OF = { Armour: "str", Str: "str", Strength: "str", Evasion: "dex", Dex: "dex", Dexterity: "dex", "Energy Shield": "int", "Energy shield": "int", Int: "int", Intelligence: "int" };
/** A defence or attribute name in its colour (plain text for anything else). */
const attrWord = (word) => (ATTR_OF[word] ? el("span", `attr-${ATTR_OF[word]}`, word) : word);
/** "Armour + Energy Shield" as coloured names with the " + " between them. */
const defenceName = (label) => label.split(" + ").flatMap((w, i) => (i ? [" + ", attrWord(w)] : [attrWord(w)]));
/** Names in a list ("A, B and C"), each in its colour. */
const defenceList = (labels) => labels.flatMap((l, i) => [...(i ? [i === labels.length - 1 ? " and " : ", "] : []), ...defenceName(l)]);

const rgbaCss = (c) => (c ? `rgb(${c[0]} ${c[1]} ${c[2]} / ${((c[3] ?? 255) / 255).toFixed(2)})` : undefined);
/** The game's own text colours, for what a filter leaves alone. */
const RARITY_TEXT = { Normal: "#c8c8c8", Magic: "#8888ff", Rare: "#ffff77", Unique: "#af6025" };
/** The rarities to highlight, by what players call them: [the filter's name, chip label]. */
const RARITY_CHIPS = [["Normal", "White"], ["Magic", "Blue"], ["Rare", "Rare"], ["Unique", "Unique"]];
/** The white and blue ones among the rarities picked, in words: "White and blue", "Blue" or "" (`or` for one item: "White or blue"). */
const plainWords = (rarities, joint = "and") => ["Normal", "Magic"].filter((r) => rarities.includes(r)).map((r, i) => (r === "Normal" ? "White" : i ? "blue" : "Blue")).join(` ${joint} `);
/** The part of the plan that lights up with the rarities picked: charms are only ever white or blue. */
function litPlan({ plan: p, options: { rarities } }) {
  const plain = !!plainWords(rarities);
  const gear = plain || rarities.includes("Rare");
  return {
    uniques: rarities.includes("Unique") ? p.uniques : [],
    exact: p.exact.filter((n) => (p.charms.includes(n) ? plain : gear)),
    charms: plain ? p.charms : [],
    similar: gear ? p.similar : [],
  };
}
/** 45 is the game's biggest label: the page draws it at about 16.5px. */
const labelSize = (size) => `${(size * 0.366).toFixed(2)}px`;
/** The game's three map icon sizes (0 large, 1 medium, 2 small), as the page draws them. */
const ICON_PX = [18, 13, 9];
const ICON_SIZES = ["large", "medium", "small"];
/** A map icon as big as the filter makes it, next to the others. In a slot of one width: another size moves nothing. */
function mapIcon(name, size, colour) {
  const s = shape(name);
  s.setAttribute("viewBox", "2 2 20 20");
  s.style.width = s.style.height = `${ICON_PX[size] ?? ICON_PX[1]}px`;
  s.style.fill = colour;
  return el("span", "fb-mi", s);
}
/** A small made-up minimap, tall or (where that doesn't fit) wide: its size, its floor and walls, and where icons go. */
const MAPS = {
  tall: {
    box: "0 0 128 184",
    floor: "M12 16h42v-8h28v14h34v32h-16v30h16v42h-14v34h-28v14H48v-14H14v-34h12V96H12V68h14V42H12z",
    wall: "M44 50h26v18H44zM42 104h34v10H42z",
    spots: [[66, 34], [35, 60], [85, 70], [56, 88], [92, 112], [28, 84], [62, 130], [96, 44], [28, 30], [90, 146], [30, 150], [66, 164]],
  },
  wide: {
    box: "0 0 110 86",
    floor: "M4 12h32V4h38v8h32v28h-8v14h8v28H64v-6H46v6H4V54h8V40H4z",
    wall: "M46 36h18v10H46z",
    spots: [[20, 26], [55, 18], [90, 26], [32, 46], [78, 46], [18, 68], [54, 62], [90, 68]],
  },
};
/** The icons of `drops` on it, as big as in the list: where players see the sizes in the game. */
function miniMap(layout, drops, colourOf) {
  const { box, floor, wall, spots } = MAPS[layout];
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", box);
  s.setAttribute("class", `fb-map-${layout}`);
  const add = (d, cls) => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", cls);
    s.append(p);
    return p;
  };
  add(floor, "fb-map-floor");
  add(wall, "fb-map-wall");
  drops.slice(0, spots.length).forEach(({ icon }, k) => {
    const px = ICON_PX[icon.size] ?? ICON_PX[1];
    const [x, y] = spots[k];
    const p = add(SHAPES[icon.shape] ?? SHAPES.Diamond, "fb-map-icon");
    p.setAttribute("transform", `translate(${x - px / 2} ${y - px / 2}) scale(${px / 20}) translate(-2 -2)`);
    p.style.fill = colourOf(icon);
  });
  return s;
}
/** NeverSink's strictness without the "NeverSink's filter: " in front. */
const strictnessName = (label) => label.replace(/^NeverSink's filter: /, "");
/** A long file name, short enough that a list doesn't grow past its panel. */
const shortName = (name, most = 44) => (name.length > most ? `${name.slice(0, most - 1)}…` : name);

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
  const parts = [[str, "Str"], [dex, "Dex"], [int, "Int"]].filter(([n]) => n).map(([n, a], i) => [i ? `${n}` : el("span", "fb-n", String(n)), " ", attrWord(a)]);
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
  /** The rarity whose look is open, for bases; one that isn't highlighted gives way (see rarityNow). */
  let rarity = "Rare";
  /** A look control that is being dragged: it reads as the player's own before it is saved. */
  let dragging;
  const pick = { cls: "", def: "", q: "" };
  /** Which bases came after the build's own in the grouped list: kept while it is open, so a row stays put when it is ticked. */
  let after = new Map();
  /** What the left half shows under the drops: the settings, the base list or the looks. */
  let mode = "main";
  /** The same for the right half: its settings, or how everything else looks. */
  let restMode = "main";
  /** The last state drawn, to tell whether a refresh has anything new. */
  let drawn = "";
  /** What the last change of main filter hid or showed among the examples, per area. */
  let moved = {};
  /** Where the examples on the right drop. */
  let area = "maps";
  /** The base that was just switched off with the similar ones it brought, for the note and its Undo. */
  let leftOut;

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

  /** Text in a live region, only when it differs: a screen reader reads it again each time it is set. */
  const say = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  const button = (cls, ...content) => {
    const b = el("button", cls, ...content);
    b.type = "button";
    return b;
  };
  const opt = (value, label, title) => {
    const x = el("option", "", label);
    x.value = value;
    if (title && title !== label) x.title = title;
    return x;
  };
  const select = (id, label) => {
    const s = el("select");
    s.id = id;
    if (label) s.setAttribute("aria-label", label);
    return s;
  };
  /** A setting: its name (a label for its control when `forId` is given), a tip if it needs one, and the control. */
  const field = (name, forId, tip, ...body) => {
    const l = el(forId ? "label" : "span", "fb-label", name);
    if (forId) l.htmlFor = forId;
    return { label: l, node: el("div", "fb-field", el("div", "fb-field-k", l, tip), ...body) };
  };

  // ---- left: the build's items
  const counts = el("div", "fb-counts");
  const seeAllBtn = button("btn sm fb-see", "See all", svg("chevron", "icon sm fb-chev"));
  seeAllBtn.setAttribute("aria-expanded", "false");
  seeAllBtn.setAttribute("aria-controls", "fb-all");
  seeAllBtn.setAttribute("aria-haspopup", "dialog");
  const allBody = el("div", "fb-all-body scroll-panel");
  const allPop = el("div", "fb-all", allBody);
  allPop.id = "fb-all";
  allPop.hidden = true;
  allPop.setAttribute("role", "dialog");
  allPop.setAttribute("aria-label", "Everything that stands out");
  const seeAll = el("div", "fb-see-wrap", seeAllBtn, allPop);
  const doneBtn = button("btn sm fb-done", svg("chevron", "icon sm fb-back"), "Back");
  const ground = el("div", "ground fb-ground");
  ground.setAttribute("role", "group");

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
  pSearch.autocomplete = "off";
  pSearch.setAttribute("aria-label", "Search every base by name");
  pSearch.spellcheck = false;
  // Takes back the bases picked by hand and nothing else; right after, it is its own undo. Here and next to the button that opens this list.
  const picksResets = ["btn ghost fb-p-clear", "btn sm fb-picks-reset"].map((cls) => {
    const b = button(cls, svg("undo", "icon sm"), el("span", "", "Reset bases"));
    b.addEventListener("click", async (e) => {
      // The second half of a double-click would undo the first.
      if (e.detail > 1) return;
      leftOut = undefined;
      render(await api.resetFilterPicks(state.picksReset === "undo"));
    });
    return b;
  });
  const [pClear, picksReset] = picksResets;
  const pList = el("div", "fb-p-list scroll-panel");
  pList.setAttribute("aria-label", "Bases");
  const pNote = el("p", "fb-p-note");
  pNote.setAttribute("aria-live", "polite");
  const levelHead = el("span", "fb-p-lv", "Level");
  levelHead.title = "Drops in areas from this level";
  const picker = el(
    "div",
    "fb-picker",
    el("div", "fb-p-bar", pClass, pDef, el("span", "fb-p-search", svg("search", "icon sm"), pSearch), pClear),
    el("div", "fb-p-heads", el("span", "fb-p-type", "Item type"), el("div", "fb-p-head", el("span"), el("span", "", "Base"), levelHead, el("span", "", "Base stats"), el("span", "", "Needs"))),
    pList,
    pNote,
  );
  picker.hidden = true;

  const check = (id, text) => {
    const i = el("input");
    i.type = "checkbox";
    i.id = id;
    return { input: i, label: el("label", "fb-pick", i, text) };
  };
  const fromGuide = check("filter-guide", "The guide's gear");
  const fromChar = check("filter-char", "My character's gear");
  const sourceNow = el("strong");
  const fromLabel = el("span", "fb-label", "Take them from");
  fromLabel.id = "fb-from-l";
  const picks = el("div", "fb-picks", fromGuide.label, fromChar.label);
  picks.setAttribute("role", "group");
  picks.setAttribute("aria-labelledby", "fb-from-l");
  const fromRow = el(
    "div",
    "fb-from-row",
    fromLabel,
    infoTip("About where the items come from", [
      el("p", "", el("strong", "", "The guide's gear"), " is the gear for the guide stage picked in the ", el("strong", "", "Guide"), " menu at the top. ", el("strong", "", "My character's gear"), " is what your character wears now."),
      el("p", "", "Now: ", sourceNow, "."),
    ]),
    picks,
  );
  // Which rarities of them light up (the main filter decides about the others): a card each, with
  // how the build's items of that rarity look and the button to change it.
  const rarityBoxes = RARITY_CHIPS.map(([id, text]) => {
    const input = el("input");
    input.type = "checkbox";
    input.id = `filter-rarity-${id.toLowerCase()}`;
    input.value = id;
    const sample = el("span", "gl", "Item name");
    sample.setAttribute("aria-hidden", "true");
    const edit = button("btn sm fb-card-edit", svg("edit", "icon sm"), el("span", "", "Edit look"));
    edit.setAttribute("aria-label", `Edit the look of ${text.toLowerCase()} items`);
    edit.addEventListener("click", () => openLook(id === "Unique" ? "unique" : kind === "unique" ? "base" : kind, id));
    return { id, text, input, sample, edit, card: el("div", "fb-rcard", el("label", "fb-rcard-k", input, el("span", `fb-r-${id.toLowerCase()}`, text)), sample, edit) };
  });
  const rarityLabel = el("span", "fb-label", "Highlight");
  rarityLabel.id = "fb-rarity-l";
  const rarityPicks = el("div", "fb-rcards", ...rarityBoxes.map((c) => c.card));
  rarityPicks.setAttribute("role", "group");
  rarityPicks.setAttribute("aria-labelledby", "fb-rarity-l");
  const rarityCharms = el("p", "", "Charms are only ever white or blue, so they need White or Blue ticked.");
  const rarityTip = infoTip("About the rarities to highlight", [
    el("p", "", el("strong", "", "Only the rarities you tick light up"), ", on your bases and on similar ones. Normal items have white names, magic items blue ones."),
    el("p", "", "Your main filter decides about the others: it may show them its own way, or hide them."),
    el("p", "", el("strong", "", "Edit look"), " changes the colours, label size, beam, map icon and sound of that rarity. Similar bases have a look of their own there."),
    rarityCharms,
  ]);
  const rarityRow = el("div", "fb-rarity-row", el("div", "fb-field-k", rarityLabel, rarityTip), rarityPicks);
  const basesBtn = button("btn sm", svg("search", "icon sm"), "Add or remove bases");

  // Similar bases: weaker and stronger ones are picked apart.
  const weaker = select("filter-weaker");
  const stronger = select("filter-stronger");
  const similarTip = el("span");
  const similarRow = el(
    "div",
    "fb-two",
    field(
      "Weaker bases of the same kind",
      "filter-weaker",
      infoTip("About similar bases", [
        el("p", "", el("strong", "", "These light up too, as similar bases. "), "Weaker ones drop earlier in the game, stronger ones later."),
        el("p", "", similarTip),
      ]),
      weaker,
    ).node,
    field("Stronger bases of the same kind", "filter-stronger", undefined, stronger).node,
  );

  // White and blue items on the build's own bases: while levelling and as crafting bases, as crafting bases only, or always.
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
  const plainFieldParts = field(
    "White and blue items on your bases",
    undefined,
    infoTip("About white and blue items on your bases", [
      el("p", "", el("strong", "", "Normal items have white names, magic items blue ones. "), "This only matters for the ones ticked under Highlight. Rare items have no such limit, but corrupted and mirrored ones follow your main filter."),
      el("p", "", plainTipText),
      el("p", "", el("strong", "", "Item level 82 or higher"), " is what makes a base worth crafting on, so that's when white and blue ones light up in maps."),
    ]),
    plainSeg,
    plainNow,
  );
  plainFieldParts.label.id = "fb-plain-l";
  const plainField = plainFieldParts.node;

  // With Crafting only: which normal and magic bases lose their levelling highlight.
  const hideSeg = el("div", "seg fill small fb-hide-by");
  hideSeg.setAttribute("role", "group");
  hideSeg.setAttribute("aria-labelledby", "fb-hide-l");
  const hideBtns = [
    ["none", "Nothing"],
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
  const hideParts = field(
    "Hide white and blue items while levelling",
    undefined,
    infoTip("About hiding items while levelling", [
      el("p", "", el("strong", "", "Hides white and blue items during the campaign"), ", even ones your main filter would show. It never hides rare or unique items, and it does nothing in maps. It only works with Crafting only."),
      el("p", "", el("strong", "", "By base"), " hides the bases you tick. ", el("strong", "", "By armour type"), " hides all armour with the defences you tick, not only your bases, and pieces with extra sockets or quality too. Weapons and jewellery have no armour type: hide those By base."),
      el("p", "", "Each defence is coloured like its attribute: ", attrWord("Armour"), " with ", attrWord("Strength"), ", ", attrWord("Evasion"), " with ", attrWord("Dexterity"), ", ", attrWord("Energy Shield"), " with ", attrWord("Intelligence"), "."),
    ]),
    hideSeg,
    hidePicks,
    hideNow,
  );
  hideParts.label.id = "fb-hide-l";
  const hideField = hideParts.node;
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
    // Charms always light up: this choice isn't about them.
    const own = p.exact.filter((n) => !p.charms.includes(n));
    const names = [...own, ...p.similar];
    // The chip that had focus gets it back after the chips are drawn again.
    const focused = hidePicks.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
    const groups = [];
    if (h.by === "names") {
      const picked = new Set(h.names);
      const flip = (n) => (on) => void setFilter({ levellingHide: { names: on ? [...picked, n] : [...picked].filter((x) => x !== n) } });
      const chips = (list) => list.map((n) => hideChip(`base:${n}`, [n], picked.has(n), flip(n)));
      if (own.length) groups.push(chipGroup("fb-hide-own", "Your build's bases", chips(own)));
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
        ? ["This hides nothing extra. Your main filter decides what shows while levelling."]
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

  const moreNow = el("span", "fb-more-now", "Similar bases", el("span", "fb-more-rest", ", white and blue items"));
  // Opens over the panel, at a fixed size: nothing under it moves, and neither do the choices in it.
  const moreBtn = button("fb-more", svg("chevron", "icon sm fb-chev"), el("span", "fb-more-t", "More options"), moreNow);
  moreBtn.setAttribute("aria-expanded", "false");
  moreBtn.setAttribute("aria-controls", "fb-more-pop");
  const morePop = el("div", "fb-more-pop scroll-panel", similarRow, plainField);
  morePop.id = "fb-more-pop";
  morePop.hidden = true;
  morePop.setAttribute("role", "group");
  morePop.setAttribute("aria-label", "More options");
  const paneMain = el("div", "fb-pane-main", fromRow, rarityRow, el("div", "fb-links fb-own-links", basesBtn, picksReset, moreBtn));

  // The look of a kind of drop: everything a filter can set on a label.
  const row = (key, ...body) => el("div", "fb-row", key, el("div", "fb-row-v", ...body));
  const rowKey = (text, forId) => {
    const l = el(forId ? "label" : "span", "fb-row-k", text);
    if (forId) l.htmlFor = forId;
    return l;
  };
  /** A colour swatch with what it is now: the automatic choice by name, or the player's own as hex with a Reset. */
  const colourPick = (id, resetLabel) => {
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
      show(hexValue, auto, autoText = "") {
        if (input.value.toLowerCase() !== hexValue) input.value = hexValue;
        text.textContent = auto ? autoText : hexValue.toUpperCase();
        text.classList.toggle("auto", auto);
        reset.hidden = auto;
      },
    };
  };
  /** A slider's filled part ends at its handle. */
  const fill = (i) => i.style.setProperty("--at", `${((Number(i.value) - Number(i.min)) / (Number(i.max) - Number(i.min))) * 100}%`);
  const range = (id, min, max, step = 1) => {
    const i = el("input");
    i.addEventListener("input", () => fill(i));
    // Dragged away and back, there is no change event: letting go ends the drag either way.
    i.addEventListener("pointerup", () => (dragging = undefined));
    i.type = "range";
    i.id = id;
    i.min = String(min);
    i.max = String(max);
    i.step = String(step);
    return i;
  };
  const master = colourPick("filter-colour", "Reset the highlight colour to cyan");
  const colourField = row(
    rowKey("Colour for all", "filter-colour"),
    ...master.nodes,
    infoTip(
      "About the colour for all",
      [
        el("p", "", el("strong", "", "The border colour of every item PoEssential highlights"), ", with a dark tint of it behind the name. Each kind of drop below can have its own colours instead."),
        el("p", "", "Beams and minimap icons only come in the game's own eleven colours. Left on Match the border, they take the one nearest the border colour."),
        el("p", "", el("strong", "", "White and blue items copy the look of the rare ones"), ", on a smaller label without a beam or sound. Pick White or Blue under Rarity to give them their own."),
      ],
      { side: "right", cls: "fb-tip-wide" },
    ),
  );
  colourField.classList.add("fb-master");
  const kindTabs = tabs("Which drops to style", KINDS.map(([id, label]) => [id, label]), (id) => showKind(id));
  kindTabs.seg.classList.add("fill", "fb-kinds");
  for (const b of kindTabs.btns) b.setAttribute("aria-controls", "fb-look-rows");
  // Bases have a look for each rarity. Uniques have one: the row stays, so nothing under it moves.
  const rarityKey = el("span", "fb-row-k", "Rarity");
  rarityKey.id = "fb-l-rarity-l";
  const lRarity = el("div", "seg fill small");
  lRarity.setAttribute("role", "group");
  lRarity.setAttribute("aria-labelledby", rarityKey.id);
  const lookRarityBtns = LOOK_RARITIES.map(([id, text]) => {
    const b = button("seg-btn", el("span", `fb-r-${id.toLowerCase()}`, text));
    b.dataset.rarity = id;
    b.addEventListener("click", () => showKind(kind, id));
    return b;
  });
  lRarity.append(...lookRarityBtns);
  const lUnique = el("span", "fb-hex fb-r-unique", "Unique");
  const lText = colourPick("fb-l-text", "Reset the text colour");
  const lBorder = colourPick("fb-l-border", "Reset the border colour");
  const lBg = colourPick("fb-l-bg", "Reset the background");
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
    ["temp", "As it drops", "A beam only as the item drops"],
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
  const lVolumeNow = el("output", "fb-num fb-pct");
  lVolumeNow.htmlFor = "fb-l-volume";
  const lReset = el("button", "btn ghost fb-look-reset", "Reset this look");
  lReset.type = "button";
  const lookRows = el(
    "div",
    "fb-rows",
    row(rarityKey, lRarity, lUnique),
    row(rowKey("Text", "fb-l-text"), ...lText.nodes),
    row(rowKey("Border", "fb-l-border"), ...lBorder.nodes),
    row(rowKey("Background", "fb-l-bg"), ...lBg.nodes, lBgAlpha),
    row(rowKey("Label size", "fb-l-size"), lSize, lSizeNow),
    row(beamLabel, lBeam),
    row(rowKey("Beam and icon", "fb-l-hue"), lHue),
    row(rowKey("Map icon", "fb-l-icon"), lIcon, lIconSize),
    row(rowKey("Drop sound", "fb-l-sound"), lSound, lVolume, lVolumeNow),
  );
  lookRows.id = "fb-look-rows";
  lookRows.setAttribute("role", "tabpanel");
  lookRows.setAttribute("aria-label", "How this kind of drop looks");
  lHue.title = "The game colour of the beam and the minimap icon";
  const paneLook = el("div", "fb-look", colourField, kindTabs.seg, lookRows, el("div", "fb-look-foot", lReset));
  paneLook.id = "fb-pane-look";

  const ownH = el("h2", "", "Your build's items");
  ownH.id = "fb-own-h";
  const ownBody = el("div", "fb-own-body scroll-panel", paneMain, paneLook);
  const own = el("section", "plate fb-own", el("header", "plate-head", ownH, counts, seeAll, doneBtn), ground, ownBody, morePop, picker);
  own.setAttribute("aria-labelledby", "fb-own-h");

  // ---- right: everything else, as the main filter has it
  const areaTabs = el("div", "seg small fb-area");
  areaTabs.setAttribute("role", "group");
  areaTabs.setAttribute("aria-label", "Where the examples drop");
  const areaBtns = [["campaign", "In the campaign"], ["maps", "In maps"]].map(([id, text]) => {
    const b = button("seg-btn", text);
    b.addEventListener("click", () => {
      area = id;
      renderExamples(state);
    });
    b.dataset.area = id;
    b.title = id === "maps" ? "Examples in an area of level 75" : "Examples in an area of level 20";
    return b;
  });
  areaTabs.append(...areaBtns);
  // Both lists are always in sight: each has its own part of the box and scrolls there.
  const exShows = el("div", "fb-ex-shows scroll-panel");
  const exHides = el("div", "fb-ex-hides scroll-panel");
  const exNone = el("p", "fb-ex-none");
  // While the look is changed: the same drops' icons on a small map, where their size matters.
  const map = el("div", "fb-map");
  map.setAttribute("aria-hidden", "true");
  const examples = el("div", "fb-ex", exShows, exHides, map, exNone);
  examples.setAttribute("role", "group");
  const base = select("filter-base");
  const style = select("filter-style");
  const baseField = field(
    "Main filter and strictness",
    "filter-base",
    infoTip(
      "About the main filter",
      [
        el("p", "", el("strong", "", "Your build is only a small part of what drops. "), "The main filter decides how everything else looks and what is hidden. The rarities you highlight light up on your bases even where it would hide them. Corrupted and mirrored rares follow the main filter."),
        el("p", "", "The examples are common drops, gear with the same item level as the area. Quality, sockets and a higher item level can make a drop show that is hidden here."),
        el("p", "", "NeverSink's filter comes with PoEssential (MIT licence). ", el("strong", "", "Stricter versions hide more"), ", and Semi-strict is a good start."),
        el("p", "", "Your own filters are in this list too: files in the game's folder, from FilterBlade or anywhere else, and filters you follow on the Path of Exile website once the game has downloaded them."),
      ],
      { cls: "fb-tip-wide" },
    ),
    base,
  ).node;
  const styleField = field("Style", "filter-style", infoTip("About colour styles", "NeverSink's own colour styles, the same ones the FilterBlade website offers. Your build's items keep their own look.", { side: "right" }), style).node;
  const baseRow = el("div", "fb-base", baseField, styleField);
  const restNote = el("p", "fb-note fb-rest-note");
  restNote.setAttribute("aria-live", "polite");
  const restLookBtn = button("btn sm", "Change how everything else looks");
  restLookBtn.setAttribute("aria-describedby", "fb-rest-look-now");
  const restLookNow = el("span", "fb-more-now");
  restLookNow.id = "fb-rest-look-now";
  const paneRest = el("div", "fb-pane-rest", baseRow, el("div", "fb-links fb-rest-links", restLookBtn, restLookNow), restNote);

  // How everything else looks: a few settings over the whole main filter. None of them hides anything.
  /** A row of buttons, one pressed: [value, text, what it does]. */
  const choice = (id, text, items, onPick) => {
    const key = rowKey(text);
    key.id = id;
    const seg = el("div", "seg fill small");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-labelledby", id);
    const btns = items.map(([value, label, says]) => {
      const b = button("seg-btn", label);
      b.setAttribute("role", "radio");
      b.dataset.value = value;
      b.title = says;
      b.addEventListener("click", () => onPick(value));
      return b;
    });
    seg.append(...btns);
    // One Tab stop; the arrow keys pick, as in any group of choices.
    seg.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const at = btns.indexOf(document.activeElement);
      if (!step || at < 0) return;
      e.preventDefault();
      // It stops at both ends: one more press on Bigger must not end at Off.
      const next = btns[at + step];
      if (!next) return;
      next.focus();
      onPick(next.dataset.value);
    });
    return {
      node: row(key, seg),
      focus: () => btns.find((b) => b.tabIndex === 0)?.focus(),
      show: (value) =>
        btns.forEach((b) => {
          const on = b.dataset.value === value;
          b.setAttribute("aria-checked", String(on));
          b.tabIndex = on ? 0 : -1;
        }),
    };
  };
  const aIcons = choice(
    "fb-a-icons",
    "Map icons",
    [["off", "Off", "No map icons"], ["smaller", "Smaller", "One size smaller. Small ones stay small."], ["same", "Default", "The sizes the main filter has"], ["bigger", "Bigger", "One size bigger. Large ones stay large."]],
    (icons) => void setAdjust("icons", icons),
  );
  const aBeams = choice(
    "fb-a-beams",
    "Beams",
    [["off", "Off", "No beams"], ["temp", "As it drops", "A beam only as the item drops"], ["same", "Default", "The beams the main filter has"]],
    (beams) => void setAdjust("beams", beams),
  );
  const aLabels = range("fb-a-labels", 60, 100, 5);
  const aLabelsNow = el("output", "fb-num fb-pct");
  aLabelsNow.htmlFor = "fb-a-labels";
  const aSound = range("fb-a-sound", 0, 100, 5);
  const aSoundNow = el("output", "fb-num fb-pct");
  aSoundNow.htmlFor = "fb-a-sound";
  const aReset = button("btn ghost fb-look-reset", "Reset");
  /** The limit or fact that goes with the setting touched last. */
  const adjustHint = el("span");
  adjustHint.setAttribute("aria-live", "polite");
  const HINTS = {
    icons: "The largest icons stay the same.",
    labels: "Labels can only get smaller.",
    beams: "Items without a beam stay without one.",
    sound: "You'll hear the new volume in the game.",
  };
  let touched;
  /** What Reset took away, until something is changed again: the button then brings it back. */
  let beforeReset;
  const paneAdjust = el(
    "div",
    "fb-look fb-adjust",
    el("div", "fb-rows", aIcons.node, row(rowKey("Label size", "fb-a-labels"), aLabels, aLabelsNow), aBeams.node, row(rowKey("Drop sounds", "fb-a-sound"), aSound, aSoundNow)),
    // The "i" comes first: its place doesn't change with the words after it.
    el(
      "div",
      "fb-look-foot",
      infoTip(
        "About these settings",
        [
          el("p", "", "These settings stay when you pick another strictness or style. ", el("strong", "", "What is hidden stays hidden.")),
          el("p", "", "PoEssential can't play the game's sounds. You hear a change after saving the filter here and pressing Reload in the game."),
        ],
        { cls: "fb-adjust-tip" },
      ),
      el("p", "fb-note fb-adjust-say", "Your build's items don't change. ", adjustHint),
      aReset,
    ),
  );
  paneAdjust.id = "fb-pane-adjust";
  const restDone = button("btn sm fb-done", svg("chevron", "icon sm fb-back"), "Back");
  const restH = el("h2", "", "Everything else");
  restH.id = "fb-rest-h";
  const rest = el("section", "plate fb-rest", el("header", "plate-head", restH, areaTabs, restDone), examples, el("div", "fb-rest-body", paneRest, paneAdjust));
  rest.setAttribute("aria-labelledby", "fb-rest-h");

  // ---- below: the file
  const status = el("p", "fb-status");
  status.setAttribute("role", "status");
  const findBtn = button("btn sm fb-find", "Choose folder");
  const howName = el("strong");
  // How the filter gets into the game: there from the start, so nobody has to save first to find out.
  const stepSave = el("span");
  const stepMark = el("b");
  const inGame = el(
    "ol",
    "fb-steps",
    el("li", "fb-step-save", stepMark, stepSave),
    el("li", "", el("b", "", "2"), el("span", "", "In the game: ", el("strong", "", "Options › Game › Item Filter"), ", choose ", howName)),
    el("li", "", el("b", "", "3"), el("span", "", "Press ", el("strong", "", "Reload"))),
  );
  const create = button("btn primary fb-create", "Create loot filter");
  // Takes back what was changed by hand; until the next such change it is its own undo.
  const resetAllText = el("span", "fb-reset-all-t", "Reset all");
  const resetAll = button("btn sm fb-reset-all", svg("undo", "icon sm"), resetAllText);
  const resetSays = [
    el("p", "", el("strong", "", "Takes back what you changed by hand"), ": the looks and colours of your build's items, the bases you added or left out for this guide and character, and how everything else looks."),
    el("p", "", el("strong", "", "Stays: "), "the main filter and style, the rarities you ticked, and what is set under More options."),
  ];
  const undoSays = el("p", "", el("strong", "", "Brings back"), " everything Reset all took away.");
  const resetTip = el("span", "tip right up");
  resetTip.setAttribute("role", "tooltip");
  resetTip.id = "fb-reset-tip";
  resetAll.setAttribute("aria-describedby", resetTip.id);
  const fileName = el("input");
  fileName.type = "text";
  fileName.id = "filter-name";
  fileName.maxLength = 60;
  fileName.spellcheck = false;
  fileName.autocomplete = "off";
  const nameField = field(
    "File name",
    "filter-name",
    infoTip("About the file name", "The game lists the filter under this name. A filter PoEssential made earlier under another name stays in the folder: delete it there if you don't want it.", { side: "right", up: true }),
    el("div", "fb-name", fileName, el("span", "fb-ext", ".filter")),
  ).node;
  const folderText = el("p", "fb-note fb-folder-text");
  const locate = button("btn sm fb-locate", "Change folder");
  const openFolder = button("btn sm fb-open", "Open folder");
  const filePop = el("div", "fb-file-pop", nameField, el("div", "fb-field", el("span", "fb-label", "Folder"), folderText, el("div", "fb-folder-btns", openFolder, locate)));
  filePop.id = "fb-file-pop";
  filePop.hidden = true;
  filePop.setAttribute("role", "dialog");
  filePop.setAttribute("aria-label", "File name and folder");
  const fileNow = el("span", "fb-file-now");
  const fileBtn = button("btn ghost fb-file-btn", "Change name or folder");
  fileBtn.setAttribute("aria-expanded", "false");
  fileBtn.setAttribute("aria-controls", "fb-file-pop");
  fileBtn.setAttribute("aria-haspopup", "dialog");
  const fileWrap = el("div", "fb-file", fileNow, fileBtn, filePop);
  const save = el("section", "plate fb-save", el("div", "fb-save-say", el("div", "fb-status-row", status, findBtn), inGame), el("span", "has-tip fb-reset-wrap", resetAll, resetTip), el("div", "fb-save-do", create, fileWrap));
  save.setAttribute("aria-label", "The filter file");

  // One hover card for every base name on the page: its level, what it needs and its stats.
  const card = el("div", "fb-card");
  card.hidden = true;
  card.setAttribute("role", "tooltip");
  card.id = "fb-card";

  root.classList.add("fb-root");
  root.replaceChildren(el("div", "fb-grid", own, rest, save), card);

  // ---- which part of the left half shows: its settings, the base list or the looks
  /** `back`: whether focus goes to the button that opened it, when it closes. */
  function show(next, back) {
    const was = mode;
    mode = next;
    own.dataset.mode = next;
    paneMain.hidden = next !== "main";
    paneLook.hidden = next !== "look";
    ownBody.hidden = next === "bases";
    picker.hidden = next !== "bases";
    counts.hidden = seeAll.hidden = next !== "main";
    doneBtn.hidden = next === "main";
    ownH.textContent = { main: "Your build's items", bases: "Add or remove bases", look: "How your build's items look" }[next];
    if (next !== "main") {
      closeAll();
      closeMore();
    }
    leftOut = undefined;
    ownBody.scrollTop = 0;
    if (next === "bases") renderPicker(true);
    // While the look is changed, the drops are the ones it is about.
    if (state && was !== next && (was === "look" || next === "look")) renderScene(state);
    if (back && was !== "main" && next === "main") (was === "bases" ? basesBtn : (rarityBoxes.find((c) => c.id === (kind === "unique" ? "Unique" : rarityNow()) && !c.edit.disabled)?.edit ?? basesBtn)).focus();
  }
  /** Opens the looks at one kind of drop and rarity. */
  function openLook(id, of) {
    show("look");
    showKind(id, of === "Unique" ? rarity : of);
    kindTabs.btns.find((b) => b.dataset.id === id)?.focus();
  }
  function showKind(id, of = rarity) {
    kind = id;
    rarity = of;
    kindTabs.show(id);
    if (!state) return;
    renderLook();
    renderScene(state);
  }
  /** The rarity whose look is open: the one picked, or the first one that lights up. */
  const rarityNow = () => {
    const lit = LOOK_RARITIES.map(([id]) => id).filter((id) => state.options.rarities.includes(id));
    return lit.includes(rarity) ? rarity : (lit[0] ?? "Rare");
  };
  const keyNow = () => lookKey(kind, rarityNow());
  kindTabs.show(kind);
  show("main");
  /** The right half: its settings, or how everything else looks. */
  function showRest(next, back) {
    restMode = next;
    touched = beforeReset = undefined;
    rest.dataset.mode = next;
    paneRest.hidden = next !== "main";
    paneAdjust.hidden = restDone.hidden = next !== "look";
    restH.textContent = next === "look" ? "Everything else: look and sound" : "Everything else";
    exShows.scrollTop = 0;
    if (back) restLookBtn.focus();
  }
  showRest("main");
  for (const panel of [ownBody, morePop, exShows, exHides]) watchScroll(panel);

  const percent = (n) => (n ? `${n}%` : "Muted");
  /** The same, of what the main filter has: all of it is the filter's own. */
  const share = (n) => (n === 100 ? "Default" : percent(n));

  // ---- the looks: the scene and the controls follow a picker while it is dragged; saved when it closes
  function applyLooks(looks) {
    looksNow = looks;
    renderLook();
    renderCards();
    renderScene(state);
  }
  /** A label as the filter's block draws it. Normal and magic items keep the game's own text colour unless the player picked one. */
  function paintLabel(label, look, of) {
    label.style.fontSize = labelSize(look.size);
    label.style.color = look.text ?? RARITY_TEXT[of];
    label.style.borderColor = rgba(look.border, look.borderAlpha);
    label.style.background = look.bg ? `linear-gradient(${rgba(look.bg, look.bgAlpha)}, ${rgba(look.bg, look.bgAlpha)}), #000` : "rgb(0 0 0 / 0.72)";
  }
  /** The rarity cards: each with the look of the build's items of that rarity. */
  function renderCards() {
    for (const { id, text, sample, edit, card } of rarityBoxes) {
      const on = state.options.rarities.includes(id);
      card.classList.toggle("off", !on);
      edit.disabled = !on;
      edit.title = on ? "" : `Tick ${text} to give it a look`;
      paintLabel(sample, looksNow[id === "Unique" ? "unique" : lookKey("base", id)], id);
    }
  }
  function renderLook() {
    const o = state.options;
    const of = rarityNow();
    const key = keyNow();
    const own = o.looks[key] ?? {};
    const l = looksNow[key];
    /** For white and blue items: what the rare ones have of the player's own, which they copy. */
    const copied = key === kind ? undefined : (o.looks[kind] ?? {});
    for (const b of lookRarityBtns) {
      const on = o.rarities.includes(b.dataset.rarity);
      b.setAttribute("aria-pressed", String(b.dataset.rarity === of));
      b.disabled = !on;
      b.title = on ? "" : `${b.textContent} isn't ticked under Highlight`;
    }
    lRarity.hidden = kind === "unique";
    lUnique.hidden = !lRarity.hidden;
    const custom = (part) => own[part] !== undefined || dragging === part;
    lText.show(l.text ?? RARITY_TEXT[of], !custom("text"), copied?.text ? "Same as rare" : "Rarity colour");
    lBorder.show(l.border, !custom("border"), copied?.border ? "Same as rare" : "Highlight colour");
    lBg.show(l.bg ?? "#000000", !custom("bg"), copied?.bg ? "Same as rare" : l.bg ? "Dark tint" : "The game's own");
    lBgAlpha.value = String(l.bgAlpha);
    lSize.value = String(l.size);
    lSizeNow.textContent = String(l.size);
    for (const b of beamBtns) b.setAttribute("aria-pressed", String(b.dataset.beam === l.beam));
    const auto = state.palette.colours.find((c) => c[0] === l.hue);
    // Default: the game colour nearest the border, named so it's clear what it is.
    lHue.replaceChildren(opt("", `${copied && !own.border ? "Same as rare" : "Match the border"}${own.hue ? "" : ` (${auto?.[0] ?? l.hue})`}`), ...state.palette.colours.map((c) => opt(c[0], c[0])));
    lHue.value = own.hue ?? "";
    lIcon.replaceChildren(opt("none", "None"), ...state.palette.shapes.map((s) => opt(s, shapeLabel(s))));
    lIcon.value = l.icon;
    lIconSize.value = String(l.iconSize);
    lIconSize.disabled = l.icon === "none";
    lSound.replaceChildren(opt("0", "None"), ...Array.from({ length: state.palette.limits.sounds }, (_, i) => opt(String(i + 1), `Sound ${i + 1}`)));
    lSound.value = String(l.sound);
    lVolume.value = String(l.volume);
    lVolume.disabled = !l.sound;
    lVolumeNow.textContent = lVolume.ariaValueText = l.sound ? percent(Math.round((l.volume / state.palette.limits.volumeMax) * 100)) : "";
    for (const i of [lSize, lBgAlpha, lVolume]) fill(i);
    lReset.hidden = !Object.keys(own).length;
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

  // ---- how everything else looks
  /** What is changed, in a few words each, for the line next to the button. */
  const changes = (a) =>
    [
      { off: "no map icons", smaller: "smaller map icons", bigger: "bigger map icons" }[a.icons],
      a.labels < 100 && `labels ${a.labels}%`,
      { off: "no beams", temp: "beams only as items drop" }[a.beams],
      a.sound < 100 && (a.sound ? `sounds ${a.sound}%` : "sounds muted"),
    ].filter(Boolean);
  function renderAdjust(s) {
    const a = s.options.adjust;
    aIcons.show(a.icons);
    aBeams.show(a.beams);
    aLabels.value = String(a.labels);
    aLabelsNow.textContent = aLabels.ariaValueText = share(a.labels);
    aSound.value = String(a.sound);
    aSoundNow.textContent = aSound.ariaValueText = share(a.sound);
    fill(aLabels);
    fill(aSound);
    const parts = changes(a);
    const all = parts.join(" · ");
    // PoE1 loads the player's own file by name: said in place of a button that would do nothing.
    restLookBtn.hidden = !s.adjustable;
    restLookNow.classList.toggle("whole", !s.adjustable);
    restLookNow.title = s.adjustable ? all : "";
    if (!s.adjustable) restLookNow.textContent = `${game().name} loads this file directly, so ${parts.length ? "your icon and sound settings only apply to NeverSink's filters." : "its icons and sound can't be changed. NeverSink's can."}`;
    else if (!parts.length) restLookNow.replaceChildren(el("span", "fb-long", "Map icons, labels, beams and sounds: default"), el("span", "fb-short", "Icons, labels, beams, sounds"));
    else restLookNow.replaceChildren(el("span", "fb-long", all[0].toUpperCase() + all.slice(1)), el("span", "fb-short", parts.length === 1 ? all[0].toUpperCase() + all.slice(1) : `${parts.length} settings changed`));
    if (parts.length) beforeReset = undefined;
    aReset.textContent = beforeReset ? "Undo reset" : "Reset";
    aReset.disabled = !parts.length && !beforeReset;
    // Back at the default, a setting has nothing to add.
    const changed = { icons: a.icons !== "same", beams: a.beams !== "same", labels: a.labels < 100, sound: a.sound < 100 }[touched];
    adjustHint.textContent = (changed && HINTS[touched]) || "Labels can only shrink. Large icons stay large.";
    if (!s.adjustable && restMode === "look") showRest("main");
  }
  let adjustSeq = 0;
  /** The examples while a slider is dragged: drawn from what the filter would do, not saved yet. */
  async function previewAdjust(patch) {
    const seq = ++adjustSeq;
    const examples = await api.previewFilterAdjust(patch);
    if (seq === adjustSeq && examples) renderExamples({ ...state, examples });
  }

  // ---- render from main's state
  function render(s) {
    noteMoves(state, s);
    // Another guide or character has its own picks: an Undo from before would land in the wrong ones.
    if (state && state.picksFor !== s.picksFor) leftOut = undefined;
    state = s;
    drawn = JSON.stringify(s);
    previewSeq++;
    adjustSeq++;
    dragging = undefined;
    const o = s.options;
    const g = game();
    fromGuide.input.checked = o.fromGuide;
    fromChar.input.checked = o.fromCharacter;
    sourceNow.textContent = s.sourceLabel;
    for (const { input } of rarityBoxes) input.checked = o.rarities.includes(input.value);
    rarityCharms.hidden = g.id !== "poe2";
    for (const [sel, value] of [[weaker, o.tiersBelow], [stronger, o.tiersAbove]]) {
      if (sel.options.length !== s.maxTiers + 1) sel.replaceChildren(...Array.from({ length: s.maxTiers + 1 }, (_, i) => opt(String(i), i > 1 ? `The next ${i}` : i ? "The next one" : "None")));
      sel.value = String(value);
    }
    // The example matches the game: PoE2's bases, PoE1's.
    similarTip.textContent =
      g.id === "poe2"
        ? "For example, with a Silk Robe in your build, the next weaker one is Bone Raiment and the next stronger one Keth Raiment. Runeforged bases only go with Runeforged ones. Rings, amulets, belts and charms have no similar bases."
        : "For example, with a Vaal Regalia in your build, the next weaker one is Widowsilk Robe. Rings, amulets and belts have no similar bases.";
    for (const b of plainBtns) b.setAttribute("aria-pressed", String(b.dataset.plain === o.plain));
    const plainOn = plainWords(o.rarities);
    // One of the two alone is named: "Blue ones light up...".
    const they = plainOn.includes(" ") ? "They" : `${plainOn} ones`;
    say(plainNow, !plainOn ? `White and Blue aren't ticked under Highlight, so your main filter decides${o.plain === "crafting" ? ", unless you hide them below" : ""}.` : {
      levelling: `${they} light up while levelling (areas below level ${s.mapsAreaLevel}), and in maps from item level 82.`,
      crafting: `${they} light up only in maps, from item level 82. While levelling, your main filter decides, unless you hide them below.`,
      always: "Your build's own bases light up everywhere. Similar bases only while levelling and from item level 82.",
    }[o.plain] ?? "");
    renderHide(s);
    plainTipText.replaceChildren(
      el("strong", "", "Levelling and crafting"),
      `: while levelling (the campaign, areas below level ${s.mapsAreaLevel}), and in maps from item level 82. `,
      el("strong", "", "Crafting only"),
      ": only in maps, from item level 82. ",
      el("strong", "", "Always"),
      ": everywhere, for your build's own bases.",
      ...(g.id === "poe2" ? [" Charms light up everywhere whatever you choose here."] : []),
    );
    const steps = [o.tiersBelow && `${o.tiersBelow} weaker`, o.tiersAbove && `${o.tiersAbove} stronger`].filter(Boolean).join(" and ");
    // Its line names what is in there; what it's set to shows on hover and to screen readers.
    moreBtn.title = `${steps ? `Similar bases: ${steps}` : "No similar bases"} · ${plainOn || "White and blue"}: ${plainOn ? ({ levelling: "levelling and crafting", crafting: "crafting only", always: "always" }[o.plain] ?? "") : "not highlighted"}`;
    showMaster(o.colour);

    // Main filter: NeverSink's (included), the player's own files in the game's folder and the filters they follow online.
    const included = el("optgroup", "", ...s.bundled.map((b) => opt(b.id, `NeverSink · ${strictnessName(b.label)}`)));
    included.label = "Included: NeverSink's filter";
    const groups = [included];
    const mine = el("optgroup", "", ...s.files.map((f) => opt(f, shortName(f.replace(/\.filter$/i, "")), f)));
    mine.label = "Your filter files";
    if (!s.files.length) {
      const how = opt("", "None yet: save one in the game's folder");
      how.disabled = true;
      mine.append(how);
    }
    groups.push(mine);
    if (s.followed.length) {
      const online = el("optgroup", "", ...s.followed.map((f) => opt(f.id, `${shortName(f.name)}${f.version ? ` · ${f.version}` : ""}`, f.name)));
      online.label = "Filters you follow online";
      groups.push(online);
    }
    if (![...groups.flatMap((x) => [...x.children])].some((x) => x.value === o.base)) groups.push(opt(o.base, `${o.base.startsWith("followed~") ? "A filter you followed" : shortName(o.base)} (not found)`, o.base));
    // Only a changed list is drawn again: an open one would close.
    const listed = groups.map((x) => x.outerHTML).join("");
    if (base.dataset.listed !== listed) {
      base.replaceChildren(...groups);
      base.dataset.listed = listed;
    }
    base.value = o.base;
    // Colour style: only for the included filters, and only where the game bundles more than one.
    const styled = s.styles.length > 1 && s.bundled.some((b) => b.id === o.base);
    styleField.hidden = !styled;
    baseRow.classList.toggle("one", !styled);
    if (style.options.length !== s.styles.length) style.replaceChildren(...s.styles.map((x) => opt(x.id, x.label)));
    style.value = o.style;

    if (document.activeElement !== fileName) fileName.value = o.fileName;
    howName.textContent = shortName(o.fileName, 32);
    fileNow.textContent = `Saves as ${shortName(s.outputFile, 32)}`;
    fileNow.title = s.outputFile;
    folderText.textContent = s.folder;
    renderStatus(s);
    renderPicksReset(s);
    renderCounts(s);
    renderList(s);
    applyLooks(s.looks);
    renderAdjust(s);
    renderExamples(s);
    if (mode === "bases") renderPicker();
  }

  /** The line above the button: what to do first, what just happened, or whether the file is up to date. */
  function renderStatus(s) {
    const nothing = !s.plan.exact.length && !s.plan.uniques.length;
    const when = s.lastAt ? new Date(s.lastAt).toLocaleDateString(undefined, { dateStyle: "medium" }) : "";
    const g = game();
    const back = s.reset === "undo";
    resetAllText.textContent = back ? "Undo reset" : "Reset all";
    resetAll.setAttribute("aria-label", back ? "Undo reset" : "Reset all changes made by hand");
    resetAll.disabled = s.reset === "none";
    resetTip.replaceChildren(...(back ? [undoSays] : resetSays));
    create.disabled = nothing;
    create.textContent = s.file === "none" ? "Create loot filter" : "Update loot filter";
    const saved = s.file === "current";
    stepSave.textContent = saved ? "Saved" : `${s.file === "none" ? "Create" : "Update"} the filter here`;
    stepMark.replaceChildren(saved ? svg("check", "icon sm") : "1");
    save.dataset.file = s.file;
    // Something to fix first: the steps would only get in its way.
    inGame.hidden = s.message?.tone === "bad" || !s.folderLooksRight;
    const [tone, icon, text] =
      s.message?.tone === "bad" ? ["bad", "warn", s.message.text]
      : s.file === "current" && !s.folderLooksRight ? ["warn", "warn", `The filter is saved, but this doesn't look like ${g.name}'s folder, so the game may not list it.`]
      : s.file === "current" ? ["ok", "check", s.message?.text ?? `The filter file is up to date. Saved on ${when}.`]
      : !s.folderLooksRight ? ["bad", "warn", `${g.name}'s settings folder wasn't found. Start the game once, or choose the folder yourself.`]
      : nothing ? ["", "maybe", "Import a guide, add a character or pick a base first."]
      : back && s.file !== "current" ? ["warn", "undo", `Your own changes are reset. ${s.file === "none" ? "Create the loot filter to use these settings." : "Update the loot filter to reset them in the game too."}`]
      : s.file === "none" ? ["", "", "Nothing is in the game yet. Create the loot filter to use these settings."]
      : s.file === "changed" ? ["warn", "warn", "You have changes that are not in the filter file yet."]
      : ["", "", `The filter file was saved on ${when}.`];
    findBtn.hidden = s.folderLooksRight;
    if (status.textContent === text && status.dataset.tone === tone) return;
    status.dataset.tone = tone;
    status.className = `fb-status ${tone}`;
    status.replaceChildren(...(icon ? [svg(icon, "icon sm")] : []), el("span", "", text));
  }

  function renderPicksReset(s) {
    const back = s.picksReset === "undo";
    for (const b of picksResets) {
      b.lastChild.textContent = back ? "Undo reset" : "Reset bases";
      b.setAttribute("aria-label", back ? "Undo reset of bases" : "Reset bases");
      b.disabled = s.picksReset === "none";
      b.title = back ? "Brings back the bases you added or left out" : b.disabled ? "You haven't added or left out any bases" : "Takes back the bases you added or left out for this guide and character. Looks and colours stay as they are.";
    }
  }

  /** Another main filter: which examples it hides or shows that the last one didn't, for the note under them. */
  function noteMoves(before, s) {
    const same = before && before.options.base === s.options.base;
    if (same) return;
    moved = {};
    if (!before?.examples || !s.examples) return;
    const label = (d) => (/^(White|Blue|Rare) /.test(d.cap) ? `${d.name} (${d.cap.toLowerCase()})` : d.name);
    const list = (names) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", "));
    for (const id of ["campaign", "maps"]) {
      const was = before.examples[id].hides.map(label);
      const is = s.examples[id].hides.map(label);
      const gone = is.filter((n) => !was.includes(n));
      const back = was.filter((n) => !is.includes(n));
      moved[id] = gone.length ? `Now also hidden: ${list(gone)}.` : back.length ? `Shown again: ${list(back)}.` : "The same examples are hidden as before.";
    }
  }

  // ---- right half: what the main filter does with a few common drops
  function renderExamples(s) {
    for (const b of areaBtns) b.setAttribute("aria-pressed", String(b.dataset.area === area));
    const o = s.options;
    const bundled = s.bundled.find((b) => b.id === o.base);
    const online = o.base.startsWith("followed~");
    const name = bundled ? `NeverSink · ${strictnessName(bundled.label)}` : online ? (s.followed.find((f) => f.id === o.base)?.name ?? "The filter you followed") : o.base.replace(/\.filter$/i, "");
    const e = s.examples?.[area];
    const heading = (verb, says) => {
      const n = el("span", "fb-ex-name", name);
      const h = el("h3", "fb-ex-h", n, el("span", "", verb));
      h.title = says ?? name;
      return h;
    };
    const iconColour = (i) => `rgb(${(s.palette.colours.find((c) => c[0] === i.colour) ?? [0, 255, 255, 255]).slice(1).join(" ")})`;
    const cap = (d) => {
      const i = d.look?.icon;
      return el("span", "cap", i && mapIcon(i.shape, i.size, iconColour(i)), el("span", "", d.cap));
    };
    const none = !e || (!e.shows.length && !e.hides.length);
    exNone.hidden = !none;
    exShows.hidden = exHides.hidden = map.hidden = none;
    if (none) {
      exNone.replaceChildren(svg("maybe", "icon"), el("span", "", e ? "This filter uses something PoEssential can't read, so there are no examples of what it shows and hides. It still works in the game." : "PoEssential can't read this filter, so there are no examples. Pick another main filter below."));
    } else {
      const all = e.shows.length + e.hides.length;
      const shown = e.shows.map((d) => {
        const l = d.look;
        const label = el("span", "gl", d.name);
        label.style.fontSize = labelSize(l.size ?? 32);
        label.style.color = rgbaCss(l.text) ?? RARITY_TEXT[d.rarity];
        label.style.borderColor = rgbaCss(l.border) ?? "transparent";
        label.style.background = l.bg ? `linear-gradient(${rgbaCss(l.bg)}, ${rgbaCss(l.bg)}), #000` : "rgb(0 0 0 / 0.94)";
        const hue = l.beam ? s.palette.colours.find((c) => c[0] === l.beam) : undefined;
        const beam = el("span", `beam${hue ? "" : " none"}${l.shortBeam ? " short" : ""}`);
        if (hue) beam.style.setProperty("--beam", hue.slice(1).join(" "));
        const li = el("li", "fb-exd", beam, label, cap(d));
        li.title = l.icon ? `On the minimap: a ${ICON_SIZES[l.icon.size]} ${l.icon.colour.toLowerCase()} ${shapeLabel(l.icon.shape).toLowerCase()}` : "No icon on the minimap";
        return li;
      });
      map.replaceChildren(el("span", "fb-map-h", "Minimap"), ...["tall", "wide"].map((m) => miniMap(m, e.shows.map((d) => d.look).filter((l) => l.icon), iconColour)));
      const gone = e.hides.map((d) => el("li", "fb-exd", el("span", "gl gone", d.name), cap(d)));
      exShows.replaceChildren(heading(`shows ${shown.length} of these ${all} drops`), el("ul", "fb-ex-list", ...shown));
      exHides.replaceChildren(heading(gone.length ? `hides ${gone.length}` : "hides none of them", gone.length ? `Hidden: ${e.hides.map((d) => d.name).join(", ")}` : undefined), ...(gone.length ? [el("ul", "fb-ex-list", ...gone)] : []));
    }
    examples.setAttribute("aria-label", `What ${name} does with common drops ${area === "maps" ? "in maps" : "in the campaign"}`);
    say(
      restNote,
      moved[area] && !none
        ? moved[area]
        : [
            "This filter decides everything that isn't your build's.",
            bundled ? "Stricter versions hide more." : online ? "PoEssential uses a copy: update it here when its author changes it." : "Your own file isn't changed.",
            e?.unsure && !none ? `${e.unsure} more examples can't be read from it.` : "",
          ].filter(Boolean).join(" "),
    );
  }

  function renderCounts(s) {
    const p = { ...litPlan(s), unknown: s.plan.unknown };
    const n = (num, cls, word) => el("span", "fb-count", el("b", cls, String(num)), word);
    const parts = [n(p.uniques.length, "unique", "uniques"), n(p.exact.length, "", "bases"), n(p.similar.length, "", "similar")];
    if (p.unknown.length) {
      const sk = el("span", "fb-skipped", svg("warn", "icon sm"), `${p.unknown.length} skipped`);
      sk.tabIndex = 0;
      const tip = el("span", "tip", "Not real base types, so a filter can't use them: ", el("strong", "", p.unknown.join(", ")), ".");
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
    const p = { ...s.plan, ...litPlan(s) };
    const o = s.options;
    const all = s.plan;
    /** Why a list is empty: its rarities aren't ticked, or there's nothing to list. */
    const why = (off, empty) => (off ? "Not ticked under Highlight: your main filter decides how they look." : empty);
    /** A name that opens the base's card on hover or keyboard focus. */
    const chip = (cls, baseName, ...content) => {
      const li = el("li", cls, ...content);
      li.dataset.base = baseName;
      li.tabIndex = 0;
      li.setAttribute("aria-describedby", "fb-card");
      return li;
    };
    const lv = (name) => (byName.has(name) ? el("span", "fb-lv", String(levelOf(name))) : undefined);
    const group = (title, items, empty) => [el("p", "fb-label", `${title} · ${items.length}`), items.length ? el("ul", "fb-chips", ...items) : el("p", "fb-none", empty)];
    const picked = new Set(p.picked);
    const own = (names) => [...names].sort(byLevel).map((n) => chip(`b${picked.has(n) ? " mine" : ""}`, n, lv(n), n));
    allBody.replaceChildren(
      el("p", "fb-from", `From ${s.sourceLabel}. Bases that drop early come first. Hover one for its stats.`),
      ...group("Build uniques", p.uniques.map((u) => chip("u", u.base, u.name, " ", el("span", "dim", u.base))), why(all.uniques.length && !p.uniques.length, "None.")),
      ...group("Build bases", own(p.exact.filter((n) => !p.charms.includes(n))), why(all.exact.length > all.charms.length && p.exact.length === p.charms.length, "None: import a guide, add a character or pick bases.")),
      ...(p.charms.length ? group("Charms", own(p.charms)) : []),
      ...group("Similar bases", [...p.similar].sort(byLevel).map((n) => chip("s", n, lv(n), n)), why(all.similar.length && !p.similar.length, o.tiersBelow || o.tiersAbove ? "None for these bases." : "None: pick how many under More options.")),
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
  const STATE_TAG = { build: "build", mine: "picked", similar: "similar", off: "left out" };
  const STATE_SAYS = { build: "Your build uses it", mine: "Picked by you", similar: "Similar to a build base", off: "You left this out: your main filter decides how it looks" };
  const planSets = () => ({ exact: new Set(state.plan.exact), similar: new Set(state.plan.similar), picked: new Set(state.plan.picked), skipped: new Set(state.plan.skipped) });

  /** The item type beside its bases, in a list of several: pressing it lists every base of that type. */
  function typeHead(cls) {
    const name = catalogue.names[cls] ?? "Other";
    const label = [svg(TYPE_ICON[cls] ?? "weapon", "icon"), el("strong", "", name)];
    if (!catalogue.classes.some((c) => c.id === cls)) return el("div", "fb-type", ...label);
    const all = catalogue.rows.filter((b) => b.gear && b.c === cls).length;
    const b = button("fb-type", ...label, el("span", "fb-type-all", el("span", "", "see all "), String(all)));
    b.setAttribute("aria-label", `${name}: see all ${all}`);
    b.title = `See all ${all} ${name}`;
    b.addEventListener("click", () => {
      pick.q = pSearch.value = "";
      showType(cls);
      // The button is gone: focus goes to the type menu, which also leads back.
      pClass.focus();
    });
    return b;
  }

  /** Rows by item type, each type's name once beside them: the build's own bases first, then similar ones. */
  function typeGroups(rows, sets, rowOf) {
    const order = TYPE_GROUPS.flatMap((g) => catalogue.classes.filter((c) => c.group === g).map((c) => c.id));
    const at = (cls) => (order.includes(cls) ? order.indexOf(cls) : order.length);
    const types = new Map();
    for (const b of rows) {
      if (!after.has(b.n)) after.set(b.n, baseState(b.n, sets) === "similar");
      types.set(b.c, [...(types.get(b.c) ?? []), b]);
    }
    return [...types].sort(([a], [b]) => at(a) - at(b)).map(([cls, list]) => {
      const bases = el("div", "fb-grp-b", ...list.sort((a, b) => after.get(a.n) - after.get(b.n)).map(rowOf));
      bases.setAttribute("role", "list");
      bases.setAttribute("aria-label", catalogue.names[cls] ?? "Other");
      return el("div", "fb-grp", typeHead(cls), bases);
    });
  }

  /** Lists one item type (or "__on": what stands out now), with any defence. */
  function showType(cls) {
    leftOut = undefined;
    pick.cls = cls;
    pick.def = "";
    renderPicker(true);
  }

  function renderPicker(first) {
    if (!state || !catalogue) return;
    const p = state.plan;
    const sets = planSets();
    const shown = p.exact.length + p.similar.length + p.skipped.length;
    // The first look is at what's highlighted now; with nothing yet, at the first item type.
    if (first && !pick.cls) pick.cls = shown ? "__on" : (catalogue.classes[0]?.id ?? "");
    if (pick.cls === "__on" && !shown) pick.cls = catalogue.classes[0]?.id ?? "";

    const groups = ["Armour", "Off-hand", "Weapons", "Jewellery", "Other"].filter((name) => catalogue.classes.some((c) => c.group === name)).map((name) => {
      const g = el("optgroup", "", ...catalogue.classes.filter((c) => c.group === name).map((c) => opt(c.id, c.name)));
      g.label = name;
      return g;
    });
    pClass.replaceChildren(...(shown ? [opt("__on", `${state.options.rarities.some((r) => r !== "Unique") ? "Standing out now" : "Your build's bases"} (${p.exact.length + p.similar.length})`)] : []), ...groups);
    pClass.value = pick.cls;
    const inClass = catalogue.rows.filter((b) => b.gear && b.c === pick.cls);
    const defs = DEFENCES.filter(([tag]) => inClass.some((b) => b.def === tag));
    if (!defs.some(([tag]) => tag === pick.def)) pick.def = "";
    pDef.replaceChildren(opt("", "Any defence"), ...defs.map(([tag, label]) => opt(tag, label)));
    pDef.value = pick.def;
    const q = pick.q.trim().toLowerCase();
    pDef.hidden = defs.length < 2 || !!q;
    pClass.disabled = !!q;

    // A search looks through every item type; otherwise the picked type (and defence).
    let rows;
    if (q) rows = catalogue.rows.filter((b) => b.gear && b.n.toLowerCase().includes(q));
    else if (pick.cls === "__on") rows = [...p.exact, ...p.similar, ...p.skipped].map((n) => byName.get(n) ?? { n, c: "", lv: 0 }).sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n));
    else rows = inClass.filter((b) => !pick.def || b.def === pick.def);
    const MOST = 400;
    // Of what stands out now, most are the build's: only the others say what they are.
    const onList = !q && pick.cls === "__on";
    const mixed = !!q || onList;
    const focused = pList.contains(document.activeElement) ? document.activeElement.closest("[data-base]")?.dataset.base : undefined;
    const top = pList.scrollTop;
    const rowOf = (b) => {
      const st = baseState(b.n, sets);
      const box = el("input");
      box.type = "checkbox";
      box.checked = st === "build" || st === "mine" || st === "similar";
      box.setAttribute("aria-describedby", "fb-card");
      box.setAttribute("aria-label", st ? `${b.n}, ${STATE_TAG[st]}` : b.n);
      const stats = baseStats(b).filter(([k]) => k !== "Attacks per second" && k !== "Critical chance");
      const line = el(
        "label",
        `fb-b ${st}`,
        box,
        el("span", "fb-b-n", el("span", "fb-b-name", b.n), st && (st !== "build" || !onList) ? el("span", `fb-tag ${st}`, STATE_TAG[st]) : undefined),
        el("span", "fb-b-lv", b.lv ? String(b.lv) : "–"),
        // Jewellery and charms have no numbers of their own: the implicit says what it is.
        el("span", "fb-b-st", ...(stats.length ? stats.map(([k, v]) => el("span", "", el("i", ATTR_OF[k] ? `attr-${ATTR_OF[k]}` : "", SHORT[k]), ` ${v}`)) : b.say || b.i?.length ? [el("span", b.say || b.c === "UtilityFlask" ? "imp two" : "imp", b.say ?? b.i.join(", "))] : [])),
        el("span", "fb-b-rq", ...(baseNeeds(b) ? baseNeedsNodes(b) : [])),
      );
      line.dataset.base = b.n;
      line.dataset.card = "side";
      line.setAttribute("role", "listitem");
      return line;
    };
    if (first) after = new Map();
    const listed = rows.slice(0, MOST);
    const grouped = mixed && !!rows.length;
    picker.classList.toggle("grouped", grouped);
    pList.setAttribute("role", grouped ? "group" : "list");
    pList.replaceChildren(...(grouped ? typeGroups(listed, sets, rowOf) : listed.map(rowOf)));
    if (first) pList.scrollTop = 0;
    else pList.scrollTop = top;
    if (focused) [...pList.querySelectorAll("[data-base]")].find((x) => x.dataset.base === focused)?.querySelector("input")?.focus({ preventScroll: true });
    watchScroll(pList);
    if (leftOut) {
      const undo = button("btn ghost fb-undo", "Undo");
      const back = leftOut.name;
      undo.addEventListener("click", async () => {
        leftOut = undefined;
        render(await api.setFilterBase(back, true));
        pSearch.focus();
      });
      const n = leftOut.also;
      pNote.replaceChildren(`${leftOut.name} is left out${n ? `, and so ${n === 1 ? "is 1 similar base" : `are ${n} similar bases`} it brought` : ""}. Your main filter decides how ${n ? "they look" : "it looks"} now. `, undo);
      return;
    }
    const more = rows.length > MOST ? ` Showing the first ${MOST} of ${rows.length}: narrow the search.` : "";
    say(pNote, !rows.length
      ? q
        ? "No base has that in its name."
        : "No bases here."
      : `${rows.length} base${rows.length === 1 ? "" : "s"}, ${grouped ? "by item type" : "the ones that drop early first"}. Tick one to make it stand out; untick one to leave it to your main filter.${more || " Your picks are kept for each guide and character."}`);
  }

  /** Draws a sample of the plan on the ground, each drop the way the filter's blocks show it. */
  function renderScene(s) {
    const p = litPlan(s);
    const rares = s.options.rarities.includes("Rare");
    const L = looksNow;
    const drops = [];
    /** `of`: unique, base or similar. `rarity`: which of its looks. */
    const add = (of, rarity, name, cap, rule, minor) => drops.push({ of, rarity, name, cap, rule, minor });
    /** The white and blue drops to draw: one for both while they look the same, else one each. */
    const plains = (of) => {
      const on = ["Normal", "Magic"].filter((r) => s.options.rarities.includes(r));
      const same = on.length === 2 && JSON.stringify(L[of + "Normal"]) === JSON.stringify(L[of + "Magic"]);
      return same ? [["Normal", "White or blue"]] : on.map((r) => [r, r === "Normal" ? "White" : "Blue"]);
    };
    const uBases = [...new Map(p.uniques.map((u) => [u.base, u])).values()];
    const exact = p.exact.filter((n) => !p.charms.includes(n)).sort(byLevel);
    const charm = [...p.charms].sort(byLevel)[0];
    const similar = [...p.similar].sort(byLevel);
    const picked = new Set(p.picked);
    const own = (n) => (picked.has(n) ? "picked base" : "build base");
    const unique = (u, minor) => u && add("unique", "Unique", u.base, "Any unique on this base", `${u.name} (${u.base}): ${traits(L.unique)}. A filter can't tell uniques on the same base apart.`, minor);
    const rare = (n, minor) => rares && n && add("base", "Rare", n, `Rare, ${own(n)}`, `A rare ${n}: ${traits(L.base)}.`, minor);
    const rareSimilar = (minor) => rares && similar[0] && add("similar", "Rare", similar[0], "Rare, similar base", `A rare ${similar[0]}: ${traits(L.similar)}.`, minor);
    /** A white or blue drop; `where` it lights up is in its caption, or `what` it is. */
    const plain = (of, [r, word], name, where, what, minor) => add(of, r, name, `${word}, ${what ?? where}`, `A ${word.toLowerCase()} ${name} lights up ${where}: ${traits(L[of + r])}.`, minor);
    const levelling = "while levelling or from item level 82";
    const whenSimilar = s.options.plain === "crafting" ? "from item level 82" : levelling;
    const when = s.options.plain === "always" ? "anywhere" : whenSimilar;
    // What steps out when there is only room for one row is minor (see filter.css).
    if (mode === "look" && kind !== "unique") {
      // The look of a base is open: each of its rarities by itself, next to the other kinds.
      const each = ["Magic", "Normal"].filter((r) => s.options.rarities.includes(r)).map((r) => [r, r === "Magic" ? "Blue" : "White"]);
      const isBase = kind === "base";
      unique(uBases[0], true);
      rare(exact[0], !isBase);
      rareSimilar(isBase);
      const name = isBase ? (exact[0] ?? charm) : similar[0];
      const where = !isBase ? whenSimilar : exact.length ? when : "anywhere";
      if (name) for (const x of each) plain(kind, x, name, where, isBase ? (exact.length ? own(name) : "build charm") : "similar base");
    } else {
      const bases = plains("base");
      unique(uBases[0]);
      rare(exact[0]);
      rareSimilar();
      // White and blue apart take the place of a second unique.
      if (bases.length < 2) unique(uBases[1], true);
      // A charm instead of a second rare, when there is one: they look different.
      if (charm && bases.length) plain("base", bases.at(-1), charm, "anywhere", picked.has(charm) ? "picked charm" : "build charm", !!drops.length);
      else rare(exact[1], true);
      // Without rares, white and blue ones are all there is to see: they stay when there is room for one row only.
      const name = exact[2] ?? exact[0];
      if (name) for (const x of bases) plain("base", x, name, when, undefined, rares);
      const [x] = plains("similar");
      if (x && !rares && similar[0]) plain("similar", x, similar[0], whenSimilar, "similar base");
    }

    if (!drops.length) {
      const neither = !s.options.fromGuide && !s.options.fromCharacter;
      // There are items, but none in the rarities ticked.
      const off = s.plan.exact.length || s.plan.uniques.length;
      ground.setAttribute("aria-label", "Nothing stands out yet");
      ground.replaceChildren(
        el(
          "div",
          "fb-empty",
          el("p", "fb-empty-h", "Nothing stands out yet"),
          el("p", "", off ? (s.options.rarities.length ? "Your build has nothing in the rarities ticked under Highlight. Tick another one." : `${mode === "look" ? "Press Back and tick" : "Tick"} at least one rarity under Highlight${mode === "look" ? "" : " below"}.`) : neither ? "Tick The guide's gear or My character's gear below, or add bases yourself." : "Import a guide or add a character in the bar above, or add bases yourself."),
        ),
      );
      return;
    }
    ground.setAttribute("aria-label", "How your build's items look when they drop");
    // Pressing a drop draws it again: the one in focus keeps it.
    const at = [...ground.children].indexOf(document.activeElement);
    ground.replaceChildren(
      ...drops.map((d) => {
        const look = L[lookKey(d.of, d.rarity)];
        const label = el("span", "gl", d.name);
        paintLabel(label, look, d.rarity);
        const hasBeam = look.beam !== "off";
        const beam = el("span", `beam${hasBeam ? "" : " none"}${look.beam === "temp" ? " short" : ""}`);
        if (hasBeam) beam.style.setProperty("--beam", look.hueRgb.join(" "));
        const mark = look.icon === "none" ? undefined : mapIcon(look.icon, look.iconSize, `rgb(${look.hueRgb.join(" ")})`);
        const node = button(`drop${d.minor ? " minor" : ""}`, beam, label, el("span", "cap", mark, el("span", "", d.cap)));
        node.setAttribute("aria-label", `${d.rule} Change how ${kindName(d.of)} look.`);
        node.title = d.rule;
        node.addEventListener("click", () => openLook(d.of, d.rarity));
        return node;
      }),
    );
    if (at >= 0) ground.children[at]?.focus();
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
            el("p", "fb-card-lv", "Drops in areas from level ", el("b", "", String(b.lv || 1))),
            needs ? el("p", "fb-card-rq", "Requires ", ...needs) : undefined,
            stats.length ? el("dl", "fb-card-st", ...stats.flatMap(([k, v]) => [el("dt", "", attrWord(k)), el("dd", "", v)])) : undefined,
            ...(b.i ?? []).map((line) => el("p", "fb-card-imp", line)),
            // Versions that share the name: a filter can't tell them apart, so the card says what each has.
            ...(b.o ? [el("p", "fb-card-or", b.o.some((v) => !v.length) ? "Some have one of these:" : "Comes with one of these:"), el("ul", "fb-card-vs", ...b.o.filter((v) => v.length).map((v) => el("li", "", v.join(", "))))] : []),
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

  /** An open info tip takes the first Esc. */
  const tipOpen = () => !!root.querySelector(".tip:popover-open");

  // ---- the popovers ("See all", More options, the file's name and folder): over the page, never growing it.
  // Esc, a click outside, tabbing on or their button closes them.
  const popover = (btn, pop, opened) => {
    const inside = (t) => t instanceof Node && (btn.contains(t) || pop.contains(t));
    const close = (focus) => {
      if (pop.hidden) return;
      pop.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      hideCard();
      if (focus) btn.focus();
    };
    btn.addEventListener("click", () => {
      if (!pop.hidden) return close();
      pop.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      opened?.();
    });
    for (const part of [btn, pop]) {
      part.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || pop.hidden || tipOpen()) return;
        e.stopPropagation();
        close(true);
      });
      part.addEventListener("focusout", (e) => {
        if (e.relatedTarget && !inside(e.relatedTarget)) close();
      });
    }
    document.addEventListener("pointerdown", (e) => {
      if (!inside(e.target)) close();
    });
    return close;
  };
  const closeAll = popover(seeAllBtn, allPop, () => watchScroll(allBody));
  const closeMore = popover(moreBtn, morePop, () => {
    morePop.scrollTop = 0;
  });
  popover(fileBtn, filePop, () => fileName.focus());

  // ---- controls
  const setFilter = async (patch) => render(await api.setFilterOptions(patch));
  const setAdjust = (key, value) => {
    touched = key;
    return setFilter({ adjust: { [key]: value } });
  };
  /** A Reset button goes away once pressed: focus moves to what it reset. */
  const resetTo = async (node, patch) => {
    await setFilter(patch);
    node()?.focus();
  };
  const kindTab = () => kindTabs.btns.find((b) => b.dataset.id === kind);
  const lookPatch = (set) => ({ look: { kind: keyNow(), set } });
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
  master.reset.addEventListener("click", () => void resetTo(() => master.input, { colour: DEFAULT_COLOUR }));
  for (const [ctl, key] of [[lText, "text"], [lBorder, "border"], [lBg, "bg"]]) {
    dragged(ctl.input, key, () => lookPatch({ [key]: ctl.input.value }));
    ctl.reset.addEventListener("click", () => void resetTo(() => ctl.input, lookPatch({ [key]: null, ...(key === "bg" ? { bgAlpha: null } : {}) })));
  }
  dragged(lBgAlpha, "bgAlpha", () => lookPatch({ bgAlpha: Number(lBgAlpha.value) }));
  dragged(lSize, "size", () => lookPatch({ size: Number(lSize.value) }));
  dragged(lVolume, "volume", () => lookPatch({ volume: Number(lVolume.value) }));
  for (const b of beamBtns) b.addEventListener("click", () => void setFilter(lookPatch({ beam: b.dataset.beam })));
  lHue.addEventListener("change", () => void setFilter(lookPatch({ hue: lHue.value || null })));
  lIcon.addEventListener("change", () => void setFilter(lookPatch({ icon: lIcon.value })));
  lIconSize.addEventListener("change", () => void setFilter(lookPatch({ iconSize: Number(lIconSize.value) })));
  lSound.addEventListener("change", () => void setFilter(lookPatch({ sound: Number(lSound.value) })));
  lReset.addEventListener("click", () => void resetTo(kindTab, { look: { kind: keyNow(), reset: true } }));

  fromGuide.input.addEventListener("change", () => void setFilter({ fromGuide: fromGuide.input.checked }));
  fromChar.input.addEventListener("change", () => void setFilter({ fromCharacter: fromChar.input.checked }));
  for (const { input } of rarityBoxes) input.addEventListener("change", () => void setFilter({ rarities: rarityBoxes.filter((c) => c.input.checked).map((c) => c.input.value) }));
  weaker.addEventListener("change", () => void setFilter({ tiersBelow: Number(weaker.value) }));
  stronger.addEventListener("change", () => void setFilter({ tiersAbove: Number(stronger.value) }));
  base.addEventListener("change", () => void setFilter({ base: base.value }));
  style.addEventListener("change", () => void setFilter({ style: style.value }));
  // The name is saved when the field is left or Enter is pressed; an empty one goes back to PoEssential.
  fileName.addEventListener("change", async () => {
    await setFilter({ fileName: fileName.value.trim() });
    fileName.value = state.options.fileName;
  });
  pClass.addEventListener("change", () => showType(pClass.value));
  pDef.addEventListener("change", () => {
    leftOut = undefined;
    pick.def = pDef.value;
    renderPicker(true);
  });
  pSearch.addEventListener("input", () => {
    leftOut = undefined;
    pick.q = pSearch.value;
    renderPicker(true);
  });
  pList.addEventListener("change", async (e) => {
    const line = e.target.closest?.("[data-base]");
    if (!line) return;
    const name = line.dataset.base;
    const on = e.target.checked;
    const before = state.plan.similar;
    const next = await api.setFilterBase(name, on);
    // Leaving out a build base takes the similar bases it brought with it: said, not silent.
    const gone = before.filter((n) => n !== name && !next.plan.similar.includes(n) && !next.plan.exact.includes(n)).length;
    leftOut = on ? undefined : { name, also: gone };
    render(next);
  });
  basesBtn.addEventListener("click", () => {
    show("bases");
    pSearch.focus();
  });
  aLabels.addEventListener("input", () => {
    dragging = "a-labels";
    aLabelsNow.textContent = aLabels.ariaValueText = share(Number(aLabels.value));
    void previewAdjust({ labels: Number(aLabels.value) });
  });
  aLabels.addEventListener("change", () => void setAdjust("labels", Number(aLabels.value)));
  aSound.addEventListener("input", () => {
    dragging = "a-sound";
    aSoundNow.textContent = aSound.ariaValueText = share(Number(aSound.value));
  });
  aSound.addEventListener("change", () => void setAdjust("sound", Number(aSound.value)));
  aReset.addEventListener("click", (e) => {
    // The second half of a double-click would undo the first.
    if (e.detail > 1) return;
    const back = beforeReset;
    beforeReset = back ? undefined : state.options.adjust;
    touched = undefined;
    void setFilter({ adjust: back ?? null });
  });
  restLookBtn.addEventListener("click", () => {
    showRest("look");
    aIcons.focus();
  });
  restDone.addEventListener("click", () => showRest("main", true));
  rest.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && restMode !== "main" && !tipOpen()) showRest("main", true);
  });
  doneBtn.addEventListener("click", () => show("main", true));
  own.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && mode !== "main" && !tipOpen()) show("main", true);
  });
  resetAll.addEventListener("click", async (e) => {
    // The second half of a double-click would undo the first.
    if (e.detail > 1) return;
    leftOut = undefined;
    render(await api.resetFilter(state.reset === "undo"));
  });
  create.addEventListener("click", async () => {
    create.disabled = true;
    render(await api.writeFilter());
    create.focus();
  });
  openFolder.addEventListener("click", async () => render(await api.openFilterFolder()));
  async function findFolder() {
    render(await api.locateFilterFolder());
  }
  locate.addEventListener("click", findFolder);
  findBtn.addEventListener("click", findFolder);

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
  /** Something else in the app changed: draw again only if it matters here, and never under a drag. */
  async function refresh() {
    if (dragging) return;
    if (!state || catalogueGame !== game().id) return activate();
    const s = await api.filterState();
    if (!dragging && JSON.stringify(s) !== drawn) render(s);
  }
  return { activate, refresh };
}
