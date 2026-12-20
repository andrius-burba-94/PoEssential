# Linux port plan

Goal: PoEssential runs on Linux with Path of Exile 1 and 2 under Steam/Proton, with the same
features as on Windows: the hotkey item check, Path of Building numbers, guides, characters,
loot filters and the PoE2 Build Planner.

Written 2026-12-20, on branch `linux-port`, after setting up the repo and testing on the
target machine: Fedora 44, KDE Plasma 6.8.2 (Wayland), Xwayland 24.1, Node 24, PoE2 through
Steam with Proton-CachyOS 11, and Path of Building from the "Rusty Path of Building" Flatpak.

## Where things stand

| Part | On Linux today | Notes |
|---|---|---|
| `importer/` (build import, item parsing, stat matching) | **Works** | `npm run build` and `vitest`: 182/182 pass. Plain TypeScript, no platform code. |
| `overlay/` type check and unit tests | **190/190 pass** | |
| Electron, koffi | **Install and start** | koffi 3.5 ships `linux_x64/koffi.node`; Electron 45 downloads its Linux build. |
| Managed PoB engine download | **Works** | Gets PoB-PoE2 v0.27.0 from GitHub; the Lua files are the same on every platform. |
| Running PoB headless | **Works, both ways (Phases 1a and 1b done)** | PoEssential's own copy (the default, as on Windows) with the LuaJIT the AppImage ships; or the player's Path of Building Flatpak, sandboxed. Engine checks pass for PoE2 0.27.0 and PoE1 2.69.1. |
| Hotkey, foreground check, Ctrl+C, clipboard | **Works in game (Phase 2)** | `platform/linux.ts` (X11). Tested with PoE2 under Proton on KDE Plasma (Wayland): item copied, PoB compare in 142 ms. |
| Paths (PoB builds, `My Games`, Build Planner) | **Fixed (Phases 1a and 3)** | PoB builds from the Rusty PoB Flatpak; `My Games` (loot filters, Build Planner) from each game's Proton prefix, found through Steam's library list. |
| Start at login | **Built (Phase 4)** | `~/.config/autostart/poessential.desktop`; takes effect in the packaged app (Phase 5). |
| Packaging, updates, CI | **Built (Phase 5)** | AppImage built and run here; **automatic updates** like Windows (signature checked after download, before install); Linux jobs in `checks.yml` and `release.yml` (not run on GitHub yet). |

### What the engine spike showed

`docs/linux-port-spikes/koffi-engine.mjs` runs `overlay/pob/bridge.lua` through koffi, the same way
`luaHost.ts` does, against the downloaded PoB-PoE2 0.27.0:

- **The system LuaJIT can't run it.** Fedora's `libluajit-5.1.so.2` (2.1.1767980792) stops
  with `Modules/Main.lua:340: '=' expected near '+'`. PoB-PoE2 now uses `count += 1`.
- **Upstream LuaJIT at the commit PoB pins can.** PoB's `lua51.dll` reports `LuaJIT
  2.1.1784580905`. PathOfBuilding-SimpleGraphic's vcpkg port pins LuaJIT `2460b3ff93a1…`
  (2026-07-20) with Windows-only patches. Built on Linux with `make BUILDMODE=dynamic`, it
  reports the same version and accepts `+=`. No fork is needed.
- **The Flatpak's LuaJIT can't be reused.** It needs `GLIBC_2.44` from the Flatpak runtime.
- **`lua-utf8` must be built too.** PoB calls `require('lua-utf8')`; on Windows that's
  `lua-utf8.dll`. We built starwing/luautf8 at the commit SimpleGraphic pins (`d65ebfa4…`). The
  module must be **linked against libluajit** (`-l:libluajit.so`): koffi loads the library
  without global symbols, so `package.loadlib` fails otherwise.
- **Result:** the bridge boots in ~3.2 s, the PoE2 test build `Spark-Test.xml` loads in 171 ms,
  and `bridge.describe()` and `bridge.compare(ring)` return PoB's numbers (DPS, life, resists,
  EHP), just as on Windows.

### Using the installed Path of Building (PoE2)

The installed PoB is the **Rusty Path of Building** Flatpak (`community.pathofbuilding.PathOfBuilding`
0.3.7, Flathub). It covers both games:

- **A Rust host** (`rusty-path-of-building`, with LuaJIT and `lua-utf8` built in) runs PoB's
  own Lua files from `~/.var/app/community.pathofbuilding.PathOfBuilding/data/RustyPathOfBuilding2`
  (PoE1: `…1`). It keeps them up to date itself with PoB's updater and a Linux manifest
  (`platform="linux"`, plus a few files of its own from `meehl/rusty-pob-manifest`). Right now it
  has **PoB-PoE2 0.27.0**: the same Lua files as PoEssential's managed download, plus older
  tree versions.
- **Builds folder:** `…/RustyPathOfBuilding2/userdata/Path of Building (PoE2)/Builds` (empty on
  this PC: nothing saved in PoB2 yet). Next to it, `Settings.xml` holds the player's **PoE
  account sign-in tokens**, so PoEssential must only ever read `Builds/`, never that file.
- **The Flatpak also ships a plain `luajit`** (2.1.1792588164, newer than PoB's Windows one) that
  accepts `+=`. It has no `lua-utf8` module (the Rust host provides that).

Tested here, with `docs/linux-port-spikes/flatpak-host.lua` and `flatpak-engine.mjs`:

| Setup | Result |
|---|---|
| PoEssential's bridge, our LuaJIT build, **the installed Lua files** | Works: boot 2.8 s, the Deadeye test build loads in 1.4 s. |
| PoEssential's bridge in **the Flatpak's own `luajit`** (`flatpak run --command=luajit`), talking over stdin/stdout | Works: boot 2.7–3.4 s, build load 0.1–1.4 s, item compare 22–43 ms. |
| The same, **locked down:** `--sandbox --unshare=network --unshare=ipc`, no X11/Wayland/GPU, PoB's folder, the bridge and `lua-utf8.so` **read-only** | Works the same. |
| The two runtimes on the same build and item | **Byte-identical** JSON results. |

Two details from running it:

1. The newer LuaJIT only skips a first line that starts with `#!`. PoB's `Launch.lua` starts with
   `#@SimpleGraphic`, so `dofile("Launch.lua")` fails with `unexpected symbol near '#'`. The
   host must load files itself and comment out a leading `#` line. `luaHost.runFile` already
   does this for `bridge.lua`, but not for PoB's own `dofile`/`loadfile` calls. The Rust host
   does the same. A LuaJIT we build will need this too once PoB moves to a newer LuaJIT.
