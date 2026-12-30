import assert from "node:assert/strict";
import { test } from "node:test";
import { setGame } from "../game.js";
import { filesystemOf, isRemoteFs, keysDown, programFrom } from "./linux.js";
import { exeName, fileName, isPoe } from "./poe.js";

test("file names of Windows and Linux paths", () => {
  assert.equal(fileName("C:\\Games\\Path of Exile 2\\PathOfExileSteam.exe"), "PathOfExileSteam.exe");
  assert.equal(fileName("S:\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe"), "PathOfExileSteam.exe");
  assert.equal(fileName("/usr/bin/kwrite"), "kwrite");
  assert.equal(fileName(""), "");
});

test("PoE2 under Proton: the Wine exe path and Steam's window class both identify it", () => {
  // What linux.ts reads for the running game (see docs/linux-port.md).
  const proton = {
    title: "Path of Exile 2",
    exe: "S:\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe",
    pid: 21965,
    wmClass: "steam_app_2694490\0steam_app_2694490",
  };
  setGame("poe2");
  assert.equal(isPoe(proton), true);
  assert.equal(isPoe({ ...proton, exe: "" }), true); // process not readable: the class still says so
  assert.equal(isPoe({ ...proton, wmClass: undefined }), true); // Lutris/Wine without Steam: the exe says so
  assert.equal(isPoe({ ...proton, exe: "", wmClass: undefined }), false);
  // The title decides the game, as on Windows.
  setGame("poe1");
  assert.equal(isPoe(proton), false);
  assert.equal(isPoe({ ...proton, title: "Path of Exile", wmClass: "steam_app_238960\0steam_app_238960" }), true);
  setGame("poe1");
});

test("other programs with the game's title are not the game", () => {
  setGame("poe2");
  assert.equal(isPoe({ title: "Path of Exile 2", exe: "/usr/bin/kwrite", pid: 5, wmClass: "kwrite\0org.kde.kwrite" }), false);
  assert.equal(isPoe({ title: "Path of Exile 2", exe: "/usr/bin/firefox", pid: 6, wmClass: "steam_app_123\0steam_app_123" }), false);
  assert.equal(isPoe(null), false);
  setGame("poe1");
});

test("diagnostics show only the program's file name", () => {
  assert.equal(exeName({ title: "x", exe: "S:\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe", pid: 1 }), "PathOfExileSteam.exe");
  assert.equal(exeName({ title: "x", exe: "", pid: 1 }), "(unknown program)");
  assert.equal(exeName(null), "(none)");
});

const MOUNTINFO = [
  "22 1 0:21 / / rw,relatime shared:1 - btrfs /dev/nvme0n1p3 rw,ssd",
  "40 22 0:21 /home /home rw,relatime shared:30 - btrfs /dev/nvme0n1p3 rw,ssd",
  "90 40 0:50 / /home/me/nas rw,relatime shared:60 - nfs4 nas:/export rw",
  "91 40 0:51 / /home/me/My\\040Share rw,relatime shared:61 - cifs //srv/share rw",
  "92 40 0:52 / /home/me/remote rw,nosuid shared:62 - fuse.sshfs me@host:/ rw",
].join("\n");

test("which filesystem a folder is on (Linux mountinfo)", () => {
  assert.equal(filesystemOf("/home/me/.var/app/x", MOUNTINFO), "btrfs");
  assert.equal(filesystemOf("/home/me/nas/pob", MOUNTINFO), "nfs4");
  assert.equal(filesystemOf("/home/me/nasty", MOUNTINFO), "btrfs"); // not inside /home/me/nas
  assert.equal(filesystemOf("/home/me/My Share/pob", MOUNTINFO), "cifs");
  assert.equal(filesystemOf("/home/me/remote", MOUNTINFO), "fuse.sshfs");
  assert.equal(filesystemOf("/home/me/nas/../.var", MOUNTINFO), "btrfs");
  assert.equal(filesystemOf("/etc", MOUNTINFO), "btrfs");
});

test("network shares: the file managers' own mounts too, and any program's made-up filesystem", () => {
  for (const t of ["nfs4", "cifs", "smb3", "9p", "autofs", "fuse.sshfs", "fuse.rclone", "fuse.gvfsd-fuse", "fuse.kio-fuse", "fuse.whatever", "fuse"]) assert.equal(isRemoteFs(t), true, t);
  for (const t of ["ext4", "btrfs", "xfs", "zfs", "overlay", "tmpfs", "vfat", "fuseblk", "ntfs3", "fuse.portal", "fuse.mergerfs", "fuse.gocryptfs"]) assert.equal(isRemoteFs(t), false, t);
});

test("the program of a window: the Wine .exe path, or the real executable, never arguments", () => {
  const noLink = () => {
    throw new Error("no access");
  };
  assert.equal(programFrom("S:\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe --nopatch", noLink), "S:\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe");
  assert.equal(programFrom("S:\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe\0--nopatch\0", noLink), "S:\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe");
  assert.equal(programFrom("/usr/lib/app/app --class=x --token=secret", () => "/usr/lib/app/app"), "/usr/lib/app/app");
  assert.equal(programFrom("/usr/bin/kwrite\0notes.txt\0", () => "/usr/bin/kwrite"), "/usr/bin/kwrite");
  assert.equal(programFrom("bash\0-c\0x", noLink), "");
});

test("keys still down after the hotkey: modifiers don't count", () => {
  const map = new Uint8Array(32);
  const press = (kc: number) => (map[kc >> 3]! |= 1 << (kc & 7));
  const CTRL = 37;
  const D = 40;
  press(CTRL);
  assert.deepEqual(keysDown(map, new Set([CTRL])), []); // Ctrl still held: fine
  press(D);
  assert.deepEqual(keysDown(map, new Set([CTRL])), [D]); // D of Ctrl+D still held: wait
  assert.deepEqual(keysDown(map, new Set([CTRL, D])), []);
});
