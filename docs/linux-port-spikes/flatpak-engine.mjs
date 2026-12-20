// Linux engine spike, installed Path of Building (Rusty PoB Flatpak): runs flatpak-host.lua with
// the Flatpak's own LuaJIT in a locked-down sandbox and talks to it over stdin/stdout.
// See docs/linux-port.md, "Using the installed Path of Building (PoE2)".
// Usage: node flatpak-engine.mjs <PoB data dir> <overlay/pob dir> <lua-utf8.so dir> [build.xml] [item.txt]
// lua-utf8.so here is built WITHOUT linking libluajit (the luajit executable provides the symbols):
//   gcc -O2 -shared -fPIC -I<luajit>/src lutf8lib.c -o lua-utf8.so
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";

const [pobDir, bridgeDir, utf8Dir, buildXml, itemTxt] = process.argv.slice(2);
const here = dirname(new URL(import.meta.url).pathname);
const sandbox = [
  "--sandbox", "--unshare=network", "--unshare=ipc",
  "--nosocket=x11", "--nosocket=fallback-x11", "--nosocket=wayland", "--nodevice=dri",
  `--filesystem=${pobDir}:ro`, `--filesystem=${here}:ro`, `--filesystem=${bridgeDir}:ro`, `--filesystem=${utf8Dir}:ro`,
];
const t0 = Date.now();
const p = spawn("flatpak", ["run", ...sandbox, "--command=luajit", `--cwd=${pobDir}`, "community.pathofbuilding.PathOfBuilding",
  `${here}/flatpak-host.lua`, `${utf8Dir}/lua-utf8.so`, bridgeDir], { stdio: ["pipe", "pipe", "pipe"] });

// Replies: "\x1e<ok|err> <bytes>\n<text>"
let buf = Buffer.alloc(0);
const waiting = [];
p.stdout.on("data", (d) => {
  buf = Buffer.concat([buf, d]);
  for (;;) {
    const nl = buf.indexOf(10);
    if (buf[0] !== 30 || nl < 0) break;
    const [status, len] = buf.subarray(1, nl).toString().split(" ");
    const end = nl + 1 + Number(len);
    if (buf.length < end) break;
    const text = buf.subarray(nl + 1, end).toString();
    buf = buf.subarray(end);
    waiting.shift()?.({ status, text });
  }
});
let stderr = "";
p.stderr.on("data", (d) => (stderr += d));
p.on("exit", (c) => { if (c) console.error(`exit ${c}\n${stderr.slice(-1500)}`); });

const next = () => new Promise((r) => waiting.push(r));
const lit = (s) => { let l = 0; while (s.includes(`]${"=".repeat(l)}]`) || s.endsWith(`]${"=".repeat(l)}`)) l++; const e = "=".repeat(l); return `[${e}[\n${s}]${e}]`; };
const call = (code) => { const b = Buffer.from(code); p.stdin.write(`${b.length}\n`); p.stdin.write(b); return next(); };
const show = (label, r, t) => console.log(`${label} [${r.status}] (${Date.now() - t} ms): ${r.text.slice(0, 300)}`);

show("boot", await next(), t0);
if (buildXml) { const t = Date.now(); show("load", await call(`return bridge.load(${lit(readFileSync(buildXml, "utf8"))})`), t); }
if (itemTxt) {
  const t = Date.now();
  const r = await call(`return bridge.compare(${lit(readFileSync(itemTxt, "utf8"))})`);
  show("compare", r, t);
  if (r.status === "ok") {
    const j = JSON.parse(r.text);
    for (const x of j.results ?? []) console.log(`  ${x.slot} (replacing ${x.replacing ?? "nothing"}): DPS ${j.base.CombinedDPS} -> ${x.stats.CombinedDPS}, Life ${j.base.Life} -> ${x.stats.Life}`);
  }
}
p.stdin.end();
