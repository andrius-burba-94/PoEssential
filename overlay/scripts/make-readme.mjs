// Writes the README as pictures: README.md and the art it shows, docs/readme/*.svg. A hero,
// buttons, a card per step, feature and promise, and the credits, in the app's own look (dark
// panels, gold frame lines, diamonds, Alegreya Sans). The README's words live in this file: to
// change the README, change them here and run it again. Every picture carries its full text as
// alt text, and the long feature list stays as text in docs/features.md.
//
// The text is drawn as outlines, so GitHub shows it the same everywhere without loading a font.
// That needs fontkit, which isn't one of the app's dependencies. Install it anywhere and point
// at it:
//   npm i --prefix <some folder> fontkit@2
//   FONTKIT_DIR=<some folder> node scripts/make-readme.mjs      (in overlay/)
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const overlay = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(overlay, "..");
const fonts = join(overlay, "src", "renderer", "fonts");
const ART = "docs/readme";
const out = join(root, ART);

if (!process.env.FONTKIT_DIR) {
  console.error("Set FONTKIT_DIR to a folder with fontkit installed (see the top of this file).");
  process.exit(1);
}
const fontkit = createRequire(join(process.env.FONTKIT_DIR, "noop.js"))("fontkit");
const font = (file) => fontkit.openSync(join(fonts, file));
const F = {
  regular: font("alegreya-sans-500-latin.woff2"),
  bold: font("alegreya-sans-700-latin.woff2"),
  caps: font("alegreya-sans-sc-700-latin.woff2"),
};

// The app's colours (overlay/src/renderer/*.css).
const C = {
  void: "#0b0a09",
  line: "#2b251c",
  frame: "#6b5a3a",
  frameHi: "#a88d4a",
  text: "#ece6da",
  note: "#c2b9a8",
  dim: "#9a9282",
  chrome: "#c9ab6c",
  goldHi: "#f2d38c",
  ok: "#5fd6a5",
  warn: "#f2a83b",
  bad: "#ec7b62",
  info: "#8fb2e6",
};

const REPO = "https://github.com/andrius-burba-94/PoEssential";
const DOWNLOAD = `${REPO}/releases/latest/download/PoEssential-Setup.exe`;
const DOWNLOAD_LINUX = `${REPO}/releases/latest/download/PoEssential-x86_64.AppImage`;
const W = 796; // the README's picture width; GitHub's README column is a little wider

// ---- the README's words ---------------------------------------------------------------------
// **bold** marks words drawn in bold.

const HERO = {
  tagline: "Helps you follow your build guide while you play.",
  // Three facts, in gold small caps with a diamond between them.
  facts: ["Path of Exile 1 and 2", "Windows and Linux", "Free and open source"],
  // What it does, one chip each. The icons are drawn in hero().
  chips: ["Item check", "Price check", "Passive tree", "Guide gap", "Loot filter"],
};
const heroAlt = `PoEssential. ${HERO.tagline} ${HERO.facts.join(" · ")}. ${HERO.chips.join(", ")}.`;

const STEPS = [
  {
    title: "Add your guide",
    body: "A build guide is a plan for a character, usually written by an experienced player. Paste its link from Maxroll, Mobalytics, poe.ninja or pobb.in, or a Path of Building code. In Path of Exile 2 you can also pick a guide from the game's own Build Planner.",
  },
  {
    title: "Add your character (optional)",
    body: "With your character added, PoEssential can show what an item does for **you**: your damage, your life, your defences. Import your character in **Path of Building**, a free build planner made by players, and save it. Then pick it in PoEssential.",
  },
  {
    title: "In game, point at an item and press Ctrl+B",
    body: "A small panel opens next to your cursor. It says **Keep**, **Maybe** or **Skip**, and why. Press **Ctrl+G** instead to see what the item sells for. You can change both keys.",
  },
];

// The words a new player meets first, here and in the app.
const WORDS = [
  ["Build", "Everything that makes up a character: its skills, gear and passive tree."],
  ["Path of Building", "A free program that works out how strong a build is. PoEssential's damage, life and defence numbers come from it."],
  ["DPS", "Damage per second: how much damage you deal."],
  ["EHP", "Effective hit points: roughly how much damage you can take before you die, with your defences counted."],
  ["Passive tree", "The big map of upgrades where you spend the points you get from levelling up."],
  ["Base", "The kind of item, such as Sapphire Ring. Two items on the same base can have very different stats."],
  ["Unique", "A special item with its own name and its own set of stats. Its name is orange."],
  ["Loot filter", "A file that tells the game which dropped items to highlight and which to hide."],
];

// One line each: the feature's name, and what it does in one or two short sentences.
const FEATURES = [
  ["Keep or skip", "One clear answer for each item, with the reason in one line. In Path of Exile 1 it can also say **Craft**: the crafting bench can add what's missing."],
  ["Price check", "What an item sells for: its average price on the Currency Exchange, or the cheapest listings on the official trade site."],
  ["Your guide's stats", "Which of the stats your guide asks for are on the item, and which are missing."],
  ["Your own numbers", "How your damage, life and defences change if you put the item on."],
  ["Your guide's gear", "The guide's gear, flasks, charms, jewels and skill gems on one screen. Notes from Maxroll and Mobalytics authors show there too."],
  ["Guide updates", "When the author changes a guide you added from a link, you can get the new version. Your own edits stay."],
  ["Your own rules", "Decide what a good item is for each slot. You can also make your own list, without a guide."],
  ["Passive tree", "Your tree and the guide's, side by side. Click a passive to see what it would change, without spending a point."],
  ["Guide gap", "Why your character is weaker than the guide, and what to fix first."],
  ["Patch impact", "What the latest game update changed for your build."],
  ["Loot filter", "Makes the items your build needs stand out when they drop. It adds to NeverSink's filter (included) or to the one you already use."],
];

// The in-game panel, right under the banner: [file, title, line, alt].
const IN_GAME = [
  "in-game.webp",
  "Is it worth keeping?",
  "The gloves fit the guide and add 18% damage, so keep them. The helmet would cost you life, so skip it.",
  "Screenshot: the in-game panel says Keep for a pair of gloves and Skip for a helmet",
];

