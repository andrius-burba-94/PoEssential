// Smooth mouse-wheel scrolling in every window, every time.
//
// Chromium decides on its own, per scroll, whether to animate a wheel notch, and it often gives
// up (a panel whose fade mask changes while it scrolls, a CSS scroll-behavior, a busy frame), so
// the same wheel jumped one moment and glided the next. Here each notch of a mouse wheel moves the
// nearest panel that can scroll that way with the same short glide. Touchpads and precise
// wheels (small, uneven steps) keep the system's own scrolling, which is already smooth.
// Handlers that use the wheel themselves (the passive tree's zoom) cancel the event and are left
// alone, and so are Ctrl+wheel (zoom) and a page that asks for reduced motion.

const DURATION = 220;
const LINE = 40;
/** Elements being animated: where they're going and where this code last put them. */
const anims = new Map();

function scrollable(el, axis, dir) {
  const s = getComputedStyle(el);
  const overflow = axis === "y" ? s.overflowY : s.overflowX;
  if (overflow !== "auto" && overflow !== "scroll") return undefined;
  const max = axis === "y" ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
  if (max <= 1) return undefined;
  const pos = anims.get(el)?.[axis === "y" ? "toY" : "toX"] ?? (axis === "y" ? el.scrollTop : el.scrollLeft);
  const room = dir > 0 ? max - pos : pos;
  // It can scroll this way; or it can't, but it keeps the scroll to itself (overscroll contain).
  if (room > 0.5) return "move";
  const keep = axis === "y" ? s.overscrollBehaviorY : s.overscrollBehaviorX;
  return keep === "contain" || keep === "none" ? "stop" : undefined;
}

/** The panel the wheel should move: the nearest one that can, from the pointer outwards. */
function targetFor(start, axis, dir) {
  for (let el = start; el && el !== document.documentElement; el = el.parentElement) {
    const r = scrollable(el, axis, dir);
    if (r === "move") return el;
    if (r === "stop") return null;
  }
  const root = document.scrollingElement;
  return root && scrollable(root, axis, dir) === "move" ? root : null;
}

/**
 * One axis of a glide: from p0 moving at v0 (px/ms) to p1, stopping there, over DURATION
 * (a cubic Hermite curve). From rest it starts gently and ends gently, like the system's own
 * wheel scrolling; a notch that comes in mid-glide carries on at the speed it had, so spinning the
 * wheel never lurches.
 */
function curve(p0, v0, p1) {
  // Longer trips (a fast spin) take a little longer, so the speed stays easy on the eye.
  const D = DURATION + Math.min(230, Math.abs(p1 - p0) * 0.4);
  return {
    D,
    at(t) {
      const s = Math.min(1, t / D);
      return (2 * s ** 3 - 3 * s ** 2 + 1) * p0 + (s ** 3 - 2 * s ** 2 + s) * D * v0 + (-2 * s ** 3 + 3 * s ** 2) * p1;
    },
    speed(t) {
      const s = Math.min(1, t / D);
      if (s >= 1) return 0;
      return ((6 * s ** 2 - 6 * s) * p0 + (3 * s ** 2 - 4 * s + 1) * D * v0 + (-6 * s ** 2 + 6 * s) * p1) / D;
    },
  };
}

function animate(el, dx, dy) {
  const a = anims.get(el);
  const now = performance.now();
  const maxX = el.scrollWidth - el.clientWidth, maxY = el.scrollHeight - el.clientHeight;
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  const x = el.scrollLeft, y = el.scrollTop;
  // A notch during a glide adds to where it was going, and keeps its speed.
  const since = a ? now - a.start : 0;
  const toX = clamp((a ? a.toX : x) + dx, maxX);
  const toY = clamp((a ? a.toY : y) + dy, maxY);
  const next = {
    toX, toY, start: now, setX: x, setY: y, frame: 0,
    cx: curve(x, a ? a.cx.speed(since) : 0, toX),
    cy: curve(y, a ? a.cy.speed(since) : 0, toY),
  };
  next.end = Math.max(next.cx.D, next.cy.D);
  if (a) cancelAnimationFrame(a.frame);
  anims.set(el, next);
  const step = () => {
    const cur = anims.get(el);
    if (cur !== next) return;
    // Something else moved it (a scrollbar drag, a script, a jump to a row): stop gliding.
    if (Math.abs(el.scrollTop - cur.setY) > 2 || Math.abs(el.scrollLeft - cur.setX) > 2) return void anims.delete(el);
    const t = performance.now() - cur.start;
    el.scrollTo({ left: clamp(cur.cx.at(t), maxX), top: clamp(cur.cy.at(t), maxY), behavior: "instant" });
    // Whole pixels may round: remember where it really is.
    cur.setX = el.scrollLeft;
    cur.setY = el.scrollTop;
    if (t < cur.end) cur.frame = requestAnimationFrame(step);
    else anims.delete(el);
  };
  next.frame = requestAnimationFrame(step);
}

/** A mouse wheel's notch (big, whole steps), not a touchpad's or a precise wheel's stream. */
function isNotch(e) {
  if (e.deltaMode !== 0) return true;
  const d = Math.abs(e.deltaY || e.deltaX);
  return d >= 50 && Number.isInteger(d);
}

function onWheel(e) {
  if (e.defaultPrevented || e.ctrlKey || !isNotch(e)) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const unit = e.deltaMode === 1 ? LINE : e.deltaMode === 2 ? window.innerHeight * 0.85 : 1;
  // Shift turns a vertical wheel sideways, as the system does.
  let dx = e.deltaX * unit, dy = e.deltaY * unit;
  if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
  const axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
  const d = axis === "y" ? dy : dx;
  if (!d) return;
  const target = targetFor(e.target instanceof Element ? e.target : null, axis, Math.sign(d));
  if (target === null) {
    // Nothing to move (or a panel keeps it): nothing else should jump either.
    e.preventDefault();
    return;
  }
  e.preventDefault();
  animate(target, axis === "x" ? d : 0, axis === "y" ? d : 0);
}

if (typeof window !== "undefined" && !window.__poessSmoothWheel) {
  window.__poessSmoothWheel = true;
  // Bubble phase: a handler on the element itself (the tree's zoom) has already had its say.
  window.addEventListener("wheel", onWheel, { passive: false });
}
