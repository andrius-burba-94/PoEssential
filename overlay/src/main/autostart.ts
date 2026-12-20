/**
 * Linux: start PoEssential when the player signs in, the freedesktop way (Electron's
 * setLoginItemSettings does nothing on Linux): a .desktop file in ~/.config/autostart, which
 * KDE Plasma, GNOME and the other desktops read. No Electron here, so it can be tested.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { posix } from "node:path";

// Linux paths, whatever system runs the tests.
const { join } = posix;

export const AUTOSTART_FILE = "poessential.desktop";

/** ~/.config/autostart (or $XDG_CONFIG_HOME/autostart). */
export function autostartDir(env: NodeJS.ProcessEnv, home: string): string {
  const config = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.startsWith("/") ? env.XDG_CONFIG_HOME : join(home, ".config");
  return join(config, "autostart");
}

/** One Exec argument, quoted as the Desktop Entry spec asks (and "%" doubled: it starts field codes). */
export function execArg(arg: string): string {
  const escaped = arg.replace(/%/g, "%%");
  if (!/[\s"'\\><~|&;$*?#()`]/.test(escaped)) return escaped;
  return `"${escaped.replace(/(["`$\\])/g, "\\$1")}"`;
}

/** The autostart entry: the program (an AppImage's own path when run from one) and its arguments. */
export function desktopEntry(exec: string, args: string[]): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=PoEssential",
    "Comment=Path of Exile build guide companion (starts quietly in the tray)",
    `Exec=${[exec, ...args].map(execArg).join(" ")}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/** Whether the entry exists and isn't switched off (Hidden=true, or GNOME's own switch). */
export function autostartEnabled(dir: string): boolean {
  let text: string;
  try {
    text = readFileSync(join(dir, AUTOSTART_FILE), "utf8");
  } catch {
    return false;
  }
  return !/^\s*Hidden\s*=\s*true\s*$/im.test(text) && !/^\s*X-GNOME-Autostart-enabled\s*=\s*false\s*$/im.test(text);
}

/** Writes or removes the entry. */
export function setAutostart(dir: string, enabled: boolean, exec: string, args: string[]): void {
  const file = join(dir, AUTOSTART_FILE);
  if (!enabled) {
    if (existsSync(file)) rmSync(file, { force: true });
    return;
  }
  mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, desktopEntry(exec, args), { mode: 0o644 });
  renameSync(tmp, file);
}