// Screenshots of the main windows, each with a caption bar drawn under it: [file, title, line].
// They come from the real app's self-test with an example build. The price check's come from the
// design preview, so no real listings are shown. They are WebP because the page loads them all at
// once: ffmpeg -i shot.png -c:v libwebp -quality 90 -compression_level 6 docs/<name>.webp
const SHOTS = [
  ["price-check.webp", "Price check", "On the left, the cheapest listings of a unique bow. On the right, a gem's price over the last seven days. The prices are examples."],
  ["home.webp", "Home", "Everything your guide wants you to wear, laid out like your inventory in the game."],
  ["item-targets.webp", "Item targets", "Pick a slot and decide what counts as a good item there. **Must** is a stat you need, **Nice** is a bonus."],
  ["passive-tree.webp", "Passive tree", "The lit path is the guide's. Click a passive to see what it would change. Nothing changes in your game or your saved build."],
  ["guide-gap.webp", "Guide gap", "What to fix first, with the biggest improvement at the top. Here, a better bow would double the character's damage."],
  ["loot-filter.webp", "Loot filter", "On the left, how your build's items will look when they drop. On the right, what your main filter shows and hides."],
];

// Short videos of each part, made by tour-videos/ (Path of Exile 2). GitHub only plays a video in
// a README when it was uploaded through GitHub's own editor: drag each file into the README's
// editor on GitHub, copy the github.com/user-attachments/… link it makes, and set it as `upload`.
// Until then the README shows the clip's still, linked to the file.
const VIDEOS = [
  { title: "Check an item", line: "Point at an item in game, press your key, and see Keep or Skip.", file: "overlay/src/renderer/tour/poe2/check", length: "15 s", upload: "https://github.com/user-attachments/assets/2293e3b3-a2bc-465a-998f-fe521b2680ce" },
  { title: "Add a guide", line: "Paste a guide's link and see the gear it wants at each stage.", file: "overlay/src/renderer/tour/poe2/guide", length: "15 s", upload: "https://github.com/user-attachments/assets/f932c730-ffd4-4aed-9af8-aa4ba5baa6d9" },
  { title: "Add your character", line: "Import your character in Path of Building, then add it here.", file: "overlay/src/renderer/tour/poe2/pob", length: "32 s", upload: "https://github.com/user-attachments/assets/27237946-eda8-4b4f-a526-379195093237" },
  { title: "Item targets", line: "Decide what a good item is for each slot.", file: "overlay/src/renderer/tour/poe2/targets", length: "15 s", upload: "https://github.com/user-attachments/assets/ba150501-adc9-48c3-8381-30a5e42e675e" },
  { title: "Passive tree", line: "Try out passives, and compare your tree with the guide's.", file: "docs/videos/tree", length: "15 s", upload: "https://github.com/user-attachments/assets/acb47235-6b5d-4f34-a70b-1a995d98679a" },
  { title: "Guide gap", line: "See why your character is weaker than the guide, and what to fix first.", file: "docs/videos/gap", length: "15 s", upload: "https://github.com/user-attachments/assets/4b13e0fe-8a88-41a5-8590-6b077281b086" },
  { title: "Patch impact", line: "See what a game update did to your build.", file: "docs/videos/patch", length: "15 s", upload: "https://github.com/user-attachments/assets/d8e9a2f6-7111-4caf-b514-e7eaba08244e" },
  { title: "Loot filter", line: "See how your items will look when they drop, then create the filter.", file: "docs/videos/filter", length: "15 s", upload: "https://github.com/user-attachments/assets/09f25ccb-0f03-4115-b01e-deedbc8ff4c2" },
];

const INSTALL = [
  {
    title: "Download the installer and run it",
    body: "Click here to download the latest version.",
    url: DOWNLOAD,
  },
  {
    title: "Windows may say \u201cWindows protected your PC\u201d",
    body: "Windows shows this because the installer isn't signed yet. Click **More info**, then **Run anyway**.",
  },
  {
    title: "Pick your game and add your guide",
    body: "A short video tour shows you the basics first. You can skip it, and watch it again any time in **Settings \u203a How it works**.",
  },
];

// Linux: an AppImage (one file, no installer), with Path of Building from Flathub for the numbers.
const INSTALL_LINUX = [
  {
    title: "Download the AppImage",
    body: "It's a single file, and there is nothing to install. Click here to download the latest version.",
    url: DOWNLOAD_LINUX,
  },
  {
    title: "Allow it to run, then open it",
    body: "Right-click the file and open **Properties**. Tick **Is executable** (KDE) or **Executable as Program** (GNOME), then double-click the file.",
  },
  {
    title: "Pick your game and add your guide",
    body: "The same video tour shows you the basics first. In **Settings \u203a General** you can have PoEssential start when you sign in.",
  },
];

const LINUX_NEEDS =
  "A 64-bit PC, and Path of Exile through **Steam** (Proton). On Ubuntu and Debian, install **libfuse2** so AppImages can open (on Ubuntu 24.04 and later it's called **libfuse2t64**). On GNOME, install the **AppIndicator** extension to see the tray icon. PoEssential was tested on Fedora 44 with KDE Plasma.";

const POB_INCLUDED =
  "PoEssential downloads its own copy for the numbers and keeps it up to date. Install Path of Building itself only if you want to import your character with it.";

const UPDATES =
  "When a new version is out, PoEssential asks before it installs anything. You can install it now, when you close the app, or later, or skip that version. Your settings are kept. To check for a new version yourself, open **Settings \u203a General \u203a Updates**.";

const FULLSCREEN = "Choose **Windowed Fullscreen** in the game's graphics options. In normal fullscreen, the panel can't show on top of the game.";

const SAFETY = [
  ["It doesn't play for you", "One key press copies the item under your cursor, just like pressing **Ctrl+C** in the game yourself. PoEssential then reads that text."],
  ["It doesn't read the game's memory", "In the game's folders it reads only your loot filters and Build Planner guides. It writes only the loot filter you create."],
  ["Your builds stay on your PC", "The numbers are worked out on your own PC. Your Path of Building files are only read, never changed."],
  ["Updates are checked", "Every update carries PoEssential's own signature. The app refuses to install one that doesn't."],
  ["Prices come from the official trade site", "To find listings, PoEssential sends the item's name or type and the stats you ticked, without a login. Grinding Gear Games, who make the game, don't document this search for apps. You can turn it off in Settings."],
  ["Item pictures are downloaded once", "They are then kept on your PC. They come from the game's own image server, poedb.tw and poe2db.tw. You can turn them off in Settings."],
];