2. `lua-utf8.so` loaded into the Flatpak's `luajit` must **not** be linked to `libluajit`: the
   executable provides the `lua_*` symbols. Built on Fedora (glibc 2.43), it loads fine in the
   Flatpak runtime (freedesktop 26.08). `flatpak run --filesystem=` refuses paths containing
   `..`, so resolve paths first.

### What the desktop check showed (PoE2 running)

- The game is an **Xwayland** window: `WM_NAME "Path of Exile 2"`, `WM_CLASS steam_app_2694490`
  (PoE1 is `steam_app_238960`). `_NET_WM_PID` points to `wine64-preloader`, and that process's
  `/proc/<pid>/cmdline` starts with `S:\steamapps\common\Path of Exile 2\PathOfExileSteam.exe`,
  so the existing exe-name rule still applies (parsed with `path.win32`).
- Xwayland has the **XTEST** extension (to send Ctrl+C) and **XFIXES** (clipboard-change events).
- ~~`_NET_ACTIVE_WINDOW` goes stale~~ **Corrected:** a second-by-second recording while you
  switched windows showed X focus (`XGetInputFocus`), `_NET_ACTIVE_WINDOW` and KWin's
  `_NET_WM_STATE_FOCUSED` on the game all following the switches correctly. The first reading
  was most likely taken while the game really was in front (this Claude app is itself an X11
  window). Not yet seen: a native Wayland app (Dolphin, Konsole) in front; the helper checks two
  signals for that case (see Phase 2).

## Approach

Run Electron as an **X11 (Xwayland) client** on Linux (`--ozone-platform=x11`, set from
`main.ts` before `app.ready`). Reasons:

1. The game is an Xwayland client, so one X server sees the game window, its title and its
   keyboard input.
2. The overlay must sit at an absolute position, on top of the game. Native Wayland doesn't let
   apps position their own windows, but X11 does.
3. Electron's `globalShortcut` uses `XGrabKey` on X11. Xwayland only gets key events while one
   of its windows has focus, so the hotkey can only fire while an X window (the game) is in
   front. That's what the GGG rules need, and it guards against the stale `_NET_ACTIVE_WINDOW`.
4. Calls to X11 go through **koffi**, as `win32.ts` does today: no compiled addon, no `xdotool`
   process.

Not supported for now: the game on native wine-wayland (`PROTON_ENABLE_WAYLAND=1`), and
Electron on native Wayland. Both need portals (GlobalShortcuts, RemoteDesktop) and still can't
place the panel. Write this in the README.

## Phases

Sizes: S ≈ under a day, M ≈ 1–3 days, L ≈ about a week.

### Phase 1: PoB engine on Linux (L, highest risk, both spikes passed)

Two engines, the same bridge and the same `{ id, fn, args }` messages as today:

**1a. Installed Path of Building (the Rusty PoB Flatpak): first, since that's what players
have. Done on `linux-port`, see "Phase 1a: what was built" below.**
1. **Find it:** `flatpak info community.pathofbuilding.PathOfBuilding` succeeds and
   `~/.var/app/community.pathofbuilding.PathOfBuilding/data/RustyPathOfBuilding2` (PoE1: `…1`)
   has `Launch.lua` and `Modules/Main.lua`. Read its version from `manifest.xml`, as
   `findPobInstall` does now. The PoE1/PoE2 check (`pobGameOf`) still applies.
2. **New transport:** `pob/flatpakHost.ts` starts
   `flatpak run --sandbox --unshare=network --unshare=ipc --nosocket=… --nodevice=dri
   --filesystem=<pob>:ro --filesystem=<bridge>:ro --command=luajit --cwd=<pob>
   community.pathofbuilding.PathOfBuilding <host.lua> <lua-utf8.so> <bridge dir>` and speaks a
   framed stdin/stdout protocol (see the spike). `PobEngine` picks this or the current
   `utilityProcess` transport. Timeouts, restarts and the "error"/"off" states stay as they are.
