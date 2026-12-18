// "Hover an item, press the hotkey": the in-game check, over a stand-in inventory (stage/game.html).
// The panels are PoEssential's own overlay, filmed from the preview with its mock results.
import { at, HOTKEY, lit } from "../kit.mjs";

/** The item each game's video checks second (the one to skip): its tile in the inventory. */
const SKIP = { poe1: "body", poe2: "gloves" };

/**
 * The preview's mock results, fitted to each game's inventory: PoE2 has no bench crafts or
 * socket links, and each video's items are the ones whose pictures the inventory shows.
 */
const forGame = (game) => `
  const c = structuredClone(window.__cases);
  for (const k of ["keep", "skip"]) c[k].hotkey = ${lit(HOTKEY)};
  if (${lit(game)} === "poe2") {
    for (const r of c.keep.results) for (const row of r.rows) delete row.craftable;
    c.skip.item = { name: "Grim Clutches", baseType: "Gauze Wraps", rarity: "RARE", itemLevel: 79 };
    c.skip.results[0].slot = "Gloves";
    Object.assign(c.skip.pob.impact, { slot: "Gloves", replacing: "Gauze Wraps", warnings: c.skip.pob.impact.warnings.filter((w) => w.bad) });
  } else {
    c.keep.item.baseType = "Two-Stone Ring";
    for (const r of c.keep.results) r.target.baseTypes = ["Two-Stone Ring"];
    c.keep.pob.impact.replacing = "Two-Stone Ring";
    c.skip.item.baseType = "Assassin's Garb";
    c.skip.pob.impact.replacing = "Assassin's Garb";
  }`;

export const check = {
  id: "check",
  duration: 15,
  poster: 4.2,
  window: { w: 1920, h: 1080 },
  scale: 2,
  async capture(page, game) {
    const stage = (hover = "") => `stage/game.html?game=${game}&art=${page.artPort}&hover=${hover}`;
    await page.goto(stage());
    await page.shot("game");
    await page.rect("ring", "#ring");
    await page.rect("skip", `#${SKIP[game]}`);
    await page.goto(stage("ring"));
    await page.shot("hoverRing");
    await page.goto(stage(SKIP[game]));
    await page.shot("hoverSkip");
    for (const which of ["keep", "skip"]) {
      await page.goto(`overlay.html?case=${which}`);
      await page.js(`${forGame(game)} window.__show(c[${lit(which)}]); document.documentElement.style.background = "transparent"; document.body.style.background = "transparent";`);
      await page.wait(500);
      await page.shot(which, "#root");
    }
  },
  story(d, m) {
    const r = m.r;
    d.band = 0;
    const keepAt = { x: r.ring.x + r.ring.w + 46, y: 110 };
    const skipAt = { x: r.skip.x + r.skip.w + 46, y: 150 };
    const wide = { x: 90, y: 150, w: 1500, h: 800 };
    d.start(m.img.game);
    d.look(0, wide);
    d.move(0, { x: 1150, y: 760 });

    // Hover the ring, press the hotkey: Keep.
    d.move(0.4, at(r.ring, 0.55, 0.6), 0.85);
    const hover1 = d.cut(1.25, m.img.hoverRing, { fade: 0.08 });
    d.keys(1.5, "Hover an item, press", ["your hotkey"], 2.0, 2.3);
    const keep = d.pop(2.15, m.img.keep, keepAt);
    d.band = 150;
    d.look(2.35, { x: keepAt.x - 150, y: keepAt.y - 14, w: m.img.keep.w + 180, h: 330 }, 1.0);
    d.caption(3.9, "The answer, and why", 2.4);
    d.look(5.2, { x: keepAt.x - 150, y: keepAt.y + 196, w: m.img.keep.w + 180, h: 330 }, 1.4);
    d.caption(6.5, "Your guide's stats, checked", 2.1);

    // Another item: Skip.
    d.band = 0;
    d.look(8.3, wide, 1.0);
    d.hide(8.45, keep);
    d.hide(8.45, hover1, 0.1);
    d.move(8.5, at(r.skip, 0.5, 0.55), 0.8);
    d.cut(9.3, m.img.hoverSkip, { fade: 0.08 });
    d.keys(9.45, "Press it again", ["your hotkey"], 9.85, 1.9);
    d.pop(10.0, m.img.skip, skipAt);
    d.band = 150;
    d.look(10.2, { x: skipAt.x - 150, y: skipAt.y - 14, w: m.img.skip.w + 180, h: 330 }, 1.0);
    d.caption(11.5, "Not worth keeping? It says so", 3.0);
    d.move(11.4, { x: skipAt.x - 60, y: skipAt.y + 250 }, 1.2);
  },
};
