// "Light up your build's drops": the Loot filter, longer than the tour's. README only.
import { at, HOTKEY_PARAM, lit } from "../kit.mjs";

/** A button by its text, inside `root`. Both go into the page's script through lit(), which quotes them safely. */
const button = (root, text) => `js:[...document.querySelectorAll(${lit(`${root} button`)})].find((b) => b.textContent.trim() === ${lit(text)})`;
const MORE = "#filter-root .fb-more > summary";
const LOOK = "Change how they look";

export const filter = {
  id: "filter",
  readme: true,
  duration: 15,
  poster: 2.6,
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}#filter`);
    await page.wait(1500);
    await page.shot("start");
    await page.rect("ground", "#filter-root .fb-ground");
    await page.rect("more", MORE);
    await page.rect("create", "#filter-root .fb-create");
    await page.rect("customize", button("#filter-root", LOOK));
    await page.click(MORE, 700);
    await page.shot("open");
    await page.rect("stronger", "#filter-stronger");
    await page.fill("#filter-stronger", "3", 900);
    await page.shot("wide");
    await page.click(MORE, 500);
    await page.click(button("#filter-root", LOOK), 900);
    await page.shot("look");
    await page.click("#filter-root .fb-create", 900);
    await page.shot("done");
  },
  story(d, m) {
    const r = m.r;
    d.start(m.img.start);
    d.look(0, { x: r.ground.x - 10, y: r.ground.y - 50, w: r.ground.w + 20, h: r.ground.h + 60 });
    d.move(0, { x: r.ground.x + r.ground.w * 0.8, y: r.ground.y + r.ground.h * 0.85 });

    d.caption(0.5, "See your drops before you play", 3.2);
    d.move(1.2, at(r.ground, 0.35, 0.4), 1.4);

    d.look(4.0, { x: 0, y: 70, w: 1320, h: 660 }, 1.0);
    d.move(4.2, at(r.more, 0.2, 0.55), 0.7);
    d.click(4.95);
    d.cut(5.05, m.img.open, { fade: 0.14 });
    d.move(5.3, at(r.stronger, 0.5, 0.55), 0.7);
    d.click(6.05);
    d.cut(6.15, m.img.wide, { fade: 0.14 });
    d.caption(5.4, "Add similar bases", 2.6);

    d.move(8.0, at(r.customize, 0.5, 0.55), 0.8);
    d.click(8.85);
    d.cut(8.95, m.img.look, { fade: 0.14 });
    d.caption(9.1, "Pick colours, beams and sounds", 2.8);

    d.look(11.0, { x: r.create.x - 300, y: r.create.y - 330, w: r.create.w + 330, h: 470 }, 1.0);
    d.move(11.3, at(r.create, 0.5, 0.55), 0.8);
    d.click(12.15);
    d.cut(12.25, m.img.done, { fade: 0.12 });
    d.caption(12.4, "One click makes the filter", 2.4);
  },
};