const OPEN_SOURCE =
  "PoEssential costs nothing, and anyone can read its code. Found a bug or have an idea? Open an issue. Want to build it yourself or change something? Start with DEVELOPING.md.";

// Community tools and sites for Path of Exile that PoEssential reuses. The code libraries the app
// is made with are credited in the NOTICE files and the installed app, not here.
const CREDITS = [
  {
    id: "pob",
    title: "Path of Building",
    accent: C.chrome,
    items: [
      { name: "Path of Building Community", about: "The build planner for Path of Exile", use: "every DPS, life and EHP number in PoE 1", mono: "PB", tag: "MIT", url: "https://github.com/PathOfBuildingCommunity/PathOfBuilding" },
      { name: "Path of Building (PoE2)", about: "Path of Building for Path of Exile 2", use: "PoE 2 numbers, classes, gems and uniques", mono: "P2", tag: "MIT", url: "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2" },
      { name: "Rusty Path of Building", about: "Path of Building for Linux, on Flathub", use: "your own PoB on Linux, if you pick it", mono: "RP", tag: "MIT", url: "https://github.com/meehl/rusty-path-of-building" },
    ],
  },
  {
    id: "data",
    title: "Game data and loot filters",
    accent: C.info,
    items: [
      { name: "RePoE", about: "Game data taken from both games' files", use: "item bases, mods and item pictures", mono: "RE", tag: "MIT", url: "https://github.com/repoe-fork/repoe" },
      { name: "NeverSink's Filter", about: "Loot filters, made with FilterBlade", use: "the filter we add your build to", mono: "NS", tag: "MIT", url: "https://github.com/NeverSinkDev" },
      { name: "poedb.tw", about: "Path of Exile database", use: "PoE 1 passive tree icons", mono: "DB", tag: "Website", url: "https://poedb.tw" },
      { name: "poe2db.tw", about: "Path of Exile 2 database", use: "PoE 2 item pictures and passive tree icons", mono: "D2", tag: "Website", url: "https://poe2db.tw" },
      { name: "Exiled Exchange 2", about: "Price checker for Path of Exile 2", use: "matching PoE 2 stats to the trade site", mono: "EE", tag: "MIT", url: "https://github.com/Kvan7/Exiled-Exchange-2" },
    ],
  },
  {
    id: "guides",
    title: "Guides and build links",
    accent: C.ok,
    items: [
      { name: "Maxroll", about: "Build guides", use: "guides and their leveling paths", mono: "MX", tag: "Website", url: "https://maxroll.gg" },
      { name: "Mobalytics", about: "Build guides", use: "guides added from a link", mono: "MB", tag: "Website", url: "https://mobalytics.gg" },
      { name: "poe.ninja", about: "Builds, characters and prices", use: "builds and characters added from a link", mono: "PN", tag: "Website", url: "https://poe.ninja" },
      { name: "pobb.in", about: "Path of Building builds as links", use: "build links for both games", mono: "PI", tag: "Website", url: "https://pobb.in" },
      { name: "pob.codes", about: "Path of Building builds as short links", use: "build links", mono: "PC", tag: "Website", url: "https://pob.codes" },
    ],
  },
];

const DISCLAIMER = "This product isn't affiliated with or endorsed by Grinding Gear Games in any way.";

// ---- text as outlines -----------------------------------------------------------------------

const r2 = (n) => Math.round(n * 100) / 100;

// Full-height digits (lnum): Alegreya Sans draws its digits at letter height by default, so
// "1" reads like a small "I". The app turns them on too (font-variant-numeric: lining-nums).
const shape = (f, str) => f.layout(str, ["lnum"]);

/** Width of `str` at `size` px, with `track` px added after each letter. */
function measure(f, str, size, track = 0) {
  const run = shape(f, str);
  const units = run.positions.reduce((w, p) => w + p.xAdvance, 0);
  return (units * size) / f.unitsPerEm + track * Math.max(0, str.length - 1);
}

// Each letter shape is defined once per picture (in font units) and reused: svg() writes the
// shapes the picture's text used into its <defs>.
const FONT_KEY = new Map([[F.regular, "r"], [F.bold, "b"], [F.caps, "c"]]);
let glyphs = new Map();

/** Draws `str` with its baseline starting at (x, y). */
function text(f, str, x, y, size, fill, { track = 0 } = {}) {
  const run = shape(f, str);
  const s = size / f.unitsPerEm;
  let pen = 0;
  let uses = "";
  run.glyphs.forEach((g, i) => {
    const p = run.positions[i];
    if (g.path.commands.length) {
      const id = `${FONT_KEY.get(f)}${g.id}`;
      if (!glyphs.has(id)) glyphs.set(id, g.path.toSVG().replace(/\d+\.\d+/g, (m) => String(Math.round(+m))));
      uses += `<use href="#${id}" x="${Math.round(pen + p.xOffset)}"${p.yOffset ? ` y="${Math.round(p.yOffset)}"` : ""}/>`;
    }
    pen += p.xAdvance + track / s;
  });
  // Font units are y-up; SVG is y-down.
  return uses ? `<g fill="${fill}" transform="translate(${r2(x)} ${r2(y)}) scale(${+s.toFixed(5)} ${-s.toFixed(5)})">${uses}</g>` : "";
}

/** Shrinks `size` until `str` fits in `max` px. */
function fit(f, str, size, max, min) {
  while (measure(f, str, size) > max && size > min) size -= 0.25;
  if (measure(f, str, size) > max) throw new Error(`"${str}" doesn't fit in ${max}px`);
  return size;
}

/**
 * Wraps `str` (with **bold** runs) into lines no wider than `max`. Each line is a list of
 * { str, bold, x } pieces; words glued to a bold run (like a comma) stay with it.
 */
