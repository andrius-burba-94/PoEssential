// "Add your character from Path of Building": import the character in Path of Building, save
// the build, then add it in PoEssential. Path of Building is the stand-in in stage/pob.html
// (its own labels); PoEssential is the real window from the preview, placed beside it.
import { at, shift, HOTKEY_PARAM } from "../kit.mjs";

/** The app window sits to the right of Path of Building's, like two windows on a desktop. */
const APP_X = 1480;
const NAME = "Exile";
const ACCOUNT = "YourAccount#1234";

export const pob = {
  id: "pob",
  duration: 32,
  poster: 9.4,
  world: (m) => ({ w: APP_X + m.size.w, h: m.size.h }),
  async capture(page, game) {
    const p = (step, extra = "") => `stage/pob.html?game=${game}&step=${step}&name=${NAME}${extra}`;
    await page.goto(p(0));
    await page.shot("p0");
    await page.rect("modeImport", "#mode-import");
    await page.rect("save", "#save");
    await page.rect("current", "#current");
    await page.goto(p(1));
    await page.shot("p1");
    await page.rect("sec", "#sec");
    if (game === "poe2") await page.rect("auth", "#auth");
    else {
      await page.rect("account", "#account");
      await page.rect("start", "#start");
      await page.goto(p(1, `&account=${encodeURIComponent(ACCOUNT)}`));
      await page.shot("p1b");
    }
    await page.goto(p(2));
    await page.shot("p2");
    await page.rect("pick", "#sec");
    await page.rect("char", "#char");
    await page.rect("impTree", "#imp-tree");
    await page.rect("impItems", "#imp-items");
    await page.goto(p(3));
    await page.shot("p3");
    await page.goto(p(4));
    await page.shot("p4");
    await page.goto(p(5));
    await page.shot("p5");
    await page.rect("pop", "#pop");
    await page.rect("name", "#name");
    await page.rect("popSave", "#pop-save");
    await page.goto(p(5, `&typed=${NAME}`));
    await page.shot("p5b");
    await page.goto(p(6));
    await page.shot("p6");

    // PoEssential: no character yet, the menu, then the character added.
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}&nochar=1`);
    await page.shot("a0");
    await page.rect("charPick", "#char-pick");
    await page.click("#char-pick");
    await page.shot("a1");
    await page.rect("charMenu", "#char-menu");
    await page.rect("builds", "#char-builds");
    await page.rect("add", "#char-use-build");
    await page.goto(`settings.html?game=${game}&${HOTKEY_PARAM}`);
    await page.shot("a2");
    await page.rect("nums", ".pane-nums");
  },
  story(d, m, game) {
    const r = m.r;
    const app = (name) => shift(r[name], APP_X);
    const there = { x: APP_X };
    d.start(m.img.p0);
    d.start(m.img.a0, there);
    d.look(0, { x: 0, y: 0, w: 800, h: 420 });
    d.move(0, { x: 560, y: 330 });

    // Path of Building: Import/Export Build.
    d.caption(0.5, "In Path of Building: Import/Export Build", 2.9);
    d.move(0.5, at(r.modeImport, 0.5, 0.6), 0.8);
    d.click(1.35);
    d.cut(1.45, m.img.p1);
    d.look(1.6, { x: r.sec.x - 40, y: r.sec.y - 60, w: r.sec.w + 80, h: 300 }, 1.0);
    if (game === "poe2") {
      d.caption(3.6, "Sign in when your browser opens", 2.6);
      d.move(2.8, at(r.auth, 0.5, 0.6), 0.7);
      d.click(3.55);
      d.cut(5.4, m.img.p2, { fade: 0.14 });
    } else {
      d.caption(3.5, "Enter your account name", 2.7);
      d.move(2.7, at(r.account, 0.2, 0.6), 0.6);
      d.click(3.3);
      d.type(3.5, { x: r.account.x + 5, y: r.account.cy, text: ACCOUNT, until: 4.72, per: 0.07, size: 14, color: "#fff", font: "Roboto" });
      d.cut(4.7, m.img.p1b, { fade: 0.02 });
      d.move(4.75, at(r.start, 0.5, 0.6), 0.4);
      d.click(5.25);
      d.cut(5.4, m.img.p2, { fade: 0.14 });
    }

    // Pick the character, import the tree and the items.
    d.caption(6.4, "Pick your character, then import both", 4.6);
    d.move(6.0, at(r.char, 0.4, 0.6), 0.8);
    d.move(7.4, at(r.impTree, 0.5, 0.6), 0.7);
    d.click(8.2);
    d.cut(8.3, m.img.p3);
    d.move(8.9, at(r.impItems, 0.5, 0.6), 0.6);
    d.click(9.6);
    d.cut(9.7, m.img.p4);

    // Save the build under a name.
    d.look(10.6, { x: 0, y: 0, w: 900, h: 480 }, 1.1);
    d.caption(11.5, "Save the build, and name it", 4.6);
    d.move(11.2, at(r.save, 0.5, 0.6), 0.9);
    d.click(12.2);
    d.cut(12.3, m.img.p5);
    d.look(12.4, { x: r.pop.x - 60, y: r.pop.y - 30, w: r.pop.w + 120, h: r.pop.h + 60 }, 0.9);
    d.move(12.7, at(r.name, 0.15, 0.6), 0.6);
    d.type(13.5, { x: r.name.x + 5, y: r.name.cy, text: NAME, until: 14.42, per: 0.13, size: 14, color: "#fff", font: "Roboto" });
    d.cut(14.4, m.img.p5b, { fade: 0.02 });
    d.move(14.5, at(r.popSave, 0.5, 0.6), 0.5);
    d.click(15.15);
    d.cut(15.25, m.img.p6);
    d.look(15.4, { x: 0, y: 0, w: 900, h: 480 }, 0.9);
    d.move(15.6, at(r.current, 0.75, 0.9), 0.8);

    // PoEssential: Your character > From Path of Building.
    d.look(17.0, { x: APP_X, y: 20, w: 1000, h: 520 }, 1.5);
    d.move(17.1, at(app("charPick"), 0.4, 0.55), 1.5);
    d.caption(18.3, "In PoEssential: Your character", 3.0);
    d.click(18.8);
    d.cut(18.9, m.img.a1, { at: there });
    const menu = app("charMenu");
    d.look(19.0, { x: menu.x - 40, y: app("charPick").y - 14, w: menu.w + 80, h: menu.h + 70 }, 1.0);
    d.caption(21.2, "Your saved builds are listed here", 2.6);
    d.move(20.6, at(app("builds"), 0.4, 0.55), 0.9);
    d.move(22.9, at(app("add"), 0.5, 0.55), 0.6);
    d.click(23.6);
    d.cut(23.75, m.img.a2, { fade: 0.16, at: there });
    d.look(23.8, { x: APP_X, y: 30, w: 1320, h: 660 }, 1.3);
    d.caption(25.4, "It stays in sync every time you save", 5.6);
    d.move(24.4, at(app("charPick"), 0.5, 1.5), 1.0);
    d.move(26.6, at(app("nums"), 0.4, 0.4), 1.4);
    d.move(29.0, at(app("nums"), 0.6, 0.7), 1.2);
  },
};
