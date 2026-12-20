// "Why is your character weaker than the guide?": the Guide gap report. README only.
import { at, HOTKEY_PARAM } from "../kit.mjs";

const line = (n) => `js:document.querySelectorAll("#report-gap button.rl")[${n}]`;
const defence = `js:[...document.querySelectorAll("#report-gap .seg-btn")].find((b) => b.textContent.trim() === "Defence")`;

export const gap = {
  id: "gap",
  readme: true,
  duration: 15,
  poster: 3.4,
  async capture(page, game) {
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}`);
    await page.wait(500);
    await page.shot("home");
    await page.rect("open", "#gap-open");
    await page.click("#gap-open", 2500);
    await page.shot("report");
    await page.rect("hero", "#report-gap .report-hero");
    await page.rect("list", "#report-gap .report-list");
    await page.rect("line0", line(0));
    await page.rect("defence", defence);
    await page.click(line(0), 900);
    await page.shot("detail");
    await page.rect("detailBox", "#report-gap .report-detail");
    await page.click(defence, 1200);
    await page.shot("defenceView");
  },
  story(d, m) {
    const r = m.r;
    d.start(m.img.home);
    d.look(0, { x: 0, y: 40, w: 1320, h: 700 });
    d.move(0, { x: 900, y: 600 });

    d.caption(0.5, "Why is your character weaker?", 2.6);
    d.move(0.6, at(r.open, 0.5, 0.55), 0.9);
    d.click(1.6);
    d.cut(1.7, m.img.report, { fade: 0.14 });
    d.look(1.9, { x: r.hero.x - 10, y: r.hero.y - 10, w: r.hero.w + 20, h: r.hero.h + 20 }, 1.0);

    d.caption(3.3, "What to fix first, biggest first", 3.0);
    d.look(3.4, { x: r.list.x - 20, y: r.list.y - 70, w: 1240, h: 520 }, 1.0);
    d.move(4.2, at(r.line0, 0.3, 0.5), 1.0);
    d.click(5.4);
    d.cut(5.5, m.img.detail, { fade: 0.12 });

    d.caption(6.6, "What each fix is worth", 3.0);
    d.look(6.4, { x: r.detailBox.x - 30, y: r.detailBox.y - 20, w: r.detailBox.w + 60, h: 470 }, 1.0);
    d.move(7.2, at(r.detailBox, 0.45, 0.45), 1.0);

    d.look(9.8, { x: r.list.x - 20, y: r.list.y - 70, w: 1240, h: 520 }, 0.9);
    d.move(10.0, at(r.defence, 0.5, 0.55), 0.9);
    d.click(11.0);
    d.cut(11.1, m.img.defenceView, { fade: 0.14 });
    d.caption(11.3, "By damage, or by defence", 3.2);
    d.move(12.0, at(r.list, 0.3, 0.35), 1.0);
  },
};
