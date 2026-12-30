import assert from "node:assert/strict";
import { test } from "node:test";
import { guardInstalls, type InstallingUpdater } from "./updateGuard.js";

/** electron-updater's own order (BaseUpdater): the quit handler runs whatever file is at installerPath. */
function fakeUpdater() {
  const u = {
    autoInstallOnAppQuit: false,
    installerPath: null as string | null,
    ran: [] as string[],
    handler: false,
    install(this: InstallingUpdater & { ran: string[] }) {
      this.ran.push(this.installerPath!);
      return true;
    },
    addQuitHandler() {
      if (u.autoInstallOnAppQuit) u.handler = true;
    },
    quit() {
      if (u.handler && u.autoInstallOnAppQuit) (u as InstallingUpdater).install!(true, false);
    },
  };
  return u;
}

function guarded(good: Record<string, unknown>) {
  const u = fakeUpdater();
  const refused: string[] = [];
  const guard = guardInstalls(u, (file, info) => (good[file] === info ? undefined : "bad"), (p) => refused.push(p))!;
  return { u, guard, refused };
}

test("a checked update installs when the app quits, or straight away", () => {
  const { u, guard, refused } = guarded({ "a.exe": 1 });
  u.quit();
  assert.deepEqual(u.ran, []);
  guard.downloading();
  u.installerPath = "a.exe";
  u.addQuitHandler(); // electron-updater's own, before the app has checked the file
  u.quit();
  assert.deepEqual(u.ran, []);
  guard.checked(1);
  u.quit();
  assert.equal((u as InstallingUpdater).install!(true, true), true);
  assert.deepEqual(u.ran, ["a.exe", "a.exe"]);
  assert.deepEqual(refused, []);
});

test("while a second update downloads nothing installs, wherever its file is", () => {
  const { u, guard } = guarded({ "temp-b.exe": 1 });
  guard.downloading();
  u.installerPath = "temp-b.exe";
  guard.checked(1);
  // The next download writes to the path of the first one, and the player quits before it's checked.
  guard.downloading();
  u.quit();
  assert.equal((u as InstallingUpdater).install!(true, false), false);
  assert.deepEqual(u.ran, []);
});

test("a file swapped after its check isn't installed", () => {
  const good: Record<string, unknown> = { "a.exe": 1 };
  const { u, guard, refused } = guarded(good);
  guard.downloading();
  u.installerPath = "a.exe";
  guard.checked(1);
  good["a.exe"] = "something else";
  u.quit();
  assert.deepEqual([u.ran, refused, u.autoInstallOnAppQuit], [[], ["bad"], false]);
});

test("an updater without the hooks this needs isn't used", () => {
  assert.equal(guardInstalls({ autoInstallOnAppQuit: true }, () => undefined, () => undefined), undefined);
});

test("electron-updater still has them, and installs through install()", async () => {
  const { createRequire } = await import("node:module");
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(createRequire(import.meta.url).resolve("electron-updater/out/BaseUpdater.js"), "utf8");
  assert.match(source, /quitAndInstall\([^)]*\) \{[^]*?this\.install\(/);
  assert.match(source, /addQuitHandler\(\) \{[^]*?onQuit\([^]*?!this\.autoInstallOnAppQuit[^]*?this\.install\(true, false\)/);
  assert.match(source, /get installerPath\(\)/);
});
