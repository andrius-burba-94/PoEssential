// PoEssential's logo, the four-link: four linked sockets that make a tick. Drawn as SVG for the
// windows (createElementNS, CSP-safe) and on a canvas for the passive tree's middle.
// The same shape is drawn by scripts/brand-mark.mjs (app icon, installer art), by trayIcon() in
// main/main.ts and by scripts/make-readme.mjs: keep them in step.
const NS = "http://www.w3.org/2000/svg";

/** In a 120 x 120 box: socket centres, socket radius, hole radius, link width. The mark spans x 6–114, y 19–101. */
export const MARK = { points: [[21, 60], [47, 86], [73, 60], [99, 34]], r: 15, hole: 6, link: 11 };
const GOLD_TOP = "#f2d38c";
const GOLD_BOTTOM = "#b8975a";

const make = (tag, attrs) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

/** The logo as an <svg>, cropped to the mark. `small` fills the holes, for sizes under ~24 px. */
export function brandMark(cls = "brand-mark", { label, small = false } = {}) {
  const { points, r, hole, link } = MARK;
  const el = make("svg", { viewBox: "4 17 112 86", class: cls });
  if (label) {
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", label);
  } else el.setAttribute("aria-hidden", "true");
  const grad = make("linearGradient", { id: "poess-gold", gradientUnits: "userSpaceOnUse", x1: 0, y1: 19, x2: 0, y2: 101 });
  grad.append(make("stop", { offset: 0, "stop-color": GOLD_TOP }), make("stop", { offset: 1, "stop-color": GOLD_BOTTOM }));
  const defs = make("defs", {});
  defs.append(grad);
  el.append(defs);
  const paint = "url(#poess-gold)";
  // Links run from socket edge to socket edge, so the holes stay see-through.
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    const inset = small ? 0 : r - 1;
    el.append(make("line", { x1: ax + ux * inset, y1: ay + uy * inset, x2: bx - ux * inset, y2: by - uy * inset, stroke: paint, "stroke-width": small ? 14 : link }));
  }
  for (const [x, y] of points) {
    el.append(small ? make("circle", { cx: x, cy: y, r, fill: paint }) : make("circle", { cx: x, cy: y, r: (r + hole) / 2, fill: "none", stroke: paint, "stroke-width": r - hole }));
  }
  return el;
}

/** Draws the logo on a canvas, centred on (cx, cy), `width` px wide. */
export function drawBrandMark(ctx, cx, cy, width, alpha = 1) {
  const { points, r, hole, link } = MARK;
  const s = width / 108;
  const at = ([x, y]) => [cx + (x - 60) * s, cy + (y - 60) * s];
  const grad = ctx.createLinearGradient(0, cy - 41 * s, 0, cy + 41 * s);
  grad.addColorStop(0, GOLD_TOP);
  grad.addColorStop(1, GOLD_BOTTOM);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = grad;
  ctx.lineCap = "butt";
  ctx.lineWidth = link * s;
  ctx.beginPath();
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = at(points[i - 1]);
    const [bx, by] = at(points[i]);
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;
    const inset = (r - 1) * s;
    ctx.moveTo(ax + ux * inset, ay + uy * inset);
    ctx.lineTo(bx - ux * inset, by - uy * inset);
  }
  ctx.stroke();
  ctx.lineWidth = (r - hole) * s;
  for (const p of points) {
    const [x, y] = at(p);
    ctx.beginPath();
    ctx.arc(x, y, ((r + hole) / 2) * s, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
