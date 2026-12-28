// The guide author's notes on the chosen stage: a strip over Home's gear, and for longer notes a
// panel beside it. Short notes are whole in the strip; stages without notes show nothing.
import { wireGem } from "./gem-hover.js";
import { hideCard } from "./hover-card.js";
import { svg } from "./icons.js";
import { artTile, el, watchScroll } from "./ui.js";

const $ = (id) => document.getElementById(id);
const RARITY = { UNIQUE: "unique", RELIC: "unique", RARE: "rare", MAGIC: "magic" };

/** "skills, gear and passives" */
const listed = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/**
 * `opts`: `gemCards` reads the gems' cards; `slotCard(anchor, slot)` shows the hover card of a slot
 * of the guide's gear.
 */
export function mountNotes(opts) {
  const strip = $("author-strip");
  const panel = $("author-panel");
  const grid = $("home-grid");
  let shown; // what's drawn, as JSON: the page draws itself often, and the reader's place must stay
  let view;
  let page;
  let openButton;
  /** How far the notes were read: a hidden panel forgets it. */
  let place = 0;

  const isOpen = () => !panel.hidden;
  /** Straight there: .scroll-panel's smooth scrolling is slow over notes this long. */
  const goTo = (top) => $("author-body").scrollTo({ top, behavior: "instant" });
  /** The slots on the doll that hold the item, when the doll can be seen beside the panel. */
  const cells = (slots) => slots.map((s) => document.querySelector(`#doll .gslot[data-slot="${CSS.escape(s)}"]`)).filter((c) => c?.offsetParent && getComputedStyle(c).visibility !== "hidden");

  function setOpen(open, { focus = true } = {}) {
    if (open === isOpen()) return;
    if (!open) place = $("author-body").scrollTop;
    panel.hidden = !open;
    if (open) goTo(place);
    // What the panel covers can't be reached or seen through it.
    grid.classList.toggle("notes-open", open);
    unlight();
    hideCard();
    if (openButton) {
      openButton.textContent = open ? "Close notes" : "Read all notes";
      openButton.setAttribute("aria-expanded", String(open));
    }
    if (!focus) return;
    if (open) $("author-body").focus({ preventScroll: true });
    else openButton?.focus();
  }

  const lit = new Set();
  function unlight() {
    for (const c of lit) c.classList.remove("named");
    lit.clear();
  }

  /** An item, gem or passive the author names: its picture, and where it is in the guide. */
  function name(r, at) {
    const node = el("span", `note-name ${RARITY[r.rarity] ?? ""}`.trim(), r.art && opts.artOn() ? artTile(r.art, null, "note-art") : null, r.name);
    if (r.slots) {
      node.classList.add("points");
      node.tabIndex = 0;
      const enter = () => {
        const found = cells(r.slots);
        for (const c of found) {
          c.classList.add("named");
          lit.add(c);
        }
        // Not on the doll (a jewel, a flask), or the doll is covered: the item's own card instead.
        if (!found.length) opts.slotCard(node, r.slots[0]);
      };
      const leave = () => {
        unlight();
        hideCard();
      };
      node.addEventListener("mouseenter", enter);
      node.addEventListener("mouseleave", leave);
      node.addEventListener("focus", () => node.matches(":focus-visible") && enter());
      node.addEventListener("blur", leave);
    } else if (r.gem) {
      node.classList.add("points");
      node.tabIndex = 0;
      wireGem(node, r.gem, { ask: opts.gemCards, at: `notes:${at}`, art: opts.artOn() });
    }
    return node;
  }
  const words = (text, at) => text.map((r, i) => (typeof r === "string" ? r : name(r, `${at}.${i}`)));

  /** A section's blocks: points and steps that follow each other are one list. */
  function blocks(list, at) {
    const out = [];
    for (const [i, b] of list.entries()) {
      const id = `${at}.${i}`;
      if (b.kind === "p") out.push(el("p", "", ...words(b.text, id)));
      else if (b.kind === "h") out.push(el("h4", "", ...words(b.text, id)));
      else {
        const tag = b.kind === "step" ? "OL" : "UL";
        const last = out.at(-1);
        const item = el("li", b.sub ? "sub" : "", el("span", "", ...words(b.text, id)));
        if (last && (last.tagName === tag || (b.sub && last.tagName !== "P" && last.tagName !== "H4"))) last.append(item);
        else out.push(el(tag.toLowerCase(), "", item));
      }
    }
    return out;
  }

  function link() {
    if (!page?.url) return null;
    const a = el("a", "note-link", `Full guide on ${page.site}`, svg("window", "icon sm"));
    a.href = page.url;
    a.title = page.url;
    a.target = "_blank";
    a.rel = "noreferrer";
    return a;
  }

  function draw() {
    const title = view.author ? `${view.author}'s notes` : "Author's notes";
    const first = view.sections[0];
    const text = view.short
      ? blocks(first.blocks, "strip")
      : first.id === "stage"
        ? [el("p", "cut", first.blocks.filter((b) => b.kind !== "h").map((b) => b.text.map((r) => (typeof r === "string" ? r : r.name)).join("")).join(" "))]
        : [el("p", "", `What the author says about ${listed(view.sections.map((s) => s.title.toLowerCase()))} at this stage.`)];
    openButton = undefined;
    if (!view.short) {
      openButton = el("button", "btn", isOpen() ? "Close notes" : "Read all notes");
      openButton.type = "button";
      openButton.setAttribute("aria-expanded", String(isOpen()));
      openButton.setAttribute("aria-controls", "author-panel");
      openButton.addEventListener("click", () => setOpen(!isOpen()));
    }
    strip.replaceChildren(el("div", "note-text", el("h3", "note-title", `${title} on ${view.stage}`), ...text), openButton ?? link() ?? "");
    if (view.short) return;

    $("author-h").textContent = title;
    $("author-stage").textContent = view.stage;
    const jumps = $("author-jumps");
    jumps.hidden = view.sections.length < 2;
    const body = $("author-body");
    const parts = view.sections.map((s, i) => {
      const node = el("section", "", el("h3", "note-title", s.title), ...blocks(s.blocks, String(i)));
      const jump = el("button", "seg-btn", s.title);
      jump.type = "button";
      jump.addEventListener("click", () => {
        goTo(body.scrollTop + node.getBoundingClientRect().top - body.getBoundingClientRect().top - 14);
        node.classList.remove("found");
        void node.offsetWidth; // starts the highlight again
        node.classList.add("found");
      });
      return { node, jump };
    });
    jumps.replaceChildren(...parts.map((p) => p.jump));
    body.replaceChildren(...parts.map((p) => p.node));
    goTo((place = 0));
    $("author-foot").replaceChildren(el("span", "note-hint", "Point at an item to find it in the gear."), link() ?? "");
    watchScroll(body);
  }

  $("author-close").append(svg("remove", "icon"));
  $("author-close").addEventListener("click", () => setOpen(false));
  panel.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    setOpen(false);
  });

  return {
    /** `notes`: the stage's notes (GuideNotesView) or none. `from`: the guide's page, { url, site }. */
    render(notes, from) {
      const now = JSON.stringify([notes, from, opts.artOn()]);
      if (now === shown) return;
      shown = now;
      view = notes;
      page = from;
      strip.hidden = !notes;
      // Another stage: an open panel goes on with that stage's notes, or closes when it has none to read.
      if (!notes || notes.short) setOpen(false, { focus: false });
      if (notes) draw();
      else strip.replaceChildren();
    },
    close: () => setOpen(false, { focus: false }),
  };
}