function wrap(str, size, max) {
  const groups = [];
  let spaceBefore = false; // the previous run ended in a space
  str.split("**").forEach((part, i) => {
    const bold = i % 2 === 1;
    for (const m of part.matchAll(/(\s*)(\S+)/g)) {
      const piece = { str: m[2], bold };
      const space = !!m[1] || (m.index === 0 && spaceBefore);
      if (space || groups.length === 0) groups.push({ space, pieces: [piece] });
      else groups[groups.length - 1].pieces.push(piece);
    }
    if (part) spaceBefore = /\s$/.test(part);
  });
  const space = measure(F.regular, " ", size);
  const lines = [[]];
  let x = 0;
  for (const g of groups) {
    const w = g.pieces.reduce((s, p) => s + measure(p.bold ? F.bold : F.regular, p.str, size), 0);
    let line = lines[lines.length - 1];
    if (line.length && x + space + w > max) {
      lines.push((line = []));
      x = 0;
    }
    if (line.length && g.space) x += space;
    for (const p of g.pieces) {
      line.push({ ...p, x });
      x += measure(p.bold ? F.bold : F.regular, p.str, size);
    }
  }
  return lines.map((l) => ({ pieces: l, width: l.length ? l[l.length - 1].x + measure(l[l.length - 1].bold ? F.bold : F.regular, l[l.length - 1].str, size) : 0 }));
}

/** Draws wrapped lines; bold pieces in `boldFill`. `align` is "left" or "center" (around x). */
function para(lines, x, y, size, lh, fill, boldFill, align = "left") {
  return lines
    .map((l, i) => {
      const x0 = align === "center" ? x - l.width / 2 : x;
      return l.pieces.map((p) => text(p.bold ? F.bold : F.regular, p.str, r2(x0 + p.x), r2(y + i * lh), size, p.bold ? boldFill : fill)).join("");
    })
    .join("\n");
}

const plain = (s) => s.replace(/\*\*/g, "");
const attr = (s) => plain(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// ---- shared drawing -------------------------------------------------------------------------

function svg(w, h, body, label) {
  const defs = [...glyphs].map(([id, d]) => `<path id="${id}" d="${d}"/>`).join("\n");
  glyphs = new Map();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${attr(label)}">\n<defs>\n${defs}\n</defs>\n${body}\n</svg>\n`;
}

// The app's diamond, as in the icon and the installer art.
const diamond = (cx, cy, r, fill, extra = "") =>
  `<path d="M${r2(cx)} ${r2(cy - r)}L${r2(cx + r)} ${r2(cy)}L${r2(cx)} ${r2(cy + r)}L${r2(cx - r)} ${r2(cy)}Z" fill="${fill}"${extra}/>`;

const goldDefs = `<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.goldHi}"/><stop offset="1" stop-color="${C.chrome}"/></linearGradient>`;

/** A dark panel with a gold highlight along its top edge. */
function panel(w, h, { rx = 10, glow = false, hi = 0.55 } = {}) {
  return [
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17140f"/><stop offset="1" stop-color="${C.void}"/></linearGradient>`,
    `<linearGradient id="hi" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.frameHi}" stop-opacity="0"/><stop offset=".5" stop-color="${C.frameHi}" stop-opacity="${hi}"/><stop offset="1" stop-color="${C.frameHi}" stop-opacity="0"/></linearGradient>`,
    `<radialGradient id="glow" cx=".5" cy=".4" r=".55"><stop offset="0" stop-color="${C.chrome}" stop-opacity=".1"/><stop offset="1" stop-color="${C.chrome}" stop-opacity="0"/></radialGradient>`,
    `${goldDefs}</defs>`,
    `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="${rx}" fill="url(#bg)" stroke="${C.line}"/>`,
    glow ? `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${rx - 1}" fill="url(#glow)"/>` : "",
    `<rect x="${rx * 2.4}" y=".5" width="${w - rx * 4.8}" height="1" fill="url(#hi)"/>`,
  ].join("\n");
}

/** A faint passive-tree-like web of nodes (fixed, not random), mirrored for the right side. */
function constellation(x0, y0, mirror, scale = 0.7) {
  const nodes = [[20, 40], [62, 24], [96, 58], [52, 92], [128, 30], [150, 86], [104, 118], [24, 122], [186, 54], [176, 120]];
  const links = [[0, 1], [1, 2], [0, 3], [2, 3], [1, 4], [2, 5], [3, 6], [3, 7], [4, 8], [5, 8], [5, 9], [6, 9], [2, 4]];
  const at = ([x, y]) => [r2(mirror ? x0 - x * scale : x0 + x * scale), r2(y0 + y)];
  const lines = links.map(([a, b]) => `M${at(nodes[a]).join(" ")}L${at(nodes[b]).join(" ")}`).join("");
  const dots = nodes
    .map((n, i) => {
      const [x, y] = at(n);
      return i % 3 === 0
        ? `<circle cx="${x}" cy="${y}" r="4.5" fill="${C.void}" stroke="${C.frameHi}" stroke-opacity=".55" stroke-width="1.2"/>`
        : `<circle cx="${x}" cy="${y}" r="2.6" fill="${C.frame}" fill-opacity=".8"/>`;
    })
    .join("");
  return `<path d="${lines}" stroke="${C.frame}" stroke-opacity=".45" stroke-width="1"/>${dots}`;
}

/**
 * The logo, the four-link (same shape as MARK in src/renderer/brand.js), centred on (cx, cy),
 * `width` px wide. Links run from socket edge to socket edge, so the holes stay see-through.
 */
function logo(cx, cy, width) {
  const points = [[21, 60], [47, 86], [73, 60], [99, 34]];
  const s = width / 108;
  const at = ([x, y]) => [r2(cx + (x - 60) * s), r2(cy + (y - 60) * s)];
  const id = "logo-gold";
  let out = `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${r2(cy - 41 * s)}" x2="0" y2="${r2(cy + 41 * s)}"><stop offset="0" stop-color="#f2d38c"/><stop offset="1" stop-color="#b8975a"/></linearGradient></defs>`;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = at(points[i - 1]);
    const [bx, by] = at(points[i]);
    const len = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    const inset = 14 * s;
    out += `<line x1="${r2(ax + ux * inset)}" y1="${r2(ay + uy * inset)}" x2="${r2(bx - ux * inset)}" y2="${r2(by - uy * inset)}" stroke="url(#${id})" stroke-width="${r2(11 * s)}"/>`;
  }
  for (const p of points) {
    const [x, y] = at(p);
    out += `<circle cx="${x}" cy="${y}" r="${r2(10.5 * s)}" fill="none" stroke="url(#${id})" stroke-width="${r2(9 * s)}"/>`;
  }
  return out;
}

