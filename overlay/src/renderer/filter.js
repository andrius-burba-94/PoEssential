// Loot filter tab, "preview first": a ground scene shows how the build's items will drop in game
// (following lootFilter.ts's rules); the settings sit in one compact side panel.
import { el, infoTip, watchScroll } from "./ui.js";
import { svg } from "./icons.js";

const NS = "http://www.w3.org/2000/svg";
const DEFAULT_COLOUR = "#00dcdc";

/**
 * The colours a filter can give beams and minimap icons (they only take a name), and the closest
 * one to a colour: the same table and distance as lootFilter.ts's gameColourName, so the scene
 * follows the picker while it is dragged, before main has answered.
 */
const GAME_COLOURS = [
  ["Red", 255, 40, 40],
  ["Green", 60, 210, 60],
  ["Blue", 60, 110, 255],
  ["Brown", 150, 100, 50],
  ["White", 255, 255, 255],
  ["Yellow", 255, 230, 40],
  ["Cyan", 0, 220, 220],
  ["Grey", 140, 140, 140],
  ["Orange", 255, 140, 0],
  ["Pink", 255, 110, 200],
  ["Purple", 160, 70, 230],
];
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function gameColour(hex) {
  const [r, g, b] = rgbOf(hex);
  let best = GAME_COLOURS[6];
  let bestD = Infinity;
  for (const c of GAME_COLOURS) {
    const d = 2 * (r - c[1]) ** 2 + 4 * (g - c[2]) ** 2 + 3 * (b - c[3]) ** 2;
    if (d < bestD) [best, bestD] = [c, d];
  }
  return best;
}
const validHex = (hex) => (/^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex.toLowerCase() : DEFAULT_COLOUR);

