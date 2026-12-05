/**
 * When the overlay panel stays open, like Awakened PoE Trade:
 *  - while the mouse is over the panel (with a small margin), it stays open and takes the
 *    mouse, so clicks don't go to the game;
 *  - once the mouse has been on the panel, leaving it closes the panel (after a short grace
 *    period, so a slight overshoot doesn't close it);
 *  - if the mouse never reaches the panel, moving well away from the item closes it.
 * Pure logic, so it can be tested without windows.
 */

export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HoverOptions {
  /** Extra pixels around the panel that still count as "on the panel". */
  margin: number;
  /** How far from the item the mouse may go before the panel closes (if never hovered). */
  itemRadius: number;
  /** How long the mouse may be off the panel, after hovering it, before it closes (ms). */
  leaveGraceMs: number;
}

export const DEFAULT_HOVER: HoverOptions = { margin: 10, itemRadius: 140, leaveGraceMs: 250 };

export interface HoverState {
  /** The mouse has been on the panel at least once. */
  entered: boolean;
  /** When the mouse left the panel (0 = it's on the panel, or hasn't left). */
  leftAt: number;
}

export const initialHover = (): HoverState => ({ entered: false, leftAt: 0 });

export interface HoverDecision {
  state: HoverState;
  /** The mouse is over the panel: it should take mouse input. */
  onPanel: boolean;
  /** Close the panel, with the reason (for the log). */
  close?: string;
}

export function inside(p: Point, r: Rect, margin: number): boolean {
  return p.x >= r.x - margin && p.x <= r.x + r.width + margin && p.y >= r.y - margin && p.y <= r.y + r.height + margin;
}

export function decideHover(
  state: HoverState,
  cursor: Point,
  panel: Rect,
  anchor: Point,
  now: number,
  o: HoverOptions = DEFAULT_HOVER,
): HoverDecision {
  if (inside(cursor, panel, o.margin)) {
    return { state: { entered: true, leftAt: 0 }, onPanel: true };
  }
  if (state.entered) {
    const leftAt = state.leftAt || now;
    if (now - leftAt >= o.leaveGraceMs) return { state: { entered: true, leftAt }, onPanel: false, close: "mouse left the panel" };
    return { state: { entered: true, leftAt }, onPanel: false };
  }
  if (Math.hypot(cursor.x - anchor.x, cursor.y - anchor.y) > o.itemRadius) {
    return { state, onPanel: false, close: "mouse moved away from the item" };
  }
  return { state, onPanel: false };
}
