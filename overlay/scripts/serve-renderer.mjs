// Design preview: serves src/renderer over http with mock bridges (preview/*.js), so the pages
// can be opened in a normal browser at any size. Not part of the app.
//   npm run preview            -> http://localhost:5178/settings.html, /overlay.html?case=keep, /chooser.html, /update.html, /tree.html
//   PORT=5200 npm run preview
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const roots = { "/preview/": resolve(here, "../preview"), "/": resolve(here, "../src/renderer") };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json" };
const MOCKS = {
  "settings.html": ["mock-tree.js", "mock-settings.js"],
  "overlay.html": ["mock-overlay.js"],
  "chooser.html": ["mock-chooser.js"],
  "update.html": ["mock-update.js"],
  "tree.html": ["mock-tree.js"],
};

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  const prefix = path.startsWith("/preview/") ? "/preview/" : "/";
  const root = roots[prefix];
  const file = normalize(join(root, path.slice(prefix.length) || "settings.html"));
  if (!file.startsWith(root)) return void res.writeHead(403).end();
  try {
    let body = await readFile(file);
    const name = file.split(/[\\/]/).pop();
    if (MOCKS[name]) body = Buffer.from(body.toString("utf8").replace("</head>", `${MOCKS[name].map((m) => `<script src="/preview/${m}"></script>`).join("\n")}\n</head>`));
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});
const port = Number(process.env.PORT) || 5178;
server.listen(port, "127.0.0.1", () => console.log(`Renderer preview on http://localhost:${port}/settings.html`));
