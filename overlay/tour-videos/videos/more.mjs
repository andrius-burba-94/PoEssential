// "Plan your tree, light up your drops": the Passive tree, then the Loot filter.
import { at, CAPTION_ROOM, HOTKEY_PARAM } from "../kit.mjs";

/** Synthetic pointer events on the tree's canvas (it takes them like real ones). */
export const POINTER = `
  const canvas = document.querySelector("#tree-root canvas");
  const box = canvas.getBoundingClientRect();
  const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));`;

/** A passive next to the allocated ones: the first point where a click adds passives and takes none away (tried, then reset). */
export async function findPassive(page) {
  const node = await page.js(`${POINTER}
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const changes = () => document.querySelector("#tree-root .tree-changes")?.textContent.trim() ?? "";
      for (let y = box.top + 60; y < box.bottom - 90; y += 9) {
        for (let x = box.left + 120; x < box.right - 300; x += 9) {
          fire("pointermove", x, y);
          if (canvas.style.cursor !== "pointer") continue;
          const before = changes();
          fire("pointerdown", x, y);
          fire("pointerup", x, y);
          await sleep(350);
          const after = changes();
          if (after !== before && /\\+\\s*1|\\b1 added|added/i.test(after) && !/removed|[−-]\\s*\\d+\\s*passive/i.test(after)) {
            // Reset, not a second click: that would leave the passives on the way to this one.
            [...document.querySelectorAll("#tree-root .tree-bottom button")].find((b) => b.textContent.trim() === "Reset").click();
            // Off the passive, so the next hover draws its tooltip anew (it would still say "allocated").
            fire("pointermove", box.left + 60, box.bottom - 120);
            await sleep(700);
            return { x, y, w: 0, h: 0, cx: x, cy: y, text: after };
          }
          if (after !== before) { fire("pointerdown", x, y); fire("pointerup", x, y); await sleep(350); }
        }
      }
      return null;`);
  if (!node) throw new Error("No passive to try was found on the tree.");
  return node;
}

/** The Loot filter's views: both halves, the right half, and the bar below them that saves the file. */
export const HALVES = { x: 0, y: 168, w: 1320, h: 636 };
export const restView = (r) => ({ x: r.rest.x - 10, y: r.rest.y - 4, w: r.rest.w + 20, h: 588 });
export const SAVE_BAR = { x: 10, y: 730, w: 1300, h: 280 };

export const more = {
  id: "more",
  duration: 15,
  poster: 3.6,
  world: (m) => ({ w: m.size.w, h: m.size.h + CAPTION_ROOM }),
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}#tree`);
    // The page opens on the guide's tree: the passive is tried on the player's own.
    await page.click('#tree-root .seg-btn[data-view="character"]');
    // The tree's icons arrive one by one and are drawn on the canvas as they do.
    await page.wait(6000);
    await page.shot("tree");
    await page.rect("canvas", "#tree-root canvas");
    await page.rect("hud", "#tree-root .tree-hud");
    const node = await findPassive(page);
    page.manifest.r.node = node;
    await page.js(`${POINTER} fire("pointermove", ${node.x}, ${node.y});`);
    await page.wait(500);
    await page.shot("treeHover");
    await page.js(`${POINTER} fire("pointerdown", ${node.x}, ${node.y}); fire("pointerup", ${node.x}, ${node.y});`);
    await page.wait(900);
    await page.js(`${POINTER} fire("pointermove", ${node.x + 70}, ${node.y + 46});`);
    await page.wait(400);
    await page.shot("treeTried");
    await page.rect("changes", "#tree-root .tree-bottom");

    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}#filter`);
    await page.wait(1200);
    // PoE1's filters differ less from one step to the next: start one lower, so more of them moves.
    if (game === "poe1") await page.fill("#filter-base", "neversink-1", 700);
    await page.shot("filter");
    // A stricter main filter: the right half shows what it hides now.
    await page.rect("strict", "#filter-base");
    await page.rect("create", "#filter-root .fb-create");
    await page.rect("own", "#filter-root .fb-own");
    await page.rect("rest", "#filter-root .fb-rest");
    await page.fill("#filter-base", game === "poe2" ? "neversink-4" : "neversink-3", 700);
    await page.shot("filterStrict");
    await page.click("#filter-root .fb-create", 900);
    await page.shot("filterDone");
  },
  story(d, m) {
    const r = m.r;
    d.start(m.img.tree);
    d.look(0, { x: r.canvas.x, y: r.canvas.y - 50, w: r.canvas.w, h: r.canvas.h - 60 });
    d.move(0, { x: r.node.x + 230, y: r.node.y + 170 });

    // Try a passive and read what it changes.
    d.caption(0.5, "Click a passive to try it", 2.8);
    d.move(0.5, r.node, 0.9);
    d.cut(1.45, m.img.treeHover, { fade: 0.1 });
    d.click(2.5);
    d.cut(2.6, m.img.treeTried, { fade: 0.12 });
    d.move(2.9, { x: r.node.x + 70, y: r.node.y + 46 }, 0.5);
    d.look(3.1, { x: r.hud.x - 330, y: r.hud.y - 30, w: r.hud.w + 350, h: r.hud.h + 20 }, 1.0);
    d.caption(3.6, "See what it does to your numbers", 2.6);
    d.move(4.2, at(r.hud, 0.3, 0.3), 1.0);

    // The loot filter: the build's items on the left, everything else on the right.
    const swap = d.dip(6.3);
    d.cut(swap, m.img.filter, { fade: 0.01 });
    d.look(swap, HALVES, 0);
    d.move(swap, at(r.own, 0.8, 0.42), 0);
    d.caption(6.9, "Your build's items stand out", 2.2);
    d.move(7.0, at(r.own, 0.5, 0.42), 1.2);

    // A stricter main filter: the right half shows what it hides now.
    d.look(8.8, restView(r), 0.9);
    d.move(8.85, at(r.strict, 0.5, 0.6), 0.9);
    d.caption(9.2, "A stricter filter hides more", 2.5);
    d.click(9.95);
    d.cut(10.05, m.img.filterStrict, { fade: 0.18 });

    // Save it.
    d.look(11.6, SAVE_BAR, 0.8);
    d.move(11.6, at(r.create, 0.5, 0.6), 0.8);
    d.click(12.5);
    d.cut(12.6, m.img.filterDone, { fade: 0.12 });
    d.caption(12.1, "Create it, then pick it in the game", 2.7);
  },
};
