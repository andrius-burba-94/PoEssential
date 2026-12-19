// Small UI helpers shared by the windows' pages: info tooltips and quiet scrolling panels.
import { svg } from "./icons.js";
// Every page that uses these helpers gets the same smooth mouse wheel.
import "./smooth-scroll.js";

export function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== undefined && c !== null && c !== false) e.append(c);
  return e;
}

let tipSeq = 0;
/**
 * An (i) button with its explanation in a tooltip (hover or keyboard focus). `label` names the
 * button for screen readers; `opts.side` "right" opens the tooltip leftwards, `opts.up` above.
 * Content is text or nodes (never HTML strings).
 */
export function infoTip(label, content, opts = {}) {
  const id = `tip-${++tipSeq}`;
  const btn = el("button", "info-btn", svg("info", "icon"));
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.setAttribute("aria-describedby", id);
  const tip = el("span", `tip${opts.side === "right" ? " right" : ""}${opts.up ? " up" : ""}`, ...(Array.isArray(content) ? content : [content]));
  tip.id = id;
  tip.setAttribute("role", "tooltip");
  return el("span", `has-tip${opts.cls ? ` ${opts.cls}` : ""}`, btn, tip);
}

/**
 * Every .has-tip > .tip opens in the page's top layer (a manual popover), placed next to its
 * button and kept inside the window. Menus and scrolling panels clip their content, so a tip
 * drawn inside them would be cut off. `.right` lines the tip up with the button's right edge,
 * `.up` prefers above; either flips when there's no room. A wrap with `.pinned` keeps its tip open
 * (tree key). Runs once per page, for tips made by infoTip and by hand.
 */
const OPEN_TIPS = new Set();
/** An open tip whose content changes size (e.g. the tree key gains a line) is placed again. */
const tipSizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver((entries) => {
  for (const e of entries) {
    const wrap = e.target.parentElement;
    if (wrap && OPEN_TIPS.has(wrap) && e.target.matches(":popover-open")) placeTipNear(wrap, e.target);
  }
});
function tipOf(wrap) {
  return wrap?.querySelector(":scope > .tip") ?? undefined;
}
function showTip(wrap) {
  const tip = tipOf(wrap);
  if (!tip || !wrap.isConnected) return;
  if (!tip.hasAttribute("popover")) tip.setAttribute("popover", "manual");
  if (!tip.matches(":popover-open")) {
    try {
      tip.showPopover();
    } catch {
      return;
    }
  }
  OPEN_TIPS.add(wrap);
  tipSizes?.observe(tip);
  placeTipNear(wrap, tip);
}
function hideTip(wrap) {
  const tip = tipOf(wrap);
  OPEN_TIPS.delete(wrap);
  if (!tip || wrap.classList.contains("pinned")) return;
  if (tip.matches?.(":popover-open")) tip.hidePopover();
}
/** Pins a .has-tip's tip open (it stays when the mouse leaves or focus moves) or unpins it. */
export function pinTip(wrap, on) {
  wrap.classList.toggle("pinned", on);
  if (on) showTip(wrap);
  else {
    const tip = tipOf(wrap);
    OPEN_TIPS.delete(wrap);
    if (tip?.matches(":popover-open") && !wrap.matches(":hover")) tip.hidePopover();
  }
}
export function placeTipNear(wrap, tip) {
  const a = (wrap.querySelector(":scope > button, :scope > .info-btn") ?? wrap).getBoundingClientRect();
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const gap = 8;
  let left = tip.classList.contains("right") ? a.right + 8 - w : a.left - 8;
  left = Math.max(gap, Math.min(left, vw - w - gap));
  const below = a.bottom + gap;
  const above = a.top - gap - h;
  const fitsBelow = below + h <= vh - gap;
  const fitsAbove = above >= gap;
  let top = tip.classList.contains("up") ? (fitsAbove || !fitsBelow ? above : below) : fitsBelow || !fitsAbove ? below : above;
  top = Math.max(gap, Math.min(top, vh - h - gap));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}
