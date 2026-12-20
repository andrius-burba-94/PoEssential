// "Try passives and compare trees": the Passive tree, longer than the tour's. README only.
import { at, HOTKEY_PARAM } from "../kit.mjs";
import { findPassive, POINTER } from "./more.mjs";

const compare = '#tree-root .seg-btn[data-view="compare"]';

export const tree = {
  id: "tree",
  readme: true,
  duration: 15,
  poster: 4.2,
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}#tree`);
    // The tree's icons arrive one by one and are drawn on the canvas as they do.
    await page.wait(6000);
    await page.shot("tree");
    await page.rect("canvas", "#tree-root canvas");
    await page.rect("hud", "#tree-root .tree-hud");
    await page.rect("compare", compare);
    const node = await findPassive(page);
    page.manifest.r.node = node;
    await page.js(`${POINTER} fire("pointermove", ${node.x}, ${node.y});`);
    await page.wait(500);
    await page.shot("hover");
    await page.js(`${POINTER} fire("pointerdown", ${node.x}, ${node.y}); fire("pointerup", ${node.x}, ${node.y});`);
    await page.wait(900);
    await page.js(`${POINTER} fire("pointermove", ${node.x + 70}, ${node.y + 46});`);
    await page.wait(400);
    await page.shot("tried");
    // Undo the try, then the two trees side by side.
    await page.js(`${POINTER} fire("pointerdown", ${node.x}, ${node.y}); fire("pointerup", ${node.x}, ${node.y});`);
    await page.wait(700);
    await page.click(compare, 1200);
    await page.wait(4000);
    await page.shot("both");
  },
  story(d, m) {
    const r = m.r;
    d.start(m.img.tree);
    d.look(0, { x: r.canvas.x, y: r.canvas.y - 50, w: r.canvas.w, h: r.canvas.h - 60 });
    d.move(0, { x: r.node.x + 230, y: r.node.y + 170 });

    d.caption(0.5, "Your tree, in the app", 2.4);
    d.caption(3.1, "Click a passive to try it", 2.6);
    d.move(3.0, r.node, 0.9);
    d.cut(3.95, m.img.hover, { fade: 0.1 });
    d.click(4.9);
    d.cut(5.0, m.img.tried, { fade: 0.12 });
    d.move(5.3, { x: r.node.x + 70, y: r.node.y + 46 }, 0.5);
    d.look(5.5, { x: r.hud.x - 330, y: r.hud.y - 30, w: r.hud.w + 350, h: r.hud.h + 20 }, 1.0);
    d.caption(6.0, "See what it does to your numbers", 3.0);
    d.move(6.6, at(r.hud, 0.3, 0.3), 1.0);

    d.look(9.0, { x: r.canvas.x, y: r.canvas.y - 50, w: r.canvas.w, h: r.canvas.h - 60 }, 0.9);
    d.move(9.2, at(r.compare, 0.5, 0.55), 0.9);
    d.click(10.2);
    d.cut(10.3, m.img.both, { fade: 0.16 });
    d.caption(10.6, "Yours and the guide's, side by side", 3.8);
    d.move(11.3, at(r.canvas, 0.5, 0.5), 1.2);
  },
};
