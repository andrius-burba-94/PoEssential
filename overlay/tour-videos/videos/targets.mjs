// "Set your own rules for each slot": Item targets.
import { at, HOTKEY_PARAM } from "../kit.mjs";

const row = (n) => `document.querySelectorAll("#slot-editor .tg-stats .tg-row:not(.tg-row-head)")[${n}]`;

export const targets = {
  id: "targets",
  duration: 15,
  poster: 4.6,
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}#targets`);
    await page.wait(500);
    await page.shot("start");
    await page.rect("slots", "#slot-list");
    await page.rect("boots", '.tg-slot[data-slot="Boots"]');
    await page.rect("editor", "#slot-editor");
    await page.rect("custom", "#mode-custom");
    await page.click('.tg-slot[data-slot="Boots"]');
    await page.shot("boots");
    // The last stat: from nice-to-have to must-have.
    const last = (await page.js(`return document.querySelectorAll("#slot-editor .tg-stats .tg-row:not(.tg-row-head)").length;`)) - 1;
    await page.rect("must", `js:${row(last)}.querySelector(".tg-must")`);
    await page.click(`js:${row(last)}.querySelector(".tg-must")`);
    await page.shot("must");
    // A higher minimum for the second stat.
    await page.rect("min", `js:${row(1)}.querySelector("input.tg-num")`);
    page.manifest.minWas = await page.js(`return ${row(1)}.querySelector("input.tg-num").value;`);
    await page.js(`const e = ${row(1)}.querySelector("input.tg-num"); e.focus(); e.select?.(); e.value = ""; e.placeholder = "";`);
    await page.wait(150);
    await page.shot("minEmpty");
    await page.fill(`js:${row(1)}.querySelector("input.tg-num")`, "90", 600);
    await page.js(`document.activeElement?.blur();`);
    await page.wait(300);
    await page.shot("min");
    await page.rect("head", "#tg-ed-head");
    // The player's own list.
    await page.click("#mode-custom", 700);
    await page.shot("own");
  },
  story(d, m) {
    const r = m.r;
    d.start(m.img.start);
    d.look(0, { x: r.slots.x - 14, y: r.slots.y - 70, w: r.slots.w + 420, h: 520 });
    d.move(0, { x: 640, y: 560 });

    d.caption(0.5, "Click any slot", 2.3);
    d.move(0.5, at(r.boots, 0.5, 0.6), 0.8);
    d.click(1.35);
    d.cut(1.45, m.img.boots);
    d.look(1.6, { x: r.editor.x - 10, y: r.editor.y - 8, w: r.editor.w + 20, h: 400 }, 1.0);

    d.caption(3.0, "Must-have, or nice to have", 3.2);
    d.move(2.9, at(r.must, 0.5, 0.55), 0.8);
    d.click(3.75);
    d.cut(3.85, m.img.must);

    d.move(5.1, at(r.min, 0.5, 0.55), 0.7);
    d.click(5.85);
    d.cut(5.95, m.img.minEmpty);
    d.caption(6.4, "Set the numbers you want", 2.9);
    d.type(6.3, { x: r.min.x + 11, y: r.min.cy, text: "90", until: 7.02, per: 0.18 });
    d.cut(7.0, m.img.min);
    d.move(7.3, at(r.head, 0.3, 0.6), 0.9);

    d.look(9.0, { x: 0, y: 60, w: 1320, h: 640 }, 1.1);
    d.caption(9.7, "No guide? Make your own list", 4.9);
    d.move(9.6, at(r.custom, 0.5, 0.55), 0.9);
    d.click(10.6);
    d.cut(10.7, m.img.own, { fade: 0.14 });
    d.move(11.6, at(r.slots, 0.55, 0.3), 1.1);
    d.move(13.2, at(r.slots, 0.75, 0.55), 1.0);
  },
};
