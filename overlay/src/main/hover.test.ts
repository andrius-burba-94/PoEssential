import assert from "node:assert/strict";
import { test } from "node:test";
import { decideHover, initialHover, type Point, type Rect } from "./hover.js";

const anchor: Point = { x: 500, y: 400 };
// The panel opens 24 px to the right of the cursor.
const panel: Rect = { x: 524, y: 360, width: 470, height: 500 };

/** Runs a mouse path (one point per 50 ms) and returns what happened. */
function run(path: Point[]) {
  let state = initialHover();
  const steps = path.map((p, i) => {
    const d = decideHover(state, p, panel, anchor, i * 50);
    state = d.state;
    return d;
  });
  return { steps, closed: steps.find((s) => s.close)?.close, closedAt: steps.findIndex((s) => s.close) };
}

test("stays open while the mouse rests on the item", () => {
  const r = run(Array.from({ length: 100 }, () => anchor));
  assert.equal(r.closed, undefined);
});

test("stays open while moving onto and around the panel, however long", () => {
  const path = [anchor, { x: 515, y: 400 }, { x: 530, y: 400 }, { x: 700, y: 600 }, { x: 990, y: 850 }];
  const r = run([...path, ...Array.from({ length: 200 }, () => ({ x: 800, y: 700 }))]);
  assert.equal(r.closed, undefined);
  assert.equal(r.steps.at(-1)!.onPanel, true); // takes the mouse, so clicks don't reach the game
});

test("the gap between item and panel doesn't close it", () => {
  const r = run([anchor, { x: 510, y: 400 }, { x: 520, y: 400 }, { x: 540, y: 400 }]);
  assert.equal(r.closed, undefined);
});

test("closes after leaving the panel, with a grace period", () => {
  const onPanel = { x: 700, y: 600 };
  const away = { x: 1200, y: 600 };
  const r = run([anchor, onPanel, onPanel, away, away, away, away, away, away, away]);
  assert.equal(r.closed, "mouse left the panel");
  assert.equal(r.closedAt, 8); // left at step 3, closes 250 ms (5 steps) later
});

test("a brief overshoot past the edge doesn't close it", () => {
  const onPanel = { x: 700, y: 600 };
  const justOut = { x: 1010, y: 600 }; // 16 px past the right edge (margin is 10)
  const r = run([anchor, onPanel, justOut, justOut, onPanel, onPanel]);
  assert.equal(r.closed, undefined);
});

test("closes when the mouse moves away without touching the panel", () => {
  const r = run([anchor, { x: 450, y: 400 }, { x: 300, y: 400 }]);
  assert.equal(r.closed, "mouse moved away from the item");
});
