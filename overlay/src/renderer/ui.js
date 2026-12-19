// Small UI helpers shared by the windows' pages: info tooltips and quiet scrolling panels.
import { svg } from "./icons.js";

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
