// "Add your build guide": paste a link, see the guide's gear, pick the stage.
import { at } from "../kit.mjs";

/** What gets typed: a link to the kind of guide the preview's mock guide is. */
const LINK = { poe1: "https://pobb.in/TornadoShotDeadeye", poe2: "mobalytics.gg/poe-2/builds/ice-shot" };

export const guide = {
  id: "guide",
  duration: 15,
  poster: 7.4,
  async capture(page, game) {
    const q = `game=${game}`;
    // Nothing set up yet; then the Guide menu open with its field empty.
    await page.goto(`settings.html?${q}&empty=1`);
    await page.shot("empty");
    await page.rect("pick", "#guide-pick");
    await page.click("#guide-pick");
    await page.js(`document.querySelector("#guide-input").placeholder = ""; document.querySelector("#guide-input").focus();`);
    await page.wait(200);
    await page.shot("menu");
    await page.rect("menuBox", "#guide-menu");
    await page.rect("input", "#guide-input");
    await page.rect("import", "#import");
    // The guide imported: its gear on the doll, then its stages in the menu.
    await page.goto(`settings.html?${q}`);
    await page.shot("home");
    await page.rect("gear", ".pane-gear");
    await page.rect("helmet", '#doll [aria-label^="Helmet"]');
    await page.click("#guide-pick");
    await page.shot("stages");
    await page.rect("stagesBox", "#guide-menu");
    await page.rect("stageList", "#loadouts");
    // A later stage picked (the preview's mock doesn't switch, so the screen is set by hand).
    const pick = `(() => { const rows = [...document.querySelectorAll("#loadouts [role=radio]")]; const now = rows.findIndex((r) => r.getAttribute("aria-checked") === "true"); return rows[now + 1] ?? rows[now - 1]; })()`;
    await page.rect("stage", `js:${pick}`);
    const label = await page.js(`const next = ${pick}; const label = next.querySelector(".choice-label").textContent; for (const r of document.querySelectorAll("#loadouts [role=radio]")) r.setAttribute("aria-checked", String(r === next)); return label;`);
    await page.wait(200);
    await page.shot("picked");
    await page.click("#guide-pick");
    await page.js(`document.querySelector("#guide-pick-v .note").textContent = ${JSON.stringify(label)}; document.querySelector("#gear-loadout").textContent = ${JSON.stringify(label)};`);
    await page.wait(200);
    await page.shot("after");
  },
  story(d, m, game) {
    const r = m.r;
    d.start(m.img.empty);
    d.look(0, { x: 0, y: 30, w: 900, h: 470 });
    d.move(0, { x: 560, y: 400 });

    // Open the Guide menu and paste a link.
    d.move(0.45, at(r.pick, 0.35, 0.55), 0.7);
    d.click(1.2);
    d.cut(1.3, m.img.menu);
    d.look(1.35, { x: r.menuBox.x - 20, y: r.pick.y - 12, w: r.menuBox.w + 240, h: r.menuBox.h + 70 }, 0.8);
    d.caption(1.7, "Paste your guide's link", 3.7);
    d.move(1.9, at(r.input, 0.12, 0.55), 0.5);
    d.click(2.45);
    const typedBy = d.type(2.7, { x: r.input.x + 11, y: r.input.cy, text: LINK[game], until: 5.52, per: 0.05 });
    d.move(typedBy + 0.15, at(r.import, 0.5, 0.55), 0.45);
    d.click(5.38);

    // The guide's gear arrives.
    d.cut(5.5, m.img.home, { fade: 0.18 });
    d.look(5.5, { x: r.gear.x - 20, y: r.pick.y - 10, w: r.gear.w + 300, h: 590 }, 1.1);
    d.caption(6.3, "Every item is checked against this gear", 3.1);
    d.move(6.5, at(r.helmet, 0.6, 0.6), 0.9);

    // Pick the stage of the guide.
    d.move(8.9, at(r.pick, 0.6, 0.55), 0.7);
    d.click(9.65);
    d.cut(9.75, m.img.stages);
    d.look(9.8, { x: r.stagesBox.x - 20, y: r.pick.y - 12, w: r.stagesBox.w + 480, h: r.stageList.y + r.stageList.h - r.pick.y + 24 }, 0.9);
    d.caption(10.3, "Leveling to endgame: pick your stage", 4.3);
    d.move(10.9, at(r.stage, 0.4, 0.55), 0.7);
    d.click(11.75);
    d.cut(11.85, m.img.picked);
    d.cut(12.7, m.img.after, { fade: 0.16 });
    d.look(12.7, { x: r.gear.x - 20, y: r.pick.y - 10, w: r.gear.w + 300, h: 590 }, 1.2);
    d.move(12.8, at(r.helmet, 1.6, 0.3), 1.1);
  },
};
