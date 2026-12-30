/**
 * Runs Path of Building's Lua code in-process. Windows: the LuaJIT runtime (lua51.dll) that ships
 * with PoB. Linux: the LuaJIT PoEssential brings (libluajit-5.1.so.2, scripts/build-lua-runtime.sh),
 * loaded with global symbols so the lua-utf8 module finds its lua_* functions.
 *
 * Must run with the PoB install folder as the working directory (PoB loads its modules by
 * relative path), so it lives in its own child process (see hostProcess.ts).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);

type Fn = (...args: unknown[]) => unknown;

export class LuaHost {
  private readonly L: unknown;
  private readonly loadbuffer: Fn;
  private readonly pcall: Fn;
  private readonly tolstring: Fn;
  private readonly settop: Fn;

  /** luaLibrary: lua51.dll in the PoB folder (Windows), or PoEssential's libluajit-5.1.so.2 (Linux). */
  constructor(luaLibrary: string) {
    const koffi = require("koffi");
    const lua = process.platform === "win32" ? koffi.load(luaLibrary) : koffi.load(luaLibrary, { global: true });
    const newstate = lua.func("void* luaL_newstate()");
    const openlibs = lua.func("void luaL_openlibs(void* L)");
    this.loadbuffer = lua.func("int luaL_loadbuffer(void* L, const char* buff, size_t sz, const char* name)");
    this.pcall = lua.func("int lua_pcall(void* L, int nargs, int nresults, int errfunc)");
    this.tolstring = lua.func("const char* lua_tolstring(void* L, int idx, void* len)");
    this.settop = lua.func("void lua_settop(void* L, int idx)");
    this.L = newstate();
    if (!this.L) throw new Error("Couldn't start PoB's Lua runtime.");
    openlibs(this.L);
  }

  /** Runs a Lua chunk and returns its first result as a string. Throws on Lua errors. */
  run(code: string, name = "=overlay"): string {
    const bytes = Buffer.byteLength(code, "utf8");
    let rc = this.loadbuffer(this.L, code, bytes, name) as number;
    if (rc === 0) rc = this.pcall(this.L, 0, 1, 0) as number;
    const top = this.tolstring(this.L, -1, null) as string | null;
    this.settop(this.L, 0);
    if (rc !== 0) throw new Error(top ?? `Lua error ${rc}`);
    return top ?? "";
  }

  runFile(path: string): string {
    let code = readFileSync(path, "utf8");
    if (code.startsWith("#")) code = `--${code}`; // PoB files may start with a "#@" launcher line
    return this.run(code, `@${path}`);
  }
}

/** A Lua literal for a JS value: long-bracket strings (safe for any text), numbers, nil. */
export function luaLiteral(v: unknown): string {
  if (v === undefined || v === null) return "nil";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "nil";
  if (typeof v === "boolean") return v ? "true" : "false";
  const s = String(v);
  // The closing bracket must not appear inside the text, and the text must not end with its
  // first part ("…]" + "]]" would close one character early). The levels taken are collected in one
  // pass: searching the text once per level took long on one written to use thousands of them.
  const taken = new Set([...s.matchAll(/\](=*)(?=\]|$)/g)].map((m) => m[1]!.length));
  let level = 0;
  while (taken.has(level)) level++;
  const eq = "=".repeat(level);
  // A long string drops a newline right after the opening bracket, so start with one.
  return `[${eq}[\n${s}]${eq}]`;
}

export function luaCall(fn: string, args: unknown[]): string {
  if (!/^[A-Za-z_][\w.]*$/.test(fn)) throw new Error(`Bad function name: ${fn}`);
  return `return ${fn}(${args.map(luaLiteral).join(", ")})`;
}
