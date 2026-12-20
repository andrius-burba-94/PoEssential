import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AUTOSTART_FILE, autostartDir, autostartEnabled, desktopEntry, execArg, setAutostart } from "./autostart.js";

test("autostart folder: ~/.config/autostart, or $XDG_CONFIG_HOME's", () => {
  assert.equal(autostartDir({}, "/home/me"), "/home/me/.config/autostart");
  assert.equal(autostartDir({ XDG_CONFIG_HOME: "/data/cfg" }, "/home/me"), "/data/cfg/autostart");
  assert.equal(autostartDir({ XDG_CONFIG_HOME: "relative" }, "/home/me"), "/home/me/.config/autostart"); // the spec wants an absolute path
});

test("Exec arguments are quoted as the Desktop Entry spec asks", () => {
  assert.equal(execArg("/opt/PoEssential/poessential"), "/opt/PoEssential/poessential");
  assert.equal(execArg("--ozone-platform=x11"), "--ozone-platform=x11");
  assert.equal(execArg("/home/me/Apps/PoEssential 0.9.18.AppImage"), '"/home/me/Apps/PoEssential 0.9.18.AppImage"');
  assert.equal(execArg('/odd/"quote"$dir`x`\\y'), '"/odd/\\"quote\\"\\$dir\\`x\\`\\\\y"');
  assert.equal(execArg("/home/me/100%/app"), "/home/me/100%%/app"); // % starts a field code
});

test("the entry starts the app quietly, as an X11 app", () => {
  const entry = desktopEntry("/home/me/Apps/PoEssential.AppImage", ["--hidden", "--ozone-platform=x11"]);
  assert.match(entry, /^\[Desktop Entry\]\n/);
  assert.match(entry, /^Type=Application$/m);
  assert.match(entry, /^Exec=\/home\/me\/Apps\/PoEssential\.AppImage --hidden --ozone-platform=x11$/m);
  assert.match(entry, /^X-GNOME-Autostart-enabled=true$/m);
});

test("switching it on and off writes and removes the file", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "autostart-")), "autostart");
  assert.equal(autostartEnabled(dir), false);
  setAutostart(dir, true, "/opt/app", ["--hidden"]);
  assert.equal(autostartEnabled(dir), true);
  if (process.platform !== "win32") assert.equal(statSync(join(dir, AUTOSTART_FILE)).mode & 0o777, 0o644);
  assert.ok(!existsSync(join(dir, `${AUTOSTART_FILE}.tmp`)));
  setAutostart(dir, true, "/moved/app", ["--hidden"]); // refreshed after the AppImage moved
  assert.match(readFileSync(join(dir, AUTOSTART_FILE), "utf8"), /^Exec=\/moved\/app --hidden$/m);
  setAutostart(dir, false, "/opt/app", []);
  assert.equal(autostartEnabled(dir), false);
  setAutostart(dir, false, "/opt/app", []); // already off: no error
});

test("an entry the desktop switched off counts as off", () => {
  const dir = mkdtempSync(join(tmpdir(), "autostart-"));
  writeFileSync(join(dir, AUTOSTART_FILE), desktopEntry("/opt/app", []).replace("X-GNOME-Autostart-enabled=true", "X-GNOME-Autostart-enabled=false"));
  assert.equal(autostartEnabled(dir), false);
  writeFileSync(join(dir, AUTOSTART_FILE), `${desktopEntry("/opt/app", [])}Hidden=true\n`);
  assert.equal(autostartEnabled(dir), false);
});
