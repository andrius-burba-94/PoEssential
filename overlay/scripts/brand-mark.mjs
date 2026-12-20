// PoEssential's logo, the four-link, for the scripts that draw pixels (make-icon.mjs,
// make-installer-art.mjs). The same shape as MARK in src/renderer/brand.js: keep them in step.

/** In a 120 x 120 box: socket centres, socket radius, hole radius, link width. Centred on (60, 60). */
export const MARK = { points: [[21, 60], [47, 86], [73, 60], [99, 34]], r: 15, hole: 6, link: 11 };
export const GOLD_TOP = [0xf2, 0xd3, 0x8c];
export const GOLD_BOTTOM = [0xb8, 0x97, 0x5a];

function segment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/**
 * Signed distance from (x, y) to the mark's edge, in mark units: negative inside. `small` fills
 * the holes and thickens the links, for sizes under ~24 px.
 */
export function markDistance(x, y, small = false) {
  const { points, r, hole, link } = MARK;
  let d = Infinity;
  let nearest = Infinity;
  for (const [cx, cy] of points) {
    const c = Math.hypot(x - cx, y - cy);
    nearest = Math.min(nearest, c);
    d = Math.min(d, c - r);
  }
  const half = (small ? 14 : link) / 2;
  for (let i = 1; i < points.length; i++) d = Math.min(d, segment(x, y, points[i - 1], points[i]) - half);
  return small ? d : Math.max(d, hole - nearest);
}

/** The mark's gold at mark height y (lighter at the top). */
export function gold(y) {
  const t = Math.max(0, Math.min(1, (y - 19) / 82));
  return GOLD_TOP.map((a, i) => a + (GOLD_BOTTOM[i] - a) * t);
}
