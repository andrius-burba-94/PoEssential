// A small authored SVG icon set, one stroke weight, drawn with createElementNS (CSP-safe).
const NS = "http://www.w3.org/2000/svg";

const PATHS = {
  // status
  check: ["M3.5 8.5l3 3 6-7"],
  below: ["M8 3.5v8", "M4.5 8.5L8 12l3.5-3.5"], // value below the guide's
  up: ["M8 12.5v-8", "M4.5 7.5L8 4l3.5 3.5"],
  cross: ["M4 4l8 8", "M12 4l-8 8"],
  warn: ["M8 2.5l6 11H2z", "M8 7v2.8", "M8 11.6v.2"],
  info: ["M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z", "M8 7.5V11", "M8 5v.2"],
  // verdicts (24 grid scaled)
  keep: ["M4 12.5l5 5 11-12"],
  craft: ["M14 4l6 6-3 3-6-6z", "M11 7l-7.5 7.5a2.1 2.1 0 0 0 3 3L14 10"],
  maybe: ["M12 3l9 9-9 9-9-9z", "M12 8v5", "M12 16v.2"],
  skip: ["M6 6l12 12", "M18 6L6 18"],
  pending: ["M12 3a9 9 0 1 0 9 9"],
  // chrome
  diamond: ["M8 1.5l6.5 6.5L8 14.5 1.5 8z"],
  remove: ["M4.5 4.5l7 7", "M11.5 4.5l-7 7"],
  chevron: ["M6 4l4 4-4 4"],
  folder: ["M2 4.5h4l1.5 1.5H14v7H2z"],
  undo: ["M5 6H10a3.5 3.5 0 0 1 0 7H6", "M7.5 3.5L5 6l2.5 2.5"],
};

/** svg("check", "icon ok") -> <svg class="icon ok">…</svg> */
export function svg(name, cls = "icon", label) {
  const big = ["keep", "craft", "maybe", "skip", "pending"].includes(name);
  const el = document.createElementNS(NS, "svg");
  el.setAttribute("viewBox", big ? "0 0 24 24" : "0 0 16 16");
  el.setAttribute("class", cls);
  if (label) {
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", label);
  } else el.setAttribute("aria-hidden", "true");
  for (const d of PATHS[name] ?? []) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    el.append(p);
  }
  return el;
}