// ---- the pictures ---------------------------------------------------------------------------

function hero() {
  const H = 318;
  const cx = W / 2;
  const word = "PoEssential";
  const wSize = 66;
  const ww = measure(F.caps, word, wSize, 1.5);
  const tSize = 27;
  const tw = measure(F.bold, HERO.tagline, tSize);
  // The facts: gold small caps (capitals stay full height), a small diamond between each two.
  const fSize = 16.5;
  const fTrack = 1.3;
  const fGap = 30; // from one fact to the next; the diamond sits in the middle
  const factWs = HERO.facts.map((s) => measure(F.caps, s, fSize, fTrack));
  const factsW = factWs.reduce((a, b) => a + b, 0) + fGap * (factWs.length - 1);
  let fx = cx - factsW / 2;
  const facts = HERO.facts.flatMap((s, i) => {
    const out = [text(F.caps, s, r2(fx), 216, fSize, "url(#gold)", { track: fTrack })];
    fx += factWs[i];
    if (i < HERO.facts.length - 1) out.push(diamond(fx + fGap / 2, 210.5, 3.4, C.chrome, ` fill-opacity=".85"`));
    fx += fGap;
    return out;
  });
  // One icon per chip, drawn around (0, 0) in the same stroke as the in-game verdict marks.
  const icons = [
    // Item check: a magnifier.
    `<circle cx="-1.4" cy="-1.4" r="4.1"/><path d="M1.6 1.6L5.4 5.4"/>`,
    // Price check: a coin.
    `<circle cx="0" cy="0" r="5.4"/><path d="M0 -2.6L2.6 0L0 2.6L-2.6 0Z"/>`,
    // Passive tree: three linked nodes.
    `<path d="M-3.9 3.6L0 -3.4L3.9 3.6"/><circle cx="0" cy="-4.2" r="1.6"/><circle cx="-4.4" cy="4.4" r="1.6"/><circle cx="4.4" cy="4.4" r="1.6"/>`,
    // Guide gap: a full bar over a short one, dotted out to the full length.
    `<path d="M-5.4 -2.8H5.4M-5.4 2.8H-0.6"/><path d="M2.4 2.8H5.6" stroke-dasharray=".1 3.2"/>`,
    // Loot filter: a funnel.
    `<path d="M-5.4 -4.6H5.4L1.3 0.6V5L-1.3 3.7V0.6Z"/>`,
  ];
  const cSize = 15.5;
  const chipH = 42;
  const chipGap = 8;
  const chipWs = HERO.chips.map((name) => Math.ceil(44 + measure(F.caps, name.toLowerCase(), cSize, 0.6) + 14));
  const rowW = chipWs.reduce((a, b) => a + b, 0) + chipGap * (chipWs.length - 1);
  if (rowW > W - 40) throw new Error(`The banner's chips don't fit: ${rowW}px of ${W - 40}`);
  const chipY = 246;
  let x = cx - rowW / 2;
  const chips = HERO.chips.map((name, i) => {
    const w = chipWs[i];
    const mx = x + 23;
    const my = chipY + chipH / 2;
    const out = [
      `<rect x="${r2(x + 0.5)}" y="${chipY + 0.5}" width="${w - 1}" height="${chipH - 1}" rx="7" fill="${C.chrome}" fill-opacity=".06" stroke="${C.frameHi}" stroke-opacity=".5"/>`,
      diamond(mx, my, 13, C.chrome, ` fill-opacity=".1" stroke="${C.chrome}" stroke-opacity=".65"`),
      `<g transform="translate(${r2(mx)} ${my}) scale(1.05)" fill="none" stroke="${C.goldHi}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[i]}</g>`,
      text(F.caps, name.toLowerCase(), r2(x + 44), my + 5.5, cSize, C.text, { track: 0.6 }),
    ].join("");
    x += w + chipGap;
    return out;
  });
  return svg(
    W,
    H,
    [
      panel(W, H, { rx: 14, glow: true, hi: 0.75 }),
      `<rect x="40" y="${H - 1.5}" width="${W - 80}" height="1" fill="url(#hi)" opacity=".5"/>`,
      constellation(22, 14, false, 0.8),
      constellation(W - 22, 14, true, 0.8),
      // The logo, then the wordmark: ivory, with the E that PoE and Essential share in gold.
      logo(cx, 50, 80),
      `<path d="M${cx - 130} 50H${cx - 58}M${cx + 58} 50H${cx + 130}" stroke="${C.frameHi}" stroke-opacity=".7"/>`,
      text(F.caps, "Po", r2(cx - ww / 2), 136, wSize, C.text, { track: 1.5 }),
      text(F.caps, "E", r2(cx - ww / 2 + measure(F.caps, "Po", wSize, 1.5) + 1.5), 136, wSize, "url(#gold)", { track: 1.5 }),
      text(F.caps, "ssential", r2(cx - ww / 2 + measure(F.caps, "PoE", wSize, 1.5) + 1.5), 136, wSize, C.text, { track: 1.5 }),
      text(F.bold, HERO.tagline, r2(cx - tw / 2), 184, tSize, C.text),
      ...facts,
      ...chips,
    ].join("\n"),
    heroAlt,
  );
}

