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
  // start screen (24 grid)
  book: ["M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z", "M5 19.5A1.5 1.5 0 0 0 6.5 21H19", "M9 7.5h6"],
  person: ["M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4.5 21c.6-4 3.6-6 7.5-6s6.9 2 7.5 6"],
  list: ["M9.5 6.5H20", "M9.5 12H20", "M9.5 17.5H20", "M4.5 6.5h.5", "M4.5 12h.5", "M4.5 17.5h.5"],
  plus: ["M8 3.5v9", "M3.5 8h9"],
  minus: ["M3.5 8h9"],
  search: ["M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z", "M11 11l3.5 3.5"],
  // chrome
  diamond: ["M8 1.5l6.5 6.5L8 14.5 1.5 8z"],
  remove: ["M4.5 4.5l7 7", "M11.5 4.5l-7 7"],
  chevron: ["M6 4l4 4-4 4"],
  folder: ["M2 4.5h4l1.5 1.5H14v7H2z"],
  undo: ["M5 6H10a3.5 3.5 0 0 1 0 7H6", "M7.5 3.5L5 6l2.5 2.5"],
  cog: ["M8 10.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z", "M8 12.6a4.6 4.6 0 1 0 0-9.2 4.6 4.6 0 0 0 0 9.2z", "M8 1.2v2.2", "M8 12.6v2.2", "M1.2 8h2.2", "M12.6 8h2.2", "M3.2 3.2l1.5 1.5", "M11.3 11.3l1.5 1.5", "M3.2 12.8l1.5-1.5", "M11.3 4.7l1.5-1.5"],
  window: ["M9.5 2.5h4v4", "M13.5 2.5L8 8", "M12 9.5v4H2.5V4h4"],
  columns: ["M2.5 3h4.5v10H2.5z", "M9 3h4.5v10H9z"],
  tree: ["M8 3.2a1.4 1.4 0 1 0 0 .01", "M3.5 12a1.4 1.4 0 1 0 0 .01", "M12.5 12a1.4 1.4 0 1 0 0 .01", "M8 4.6v3.4", "M8 8L4.3 10.9", "M8 8l3.7 2.9"],
  // reports: Guide gap (you against the guide, bar by bar) and Patch impact (an update's turn)
  gap: ["M2 13.5h12", "M4 13.5V8", "M8 13.5V3", "M12 13.5V6.5", "M3 5.5h2", "M11 3.5h2"],
  patch: ["M13 8a5 5 0 1 1-1.6-3.7", "M13.2 2.6v2.9h-2.9", "M8 5.5V8l1.8 1.3"],
  edit: ["M10.5 3l2.5 2.5L6 12.5H3.5V10z"],
  // the tour's video controls
  play: ["M5 3.5l7.5 4.5L5 12.5z"],
  pause: ["M5.5 3.5v9", "M10.5 3.5v9"],
  expand: ["M2.5 6V2.5H6", "M13.5 6V2.5H10", "M2.5 10v3.5H6", "M13.5 10v3.5H10"],
  // gear slots (24 grid): faint glyphs behind the slot frames
  weapon: ["M18.5 3.5l2 2L9 17l-2-2z", "M5.5 13.5l5 5", "M7.8 16.2L4 20"],
  helmet: ["M4.5 16v-4a7.5 7.5 0 0 1 15 0v4", "M3.5 16h17", "M8 12.5h8", "M12 4.5v3"],
  body: ["M8 3.5l-4 3 1.5 4.5L7 10v10.5h10V10l1.5 1L20 6.5l-4-3", "M8 3.5c1 1.4 2.4 2 4 2s3-.6 4-2"],
  gloves: ["M7.5 21v-8L5.2 8.8a1.2 1.2 0 0 1 2-1.3l1.8 2.8V4.6a1.2 1.2 0 0 1 2.4 0V10", "M11.4 9.6V3.9a1.2 1.2 0 0 1 2.4 0V10", "M13.8 10V5.2a1.2 1.2 0 0 1 2.4 0V11", "M16.2 9.5a1.2 1.2 0 0 1 2.4 0v4c0 3-1.4 5-3 6.2V21"],
  boots: ["M8 3.5h5.5v9l5 3.2c1 .7 1.5 1.5 1.5 2.6v1.2H7l-.6-5.2z", "M8 8h5.5"],
  belt: ["M3 9.5h18v5H3z", "M10 8.5h4v7h-4z", "M12 10.5v3"],
  ring: ["M12 20.5a6 6 0 1 0 0-12 6 6 0 0 0 0 12z", "M9.5 4.5h5L12 8z"],
  amulet: ["M5 3.5c0 6 3 9.2 7 9.6", "M19 3.5c0 6-3 9.2-7 9.6", "M12 14l3 3.5-3 3.5-3-3.5z"],
  flask: ["M9.5 3.5h5", "M10.5 3.5v5L6 17a3 3 0 0 0 2.7 4h6.6A3 3 0 0 0 18 17l-4.5-8.5v-5", "M7.3 15h9.4"],
  charm: ["M12 3.5l6 4v9l-6 4-6-4v-9z", "M12 8.5v7", "M9 12h6"],
  bow: ["M7 3.5c5 1.5 8.5 5 8.5 8.5S12 19 7 20.5z", "M3.5 12h17", "M17.5 9l3 3-3 3"],
  quiver: ["M7.5 9.5h9L15.3 21H8.7z", "M8.2 14h7.6", "M10 9.5v-6", "M8.3 5.2L10 3.5l1.7 1.7", "M14.2 9.5v-4", "M12.9 6.8l1.3-1.3 1.7 1.7"],
  shield: ["M12 3.5l7.5 2.5v5.5c0 4.5-3 7.5-7.5 9.5-4.5-2-7.5-5-7.5-9.5V6z", "M12 7.5v9", "M8.5 11h7"],
  jewel: ["M7.5 5h9l3.5 4.5L12 20 4 9.5z", "M4 9.5h16", "M9.5 5L12 20l2.5-15"],
};

const BIG = new Set(["keep", "craft", "maybe", "skip", "pending", "book", "person", "list", "weapon", "helmet", "body", "gloves", "boots", "belt", "ring", "amulet", "flask", "charm", "bow", "quiver", "shield", "jewel"]);

/** svg("check", "icon ok") -> <svg class="icon ok">…</svg> */
export function svg(name, cls = "icon", label) {
  const big = BIG.has(name);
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
