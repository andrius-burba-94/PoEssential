// "Light up your build's drops": the Loot filter, longer than the tour's. README only.
import { at, CAPTION_ROOM, HOTKEY_PARAM, lit } from "../kit.mjs";
import { HALVES, restView, SAVE_BAR } from "./more.mjs";

/** A button by its text, inside `root`. Both go into the page's script through lit(), which quotes them safely. */
const button = (root, text) => `js:[...document.querySelectorAll(${lit(`${root} button`)})].find((b) => b.textContent.trim() === ${lit(text)})`;
const MORE = "#filter-root button.fb-more";
const LOOK = "Change how they look";

export const filter = {
  id: "filter",
  readme: true,
  duration: 15,
  poster: 2.6,
  world: (m) => ({ w: m.size.w, h: m.size.h + CAPTION_ROOM }),
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}#filter`);
    await page.wait(1500);
    await page.shot("start");
    await page.rect("own", "#filter-root .fb-own");
    await page.rect("rest", "#filter-root .fb-rest");
    await page.rect("ground", "#filter-root .fb-ground");
    await page.rect("more", MORE);
    await page.rect("strict", "#filter-base");
    await page.rect("create", "#filter-root .fb-create");
    await page.rect("look", button("#filter-root", LOOK));
    // More options: one more step of similar bases.
    await page.click(MORE, 700);
    await page.shot("open");
    await page.rect("morePop", "#fb-more-pop");
    await page.rect("stronger", "#filter-stronger");
    await page.fill("#filter-stronger", "3", 900);
    await page.shot("wide");
    await page.click(MORE, 700);
    await page.shot("closed");
    // The look: another colour for every item of the build.
    await page.click(button("#filter-root", LOOK), 900);
    await page.shot("lookOpen");
    await page.rect("colour", "#filter-colour");
    await page.fill("#filter-colour", "#ff5ad2", 900);
    await page.shot("recoloured");
    // A stricter main filter: the right half shows what it hides now.
    await page.fill("#filter-base", "neversink-4", 900);
    await page.shot("strict");
    await page.click("#filter-root .fb-create", 900);
    await page.shot("done");
  },
  story(d, m) {
    const r = m.r;
    d.start(m.img.start);
    d.look(0, HALVES);
    d.move(0, at(r.ground, 0.8, 0.5));

    // Both halves: the build's items on the left, everything else on the right.
    d.caption(0.5, "Your build's items stand out", 2.3);
    d.move(0.8, at(r.ground, 0.5, 0.52), 1.2);

    // More options: one more step of similar bases, and the count above them grows.
    d.move(2.5, at(r.more, 0.3, 0.55), 0.6);
    d.click(3.2);
    d.cut(3.3, m.img.open, { fade: 0.14 });
    d.caption(3.1, "Add similar bases", 2.6);
    d.move(3.6, at(r.stronger, 0.6, 0.55), 0.6);
    d.click(4.35);
    d.cut(4.45, m.img.wide, { fade: 0.14 });
    d.move(5.3, at(r.more, 0.3, 0.55), 0.5);
    d.click(5.85);
    d.cut(5.95, m.img.closed, { fade: 0.12 });

    // The look: a new colour, seen on the drops above it at once.
    d.move(6.05, at(r.look, 0.6, 0.6), 0.4);
    d.click(6.5);
    d.cut(6.6, m.img.lookOpen, { fade: 0.14 });
    d.look(6.6, { x: r.own.x - 10, y: r.own.y - 4, w: r.own.w + 20, h: 560 }, 0.9);
    d.caption(6.7, "Pick colours, beams and sounds", 2.5);
    d.move(6.95, at(r.colour, 0.6, 0.6), 0.6);
    d.click(7.65);
    d.cut(7.75, m.img.recoloured, { fade: 0.14 });

    // A stricter main filter: the right half shows what it hides now.
    d.look(9.0, restView(r), 0.9);
    d.move(9.05, at(r.strict, 0.55, 0.6), 0.9);
    d.caption(9.3, "A stricter filter hides more", 2.5);
    d.click(10.1);
    d.cut(10.2, m.img.strict, { fade: 0.18 });

    // Save it.
    d.look(11.7, SAVE_BAR, 0.8);
    d.move(11.7, at(r.create, 0.5, 0.6), 0.8);
    d.click(12.6);
    d.cut(12.7, m.img.done, { fade: 0.12 });
    d.caption(12.2, "Create it, then pick it in the game", 2.6);
  },
};
