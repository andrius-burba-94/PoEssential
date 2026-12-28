// Design preview: serves src/renderer over http with mock bridges (preview/*.js), so the pages
// can be opened in a normal browser at any size. Not part of the app.
//   npm run preview            -> http://localhost:5178/settings.html (#tour for the tour), /overlay.html?case=keep, /chooser.html, /update.html, /tree.html, /gap.html, /patch.html
//   PORT=5200 npm run preview
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const roots = { "/preview/": resolve(here, "../preview"), "/": resolve(here, "../src/renderer") };
/**
 * The loot filter's own logic and base data, so the preview plans and styles a filter exactly as
 * the app does (preview/mock-settings.js): the compiled, Electron-free filter modules (run
 * `npm run build` first) and the importer's base lists. Only these files are served.
 */
const LOGIC = Object.fromEntries(["lootFilter.js", "filterStyles.js", "filterReader.js", "filterExamples.js", "filterAdjust.js"].map((f) => [f, resolve(here, "../dist/main", f)]));
/** The included filters, for the examples of what they show and hide. */
const FILTERS = /^filters(-poe2)?\/(NeverSink-\d-[A-Z-]+\.filter|styles\/[a-z]+\.json)$/;
const GAME_DATA = /^(generated|generated-poe2)\/(bases|filter-bases|item-classes)\.json$/;
async function sendFile(file, res) {
  try {
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(await readFile(file));
  } catch {
    res.writeHead(404).end("not found");
  }
}
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".filter": "text/plain; charset=utf-8", ".mp4": "video/mp4", ".jpg": "image/jpeg" };
const MOCKS = {
  "settings.html": ["mock-tree.js", "mock-reports.js", "mock-settings.js"],
  "gap.html": ["mock-reports.js"],
  "patch.html": ["mock-reports.js"],
  "overlay.html": ["mock-overlay.js"],
  "chooser.html": ["mock-chooser.js"],
  "update.html": ["mock-update.js"],
  "tree.html": ["mock-tree.js"],
};

/** Item pictures for the preview: the app's poess-art:// paths, fetched from the games' image servers. */
const artCache = new Map();
async function art(path, res) {
  if (!/^[A-Za-z0-9_\-/ ']+$/.test(path) || path.includes("..")) return void res.writeHead(400).end();
  let hit = artCache.get(path);
  if (!hit) {
    // A PoE2 gem's skill icon keeps its full path ("Art/2DArt/SkillIcons/…"), as in itemArt.ts.
    const enc = (path.startsWith("Art/") ? path : `Art/2DItems/${path}`).split("/").map(encodeURIComponent).join("/");
    for (const url of [`https://cdn.poe2db.tw/image/${enc}.webp`, `https://web.poecdn.com/image/${enc}.png`]) {
      const r = await fetch(url).catch(() => undefined);
      if (r?.ok) {
        hit = { type: r.headers.get("content-type") ?? "image/png", body: Buffer.from(await r.arrayBuffer()) };
        artCache.set(path, hit);
        break;
      }
    }
  }
  if (!hit) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": hit.type, "cache-control": "max-age=3600" }).end(hit.body);
}

/** Passive tree icons for the preview: the app's poess-art://passive/ paths, from poe2db. */
async function passiveArt(path, res) {
  if (!/^Art\/[A-Za-z0-9_\-/ ']+$/.test(path) || path.includes("..")) return void res.writeHead(400).end();
  let hit = artCache.get(path);
  if (!hit) {
    const r = await fetch(`https://cdn.poe2db.tw/image/${path.split("/").map(encodeURIComponent).join("/")}.webp`).catch(() => undefined);
    if (!r?.ok) return void res.writeHead(404).end();
    hit = { type: r.headers.get("content-type") ?? "image/webp", body: Buffer.from(await r.arrayBuffer()) };
    artCache.set(path, hit);
  }
  res.writeHead(200, { "content-type": hit.type, "cache-control": "max-age=3600" }).end(hit.body);
}

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  if (path.startsWith("/art/")) return art(path.slice(5), res);
  if (path.startsWith("/passive-art/")) return passiveArt(path.slice(13), res);
  if (path.startsWith("/app-logic/")) return LOGIC[path.slice(11)] ? sendFile(LOGIC[path.slice(11)], res) : void res.writeHead(404).end("not found");
  if (path.startsWith("/game-data/")) return GAME_DATA.test(path.slice(11)) ? sendFile(resolve(here, "../../importer/data", path.slice(11)), res) : void res.writeHead(404).end("not found");
  if (path.startsWith("/app-filters/")) return FILTERS.test(path.slice(13)) ? sendFile(resolve(here, "../resources", path.slice(13)), res) : void res.writeHead(404).end("not found");
  const prefix = path.startsWith("/preview/") ? "/preview/" : "/";
  const root = roots[prefix];
  const file = normalize(join(root, path.slice(prefix.length) || "settings.html"));
  if (!file.startsWith(root)) return void res.writeHead(403).end();
  try {
    let body = await readFile(file);
    const name = file.split(/[\\/]/).pop();
    // The app's private picture scheme becomes the preview's /art/ proxy.
    if (name === "settings.js" || name === "targets.js" || name === "ui.js") body = Buffer.from(body.toString("utf8").replace("poess-art://item/", "/art/"));
    if (name === "tree.js") body = Buffer.from(body.toString("utf8").replaceAll("poess-art://passive/", "/passive-art/"));
    if (MOCKS[name]) body = Buffer.from(body.toString("utf8").replace("</head>", `${MOCKS[name].map((m) => `<script src="/preview/${m}"></script>`).join("\n")}\n</head>`));
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
const port = Number(process.env.PORT) || 5178;
server.listen(port, "127.0.0.1", () => console.log(`Renderer preview on http://localhost:${port}/settings.html`));
