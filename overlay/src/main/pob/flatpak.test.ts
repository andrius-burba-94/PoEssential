import assert from "node:assert/strict";
import type { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { isPobFolder } from "./pobFolder.js";
import {
  encodeRequest,
  FlatpakHost,
  flatpakArgs,
  FrameReader,
  isFlatpakPobDir,
  RUSTY_POB_APP,
  rustyPobBuildsDir,
  rustyPobDir,
} from "./flatpak.js";

const HOME = "/home/me";
const frame = (ok: boolean, text: string) => {
  const body = Buffer.from(text, "utf8");
  return Buffer.concat([Buffer.from(`\x1e${ok ? "ok" : "err"} ${body.length}\n`), body]);
};

test("Rusty PoB folders for each game", () => {
  assert.equal(rustyPobDir("poe2", HOME), `${HOME}/.var/app/${RUSTY_POB_APP}/data/RustyPathOfBuilding2`);
  assert.equal(rustyPobDir("poe1", HOME), `${HOME}/.var/app/${RUSTY_POB_APP}/data/RustyPathOfBuilding1`);
  assert.equal(rustyPobBuildsDir("poe2", HOME), `${HOME}/.var/app/${RUSTY_POB_APP}/data/RustyPathOfBuilding2/userdata/Path of Building (PoE2)/Builds`);
  assert.equal(rustyPobBuildsDir("poe1", HOME), `${HOME}/.var/app/${RUSTY_POB_APP}/data/RustyPathOfBuilding1/userdata/Path of Building/Builds`);
});

test("only folders inside the Flatpak's own folder run through flatpak", () => {
  assert.equal(isFlatpakPobDir(rustyPobDir("poe2", HOME), HOME), true);
  assert.equal(isFlatpakPobDir(`${HOME}/.var/app/${RUSTY_POB_APP}`, HOME), false);
  assert.equal(isFlatpakPobDir(`${HOME}/.var/app/${RUSTY_POB_APP}Evil/data/RustyPathOfBuilding2`, HOME), false);
  assert.equal(isFlatpakPobDir(`${HOME}/.var/app/${RUSTY_POB_APP}/../other/data`, HOME), false);
  assert.equal(isFlatpakPobDir("/opt/pob", HOME), false);
});

test("the engine sandbox: no network, IPC, display or GPU, and only read-only folders", () => {
  const pobDir = rustyPobDir("poe2", HOME);
  const args = flatpakArgs({ pobDir, bridgeDir: "/app/pob", utf8Module: "/app/lua-runtime/linux-x64/lua-utf8.so" });
  assert.equal(args[0], "run");
  for (const flag of ["--sandbox", "--die-with-parent", "--unshare=network", "--unshare=ipc", "--nosocket=x11", "--nosocket=fallback-x11", "--nosocket=wayland", "--nodevice=dri"]) {
    assert.ok(args.includes(flag), flag);
  }
  const shared = args.filter((a) => a.startsWith("--filesystem="));
  assert.deepEqual(shared, [`--filesystem=${pobDir}:ro`, "--filesystem=/app/pob:ro", "--filesystem=/app/lua-runtime/linux-x64:ro"]);
  // PoB's userdata (account sign-in tokens) and the home folder are never shared.
  assert.ok(!args.some((a) => a.includes("userdata") || a === `--filesystem=${HOME}` || /--filesystem=(home|host)/.test(a)));
  assert.ok(args.includes("--command=luajit"));
  assert.ok(args.includes(`--cwd=${pobDir}`));
  // App id, then host.lua and its two arguments.
  assert.deepEqual(args.slice(-4), [RUSTY_POB_APP, "/app/pob/host.lua", "/app/lua-runtime/linux-x64/lua-utf8.so", "/app/pob"]);
});

test("requests are sized in bytes", () => {
  const req = encodeRequest('return bridge.compare([[\nÉlégant ring]])');
  const nl = req.indexOf(10);
  const size = Number(req.subarray(0, nl).toString());
  assert.equal(size, req.length - nl - 1);
  assert.ok(size > 'return bridge.compare([[\nÉlégant ring]])'.length);
});

test("replies are read across chunks, by bytes", () => {
  const r = new FrameReader();
  const all = Buffer.concat([frame(true, '{"ok":true,"version":"0.27.0"}'), frame(true, '{"item":"Éclat"}'), frame(false, "bad thing")]);
  const got = [];
  for (let i = 0; i < all.length; i += 7) got.push(...r.push(all.subarray(i, i + 7)));
  assert.deepEqual(got, [
    { ok: true, text: '{"ok":true,"version":"0.27.0"}' },
    { ok: true, text: '{"item":"Éclat"}' },
    { ok: false, text: "bad thing" },
  ]);
  assert.deepEqual(r.push(Buffer.alloc(0)), []);
});

test("anything that isn't a reply stops the engine", () => {
  assert.throws(() => new FrameReader().push(Buffer.from("Loading main script...\n")));
  assert.throws(() => new FrameReader().push(Buffer.from("\x1eok lots\nx")));
});

/** A stand-in for `flatpak run`: records what's written to stdin and replies on demand. */
function fakeFlatpak() {
  const proc = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    killed: false,
    kill() {
      proc.killed = true;
      queueMicrotask(() => proc.emit("exit", null, "SIGTERM"));
      return true;
    },
  });
  const written: string[] = [];
  proc.stdin.on("data", (d: Buffer) => written.push(d.toString()));
  let call: { cmd: string; args: string[] } | undefined;
  const spawnFn = ((cmd: string, args: string[]) => {
    call = { cmd, args };
    return proc;
  }) as unknown as typeof spawn;
  return { proc, written, spawnFn, call: () => call };
}