3. **`pob/host.lua`** (from `flatpak-host.lua`): preload `lua-utf8`, route `print` to stderr,
   load files itself (the `#@` line), then run `bridge.lua` and its sandbox as now. Requests
   stay `luaCall(fn, args)` chunks, built by our code only.
4. **Ship `lua-utf8.so`** (unlinked, x86-64, built in CI in an old-glibc image) in the app's
   resources. It's the only native file we add.
5. **Security:** this is the "player's own install" case that exists on Windows. The Flatpak
   sandbox adds no network and read-only files on top of `bridge.lua`'s Lua sandbox. Never
   read or mount `Settings.xml` or the `userdata` folder for the engine. The PoB version is
   whatever Rusty PoB installed: show it in Settings as the Windows build does for a
   player's install.
6. **Edge case:** if PoEssential itself is ever a Flatpak, this needs `flatpak-spawn --host`
   (and `--talk-name=org.freedesktop.Flatpak`). With AppImage it's a plain `spawn`.

**1b. Managed engine + bundled LuaJIT: for players without the Flatpak, and for the
approved-version list.**
1. **Build the runtime in CI.** Add `overlay/scripts/build-lua-runtime.sh` and a CI job that:
   - reads the LuaJIT and luautf8 commits from PathOfBuilding-SimpleGraphic (its vcpkg port and
     the `libs/luautf8` submodule), so we stay on the version PoB ships;
   - builds `libluajit-5.1.so.2` and a `lua-utf8.so` linked to it (`rpath $ORIGIN`) in an
     old-glibc image (manylinux_2_28 or Debian 12), so the AppImage runs on older distros;
   - puts them in `overlay/resources/lua-runtime/linux-x64/` for packaging, with their SHA-256
     recorded next to them.
   They ship inside the signed app and are never downloaded at run time, so the security
   rules in `SECURITY.md` and the audits still hold. (Check whether `koffi.load(…, { global:
   true })` lets one unlinked `lua-utf8.so` serve both 1a and 1b.)
2. **`luaHost.ts`:** take the runtime folder as an argument. On Windows it stays `pobDir`
   (`lua51.dll`); on Linux it's the bundled folder (`libluajit-5.1.so.2`). Add the `#` first-line
   handling for PoB's own `dofile`/`loadfile`.
3. **`hostProcess.ts` / `bridge.lua`:** before `bridge.lua` runs, preload `lua-utf8` with
   `package.loadlib(<bundled>/lua-utf8.so, "luaopen_utf8")`. The sandbox then removes
   `package.loadlib` as it does today. Set `package.cpath` per platform rather than to
   `.\?.dll` (or to empty on Linux: nothing else native should load).
4. **`managed.ts`:** on Linux, skip the manifest's `runtime` part (Windows DLLs that aren't
   used). Keep the "win32 only" filter for the Lua files.
5. **`engine.ts` `isPobFolder`:** on Linux, a PoB folder is `Launch.lua` + `Modules/Main.lua`
   (no `lua51.dll`).

**Both:**
- **Which one by default:** the installed PoB when it's there and for the right game,
  otherwise the managed engine. The same choice and override as in Settings on Windows.
- **Watch for LuaJIT drift:** run `--engine-check` on Linux in CI (with `xvfb-run`) for every
  engine approved in `engines*.json`. If PoB moves to a new LuaJIT, the check fails before
  players see it.

### Phase 1a: what was built

