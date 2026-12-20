// Films the tour videos' pictures: real PoEssential screens from the design preview (mock data,
// item pictures on: the preview fetches them from the games' image servers, so this needs the
// internet) and the hand-drawn stage pages in stage/, at 3x so close-ups stay sharp.
//   npx electron tour-videos/capture.mjs [--game poe1|poe2] [--only check,guide]
// Writes tour-videos/.work/<game>/<video>/{*.png, manifest.json}. Not part of the app.
import { app, BrowserWindow } from "electron";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lit } from "./kit.mjs";
import { forGame, VIDEOS } from "./videos/index.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const arg = (name) => ((i) => (i >= 0 ? process.argv[i + 1] : undefined))(process.argv.indexOf(name));
const GAMES = ["poe2", "poe1"];
if (arg("--game") && !GAMES.includes(arg("--game"))) {
  // Said on the console and nothing more: an error thrown here would pop up as an Electron dialog.
  console.error("--game is poe1 or poe2");
  app.exit(1);
}
const games = GAMES.filter((g) => !arg("--game") || g === arg("--game"));
const only = arg("--only")?.split(",");
const PORT = 5197;
const SCALE = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.setPath("userData", join(tmpdir(), `poessential-tour-capture-${process.pid}`));
app.commandLine.appendSwitch("force-device-scale-factor", "1");
// Software drawing: a canvas drawn on the GPU (the passive tree) comes out blank in these pictures.
app.disableHardwareAcceleration();
app.on("window-all-closed", () => undefined);

/** One browser page with a fixed size, driven like a player would: load, click, type, photograph. */
async function openPage(width, height, outDir, scale = SCALE) {
  const win = new BrowserWindow({ width, height, useContentSize: true, show: false, frame: false, backgroundColor: "#00000000", transparent: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  win.webContents.setFrameRate(30);
  const wc = win.webContents;
  await wc.loadURL("about:blank");
  wc.debugger.attach("1.3");
  const cdp = (method, params) => wc.debugger.sendCommand(method, params);
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
  if (process.env.CAPTURE_DEBUG) console.log("page open");
  const manifest = { size: { w: width, h: height }, img: {}, r: {} };
  const js = (code) => wc.executeJavaScript(`(async () => { ${code} })()`, true);
  /** A CSS selector, or "js:<expression>" for an element that has none. */
  const find = (selector) => (selector.startsWith("js:") ? `(${selector.slice(3)})` : `document.querySelector(${lit(selector)})`);
  const page = {
    manifest,
    /** A preview page ("settings.html?noart=1#targets") or a stage page ("stage/game.html"). */
    async goto(path) {
      const url = path.startsWith("stage/") ? pathToFileURL(join(here, path.split(/[?#]/)[0])).href + (path.match(/[?#].*$/)?.[0] ?? "") : `http://127.0.0.1:${PORT}/${path}`;
      if (process.env.CAPTURE_DEBUG) console.log("goto", url);
      // A fresh page each time: the same page with another #view would otherwise stay as it is.
      await wc.loadURL("about:blank");
      await wc.loadURL(url);
      await js("await document.fonts.ready");
      await sleep(700);
      await this.settle();
    },
    /** Where stage pages get item pictures: the port of the preview, whose /art/ proxy serves them. */
    artPort: PORT,
    /** Waits until item pictures have stopped arriving (they load one by one, from the internet). */
    async settle() {
      const count = () => js(`return [...document.images].filter((i) => i.complete).length + "/" + document.images.length + "/" + document.querySelectorAll(".has-art").length;`);
      for (let last = "", same = 0, t = Date.now(); Date.now() - t < 15_000 && same < 3; ) {
        await sleep(350);
        const now = await count();
        same = now === last ? same + 1 : 0;
        last = now;
      }
    },
    js,
    wait: sleep,
    async click(selector, settle = 450) {
      await js(`${find(selector)}.click()`);
      await sleep(settle);
      await this.settle();
    },
    /** Sets a field's value the way typing would (the page hears "input"). */
    async fill(selector, value, settle = 350) {
      await js(`const e = ${find(selector)}; e.focus(); e.value = ${lit(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));`);
      await sleep(settle);
    },
    /** Remembers where an element is (window pixels), for the cursor and the camera. */
    async rect(name, selector) {
      const r = await js(`const e = ${find(selector)}; if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height };`);
      if (!r) throw new Error(`No element for ${name}: ${selector}`);
      manifest.r[name] = { ...r, cx: r.x + r.w / 2, cy: r.y + r.h / 2 };
      return manifest.r[name];
    },
    /** Photographs the page, or one element of it (with a see-through background). */
    async shot(name, selector) {
      if (process.env.CAPTURE_DEBUG) console.log("shot", name);
      const clip = selector ? await this.rect(`${name}@`, selector) : { x: 0, y: 0, w: width, h: height };
      if (selector) await cdp("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
      const { data } = await cdp("Page.captureScreenshot", { format: "png", clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 1 }, captureBeyondViewport: true });
      if (selector) await cdp("Emulation.setDefaultBackgroundColorOverride", {});
      writeFileSync(join(outDir, "assets", `${name}.png`), Buffer.from(data, "base64"));
      manifest.img[name] = { file: `${name}.png`, x: clip.x, y: clip.y, w: clip.w, h: clip.h };
      delete manifest.r[`${name}@`];
    },
    close: () => win.destroy(),
  };
  return page;
}

app.whenReady().then(async () => {
  console.log("capture: ready");
process.env.PORT = String(PORT);
await import("../scripts/serve-renderer.mjs");
await sleep(300);
let failed = false;
for (const game of games) {
  for (const video of VIDEOS) {
    if (only && !only.includes(video.id)) continue;
    if (!forGame(video, game)) continue;
    const outDir = join(here, ".work", game, video.id);
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(join(outDir, "assets"), { recursive: true });
    const page = await openPage(video.window?.w ?? 1320, video.window?.h ?? 880, outDir, video.scale);
    try {
      await video.capture(page, game);
      writeFileSync(join(outDir, "manifest.json"), JSON.stringify(page.manifest, null, 2));
      console.log(`captured ${game}/${video.id}: ${Object.keys(page.manifest.img).length} pictures`);
    } catch (err) {
      failed = true;
      console.error(`FAILED ${game}/${video.id}:`, err);
    }
    page.close();
  }
}
app.exit(failed ? 1 : 0);
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
