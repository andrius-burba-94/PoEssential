// Linux engine spike (see docs/linux-port.md, "What the engine spike showed").
// Runs overlay/pob/bridge.lua headless through koffi with a Linux LuaJIT and lua-utf8.
// Usage (from overlay/):
//   UTF8_SO=/path/lua-utf8.so node ../docs/linux-port-spikes/koffi-engine.mjs "$PWD" <PoB engine dir> /path/libluajit.so [build.xml] [item.txt]
// Build LuaJIT at PoB's pinned commit with `make BUILDMODE=dynamic`, and lua-utf8 with
//   gcc -O2 -shared -fPIC -I<luajit>/src lutf8lib.c -o lua-utf8.so -L<luajit>/src -l:libluajit.so -Wl,-rpath,<luajit>/src

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const [overlayDir, pobDir, luaSo] = process.argv.slice(2);
const require = createRequire(overlayDir + "/package.json");
const koffi = require("koffi");
const lua = koffi.load(luaSo);
const L = lua.func("void* luaL_newstate()")();
lua.func("void luaL_openlibs(void* L)")(L);
const loadbuffer = lua.func("int luaL_loadbuffer(void* L, const char* buff, size_t sz, const char* name)");
const pcall = lua.func("int lua_pcall(void* L, int nargs, int nresults, int errfunc)");
const tolstring = lua.func("const char* lua_tolstring(void* L, int idx, void* len)");
const settop = lua.func("void lua_settop(void* L, int idx)");
const run = (code, name = "=spike") => {
  let rc = loadbuffer(L, code, Buffer.byteLength(code), name);
  if (rc === 0) rc = pcall(L, 0, 1, 0);
  const top = tolstring(L, -1, null); settop(L, 0);
  if (rc !== 0) throw new Error(top);
  return top ?? "";
};
process.chdir(pobDir);
// ASCII stand-in for the lua-utf8 C module, only to see whether the rest boots.
run(`package.preload["lua-utf8"] = package.loadlib(${JSON.stringify(process.env.UTF8_SO)}, "luaopen_utf8") or error("no utf8")`);
run(`BRIDGE_DIR = ${JSON.stringify(overlayDir + "/pob")}`);
let code = readFileSync(overlayDir + "/pob/bridge.lua", "utf8");
const t = Date.now();
console.log("boot:", run(code, "@bridge.lua").slice(0, 300), `(${Date.now() - t} ms)`);
const lit = (s) => { let l = 0; while (s.includes("]" + "=".repeat(l) + "]") || s.endsWith("]" + "=".repeat(l))) l++; const e = "=".repeat(l); return `[${e}[\n${s}]${e}]`; };
const [buildXml, itemTxt] = process.argv.slice(5);
if (buildXml) {
  let t2 = Date.now();
  console.log("load:", run(`return bridge.load(${lit(readFileSync(buildXml, "utf8"))})`).slice(0, 400), `(${Date.now() - t2} ms)`);
  console.log("describe:", run(`return bridge.describe()`).slice(0, 400));
  if (itemTxt) { t2 = Date.now(); console.log("compare:", run(`return bridge.compare(${lit(readFileSync(itemTxt, "utf8"))})`).slice(0, 700), `(${Date.now() - t2} ms)`); }
}