const launch = { pobDir: "/pob", bridgeDir: "/bridge", utf8Module: "/rt/lua-utf8.so" };
const nextMessage = (host: EventEmitter) => new Promise<Record<string, unknown>>((r) => host.once("message", r));

test("the Flatpak engine starts, answers requests in order and reports errors", async () => {
  const f = fakeFlatpak();
  const host = new FlatpakHost(launch, f.spawnFn);
  assert.equal(f.call()?.cmd, "flatpak");

  let msg = nextMessage(host);
  f.proc.stdout.write(frame(true, '{"ok":true,"ready":true,"version":"0.27.0"}'));
  const ready = await msg;
  assert.equal(ready.ready, true);
  assert.equal(ready.version, "0.27.0");

  host.postMessage({ id: 1, fn: "bridge.compare", args: ["Rarity: Rare\nStorm Core"] });
  host.postMessage({ id: 2, fn: "bridge.describe", args: [] });
  assert.match(f.written.join(""), /return bridge\.compare\(\[\[\nRarity: Rare\nStorm Core\]\]\)/);

  msg = nextMessage(host);
  f.proc.stdout.write(frame(true, '{"ok":true,"results":[]}'));
  assert.deepEqual(await msg, { id: 1, result: { ok: true, results: [] } });
  msg = nextMessage(host);
  f.proc.stdout.write(frame(false, "bridge.lua:1: oops"));
  assert.deepEqual(await msg, { id: 2, error: "bridge.lua:1: oops" });

  // Only function names are sent as code: anything else is refused here, nothing is written.
  const before = f.written.join("").length;
  msg = nextMessage(host);
  host.postMessage({ id: 3, fn: "os.execute('x')", args: [] });
  assert.match(String((await msg).error), /Bad function name/);
  assert.equal(f.written.join("").length, before);

  const exited = new Promise((r) => host.once("exit", r));
  host.kill();
  assert.equal(f.proc.killed, true);
  assert.equal(await exited, 1);
});

test("a failed start is reported once, as fatal", async () => {
  const f = fakeFlatpak();
  const host = new FlatpakHost(launch, f.spawnFn);
  const msg = nextMessage(host);
  f.proc.stdout.write(frame(false, "Couldn't load lua-utf8: not found"));
  assert.deepEqual(await msg, { fatal: "Couldn't load lua-utf8: not found" });
});

test("no flatpak command: a fatal message, then exit", async () => {
  const f = fakeFlatpak();
  const host = new FlatpakHost(launch, f.spawnFn);
  const msg = nextMessage(host);
  const exited = new Promise((r) => host.once("exit", r));
  f.proc.emit("error", Object.assign(new Error("spawn flatpak ENOENT"), { code: "ENOENT" }));
  assert.match(String((await msg).fatal), /Flatpak isn't installed/);
  assert.equal(await exited, 1);
});

test("on Linux a PoB folder needs no lua51.dll; on Windows it does", () => {
  const dir = mkdtempSync(join(tmpdir(), "pob-folder-"));
  mkdirSync(join(dir, "Modules"));
  writeFileSync(join(dir, "Launch.lua"), "#@SimpleGraphic\n");
  writeFileSync(join(dir, "Modules", "Main.lua"), "");
  assert.equal(isPobFolder(dir, "linux"), true);
  assert.equal(isPobFolder(dir, "win32"), false);
  writeFileSync(join(dir, "lua51.dll"), "");
  assert.equal(isPobFolder(dir, "win32"), true);
});
