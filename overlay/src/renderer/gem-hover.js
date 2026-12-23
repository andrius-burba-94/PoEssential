// Gem names that show the gem's card (gem-card.js), wherever a page names one: Home's gem list and
// DPS pick, the Guide gap and Patch impact reports. Gems come from the main process with a key
// (gemCards.ts); the cards are read once per page and kept.
import { gemCardParts } from "./gem-card.js";
import { cardOpen, hideCard, placeCard, scrollCard } from "./hover-card.js";
import { svg } from "./icons.js";
import { artTile, el } from "./ui.js";

/** Cards read so far, by gem key, and why the last read failed. */
const cards = new Map();
let failed;
let asking;
/** The gem whose card is open (or about to be): its element, the gem, and how it was wired. */
let open;
let timer;

/** Reads the cards of the gems the pages show; the open one is drawn again with its text. */
function read(ask) {
  asking ??= ask()
    .then((r) => {
      for (const [key, card] of Object.entries(r?.cards ?? {})) cards.set(key, card);
      failed = r?.error;
    })
    .catch(() => (failed = "PoEssential couldn't ask Path of Building."))
    .finally(() => {
      asking = undefined;
      // This read may have started before the page named the gem now open: ask once more for it.
      if (open && !failed && !cards.has(open.gem.key)) {
        if (!open.again) {
          open.again = true;
          return read(open.opts.ask);
        }
        failed = "the page has changed since. Point at the gem again.";
      }
      if (open?.shown && cardOpen()) draw();
    });
}

/** Another Path of Building answers from now on: it can say something else. */
export function forgetGemCards() {
  cards.clear();
}

function draw() {
  const { node, gem, opts } = open;
  const picture = gem.art && opts.art !== false ? artTile(gem.art, svg("book", "icon kind"), "gem-pic") : undefined;
  open.shown = true;
  placeCard(node, gemCardParts(gem, cards.get(gem.key), { error: failed, picture }), { kind: "is-gem", beside: opts.beside?.(), stack: opts.stack });
}

function close() {
  clearTimeout(timer);
  if (open?.shown) hideCard();
  open = undefined;
}

/**
 * Hovering or focusing `node` shows a gem's card. `gem`: the gem, or a function giving it now (or
 * none). `opts`: `ask` reads the cards (the page's api.gemCards), `at` names the place, so the card
 * stays open when the page draws itself again; `art: false` leaves the picture out; `beside` and
 * `stack` place it (hover-card.js); `wait` ms before it opens under the mouse.
 */
export function wireGem(node, gem, opts) {
  const now = () => (typeof gem === "function" ? gem() : gem);
  if (opts.at) node.dataset.gemAt = opts.at;
  node.setAttribute("aria-describedby", "gear-tip");
  node.gemHover = { now, opts };
  const show = (wait = 0) => {
    const g = now();
    close();
    if (!g) return;
    open = { node, gem: g, opts, shown: false };
    if (!cards.has(g.key)) {
      failed = undefined;
      read(opts.ask);
    }
    if (wait) timer = setTimeout(draw, wait);
    else draw();
  };
  const leave = () => open?.node === node && close();
  node.addEventListener("mouseenter", () => show(opts.wait));
  node.addEventListener("focus", () => node.matches(":focus-visible") && show());
  node.addEventListener("mouseleave", leave);
  node.addEventListener("blur", leave);
  // A card taller than the window scrolls first, then the page does.
  node.addEventListener("wheel", (e) => open?.node === node && open.shown && scrollCard(e.deltaY, true) && e.preventDefault(), { passive: false });
  node.addEventListener("keydown", (e) => {
    if ((e.key === "PageDown" || e.key === "PageUp") && scrollCard(e.key === "PageDown" ? 200 : -200)) e.preventDefault();
  });
}

/**
 * After a page drew itself again: the open card stays while the same gem is still in the same
 * place, else it closes. True when a gem's card is (still) open.
 */
export function refreshGemCard() {
  if (!open) return false;
  const node = open.node.isConnected ? open.node : open.opts.at ? document.querySelector(`[data-gem-at="${CSS.escape(open.opts.at)}"]`) : null;
  const gem = node?.gemHover?.now();
  const same = gem?.key === open.gem.key;
  if (!node || !gem || (!same && node !== open.node)) {
    close();
    return false;
  }
  if (node === open.node && same) return true;
  // Put away with Esc: it stays away.
  const shown = open.shown && cardOpen();
  open = { node, gem, opts: node.gemHover.opts, shown };
  if (!cards.has(gem.key)) read(open.opts.ask);
  if (shown) draw();
  return true;
}

const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `text` with each of these gems' names in it showing its card: a list of strings and nodes.
 * `opts` as in wireGem, plus `focusable: false` inside a button or a summary, which can't hold
 * another control (the name then only answers to the mouse).
 */
export function gemText(text, gems, opts) {
  const byName = new Map();
  for (const g of gems ?? []) if (g.name && !byName.has(g.name)) byName.set(g.name, g);
  if (!text || !byName.size) return [text];
  // Longest first: "Fireball of Radiation" before "Fireball".
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escaped);
  return text.split(new RegExp(`(?<![\\p{L}\\d])(${names.join("|")})(?![\\p{L}\\d])`, "u")).flatMap((part, i) => {
    if (i % 2 === 0) return part ? [part] : [];
    const node = el(opts.focusable === false ? "span" : "button", "gem-link", part);
    if (node instanceof HTMLButtonElement) node.type = "button";
    wireGem(node, byName.get(part), { ...opts, at: opts.at ? `${opts.at}:${i}` : undefined });
    return [node];
  });
}
