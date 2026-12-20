import assert from "node:assert/strict";
import { test } from "node:test";
import { myGamesDir, myGamesHint, parseVdf, protonDocuments, steamLibraries, type FolderProbe } from "./gameFolders.js";

const HOME = "/home/me";
const POE2 = { filterFolderName: "Path of Exile 2", steamAppId: "2694490" };
const POE1 = { filterFolderName: "Path of Exile", steamAppId: "238960" };
const docs = (lib: string, id: string) => `${lib}/steamapps/compatdata/${id}/pfx/drive_c/users/steamuser/Documents`;

// The shape of a real libraryfolders.vdf (trimmed), with a second library on another drive.
const VDF = `"libraryfolders"
{
	"0"
	{
		"path"		"/home/me/.local/share/Steam"
		"label"		""
		"apps"
		{
			"228980"		"128606066"
			"238960"		"74731097768"
		}
	}
	"1"
	{
		"path"		"/mnt/games/SteamLibrary"
		"apps"
		{
			"2694490"		"154619927926"
		}
	}
}`;

/** A fake filesystem: the folders that exist, files' text, and symlinks. */
function fakeFs(dirs: string[], files: Record<string, string>, links: Record<string, string> = {}): FolderProbe {
  return {
    exists: (p) => dirs.includes(p) || p in files,
    read: (p) => files[p],
    realpath: (p) => links[p] ?? p,
  };
}

test("libraryfolders.vdf: each library and its games", () => {
  assert.deepEqual(steamLibraries(VDF), [
    { path: "/home/me/.local/share/Steam", apps: ["228980", "238960"] },
    { path: "/mnt/games/SteamLibrary", apps: ["2694490"] },
  ]);
  assert.deepEqual(steamLibraries(""), []);
  assert.deepEqual(steamLibraries('"libraryfolders" { "0" { "path" "relative/x" } }'), []); // only absolute paths
  // Escaped quotes and comments don't break it; unbalanced input doesn't throw.
  assert.deepEqual(parseVdf('// comment\n"a" { "b" "c \\"d\\"" }'), { a: { b: 'c "d"' } });
  assert.doesNotThrow(() => parseVdf('"a" { "b" { "c"'));
});

test("the game's Proton folder is in the library that has the game", () => {
  const steam = `${HOME}/.local/share/Steam`;
  const fs = fakeFs([steam, docs("/mnt/games/SteamLibrary", "2694490"), docs(steam, "238960")], { [`${steam}/steamapps/libraryfolders.vdf`]: VDF });
  assert.equal(protonDocuments("2694490", HOME, fs), docs("/mnt/games/SteamLibrary", "2694490"));
  assert.equal(protonDocuments("238960", HOME, fs), docs(steam, "238960"));
  assert.equal(protonDocuments("999", HOME, fs), undefined); // never run under Proton
});

test("~/.steam links to the same Steam are read once; the Steam Flatpak is found too", () => {
  const steam = `${HOME}/.local/share/Steam`;
  const link = `${HOME}/.steam/steam`;
  let reads = 0;
  const fs = fakeFs([steam, link], { [`${steam}/steamapps/libraryfolders.vdf`]: VDF, [`${link}/steamapps/libraryfolders.vdf`]: VDF }, { [link]: steam });
  const counting: FolderProbe = { ...fs, read: (p) => (reads++, fs.read(p)) };
  protonDocuments("2694490", HOME, counting);
  assert.equal(reads, 1);

  const flatpak = `${HOME}/.var/app/com.valvesoftware.Steam/.local/share/Steam`;
  const fp = fakeFs([flatpak, docs(flatpak, "2694490")], {});
  assert.equal(protonDocuments("2694490", HOME, fp), docs(flatpak, "2694490"));
});

test("My Games: the Proton prefix on Linux, Documents on Windows or when the game isn't found", () => {
  const steam = `${HOME}/.local/share/Steam`;
  const fs = fakeFs([steam, docs(steam, "2694490")], {});
  assert.equal(myGamesDir(POE2, `${HOME}/Documents`, { platform: "linux", home: HOME, fs }), `${docs(steam, "2694490")}/My Games/Path of Exile 2`);
  assert.equal(myGamesDir(POE1, `${HOME}/Documents`, { platform: "linux", home: HOME, fs }), `${HOME}/Documents/My Games/Path of Exile`);
  assert.equal(myGamesDir(POE2, "C:\\Users\\me\\Documents", { platform: "win32", home: HOME, fs }).replace(/\\/g, "/"), "C:/Users/me/Documents/My Games/Path of Exile 2");
});

test("folder hints say where to look on each system", () => {
  assert.equal(myGamesHint(POE2, "win32"), "Documents\\My Games\\Path of Exile 2");
  assert.match(myGamesHint(POE2, "linux"), /compatdata\/2694490\/pfx\/drive_c\/users\/steamuser\/Documents\/My Games\/Path of Exile 2/);
});