| File | What |
|---|---|
| `overlay/pob/host.lua` | Runs `bridge.lua` over stdin/stdout (framed replies; PoB's prints go to stderr). Preloads `lua-utf8`, loads PoB's files itself (the `#@` line). |
| `overlay/src/main/pob/flatpak.ts` | Rusty PoB folders, the `flatpak run` arguments (sandbox), the reply reader, and `FlatpakHost`, which behaves like the utility process `PobEngine` already uses. |
| `overlay/src/main/pob/pobFolder.ts` | `isPobFolder`, per platform (no `lua51.dll` needed on Linux), with no Electron import so tests can load it. |
| `pob/engine.ts` | `launchEngine`: utility process on Windows, `FlatpakHost` for a Flatpak folder on Linux, a clear error otherwise (managed engine: Phase 1b). Looks for PoB in `pobInstallDirsLinux`. |
| `game.ts`, `character.ts`, `store.ts`, `paths.ts` | Rusty PoB folders per game; its `Builds` folder for characters; "installed PoB" is the default engine on Linux; `localFolder` accepts Linux paths; `paths.luaRuntimeDir()`. |
| `scripts/build-lua-utf8.sh` (`npm run build:lua-utf8`; since Phase 1b `build-lua-runtime.sh` / `build:lua-runtime`) | Builds `resources/lua-runtime/linux-x64/lua-utf8.so` from the pinned luautf8 and LuaJIT commits, checked by SHA-256. It only needs glibc 2.14. Packaged through `extraResources`; not committed (`.gitignore`). |
| `engineCheck.ts` | `--engine-dir <folder>` checks an installed PoB, with nothing downloaded. |
| Tests | `pob/flatpak.test.ts` (10 tests: sandbox flags, read-only folders only, never `userdata`, framing, transport with a fake process); Linux cases in `security.test.ts`. |

Checked on this PC:
- `electron . --engine-check --engine-dir ~/.var/app/community.pathofbuilding.PathOfBuilding/data/RustyPathOfBuilding2 --game poe2 --describe`
  **passes**: starts in 3.3 s, loads both PoE2 test builds (both loadouts of the Deadeye), and
  compares 3 of 3 items with each.
- Killing `flatpak run` used to leave the inner sandbox and `luajit` running (they only exited
  once stdin closed, which a stuck request never reaches). **`--die-with-parent`** fixes it:
  nothing is left, even while Lua is busy.
- Your PoB manifests are recognised as PoE1 (`…1`) and PoE2 (`…2`), so the "other game's PoB"
  check still works.

Not done yet: a run of the whole app with a saved character (PoB2's `Builds` folder is empty),
and the Settings text that still talks about Windows folders.

### Phase 1b: what was built

PoEssential's own copy of Path of Building now runs on Linux too, so Linux needs no Path of
Building install (the Flatpak becomes an option in Settings, as "my own install" is on Windows).

| File | What |
|---|---|
| `scripts/build-lua-runtime.sh` (`npm run build:lua-runtime`, was `build-lua-utf8.sh`) | Builds `libluajit-5.1.so.2` (LuaJIT at the commit PoB's Windows `lua51.dll` uses, 2.1.1784580905) and `lua-utf8.so`, from pinned sources checked by SHA-256. `lua-utf8.so` isn't linked to LuaJIT, so one build serves both routes. |
| `pob/prelude.lua` | Shared by both routes: preloads `lua-utf8` and loads PoB files with a `#…` first line. `host.lua` (Flatpak) now uses it too. |
| `pob/luaHost.ts`, `pob/hostProcess.ts` | Linux loads PoEssential's LuaJIT with global symbols (`koffi.load(…, { global: true })`), runs the prelude, then `bridge.lua`, in the same utility process as Windows. |
| `pob/engine.ts` | A Flatpak folder runs in the Flatpak; everything else (PoEssential's own copy) in the utility process with `LUA_RUNTIME`. |
| `pob/managed.ts` | On Linux, no `.dll` is downloaded (none is used). |
| `character.ts`, `settings.js` | Linux defaults to PoEssential's own copy, like Windows; the "my own install" hint names the Flatpak on Linux. |
| `.github/workflows/release.yml` | The runtime is built in AlmaLinux 8 (glibc 2.28, image pinned by digest): both libraries then need only glibc 2.14. Built on Fedora 44 instead, LuaJIT needed 2.38. |
| `.github/workflows/pob-engine.yml` | `check-linux`: every new PoB release is also engine-checked on Linux with the shipped LuaJIT (under `xvfb-run`); proposing it needs both checks to pass. A PoB that moves to a newer LuaJIT fails here until `build-lua-runtime.sh` is updated. |

Checked on this PC:
- `--engine-check` (managed install, as players get it): **PoE2 0.27.0** passes (start 3.0 s, both
  test builds, 3/3 items each); **PoE1 2.69.1** passes (five builds, 3/3 items each).
- The Flatpak route still passes `--engine-check --engine-dir` after moving to `prelude.lua`.
- The AppImage with fresh settings: downloads the approved PoB-PoE2 0.26.0 (1,454 files, no
  `.dll`/`.exe`), passes its start-up check and calculates with it, with no Flatpak involved.
- Tests 190/190 (download rules now per platform).

### Phase 2: platform layer (M)

Split `win32.ts` into `platform/index.ts` (the current exports: `helperStatus`,
`foregroundWindow`, `isPoe`, `exeName`, `sendItemCopy`, `clipboardSequence`,
`writePrivateText`, `isNetworkDrive`) with `platform/win32.ts` (today's code, unchanged) and
`platform/linux.ts`:

| Function | Linux version (koffi → libX11, libXtst, libXfixes) |
|---|---|
| `foregroundWindow` | `_NET_ACTIVE_WINDOW` → `_NET_WM_NAME`/`WM_NAME`, `WM_CLASS`, `_NET_WM_PID`; exe from `/proc/<pid>/cmdline` (Wine passes the Windows path), title as-is. |
| `isPoe` | Title rule as today, plus `WM_CLASS` `steam_app_238960` / `steam_app_2694490` **or** the exe rule (for non-Steam Wine/Lutris clients). Parse exe paths with `path.win32.basename`. |
| Stale focus guard | Act only when the hotkey came through the X grab (point 3 above), and also check `XGetInputFocus` against the game window. **To test:** what Xwayland reports while a Wayland app has focus. If neither is reliable, ask KWin for the active window over D-Bus (KWin script). |
| `sendItemCopy` | `XTestFakeKeyEvent` with `XKeysymToKeycode(XK_Control_L / XK_c)`, then `XFlush`, keeping today's "reuse held Ctrl" and 10 ms release delay. Wine turns X keycodes into scan codes, which the game reads. |
| `clipboardSequence` | `XFixesSelectSelectionInput(CLIPBOARD)` and count `XFixesSelectionNotify` events. Fallback: return `undefined`; `main.ts` already handles that by comparing text. |
| `writePrivateText` | Electron `clipboard`, plus `x-kde-passwordManagerHint: secret` (Klipper and most clipboard managers skip it) via `clipboard.writeBuffer`. |
| `isNetworkDrive` | Filesystem type from `/proc/self/mountinfo` (`nfs*`, `cifs`, `smb3`, `fuse.sshfs`, `9p`, …). |

Also in `main.ts`: skip `app.setAppUserModelId` (already Windows-only), and add the ozone
switch. Bring the X calls into one small test (open display, read a dummy window's properties)
that CI can run under `xvfb-run`.

### Phase 2: what was built

| File | What |
|---|---|
| `src/main/platform/index.ts` | Picks the helper for the platform; same exports as the old `win32.ts`, so `main.ts` and `engine.ts` only changed their import. |
| `src/main/platform/win32.ts` | The old `win32.ts`, unchanged except that the game rule moved out. |
| `src/main/platform/poe.ts` | `isPoe` / `exeName` for both systems: exe names from Windows or Wine paths, plus Steam's `steam_app_238960` / `steam_app_2694490` window class; the title still decides the game. |
| `src/main/platform/linux.ts` | X11 through koffi (libX11, libXtst, libXfixes): the window with the keyboard (`XGetInputFocus`, walked up to its top-level window), cross-checked with KWin's `_NET_WM_STATE_FOCUSED` when the window manager supports it; title, class and PID; the program from `/proc/<pid>/cmdline` (Wine's `.exe` path) or `/proc/<pid>/exe`, never arguments; Ctrl+C with `XTestFakeKeyEvent` (reuses a held Ctrl, 10 ms release delay as on Windows); a clipboard change counter from XFixes selection events; network filesystems from `/proc/self/mountinfo`. |
| `main.ts` | On Linux, restarts itself once with `--ozone-platform=x11` (Chromium picks X11/Wayland before the app's code runs, so `app.commandLine` is too late; tested). Restored clipboard text gets `x-kde-passwordManagerHint: secret` (Klipper and most clipboard managers skip it). Hotkey error text no longer says "Windows". |
| `settings.js` | Troubleshooting says "System helper (X11)" on Linux. |
| Tests | `platform/platform.test.ts`: the Proton game window, look-alike windows, exe and program names, mountinfo. The old hotkey test passes now. |

koffi notes: out-pointers (`_Out_ void**`) come back as addresses (BigInt); read them with
`koffi.decode(ptr, "uint8_t", n)`. `koffi.view` gives wrong bytes for these and isn't allowed
inside Electron anyway.

Checked on this PC, with PoE2 running:
- The helper reads the game exactly: title "Path of Exile 2",
  `S:\steamapps\common\Path of Exile 2\PathOfExileSteam.exe`, `steam_app_2694490`, so
  `isPoe` is true; with this app in front it reports `claude-desktop` and `isPoe` is false.
- `electron . --hidden --game poe2` restarts as `--ozone-platform=x11`, its windows are X11
  windows, the helper loads, and it picks the installed PoB2 (`pob-target` in the log).

First in-game test (14:32 UTC): focus detection and the hotkey worked (`poe-focused`,
`hotkey-registered` on every switch; `hotkey-fired` on every press), but every press logged
"nothing was copied". Cause: X gives the whole keyboard to the program whose hotkey fired
(Electron's `XGrabKey`) until that key (D of Ctrl+D) is released, so the Ctrl+C sent at once went
to PoEssential, not the game. Windows' `RegisterHotKey` has no such rule. Fix: on Linux,
`sendItemCopy` waits (up to 1.5 s) until no key other than a modifier is down, then sends Ctrl+C;
the log's `copy-sent` line says how long it waited. (The clipboard counter was checked on its
own: an outside change shows within 0.1 s.)

Second in-game test (14:36–14:39 UTC), with the fix: **works.**
- Ctrl+D on a rare (Vortex Nails gloves): `copy-sent` after waiting 94 ms for D to come up, item
  copied and recognised; the panel said "No guide yet" (none added then).
- A character was then added from PoB2's saved account data (`character-account-imported`,
  an Acolyte of Chayula, level 44, loaded by the installed PoB2 in the Flatpak; its
  passive tree view loaded too).
- Ctrl+D on a unique bow (Splinterheart): copied after 122 ms, checked against the character,
  and **PoB's compare answered in 142 ms**; the panel showed by the item and closed when the
  mouse left it.
- Focus: 40 minutes of samples. X focus and KWin's `_NET_WM_STATE_FOCUSED` agreed in 2,398 of
  2,400; the 2 others were the second after leaving the game, where only KWin was already right,
  so the double check pays off.

Clipboard restore: Electron on Linux lists plain text as `text/plain` **plus** its X11 names
(`STRING`, `TEXT`, `UTF8_STRING`, `text/plain;charset=utf-8`), so the old "only plain text?"
check said no and restored it without the privacy hint. Now `clipboardKinds.ts` knows those
names (tested), and writing the hint was checked on its own: Wayland apps see
`x-kde-passwordManagerHint`. Not yet re-checked in game after this fix.

Still open: a Wayland-native app (Dolphin, Konsole) in front with the hotkey pressed should do
nothing.

### Phase 3: paths and folders (M)

| What | Windows today | Linux |
|---|---|---|
| Game folder (`My Games/<game>`: loot filters, Build Planner) | `app.getPath("documents")/My Games` | Proton prefix: `<steam library>/steamapps/compatdata/<appid>/pfx/drive_c/users/steamuser/Documents/My Games/<game>`. Find Steam libraries via `libraryfolders.vdf` in `~/.local/share/Steam`, `~/.steam/steam` and Flatpak Steam (`~/.var/app/com.valvesoftware.Steam/.local/share/Steam`). The folder picker remains for Lutris/Heroic/standalone prefixes. |
| PoB install (`pobInstallDirs`) | `%APPDATA%`, `Program Files` | Rusty PoB Flatpak: `~/.var/app/community.pathofbuilding.PathOfBuilding/data/RustyPathOfBuilding{1,2}` (run through the Flatpak, Phase 1a). PoB under Wine: `<prefix>/drive_c/...` as on Windows. |
| PoB builds (`pobBuildsDir`) | `~/Documents/<PoB folder>/Builds` | Rusty PoB: `…/RustyPathOfBuilding2/userdata/Path of Building (PoE2)/Builds` (PoE1: `…1/userdata/Path of Building/Builds`), then `~/Documents/...`. Only `Builds/`: `userdata` also holds the account tokens. |
| Settings (`userData`) | `%APPDATA%` | `~/.config/<app>`, Electron's default. The `appShell.ts` migration (`appData/@poe-build-checker`) doesn't apply. |

Code changes:
- `store.ts` `localFolder`: on Linux, accept absolute POSIX paths and refuse network mounts
  (via `isNetworkDrive`). Keep the drive-letter rule on Windows.
- Fix the 2 failing tests. They test Windows rules with the POSIX `path` module: use
  `path.win32` where the input is a Windows path, and add Linux cases.
- Make the folder hints in the window scripts depend on the platform (`filter.js` and the
  `main.ts` dialog titles say "Documents › My Games"); add the Proton path to the help text.
- Loot filters: the game reads them from the prefix, with Windows line endings. That already
  works.

### Phase 3: what was built

| File | What |
|---|---|
| `src/main/gameFolders.ts` | Steam folders on Linux (native, `~/.steam`, the Steam Flatpak), a parser for Valve's `libraryfolders.vdf`, and the game's Proton `Documents` (`<library>/steamapps/compatdata/<app id>/pfx/drive_c/users/steamuser/Documents`): the library that lists the game first, each Steam folder read once (`~/.steam/steam` is a link). Falls back to `~/Documents` if the game hasn't run under Proton. No Electron, so it's tested with a fake filesystem. |
| `game.ts` | `steamAppId` per game (PoE1 238960, PoE2 2694490). |
| `paths.ts` | `paths.myGames()`: the one place loot filters (`lootFilterFiles.ts`) and the Build Planner (`buildPlanner.ts`) get the game's folder from. |
| `main.ts`, `lootFilterFiles.ts`, `filter.js`, `settings.js` | Folder hints per system (`myGamesHint`: the Proton path on Linux, `Documents\My Games\…` on Windows) in the folder picker's title, the "folder doesn't exist" message and the loot filter page; the PoB folder message names `Launch.lua` and the Flatpak's folder on Linux. |
| Tests | `gameFolders.test.ts`: the vdf format, a second library on another drive, `~/.steam` links, the Steam Flatpak, the fallback, the hints. |

Checked on this PC: PoE1 resolves to `compatdata/238960/…/My Games/Path of Exile` (its config
file and one `.filter` there) and PoE2 to `compatdata/2694490/…/My Games/Path of Exile 2` (its
config file and `BuildPlanner`). The app restarts and loads the character with this in place.
Not looked at yet: the loot filter page and the Build Planner list in Settings.

Left for later: Lutris/Heroic/standalone Wine prefixes are only reachable through the folder
picker (their prefixes can be anywhere); the `appShell.ts` settings migration is Windows-history
only and harmless on Linux.

### Phase 4: desktop integration (S–M)

- **Tray:** Electron uses StatusNotifierItem, which works on KDE. GNOME needs the AppIndicator
  extension; say so in the README.
- **Start at login:** `setLoginItemSettings` does nothing on Linux. Write and remove
  `~/.config/autostart/poessential.desktop` (with the hidden-start argument).
- **Overlay window:** check that `transparent` + `setAlwaysOnTop("screen-saver")` +
  `setIgnoreMouseEvents` + `showInactive` work over the game in KWin with windowed fullscreen
  and with true fullscreen. If KWin hides it in fullscreen, the README says "windowed
  fullscreen", as it already does for Windows.
- **Scaling:** check `screen` coordinates against Xwayland on scaled outputs (the panel is
  placed at `getCursorScreenPoint`). If they differ, use `XQueryPointer`.

### Phase 4: what was built and checked

| File | What |
|---|---|
| `src/main/autostart.ts` | Linux start at login: `~/.config/autostart/poessential.desktop` (or `$XDG_CONFIG_HOME`'s), written atomically, `Exec` quoted per the Desktop Entry spec (`%` doubled). Off = file removed; an entry the desktop switched off (`Hidden=true`, GNOME's switch) counts as off. |
| `appShell.ts` | On Linux, `startupEnabled` / `setStartup` use it. The entry runs `$APPIMAGE` (an AppImage's own path; `process.execPath` is a temporary mount) with `--hidden --ozone-platform=x11`, and is refreshed at each start in case the AppImage moved. As on Windows, only in the packaged app. |
| `settings.html` / `settings.js`, `main.ts` | "Start when you sign in" on Linux instead of "Start with Windows"; the invalid-hotkey message no longer names Windows there. |
| Tests | `autostart.test.ts`: folder, quoting, entry, on/off/refresh, entries switched off by the desktop. |

Checked on this PC (KDE Plasma 6.8, three monitors, one at 125%):
- **Tray:** PoEssential's StatusNotifierItem is registered with KDE (`org.kde.StatusNotifierWatcher`).
- **Overlay over the fullscreen game:** the panel showed over PoE2 in fullscreen during the
  in-game tests (`_NET_WM_STATE_FULLSCREEN`).
- **Scaling:** KDE gives X11 apps one scale for all monitors (here 1.25, the largest). Electron
  follows it: its display bounds match KDE's layout, and its cursor point converted to pixels is
  (2295, 1171) against X11's (2295, 1172), so the panel opens at the cursor on every monitor.
  Side effect: on the 100% monitors the panel is drawn at 125% (like every X11 app there).
- **GPU drawing off on Linux** (`app.disableHardwareAcceleration()`, `POESSENTIAL_GPU=1` turns
  it back on): through Xwayland on NVIDIA's driver (RTX 3060 Ti, driver 620.70) Chromium's GPU
  drawing showed only a window's first frame and never updated it, so windows looked black or
  stuck (screenshots: GPU on = empty first frame after 9 s; GPU off = everything drawn).
  Software drawing is plenty here, and transparent windows (the chooser's corners, the item
  panel) still work. Claude's own desktop app runs with `--disable-gpu` for the same reason.
- **Window buttons:** Electron draws them over the page's own title bar (window controls
  overlay) and, on Linux, follows the desktop's layout; KDE here has them on the left
  (`close,minimize,maximize:`), where the logo covered them. `settings.css`, `tree.css` and
  `report.css` now pad from `titlebar-area-x`/`-width` on both sides (Windows: unchanged, x = 0).
  Checked on screen.
- **Notifications:** not tried yet (Electron uses the desktop's notification service).
- **Start at login:** unit-tested only; trying it needs the packaged app (Phase 5).
- **GNOME:** not tried; its tray needs the AppIndicator extension (README).

### Phase 5: packaging, updates and CI (M)

- `scripts/package.mjs`: add a Linux target, **AppImage** first (the only Linux format
  electron-updater updates itself). Ship `lua-runtime/linux-x64` through `extraResources`.
  `.deb`/`.rpm`/Flatpak later if wanted.
- **Signed updates:** `appShell.ts` turns updates off when the updater has no
  `verifySignature` hook, and electron-updater's AppImage updater doesn't have one. Options:
  (a) check the owner's signature ourselves on `update-downloaded` before `quitAndInstall`,
  reusing `updateSignature.ts`; (b) Linux shows "new version available" with a link and
  never installs by itself. Start with (b) and move to (a) later.
- `release.yml`: a Linux build job next to the Windows one. `sign-release.mjs` also signs the
  AppImage.
- `checks.yml`: an `ubuntu-latest` job (tests, type check, script parse, `package:dir`,
  engine-check under `xvfb-run`).

### Phase 5: what was built and checked

| File | What |
|---|---|
| `scripts/package.mjs` | Builds for the system it runs on: NSIS on Windows, an **AppImage** (x64) on Linux, with `resources/lua-runtime` (builds `lua-utf8.so` first if missing). The AppImage's desktop entry passes `--ozone-platform=x11`. |
| `appShell.ts` (`CHECK_AFTER_DOWNLOAD`), `scripts/sign-release.mjs` | Linux updates work like Windows' (prompt, Install now / Not now / Ask me later / Skip). electron-updater's AppImage updater has no `verifySignature` hook, so the owner's signature is checked when the download is done, and only then is installing allowed (`autoInstallOnAppQuit` on, quit handler added). `sign-release` signs `latest-linux.yml` too, uploading both signed files at once. (A first version only announced updates with a link to the release page; replaced.) |
| `main.ts` (`relaunchApp`) | Inside an AppImage, restarts (the X11 restart and "Switch game") go through a shell that waits for this process to end, then starts `$APPIMAGE`: Chromium's relaunch helper runs from the AppImage's temporary mount and dies with it (seen here: the app just quit). The shell (bash, which AppRun needs anyway) first closes every inherited file and drops the old mount from `PATH`/`LD_LIBRARY_PATH`: Chromium opens `app.asar`, `icudtl.dat` and the V8 snapshot without close-on-exec, and passed on they kept the first mount busy, so its runtime never exited (one stuck process per launch from the file). Launch from the file to the game chooser: 1.9 s. |
| `.github/workflows/release.yml` | A `build-linux` job (Ubuntu: tests, version check, `npm run package`) uploads the AppImage and `latest-linux.yml`; the draft release gets them too, plus an unversioned `PoEssential-x86_64.AppImage` for a README link. |
| `.github/workflows/checks.yml` | A "Tests and build (Linux)" job: both test suites, the script parse check, `package:dir`. Not a required check until the owner adds it to the branch rules. |

Checked on this PC:
- `npm run package` builds `release/PoEssential-0.9.18-x86_64.AppImage` (141 MB); inside:
  `resources/pob/host.lua`, `resources/lua-runtime/linux-x64/lua-utf8.so`, koffi's Linux binary
  unpacked from the asar.
- Started without flags, the AppImage restarts itself as X11 (after the fix above), loads the
  X11 helper, runs PoB2 in the Flatpak with `host.lua` and `lua-utf8.so` from the AppImage's own
  mount, sees the game in front and loads the character.
- Not run yet: the workflows on GitHub, and an update notice from a real GitHub release.

AppImage test (after Phase 5):
- **Other distributions:** the newest glibc anything inside needs is 2.25 (the app and koffi;
  `lua-utf8.so` 2.14), so Ubuntu 18.04+, Debian 10+ and current Fedora/Arch. Run on Ubuntu 22.04
  in a container (desktop libraries, Xvfb): no missing libraries, the app starts and the X11
  helper loads (no PoB there: no Flatpak).
- **Updates** (a copy of the packaged app, "installed" as a temp `PoEssential.AppImage`, a local
  feed offering 9.9.9, preferences saying "install when PoEssential closes", then a normal quit):
  - unsigned AppImage, real build: downloaded, **refused** ("the update isn't signed"), installed
    file unchanged;
  - signed with a throwaway key, real build: **refused** ("the update's signature doesn't
    match"), unchanged;
  - signed with the throwaway key, a test build that trusts it: downloaded, passed, and on quit
    the installed `PoEssential.AppImage` **was replaced** by the offered file, same name.
  - Not tried: "Install now" (restarts into the update straight away), and a real GitHub release.
- **In game with the AppImage:** Ctrl+D on a quiver, checked against the guide, PoB compare in
  0.45 s.
- **Start at login:** switched on in Settings, the entry in `~/.config/autostart` runs the
  AppImage with `--hidden --ozone-platform=x11`; started from it with `kioclient exec` (as KDE
  does at sign-in), the app comes up in the tray, as X11 straight away, with the remembered game
  and the character.
- **Found and fixed (all platforms, not Linux-only):** the account line in Settings showed
  "Monk3". PoE2's account API names an ascended character by its ascendancy's internal id;
  `accountImport.ts` now shows the name from the bundled game data (importer's `findClass`, now
  exported): "Acolyte of Chayula". Tested.
- **Note:** the autostart entry points at wherever the AppImage was started from; it updates
  itself when the AppImage is started from a new place.

Release note: the AppImage isn't signed (nor is the Windows installer, beyond the update
signature); players get it only from the release page.

### Phase 6: test in game on this machine (S, repeated after each phase)

Checklist with PoE2 running (Proton, KDE Wayland):

1. The engine check passes, with the installed PoB2 and with the managed engine:
   `electron . --engine-check --game poe2`.
2. The tray icon shows; the main window, settings, tree, gap and patch windows open and scale
   correctly.
3. A guide imports (pobb.in / poe.ninja / Maxroll link), and the Build Planner lists
   `.build` files from the Proton prefix.
4. A character saved in PoB2 (Rusty PoB, `Builds` folder) loads with PoB's numbers.
5. With the game in front, the hotkey gives one Ctrl+C, the item text arrives, the panel shows
   by the cursor and the clipboard is restored. With another (Wayland or X) app in front,
   **nothing** happens.
6. The panel closes on Esc, on mouse-away and when moving to the game; clicks go through it
   when it isn't hovered.
7. The loot filter is written into the prefix's `My Games/Path of Exile 2` and the game sees it.
8. Start at login, a quiet start in the tray, and quit.

## Order and first steps

Phase 1 → 2 → 3 lets the core loop (hotkey → item → PoB numbers) work in game, which is the
point to test with PoE2. Phases 4–5 make it something players can install.

1. Phase 1a (the installed PoB2 through the Flatpak), with the engine check passing on
   Linux; 1b can follow.
2. Phase 2 `foregroundWindow` / `isPoe` / `sendItemCopy`, then test items in game.
3. Phase 3 paths, then guides, characters and filters in game.

## Questions to settle

- Which desktops to support beyond KDE Plasma (GNOME? Steam Deck desktop mode)?
- Is AppImage enough, or should there also be a Flatpak (fits next to the Rusty PoB Flatpak,
  but needs `--socket=x11` and access to the Steam folder)?
- Should Linux get self-updates at first (option a), or a "new version" link only (option b)?
- Default to the installed Rusty PoB, or to the managed engine (pinned, approved versions)?
- Support PoB running under Wine as the player's own install too, or only Rusty PoB and the
  managed engine?

## Setting up the development environment (Linux)

```bash
cd importer && npm ci --ignore-scripts && npm run build && npx vitest run
cd ../overlay && npm ci --ignore-scripts && node node_modules/electron/install.js && npm test
```

`--ignore-scripts` (as in CI) skips Electron's download, so `install.js` gets it. For the
Linux Lua runtime, also run `npm run build:lua-runtime` in `overlay/` (needs `cc` and `curl`).
Start from source with `npx electron . --ozone-platform=x11` in `overlay/`. Until Phase 2, the
hotkey is off on Linux.
