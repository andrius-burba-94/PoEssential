// "Plan your tree, light up your drops": the Passive tree, then the Loot filter.
import { at, HOTKEY_PARAM } from "../kit.mjs";

/** Synthetic pointer events on the tree's canvas (it takes them like real ones). */
export const POINTER = `
  const canvas = document.querySelector("#tree-root canvas");
  const box = canvas.getBoundingClientRect();
  const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0 }));`;

/** A passive next to the allocated ones: the first point where a click adds one passive (tried, then undone). */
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
          if (after !== before && /\\+\\s*1|\\b1 added|added/i.test(after) && !/removed/i.test(after)) {
            fire("pointerdown", x, y);
            fire("pointerup", x, y);
            await sleep(350);
            return { x, y, w: 0, h: 0, cx: x, cy: y, text: after };
          }
          if (after !== before) { fire("pointerdown", x, y); fire("pointerup", x, y); await sleep(350); }
        }
      }
      return null;`);
  if (!node) throw new Error("No passive to try was found on the tree.");
  return node;
}

export const more = {
  id: "more",
  duration: 15,
  poster: 3.6,
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}#tree`);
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
    await page.shot("filter");
    // Similar bases: three tiers of higher-level bases (the −/+ buttons are picked apart).
    const tiers = `js:[...document.querySelectorAll("#filter-root .fb-tiers .seg-btn")].find((b) => b.textContent.trim() === "+3")`;
    await page.rect("tiers", tiers);
    await page.rect("create", "#filter-root .fb-create");
    await page.rect("filterRoot", "#filter-root");
    await page.click(tiers, 700);
    await page.shot("filterWide");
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
    d.caption(3.7, "See what it does to your numbers", 3.0);
    d.move(4.4, at(r.hud, 0.3, 0.3), 1.0);

    // The loot filter.
    const swap = d.dip(6.9);
    d.cut(swap, m.img.filter, { fade: 0.01 });
    d.look(swap, { x: 0, y: 70, w: 1320, h: 660 }, 0);
    d.move(swap, { x: 760, y: 520 }, 0);
    d.caption(7.5, "Highlight your build's drops", 3.1);
    d.move(7.5, at(r.tiers, 0.5, 0.55), 0.9);
    d.click(8.45);
    d.cut(8.55, m.img.filterWide, { fade: 0.14 });
    d.move(9.6, at(r.create, 0.5, 0.55), 0.9);
    d.look(9.7, { x: r.create.x - 260, y: r.create.y - 250, w: r.create.w + 290, h: 400 }, 1.1);
    d.click(10.9);
    d.cut(11.0, m.img.filterDone, { fade: 0.12 });
    d.caption(11.2, "One click makes the filter", 3.3);
    d.move(11.9, at(r.create, 0.8, 1.9), 1.0);
  },
};
