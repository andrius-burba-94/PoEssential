// "What did the game update do to your build?": the Patch impact report. README only.
import { at, HOTKEY_PARAM } from "../kit.mjs";

const line = (n) => `js:document.querySelectorAll("#report-patch button.rl")[${n}]`;

export const patch = {
  id: "patch",
  readme: true,
  duration: 15,
  poster: 3.2,
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}`);
    await page.wait(500);
    await page.shot("home");
    await page.rect("open", "#patch-open");
    await page.click("#patch-open", 2500);
    await page.shot("report");
    await page.rect("hero", "#report-patch .report-hero");
    await page.rect("list", "#report-patch .report-list");
    await page.rect("line0", line(0));
    await page.rect("line2", line(2));
    await page.click(line(0), 900);
    await page.shot("first");
    await page.rect("detailBox", "#report-patch .report-detail");
    await page.click(line(2), 900);
    await page.shot("third");
  },
  story(d, m) {
    const r = m.r;
    d.start(m.img.home);
    d.look(0, { x: 0, y: 40, w: 1320, h: 700 });
    d.move(0, { x: 900, y: 600 });

    d.caption(0.5, "After a game update", 2.4);
    d.move(0.6, at(r.open, 0.5, 0.55), 0.9);
    d.click(1.6);
    d.cut(1.7, m.img.report, { fade: 0.14 });
    d.look(1.9, { x: r.hero.x - 10, y: r.hero.y - 10, w: r.hero.w + 20, h: r.hero.h + 20 }, 1.0);
    d.caption(3.1, "See what it did to your build", 3.0);

    d.look(6.0, { x: r.list.x - 20, y: r.list.y - 70, w: 1240, h: 470 }, 1.0);
    d.move(6.3, at(r.line0, 0.3, 0.5), 1.0);
    d.click(7.4);
    d.cut(7.5, m.img.first, { fade: 0.12 });
    d.caption(7.8, "Each change, on its own", 3.2);
    d.move(8.4, at(r.detailBox, 0.45, 0.35), 1.0);

    d.move(10.2, at(r.line2, 0.3, 0.5), 1.0);
    d.click(11.3);
    d.cut(11.4, m.img.third, { fade: 0.12 });
    d.caption(11.6, "Gains and losses alike", 3.0);
    d.move(12.2, at(r.detailBox, 0.45, 0.35), 1.0);
  },
};