if (typeof document !== "undefined" && !window.__poessTips) {
  window.__poessTips = true;
  const wrapOf = (t) => (t instanceof Element ? t.closest(".has-tip") : null);
  document.addEventListener("pointerover", (e) => {
    const wrap = wrapOf(e.target);
    if (wrap && tipOf(wrap)) showTip(wrap);
  });
  document.addEventListener("pointerout", (e) => {
    const wrap = wrapOf(e.target);
    if (!wrap || wrap.contains(e.relatedTarget) || wrap.contains(document.activeElement)) return;
    hideTip(wrap);
  });
  document.addEventListener("focusin", (e) => {
    const wrap = wrapOf(e.target);
    if (wrap && tipOf(wrap) && e.target.matches(":focus-visible")) showTip(wrap);
  });
  document.addEventListener("focusout", (e) => {
    const wrap = wrapOf(e.target);
    if (!wrap || wrap.contains(e.relatedTarget) || wrap.matches(":hover")) return;
    hideTip(wrap);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const w of [...OPEN_TIPS]) if (!w.classList.contains("pinned")) hideTip(w);
  });
  const replace = () => {
    for (const w of [...OPEN_TIPS]) {
      const tip = tipOf(w);
      if (!w.isConnected || !tip) OPEN_TIPS.delete(w);
      else placeTipNear(w, tip);
    }
  };
  window.addEventListener("resize", replace);
  document.addEventListener("scroll", replace, { capture: true, passive: true });
}

/**
 * Keeps .more-above / .more-below on a scrolling panel (.scroll-panel), so its soft fade only shows
 * where there is more to scroll to. Add .sideways for a panel that scrolls left and right.
 */
export function watchScroll(panel) {
  if (panel.dataset.watched) return update(panel);
  panel.dataset.watched = "1";
  panel.addEventListener("scroll", () => update(panel), { passive: true });
  new ResizeObserver(() => update(panel)).observe(panel);
  new MutationObserver(() => update(panel)).observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  update(panel);
}
function update(p) {
  const side = p.classList.contains("sideways");
  const pos = side ? p.scrollLeft : p.scrollTop;
  const room = side ? p.scrollWidth - p.clientWidth : p.scrollHeight - p.clientHeight;
  p.classList.toggle("more-above", pos > 2);
  p.classList.toggle("more-below", room - pos > 2);
  // At 125% display scaling content that fits can measure a pixel too tall: no scrollbar for that.
  p.classList.toggle("fits", room <= 1);
}

/**
 * An item or gem picture (poess-art path, see itemArt.ts) in a frame, over `fallback` (an icon
 * node) until it loads; the icon stays if there's no picture. Flasks and some gems come as a
 * strip of three layers (frame, liquid, symbol) that are stacked here.
 */
export function artTile(path, fallback, cls = "art-tile") {
  const tile = el("span", cls, fallback);
  if (!path) return tile;
  const url = `poess-art://item/${path.split("/").map(encodeURIComponent).join("/")}`;
  const img = el("img", "art-img");
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  img.addEventListener("load", () => {
    const w = img.naturalWidth, h = img.naturalHeight;
    const order = path.startsWith("Flasks/") && w * 2 === h * 3 ? [0, 2, 1] : path.startsWith("Gems/") && w === h * 3 ? [2, 1, 0] : null;
    let shown = img;
    if (order) {
      shown = el("span", "art-img art-strip");
      for (const i of order) {
        const layer = el("span", "art-layer");
        layer.style.backgroundImage = `url("${url}")`;
        layer.style.backgroundPosition = `${i * 50}% 0`;
        shown.append(layer);
      }
    }
    tile.replaceChildren(shown);
    tile.classList.add("has-art");
  });
  img.addEventListener("error", () => img.remove());
  img.src = url;
  return tile;
}
