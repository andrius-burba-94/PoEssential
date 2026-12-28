import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Where windows open. The main window comes back where the player left it (monitor, position,
 * size, maximized), from window.json in the settings folder (shared by both games). Every other
 * window (Passive tree, Guide gap, Patch impact, the update prompt) opens centred on the monitor
 * the main window is on. Kept apart from electron so the decisions can be tested.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface SavedWindow extends Rect {
  maximized?: boolean;
}
export interface WindowPrefs {
  main?: SavedWindow;
}

/** How much of a saved window must be on a monitor that still exists for it to open there. */
const MIN_VISIBLE = 120;

function overlap(a: Rect, b: Rect): { w: number; h: number } {
  return {
    w: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    h: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

/**
 * The saved main window, if it still lands on a monitor (monitors get unplugged, resolutions
 * change): its title bar must be on a work area enough to grab. It's shrunk to fit that monitor.
 */
export function restoreBounds(saved: SavedWindow | undefined, workAreas: Rect[], min: { width: number; height: number }): SavedWindow | undefined {
  if (!saved) return undefined;
  const titleBar: Rect = { x: saved.x, y: saved.y, width: saved.width, height: 40 };
  let best: Rect | undefined;
  let bestArea = 0;
  for (const wa of workAreas) {
    const o = overlap(titleBar, wa);
    if (o.w >= Math.min(MIN_VISIBLE, saved.width) && o.h > 0 && o.w * o.h > bestArea) {
      best = wa;
      bestArea = o.w * o.h;
    }
  }
  if (!best) return undefined;
  const width = Math.max(min.width, Math.min(saved.width, best.width));
  const height = Math.max(min.height, Math.min(saved.height, best.height));
  const x = Math.min(Math.max(saved.x, best.x), best.x + best.width - width);
  const y = Math.min(Math.max(saved.y, best.y), best.y + best.height - height);
  return { x, y, width, height, ...(saved.maximized ? { maximized: true } : {}) };
}

/** A window of up to `size`, centred on a monitor's work area (the main window's monitor). */
export function centredOn(workArea: Rect, size: { width: number; height: number }, margin = 40): Rect {
  const width = Math.min(size.width, workArea.width - margin);
  const height = Math.min(size.height, workArea.height - margin);
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
  };
}

/** Where the in-game panel's top is when it opens: a little above the cursor, or higher when it wouldn't fit. */
export function panelTop(area: Rect, cursorY: number, height: number): number {
  return Math.round(Math.max(area.y, Math.min(cursorY - 40, area.y + area.height - height)));
}

/**
 * How tall to make a price check's panel, with its top at `top`: its own height, unless growing to
 * `room` (the most it may need) would move it up. Then it gets that at once and stays where it is.
 */
export function panelHeight(area: Rect, top: number, height: number, room: number): number {
  return top + room > area.y + area.height ? Math.max(height, Math.min(room, area.height)) : height;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 100_000;

export function readWindowPrefs(file: string): WindowPrefs {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const m = raw.main as Record<string, unknown> | undefined;
    if (m && num(m.x) && num(m.y) && num(m.width) && num(m.height) && m.width > 0 && m.height > 0) {
      return { main: { x: m.x, y: m.y, width: m.width, height: m.height, ...(m.maximized === true ? { maximized: true } : {}) } };
    }
  } catch {
    /* none yet */
  }
  return {};
}

export function writeWindowPrefs(file: string, prefs: WindowPrefs): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(prefs, null, 2));
  } catch {
    /* not saved: it opens in the default place next time */
  }
}