/** A button. `primary` is solid gold, the others outlined. */
function button(label, icon, primary) {
  const H = 56;
  const size = 19;
  const lw = measure(F.bold, label, size);
  const iconW = icon ? 32 : 0;
  const w = Math.ceil(lw + iconW + 52);
  const x0 = (w - lw - iconW) / 2;
  const ink = primary ? "#1d160b" : C.chrome;
  const icons = {
    download: "M0 -8V5M-5.5 0L0 5.5L5.5 0M-8 9.5H8",
    issue: "M0 -9A9 9 0 1 0 0.01 -9ZM0 -4.5V1M0 4.6V4.8",
    code: "M-4 -6L-10 0L-4 6M4 -6L10 0L4 6",
    book: "M-9 -7.5H-2.5Q0 -7.5 0 -5V8Q0 6 -2.5 6H-9ZM9 -7.5H2.5Q0 -7.5 0 -5V8Q0 6 2.5 6H9Z",
    list: "M-4 -6H9M-4 0H9M-4 6H9M-9 -6H-8M-9 0H-8M-9 6H-8",
    scale: "M0 -9V9M-6 9H6M-9 -5H9M-9 -5L-12 3H-6ZM9 -5L6 3H12Z",
  };
  return {
    w,
    svg: svg(
      w,
      H,
      [
        `<defs>${goldDefs}</defs>`,
        primary
          ? `<rect x=".5" y=".5" width="${w - 1}" height="${H - 1}" rx="9" fill="url(#gold)" stroke="#fff0c4" stroke-opacity=".6"/>`
          : `<rect x=".5" y=".5" width="${w - 1}" height="${H - 1}" rx="9" fill="#14110d" stroke="${C.frame}"/>`,
        icon
          ? `<path d="${icons[icon]}" transform="translate(${r2(x0 + 12)} ${H / 2})" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
          : "",
        text(F.bold, label, r2(x0 + iconW), H / 2 + 6.5, size, ink),
      ].join("\n"),
      label,
    ),
  };
}

/** A section heading with gold rules and diamonds. It sits on the page, so one per page theme. */
function label(title, accent, theme, big) {
  const H = big ? 56 : 34;
  const ink = theme === "dark" ? C.chrome : "#7a5f27";
  const rule = theme === "dark" ? C.frame : "#c9b58a";
  const size = big ? 24 : 15;
  const track = big ? 2 : 1.6;
  const tw = measure(F.caps, title.toLowerCase(), size, track);
  const x0 = (W - tw) / 2;
  const cy = big ? 30 : 20;
  const gap = big ? 24 : 18;
  const r = big ? 5 : 3.5;
  const len = big ? 230 : 200;
  return svg(
    W,
    H,
    [
      `<defs><linearGradient id="l" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${rule}" stop-opacity="0"/><stop offset="1" stop-color="${rule}"/></linearGradient>`,
      `<linearGradient id="r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${rule}"/><stop offset="1" stop-color="${rule}" stop-opacity="0"/></linearGradient></defs>`,
      `<rect x="${r2(x0 - gap - len - 10)}" y="${cy - 0.5}" width="${len}" height="1" fill="url(#l)"/>`,
      diamond(x0 - gap, cy, r, accent),
      text(F.caps, title.toLowerCase(), r2(x0), cy + size * 0.33, size, ink, { track }),
      diamond(x0 + tw + gap, cy, r, accent),
      `<rect x="${r2(x0 + tw + gap + 10)}" y="${cy - 0.5}" width="${len}" height="1" fill="url(#r)"/>`,
    ].join("\n"),
    title,
  );
}

/** A numbered step, full width. */
function step(n, { title, body }, accent = C.chrome) {
  const size = 15.5;
  const lh = 23;
  const tx = 92;
  const lines = wrap(body, size, W - tx - 30);
  const H = Math.round(70 + (lines.length - 1) * lh + 28);
  const cy = H / 2;
  return svg(
    W,
    H,
    [
      panel(W, H),
      diamond(48, cy, 25, accent, ` fill-opacity=".1" stroke="${accent}" stroke-opacity=".6"`),
      text(F.caps, String(n), r2(48 - measure(F.caps, String(n), 24) / 2), cy + 8, 24, accent),
      text(F.bold, title, tx, 40, fit(F.bold, title, 20, W - tx - 30, 17), C.text),
      para(lines, tx, 68, size, lh, C.note, C.text),
    ].join("\n"),
    `${n}. ${title}. ${body}`,
  );
}

/** A card with a title and wrapped text, two to a row. `h` evens out a row. */
const CARD = 392;
function measureCard(body) {
  return wrap(body, 15, CARD - 52).length;
}
function featureCard(title, body, accent, h) {
  const lines = wrap(body, 15, CARD - 52);
  return svg(
    CARD,
    h,
    [
      panel(CARD, h),
      diamond(30, 33, 6, accent, ` stroke="${accent}" stroke-opacity=".5" stroke-width="3" paint-order="stroke"`),
      text(F.bold, title, 46, 39, fit(F.bold, title, 18.5, CARD - 46 - 20, 15.5), C.text),
      para(lines, 24, 66, 15, 22, C.note, C.text),
    ].join("\n"),
    `${title}. ${body}`,
  );
}
const cardHeight = (lineCount) => 66 + (lineCount - 1) * 22 + 26;

/** A screenshot's caption: a full-width bar that sits right under the picture. */
function caption(title, body, accent = C.chrome) {
  const lines = wrap(body, 15, W - 46 - 30);
  const h = 64 + (lines.length - 1) * 22 + 22;
  return svg(
    W,
    h,
    [
      panel(W, h),
      diamond(30, 31, 6, accent, ` stroke="${accent}" stroke-opacity=".5" stroke-width="3" paint-order="stroke"`),
      text(F.bold, title, 46, 37, 18.5, C.text),
      para(lines, 46, 63, 15, 22, C.note, C.text),
    ].join("\n"),
    `${title}. ${body}`,
  );
}

/** One panel listing every feature: its name, then one short sentence. */
function featureList(list) {
  const nameX = 52;
  const textX = 262;
  const size = 15.5;
  const lh = 22;
  const pad = 16; // above and below each row's text
  const rows = list.map(([name, line]) => ({ name, lines: wrap(line, size, W - textX - 32) }));
  let y = 22;
  const out = [];
  rows.forEach((r, i) => {
    const h = r.lines.length * lh + pad * 2 - 6;
    const base = y + pad + 13;
    if (i) out.push(`<rect x="32" y="${y}" width="${W - 64}" height="1" fill="${C.line}"/>`);
    out.push(diamond(34, base - 5, 4.5, C.chrome));
    out.push(text(F.bold, r.name, nameX, base, fit(F.bold, r.name, 17, textX - nameX - 14, 14.5), C.text));
    out.push(para(r.lines, textX, base, size, lh, C.note, C.text));
    y += h;
  });
  const H = Math.round(y + 22);
  return svg(W, H, [panel(W, H), ...out].join("\n"), list.map(([n, l]) => `${n}: ${l}`).join(" "));
}

/** A full-width note with a tone, like the app's warnings. */
function callout(title, body, tone) {
  const size = 15.5;
  const lh = 23;
  const tx = 74;
  const lines = wrap(body, size, W - tx - 30);
  const H = Math.round(66 + (lines.length - 1) * lh + 24);
  return svg(
    W,
    H,
    [
      panel(W, H),
      `<rect x="1" y="12" width="3" height="${H - 24}" rx="1.5" fill="${tone}"/>`,
      diamond(40, H / 2, 17, tone, ` fill-opacity=".1" stroke="${tone}" stroke-opacity=".6"`),
      `<path d="M40 ${H / 2 - 7}V${H / 2 + 2}M40 ${H / 2 + 6.5}V${H / 2 + 7}" stroke="${tone}" stroke-width="2.6" stroke-linecap="round"/>`,
      text(F.bold, title, tx, 38, 19, C.text),
      para(lines, tx, 64, size, lh, C.note, C.text),
    ].join("\n"),
    `${title}. ${body}`,
  );
}

/** A credit card: name, what the tool is, what PoEssential uses it for, licence tag. */
function creditCard({ name, about, use, mono, tag }, accent) {
  const H = 92;
  const tx = 82;
  const tagSize = 11.5;
  const tagText = tag.toLowerCase();
  const tagW = measure(F.caps, tagText, tagSize, 0.8) + 14;
  const tagX = CARD - 30 - tagW;
  const lead = "Used for ";
  const leadW = measure(F.bold, lead, 13);
  fit(F.regular, use, 13, CARD - tx - 16 - leadW, 13);
  const monoW = measure(F.caps, mono, 18, 0.6);
  return svg(
    CARD,
    H,
    [
      panel(CARD, H),
      `<rect x="16.5" y="21.5" width="49" height="49" rx="8" fill="${accent}" fill-opacity=".1" stroke="${accent}" stroke-opacity=".5"/>`,
      text(F.caps, mono, r2(41 - monoW / 2), 52.5, 18, accent, { track: 0.6 }),
      text(F.bold, name, tx, 32, fit(F.bold, name, 17.5, tagX - tx - 8, 15), C.text),
      text(F.regular, about, tx, 53, fit(F.regular, about, 13.5, CARD - tx - 16, 12.5), C.note),
      text(F.bold, lead, tx, 72, 13, C.dim),
      text(F.regular, use, r2(tx + leadW), 72, 13, C.dim),
      `<rect x="${r2(tagX)}" y="13.5" width="${r2(tagW)}" height="19" rx="9.5" fill="none" stroke="${C.frame}"/>`,
      text(F.caps, tagText, r2(tagX + 7), 27, tagSize, C.chrome, { track: 0.8 }),
      `<path d="M${CARD - 21} 28L${CARD - 14} 21M${CARD - 19.5} 21H${CARD - 14}V26.5" fill="none" stroke="${C.frame}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    ].join("\n"),
    `${name}: ${about}. Used for ${use}. ${tag === "Website" ? "Website" : `${tag} licence`}.`,
  );
}

/** The open source panel: a title and a line, the buttons sit under it. */
function openSource() {
  const lines = wrap(OPEN_SOURCE, 16, W - 120);
  const H = Math.round(102 + (lines.length - 1) * 24 + 34);
  return svg(
    W,
    H,
    [
      panel(W, H, { glow: true }),
      diamond(W / 2, 30, 6, "url(#gold)"),
      `<path d="M${W / 2 - 56} 30H${W / 2 - 14}M${W / 2 + 14} 30H${W / 2 + 56}" stroke="${C.frameHi}" stroke-opacity=".7"/>`,
      text(F.caps, "free and open source", r2(W / 2 - measure(F.caps, "free and open source", 24, 1.5) / 2), 70, 24, "url(#gold)", { track: 1.5 }),
      para(lines, W / 2, 102, 16, 24, C.note, C.text, "center"),
    ].join("\n"),
    `Free and open source. ${OPEN_SOURCE}`,
  );
}

function creditsBanner() {
  const H = 150;
  const title = "built on the shoulders of";
  const sub = "PoEssential wouldn't work without these. Thank you.";
  const tw = measure(F.caps, title, 34, 1);
  const sw = measure(F.regular, sub, 16);
  return svg(
    W,
    H,
    [
      panel(W, H, { rx: 12, glow: true, hi: 0.7 }),
      constellation(18, 0, false),
      constellation(W - 18, 0, true),
      diamond(W / 2, 30, 7, "url(#gold)", ` stroke="#fff0c4" stroke-opacity=".5"`),
      `<path d="M${W / 2 - 60} 30H${W / 2 - 16}M${W / 2 + 16} 30H${W / 2 + 60}" stroke="${C.frameHi}" stroke-opacity=".7"/>`,
      text(F.caps, title, r2((W - tw) / 2), 82, 34, "url(#gold)", { track: 1 }),
      text(F.regular, sub, r2((W - sw) / 2), 114, 16, C.note),
    ].join("\n"),
    `Built on the shoulders of. ${sub}`,
  );
}

// ---- write the art and the README -----------------------------------------------------------

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const write = (name, body) => writeFileSync(join(out, name), body);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const md = [];
const center = (...inner) => md.push(`<p align="center">`, ...inner, `</p>`, "");
const img = (file, w, alt) => `<img src="${ART}/${file}" width="${w}" alt="${attr(alt)}">`;
const link = (url, inner) => `<a href="${url}">${inner}</a>`;
const heading = (id, title, accent = C.chrome, big = true) => {
  write(`${id}-dark.svg`, label(title, accent, "dark", big));
  write(`${id}-light.svg`, label(title, accent, "light", big));
  center(`<picture><source media="(prefers-color-scheme: dark)" srcset="${ART}/${id}-dark.svg">${img(`${id}-light.svg`, W, title)}</picture>`);
};
const buttons = (list) => {
  center(
    list
      .map(([file, labelText, icon, primary, url]) => {
        const b = button(labelText, icon, primary);
        write(file, b.svg);
        return link(url, img(file, b.w, labelText));
      })
      .join("&nbsp;&nbsp;"),
  );
};
// Two cards side by side are drawn as ONE picture the README's width: GitHub's README column is
// narrower than two separate pictures (about 766 px on a repo page), which would stack them.
const cards = (prefix, list, accent) => {
  for (let i = 0; i < list.length; i += 2) {
    const row = list.slice(i, i + 2);
    const h = cardHeight(Math.max(...row.map(([, body]) => measureCard(body))));
    const gap = W - 2 * CARD;
    const inner = row.map(([title, body], j) => {
      const x = row.length === 1 ? (W - CARD) / 2 : j * (CARD + gap);
      // Each card is its own <svg>, placed in the row.
      return featureCard(title, body, accent, h).replace("<svg ", `<svg x="${x}" `).replace(/ role="img" aria-label="[^"]*"/, "");
    });
    const alt = row.map(([title, body]) => `${title}. ${body}`).join(" ");
    const file = `${prefix}-${i / 2 + 1}.svg`;
    write(file, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${attr(alt)}">\n${inner.join("")}</svg>\n`);
    center(img(file, W, alt));
  }
};
/** Credit cards stay separate pictures (each links to its project), so they are shown narrower: two fit a row. */
const CREDIT_SHOWN = 372;

// Hero, buttons, the in-game panel.
write("hero.svg", hero());
center(img("hero.svg", W, heroAlt));
buttons([
  ["button-download.svg", "Download for Windows", "download", true, DOWNLOAD],
  ["button-download-linux.svg", "Download for Linux", "download", true, DOWNLOAD_LINUX],
  ["button-versions.svg", "All versions", "list", false, `${REPO}/releases`],
]);
const shot = ([file, title, body, alt = `Screenshot: ${title}`]) => {
  const name = `shot-${slug(title)}.svg`;
  write(name, caption(title, body));
  // The caption picture carries the words; the screenshot's own alt only names it.
  center(`<img src="docs/${file}" width="${W}" alt="${attr(alt)}">`, `<br>`, img(name, W, `${title}. ${body}`));
};
shot(IN_GAME);

// How it works.
heading("how-it-works", "How it works");
STEPS.forEach((s, i) => {
  write(`step-${i + 1}.svg`, step(i + 1, s));
  center(img(`step-${i + 1}.svg`, W, `${i + 1}. ${s.title}. ${s.body}`));
});

// The game's words, for new players.
heading("new-to-the-game", "New to Path of Exile?");
write("words.svg", featureList(WORDS));
center(img("words.svg", W, WORDS.map(([n, l]) => `${n}: ${l}`).join(" ")));

// What you get, then the main windows.
heading("what-you-get", "What you get");
write("features.svg", featureList(FEATURES));
center(img("features.svg", W, FEATURES.map(([n, l]) => `${n}: ${l}`).join(" ")));
buttons([["button-features.svg", "Every feature in detail", "book", false, "docs/features.md"]]);
SHOTS.forEach(shot);

// The videos: each in a section that opens on a click. The browser still fetches a little of each
// one with the page.
heading("videos", "See it in action");
for (const v of VIDEOS) {
  md.push(
    "<details>",
    `<summary><b>${v.title}</b> · ${v.line} <sub>(${v.length})</sub></summary>`,
    "",
    v.upload ?? `<a href="${v.file}.mp4"><img src="${v.file}.jpg" width="${W}" alt="${attr(`${v.title}: ${v.line} Opens the video.`)}"></a>`,
    "",
    "</details>",
    "",
  );
}
md.push("");

// Installing: Windows, then Linux.
heading("installing", "Installing");
const installSteps = (prefix, list) =>
  list.forEach((s, i) => {
    write(`${prefix}-${i + 1}.svg`, step(i + 1, s));
    const pic = img(`${prefix}-${i + 1}.svg`, W, `${i + 1}. ${s.title}. ${s.body}`);
    center(s.url ? link(s.url, pic) : pic);
  });
heading("installing-windows", "Windows 10 or 11", C.chrome, false);
installSteps("install", INSTALL);
heading("installing-linux", "Linux", C.chrome, false);
installSteps("install-linux", INSTALL_LINUX);
write("linux-needs.svg", callout("What Linux needs", LINUX_NEEDS, C.info));
center(img("linux-needs.svg", W, `What Linux needs. ${LINUX_NEEDS}`));
write("pob-included.svg", callout("You don't need to install Path of Building", POB_INCLUDED, C.info));
center(img("pob-included.svg", W, `You don't need to install Path of Building. ${POB_INCLUDED}`));
write("updates.svg", callout("Updates", UPDATES, C.info));
center(img("updates.svg", W, `Updates. ${UPDATES}`));
write("fullscreen.svg", callout("Play in windowed fullscreen", FULLSCREEN, C.warn));
center(img("fullscreen.svg", W, `Play in windowed fullscreen. ${FULLSCREEN}`));

// Is it safe?
heading("is-it-safe", "Is it safe?", C.ok);
cards("safe", SAFETY, C.ok);

// Open source.
write("open-source.svg", openSource());
center(img("open-source.svg", W, `Free and open source. ${OPEN_SOURCE}`));
buttons([
  ["button-issue.svg", "Open an issue", "issue", true, `${REPO}/issues`],
  ["button-developing.svg", "DEVELOPING.md", "code", false, "DEVELOPING.md"],
  ["button-licence.svg", "MIT License", "scale", false, "LICENSE"],
]);

// Credits.
write("credits.svg", creditsBanner());
center(img("credits.svg", W, "Built on the shoulders of: PoEssential wouldn't work without these. Thank you."));
for (const g of CREDITS) {
  heading(`credits-${g.id}`, g.title, g.accent, false);
  center(
    g.items
      .map((item) => {
        const file = `credit-${slug(item.name)}.svg`;
        write(file, creditCard(item, g.accent));
        return link(item.url, img(file, CREDIT_SHOWN, `${item.name}: ${item.about}`));
      })
      .join("\n"),
  );
}
md.push(
  "Licences and details: [importer/NOTICE.md](importer/NOTICE.md) and [overlay/NOTICE.md](overlay/NOTICE.md).",
  "The installed app lists every library it ships in `THIRD-PARTY-NOTICES.md`.",
  "",
  "---",
  "",
  `<sub>${DISCLAIMER}</sub>`,
  "",
);

writeFileSync(
  join(root, "README.md"),
  `<!-- Written by overlay/scripts/make-readme.mjs: change the words there and run it again. -->\n\n${md.join("\n")}`,
);
console.log(`README.md and ${readdirSync(out).length} pictures in ${ART}/`);