/** Minimap icon shapes, as the filter's MinimapIcon names them. */
const SHAPES = {
  Star: "M12 2.5l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.5 6.4-.8z",
  Diamond: "M12 3l7.5 9L12 21l-7.5-9z",
  Triangle: "M12 4l9 16H3z",
};
function shape(name, cls = "icon sm fb-shape") {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", SHAPES[name]);
  s.append(p);
  return s;
}
/** A small minimap: a few corridors, the player's arrow and one icon per kind of build drop. */
function minimap(kinds) {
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
  const at = { Star: [30, 28], Diamond: [70, 42], Triangle: [40, 68] };
  for (const k of kinds) {
    const [x, y] = at[k];
    add("path", { d: SHAPES[k], class: "mm-i", transform: `translate(${x - 6} ${y - 6}) scale(.5)` });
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
  sim: { left: 50, top: 78 },
  nrm: { left: 80, top: 74 },
  junk: { left: 13, top: 82 },
};
/** A junk base for the "hidden by the base filter" drop, per game (one the build doesn't use). */
const JUNK = { poe1: ["Rusted Sword", "Crude Bow", "Driftwood Wand"], poe2: ["Crude Bow", "Rusted Cuirass", "Withered Wand"] };

/** Mounts the tab into `root`; `api` is window.poeSettings, `game()` the current game info. */
export function mountFilter(root, api, game) {
  const view = root.closest(".view") ?? root;
  let state;

  // ---- hero: what drops will look like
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
  ground.setAttribute("role", "img");
  const heroH = el("h2", "", "Your drops in game");
  heroH.id = "fb-hero-h";
  const legend = el(
    "footer",
    "fb-legend",
    el("span", "fb-key", shape("Star"), "Build unique"),
    el("span", "fb-key", shape("Diamond"), "Build base"),
    el("span", "fb-key", shape("Triangle"), "Similar base"),
    el("span", "dim", "map icons"),
    infoTip(
      "About uniques and drop sounds",
      [
        el("p", "", "Filters can't tell uniques apart by name, so ", el("strong", "", "other uniques on the same bases"), " light up too."),
        el("p", "", "Build uniques and build rares also play a drop sound. Normal and magic build bases show while levelling, and in maps from item level 82 (for crafting)."),
      ],
      { side: "right", up: true, cls: "fb-uq" },
    ),
  );
  const hero = el("section", "plate fb-hero", el("header", "plate-head", heroH, counts, seeAll), ground, legend);
  hero.setAttribute("aria-labelledby", "fb-hero-h");

  // ---- settings panel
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
        el("p", "", "The guide's gear follows the loadout picked in the ", el("strong", "", "Guide"), " menu above. My character's gear is what your character wears now."),
        el("p", "", "Now: ", sourceNow, "."),
      ], { side: "right" }),
    ],
    el("div", "fb-picks", fromGuide.label, fromChar.label),
  );

  const tiersLabel = el("span", "fb-eyebrow", "Also highlight similar bases");
  tiersLabel.id = "fb-tiers-l";
  const tiersTipText = el("span");
  const tiers = el("div", "seg fill small fb-tiers");
  tiers.setAttribute("role", "radiogroup");
  tiers.setAttribute("aria-labelledby", "fb-tiers-l");
  const tierBtns = [
    ["Off", "No"],
    ["±1 tier", "1 tier above and below"],
    ["±2", "2 tiers above and below"],
    ["±3", "3 tiers above and below"],
  ].map(([text, label], n) => {
    const b = el("button", "seg-btn", text);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-label", label);
    b.dataset.tiers = String(n);
    return b;
  });
  tiers.append(...tierBtns);
  const tiersField = field(
    [tiersLabel, infoTip("About similar bases", [el("strong", "", "Same item type and defence, a level step up or down. "), tiersTipText], { side: "right" })],
    tiers,
  );

  const colour = el("input");
  colour.type = "color";
  colour.id = "filter-colour";
  const hex = el("span", "fb-hex");
  const reset = el("button", "btn ghost fb-reset", "Reset");
  reset.type = "button";
  reset.setAttribute("aria-label", "Reset the colour to cyan");
  const beamName = el("strong");
  const beamName2 = el("strong");
  const beamChip = el("span", "fb-chip", el("span", "fb-sw"), "Beam: ", beamName);
  beamChip.tabIndex = 0;
  const beamTip = el(
    "span",
    "has-tip fb-beam",
    beamChip,
    el("span", "tip right", "Border and background take ", el("strong", "", "your colour"), ". Beams and minimap icons only come in the game's own colours, so they use ", beamName2, ", the closest one."),
  );
  beamTip.lastChild.setAttribute("role", "tooltip");
  beamTip.lastChild.id = "fb-beam-tip";
  beamChip.setAttribute("aria-describedby", "fb-beam-tip");
  const colourField = field([eyebrow("Your colour", "filter-colour")], el("div", "fb-colour", colour, hex, reset, beamTip));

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
          el("p", "", el("strong", "", "A base filter handles everything that isn't your build's"), ": it decides how the rest of the loot looks and hides low-value drops. Your build's items always show, even where it hides things."),
          el("p", "", "NeverSink's is the one most players use; it's included (MIT licence). ", el("strong", "", "Stricter hides more"), ": Semi-strict is a good start."),
        ],
        { side: "right", cls: "fb-tip-wide" },
      ),
    ],
    base,
  );
  const styleField = field(
    [eyebrow("Style", "filter-style"), infoTip("About colour styles", "How the rest of the loot looks: NeverSink's colour styles, the same ones FilterBlade offers. Your own filters keep their own colours.", { side: "right" })],
    style,
  );
  const baseRow = el("div", "fb-base", baseField, styleField);

  const folderText = el("span", "fb-folder-text");
  const folderTipText = el("span");
  const locate = el("button", "btn ghost fb-locate", "Change folder…");
  locate.type = "button";
  const folderIcon = el("span", "fb-folder-icon");
  const folder = el(
    "div",
    "fb-folder",
    folderIcon,
    folderText,
    infoTip("About the filter folder", [el("p", "", folderTipText), el("p", "", "Filters synced from the website can't be used here: download yours from FilterBlade, or use NeverSink's.")], { side: "right", up: true }),
    locate,
  );

  const create = el("button", "btn primary fb-create", "Create loot filter");
  create.type = "button";
  const status = el("p", "fb-status");
  status.setAttribute("role", "status");
  const howTo = el("button", "btn ghost fb-how", "How to turn it on");
  howTo.type = "button";
  const howTip = el(
    "span",
    "has-tip fb-how-wrap",
    howTo,
    el("span", "tip right up", "In game: ", el("strong", "", "Options › Game › Item Filter › PoEssential"), ". After you change your build, create it again here and press ", el("strong", "", "Reload"), " next to the filter list."),
  );
  howTip.lastChild.setAttribute("role", "tooltip");
  howTip.lastChild.id = "fb-how-tip";
  howTo.setAttribute("aria-describedby", "fb-how-tip");
  const openFolder = el("button", "btn ghost fb-open", svg("folder", "icon sm"), "Open filter folder");
  openFolder.type = "button";
  const go = el("div", "fb-go", create, el("div", "fb-go-row", status, howTip), openFolder);

  const sideH = el("h2", "", "Settings");
  sideH.id = "fb-side-h";
  const sideBody = el("div", "plate-body fb-side-body", fromField, tiersField, colourField, baseRow, folder, go);
  const side = el("section", "plate fb-side", el("header", "plate-head", sideH), sideBody);
  side.setAttribute("aria-labelledby", "fb-side-h");

  root.classList.add("fb-root");
  root.replaceChildren(el("div", "fb-grid", hero, side));

  // ---- colour: the scene follows the picker while dragging; saved when the picker closes
  function showColour(value, name) {
    const h = validHex(value);
    const g = gameColour(h);
    if (colour.value.toLowerCase() !== h) colour.value = h;
    view.style.setProperty("--hl", rgbOf(h).join(" "));
    view.style.setProperty("--beam", g.slice(1).join(" "));
    hex.textContent = h.toUpperCase();
    beamName.textContent = beamName2.textContent = name ?? g[0];
    reset.hidden = h === DEFAULT_COLOUR;
  }

  // ---- render from main's state
  function render(s) {
    state = s;
    const o = s.options;
    const p = s.plan;
    const g = game();
    fromGuide.input.checked = o.fromGuide;
    fromChar.input.checked = o.fromCharacter;
    sourceNow.textContent = s.sourceLabel;
    for (const b of tierBtns) {
      const on = Number(b.dataset.tiers) === o.tiers;
      b.setAttribute("aria-checked", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    // The example matches the game: PoE2's bases, PoE1's.
    tiersTipText.textContent =
      g.id === "poe2"
        ? "E.g. Silk Robe next to Bone Raiment and Keth Raiment. Runeforged bases only sit next to Runeforged ones. Rings, amulets and belts only use the exact base."
        : "E.g. Vaal Regalia next to Widowsilk Robe and Arcane Vestment. Rings, amulets and belts only use the exact base.";
    showColour(o.colour, s.colourName);

    // Base filter: NeverSink's (included) and the player's own filters in the game's folder.
    const opt = (value, label) => {
      const x = el("option", "", label);
      x.value = value;
      return x;
    };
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

    // Folder: quiet when it's right, a clear warning when it isn't.
    const where = `My Games › ${g.filterFolder}`;
    folder.classList.toggle("bad", !s.folderLooksRight);
    folderIcon.replaceChildren(svg(s.folderLooksRight ? "folder" : "warn", "icon sm"));
    folderText.replaceChildren(...(s.folderLooksRight ? ["Own filters from ", el("span", "note", where)] : [el("strong", "", "Game folder not found")]));
    folderTipText.textContent = s.folderLooksRight
      ? `Filters in ${s.folder} appear in the base filter list, and PoEssential's filter is saved there.`
      : `${g.name}'s folder wasn't found at ${s.folder}. Pick it (Documents › My Games › ${g.filterFolder}).`;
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
      const cut = s.message.tone === "ok" ? text.indexOf(". ") : -1;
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
    renderScene(s);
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

  function renderList(s) {
    const p = s.plan;
    const o = s.options;
    const group = (title, items, cls, empty) => [
      el("p", "fb-eyebrow", `${title} · ${items.length}`),
      items.length ? el("ul", "fb-chips", ...items.map((x) => el("li", cls, ...(Array.isArray(x) ? x : [x])))) : el("p", "fb-none", empty),
    ];
    allBody.replaceChildren(
      el("p", "fb-from", `From ${s.sourceLabel}.`),
      ...group("Build uniques", p.uniques.map((u) => [u.name, " ", el("span", "dim", u.base)]), "u", "None."),
      ...group("Build bases", p.exact, "b", "None: import a guide or add a character."),
      ...group("Similar bases", p.similar, "s", o.tiers ? "None for these bases." : "Off."),
      ...(p.unknown.length ? [el("p", "fb-none", svg("warn", "icon sm"), `Not real base types, left out: ${p.unknown.join(", ")}.`)] : []),
      ...(p.uniques.length ? [el("p", "fb-none", "Filters can't tell uniques apart by name, so other uniques on the same bases light up too.")] : []),
    );
  }

  /** Draws a sample of the plan on the ground, each drop the way the filter's blocks show it. */
  function renderScene(s) {
    const p = s.plan;
    const g = game();
    const drops = [];
    const add = (spot, cls, name, cap, rule, opts = {}) => drops.push({ spot, cls, name, cap, rule, ...opts });
    const uBases = [...new Map(p.uniques.map((u) => [u.base, u])).values()];
    if (uBases[0]) add("unq1", "unq", uBases[0].base, "Build unique", `${uBases[0].name} (${uBases[0].base}): beam, star map icon and a drop sound.`, { beam: "" });
    if (p.exact[0]) add("rare1", "", p.exact[0], "Build base", `A rare ${p.exact[0]}: short beam, diamond map icon and a drop sound.`, { beam: "temp" });
    if (p.similar[0]) add("sim", "sim", p.similar[0], "Similar base: no beam", `A rare ${p.similar[0]}: fainter border and a triangle map icon, no beam or sound.`);
    // The rest only shows when there's room (see filter.css: .minor steps out of short scenes).
    if (uBases[1]) add("unq2", "unq", uBases[1].base, "Build unique", `${uBases[1].name} (${uBases[1].base}): beam, star map icon and a drop sound.`, { beam: "", minor: true });
    if (p.exact[1]) add("rare2", "", p.exact[1], "Build base", `A rare ${p.exact[1]}: short beam, diamond map icon and a drop sound.`, { beam: "temp", minor: true });
    const plain = p.exact[2] ?? p.exact[0];
    if (plain) add("nrm", "nrm", plain, "Build base, normal", `A normal or magic ${plain}: shows while levelling, and in maps from item level 82. Diamond map icon, no beam.`, { minor: true });
    const used = new Set([...p.exact, ...p.similar, ...p.uniques.map((u) => u.base)]);
    const junk = (JUNK[g.id] ?? JUNK.poe1).find((n) => !used.has(n));
    if (drops.length && junk) add("junk", "gone", junk, "Junk: hidden by base filter", "Low-value drops are the base filter's call: at its strictness, this one is hidden.", { minor: true });

    if (!drops.length) {
      const neither = !s.options.fromGuide && !s.options.fromCharacter;
      ground.setAttribute("aria-label", "Nothing to highlight yet");
      ground.replaceChildren(
        el(
          "div",
          "fb-empty",
          svg("maybe", "icon lg"),
          el("p", "fb-empty-h", "Nothing to highlight yet"),
          el("p", "", neither ? "Tick The guide's gear or My character's gear." : "Import a guide or add a character in the bar above."),
        ),
      );
      return;
    }
    const kinds = ["Star", "Diamond", "Triangle"].filter((k) => drops.some((d) => (k === "Star" ? d.cls === "unq" : k === "Diamond" ? d.cls === "" || d.cls === "nrm" : d.cls === "sim")));
    ground.setAttribute("aria-label", `Preview of the ground: ${drops.map((d) => `${d.name}, ${d.cap.toLowerCase()}`).join("; ")}; and the minimap icons.`);
    ground.replaceChildren(
      ...drops.map((d) => {
        const spot = SPOTS[d.spot];
        const node = el(
          "div",
          `drop${d.minor ? " minor" : ""}`,
          d.beam !== undefined ? el("span", `beam ${d.beam}`) : undefined,
          el("span", `gl ${d.cls}`, d.name),
          el("span", "cap", d.cap),
        );
        node.style.left = `${spot.left}%`;
        node.style.top = `${spot.top}%`;
        if (spot.beam) node.style.setProperty("--bh", `${spot.beam}cqh`);
        node.title = d.rule;
        return node;
      }),
      el("div", "minimap", minimap(kinds), el("span", "cap", "Minimap")),
    );
  }

  // ---- "See all": a popover with every name, closed by Esc, a click outside or the button
  function openAll() {
    allPop.hidden = false;
    seeAllBtn.setAttribute("aria-expanded", "true");
    watchScroll(allBody);
  }
  function closeAll(focus) {
    if (allPop.hidden) return;
    allPop.hidden = true;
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
  colour.addEventListener("input", () => showColour(colour.value));
  colour.addEventListener("change", () => void setFilter({ colour: colour.value }));
  reset.addEventListener("click", () => void setFilter({ colour: DEFAULT_COLOUR }));
  fromGuide.input.addEventListener("change", () => void setFilter({ fromGuide: fromGuide.input.checked }));
  fromChar.input.addEventListener("change", () => void setFilter({ fromCharacter: fromChar.input.checked }));
  base.addEventListener("change", () => void setFilter({ base: base.value }));
  style.addEventListener("change", () => void setFilter({ style: style.value }));
  for (const b of tierBtns) b.addEventListener("click", () => void setFilter({ tiers: Number(b.dataset.tiers) }));
  // Arrow keys move through the radio group, as radios do.
  tiers.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || !state) return;
    e.preventDefault();
    const next = (state.options.tiers + step + tierBtns.length) % tierBtns.length;
    tierBtns[next].focus();
    void setFilter({ tiers: next }).then(() => tierBtns[next].focus());
  });
  create.addEventListener("click", async () => {
    create.disabled = true;
    render(await api.writeFilter());
  });
  openFolder.addEventListener("click", async () => render(await api.openFilterFolder()));
  locate.addEventListener("click", async () => render(await api.locateFilterFolder()));

  async function activate() {
    render(await api.filterState());
  }
  return { activate };
}
