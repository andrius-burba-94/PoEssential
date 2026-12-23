// The page's one hover card (#gear-tip): what a gear slot is checked against, an import's notes, a
// gem (gem-hover.js). It lets the mouse through, and opens in the top layer, so it also shows over
// the report dialog. Styles: hover-card.css.
import { el } from "./ui.js";

const EDGE = 8;

function cardNode() {
  let tip = document.getElementById("gear-tip");
  if (!tip) {
    tip = el("div", "gear-tip");
    tip.id = "gear-tip";
    tip.setAttribute("role", "tooltip");
    tip.setAttribute("popover", "manual");
    document.body.append(tip);
  }
  return tip;
}

export const cardOpen = () => !!document.getElementById("gear-tip")?.matches(":popover-open");

export function hideCard() {
  if (cardOpen()) document.getElementById("gear-tip").hidePopover();
}

/** Scrolls the open card; false when it's closed or all of it shows (passOn: also when it's at its end). */
export function scrollCard(by, passOn = false) {
  const tip = document.getElementById("gear-tip");
  if (!cardOpen() || tip.scrollHeight <= tip.clientHeight + 1) return false;
  const before = tip.scrollTop;
  tip.scrollTop += by;
  return !passOn || tip.scrollTop !== before;
}

// Esc puts the card away without moving the mouse or the focus; the dialog under it stays open.
document.addEventListener(
  "keydown",
  (e) => {
    if (e.key !== "Escape" || !cardOpen()) return;
    hideCard();
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);

/**
 * Shows the card next to `anchor`: beside it when there's room, else below or above. `kind` is an
 * extra class. `beside`: clear of this element (the panel the anchor is in) instead of the anchor.
 * `stack`: below or above the anchor, whichever has more room, and no taller than that room, so
 * what's beside the anchor stays readable; `beside` does the same when there's no room beside it.
 */
export function placeCard(anchor, parts, { kind = "", beside, stack = false } = {}) {
  const tip = cardNode();
  tip.className = `gear-tip ${kind}`.trim();
  tip.replaceChildren(...parts);
  tip.style.maxHeight = "";
  // Opened again: on top of a dialog that opened since.
  if (cardOpen()) tip.hidePopover();
  tip.showPopover();
  tip.scrollTop = 0;
  const r = anchor.getBoundingClientRect();
  const side = (beside ?? anchor).getBoundingClientRect();
  const W = window.innerWidth;
  const H = window.innerHeight;
  const w = tip.offsetWidth;
  let left = side.right + EDGE;
  if (left + w > W - EDGE) left = side.left - EDGE - w;
  let top = Math.max(EDGE, Math.min(r.top, H - tip.offsetHeight - EDGE));
  if (stack || left < EDGE) {
    left = Math.max(EDGE, Math.min(r.left, W - w - EDGE));
    const below = H - EDGE - r.bottom - 6;
    const above = r.top - 6 - EDGE;
    const clear = stack || !!beside;
    if (clear && tip.offsetHeight > Math.max(below, above)) tip.style.maxHeight = `${Math.floor(Math.max(below, above))}px`;
    const h = tip.offsetHeight;
    top = h <= below || (clear && below >= above) ? r.bottom + 6 : Math.max(EDGE, r.top - 6 - h);
  }
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}
