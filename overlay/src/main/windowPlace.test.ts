import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { centredOn, panelHeight, panelTop, readWindowPrefs, restoreBounds, writeWindowPrefs } from "./windowPlace.js";

// Three monitors side by side, the main one in the middle (like a player with a game screen and two others).
const LEFT = { x: -1920, y: 0, width: 1920, height: 1040 };
const MAIN = { x: 0, y: 0, width: 2560, height: 1400 };
const RIGHT = { x: 2560, y: 200, width: 1920, height: 1040 };
const MIN = { width: 760, height: 560 };

test("the main window opens where it was left, on another monitor", () => {
  const saved = { x: 2700, y: 260, width: 1300, height: 860 };
  assert.deepEqual(restoreBounds(saved, [LEFT, MAIN, RIGHT], MIN), saved);
  assert.deepEqual(restoreBounds({ ...saved, maximized: true }, [LEFT, MAIN, RIGHT], MIN), { ...saved, maximized: true });
});

test("a monitor that's gone: no saved place, the default is used", () => {
  assert.equal(restoreBounds({ x: 2700, y: 260, width: 1300, height: 860 }, [LEFT, MAIN], MIN), undefined);
  assert.equal(restoreBounds(undefined, [MAIN], MIN), undefined);
});

test("a window partly off its monitor is pulled back on and shrunk to fit", () => {
  const r = restoreBounds({ x: 4000, y: 900, width: 2400, height: 1200 }, [LEFT, MAIN, RIGHT], MIN);
  assert.deepEqual(r, { x: 2560, y: 200, width: 1920, height: 1040 });
});

test("a title bar above every monitor can't be grabbed: default place", () => {
  assert.equal(restoreBounds({ x: 100, y: -300, width: 1200, height: 800 }, [MAIN], MIN), undefined);
});

test("other windows are centred on the main window's monitor", () => {
  assert.deepEqual(centredOn(RIGHT, { width: 1180, height: 900 }), { x: 2560 + 370, y: 200 + 70, width: 1180, height: 900 });
  assert.deepEqual(centredOn({ x: 0, y: 0, width: 1000, height: 700 }, { width: 1400, height: 900 }), { x: 20, y: 20, width: 960, height: 660 });
});

test("window.json: round trip, bad values dropped", () => {
  const dir = mkdtempSync(join(tmpdir(), "poess-win-"));
  const file = join(dir, "window.json");
  assert.deepEqual(readWindowPrefs(file), {});
  writeWindowPrefs(file, { main: { x: -1800, y: 10, width: 1200, height: 800, maximized: true } });
  assert.deepEqual(readWindowPrefs(file), { main: { x: -1800, y: 10, width: 1200, height: 800, maximized: true } });
  writeFileSync(file, JSON.stringify({ main: { x: "a", y: 0, width: 10, height: 10 } }));
  assert.deepEqual(readWindowPrefs(file), {});
});

test("a price check opens at the height it may need when growing there would move it", () => {
  const [height, room] = [360, 707];
  /** The panel's place as it opens, and once its listings are in. */
  const place = (cursorY: number, area = MAIN, h = height) => {
    const open = panelHeight(area, panelTop(area, cursorY, h), h, room);
    return { top: panelTop(area, cursorY, open), height: open, grown: panelTop(area, cursorY, Math.max(open, room)) };
  };
  assert.deepEqual(place(500), { top: 460, height, grown: 460 }); // there's room below
  assert.deepEqual(place(733), { top: 693, height, grown: 693 }); // just
  assert.deepEqual(place(734), { top: 693, height: room, grown: 693 });
  assert.deepEqual(place(1390), { top: 693, height: room, grown: 693 });
  assert.deepEqual(place(300, { ...MAIN, height: 600 }), { top: 0, height: 600, grown: 0 }); // the screen's height at most
  assert.deepEqual(place(300, { ...MAIN, height: 600 }, 650).height, 650); // never less than it needs
  assert.equal(panelHeight(MAIN, 1000, height, 0), height); // no room asked for
});
