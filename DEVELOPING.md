# Developing PoEssential

How the code is laid out, how to build it and how it works inside. For what the app does and how
to install it, see the [README](README.md).

**The PoEssential companion for every exile.** Hover any item in Path of Exile 1 or 2, press a key,
and see how it compares with your build guide, plus what it would do to your own character's
DPS, life and EHP.

- **Guide check:** which of the guide's mods the item has, at what value and tier, what's
  missing, open prefixes and suffixes, and what the bench can craft.
- **Your character:** Path of Building's own numbers (DPS, life, EHP, resistances), with warnings
  for resistance caps, requirements and socket links.
- **Guides with several loadouts** (leveling → endgame) follow PoB's own rules, imported from
  pobb.in, poe.ninja, Maxroll, pastebin, a PoB code or an `.xml` file.
- **PoE2 guides without a PoB export:** the game's own Build Planner files (`.build`, listed
  straight from `DocumentsMy GamesPath of Exile 2BuildPlanner`; files of one guide become its
  loadouts), and Mobalytics or Maxroll guide links. These are rebuilt as a Path of Building
  (PoE2) build: gear (uniques filled in from PoB's own list), passives and skills, so PoB's
  numbers work for them too. A guide's own PoB code is used when it has one.
- **Characters** come from your saved Path of Building builds and stay in sync when you re-save.
  Without a character, Path of Building calculates against the guide build itself, and the
  panel names the main skill the DPS is for.
- **Loot filter for your build:** highlights the bases and uniques your guide or character uses
  (and similar bases up to three tiers below and above, each picked on its own) in a colour you
  pick, on top of your own filter or NeverSink's (included, MIT; all seven strictnesses for PoE2),
  using PoE's `Import`. A base picker (every base by item level, with its stats) adds bases by
  hand or switches some off; each kind of drop (build uniques, build bases, similar bases) can
  have its own text, border and background colours, label size, beam, minimap icon and drop
  sound; and the filter file can be named. Build
  items stand out even where the main filter's strictness would hide them. On PoE2 the file holds a copy of the
  main filter (make it again after the main filter changes: the page says so). The examples of what
  the main filter shows and hides come from its own text (`filterReader.ts`, `filterExamples.ts`). Map icon size, label size, beams and
  sound volume can be changed for everything the main filter shows (`filterAdjust.ts`).
- **Path of Exile 1 and 2:** pick the game when PoEssential starts (or tick "Don't ask again"),
  and switch any time from the tray icon or Settings. Each game has its own game data, Path of
  Building (Community for PoE1, the PoE2 edition for PoE2), guides, characters and settings.
- **Price check** on its own key: the Currency Exchange's average price with a 7-day graph, or the ten
  cheapest listings for the stats you pick. The code is in `overlay/src/main/price/` (no Electron
  there) and `overlay/src/renderer/price.js`; what it does and why is in
  [`docs/spec-price-check.md`](docs/spec-price-check.md).
- **A PoE-styled overlay:** one action per key press, no memory reading. Live price search uses trade
  site addresses GGG doesn't document for apps (see [SECURITY.md](SECURITY.md)).

> This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

## Layout

| Folder | What's in it |
|---|---|
| [`importer/`](importer/) | TypeScript library: PoB build import (codes, links, XML, loadouts), item parsing, stat matching with bundled RePoE data (`data/generated` for PoE1, `data/generated-poe2` for PoE2), guide targets, and the `pob-import` / `pob-check` CLIs. |
| [`overlay/`](overlay/) | Electron tray app: hotkey, PoE-styled overlay, settings window, the Windows installer and Linux AppImage, and headless Path of Building (its own auto-updated copy, or the player's install; on Linux, the Path of Building Flatpak). |
| [`docs/`](docs/) | Screenshots, and [`research-notes.md`](docs/research-notes.md): research, requirements and the plan, with what's done. |
| [`security-audit/`](security-audit/) | Security reviews (December 2026) and the fixes they led to. How to report a problem: [`SECURITY.md`](SECURITY.md). |
| [`PRODUCT.md`](PRODUCT.md) | Who it's for, what it must do, and the look it keeps. |

## Install (Windows)

Run `PoEssential-Setup-<version>.exe`. The wizard asks whether to install for you only (no
admin prompt) or for everyone, where to install, whether PoEssential starts with Windows
(quietly, in the tray) and whether to add a desktop shortcut, then offers to start it. The
uninstaller asks whether to remove your settings too. Path of Building doesn't need to be installed:
PoEssential downloads its own copy on first start (about 70 MB for PoE1 and 55 MB for PoE2, from PoB's official GitHub
releases) and keeps it up to date. See [overlay/RELEASING.md](overlay/RELEASING.md) for how
installers and PoB updates are built and published.

## Install (Linux)

1. Download `PoEssential-x86_64.AppImage`, allow it to run (file **Properties**, or `chmod +x`) and
   open it. Ubuntu and Debian also need `libfuse2` (Ubuntu 24.04+: `libfuse2t64`) for AppImages.
2. Path of Building isn't needed: as on Windows, PoEssential downloads its own copy and runs it with
   the LuaJIT the AppImage ships. Players who use the Path of Building Flatpak from Flathub
   (`community.pathofbuilding.PathOfBuilding`) can pick it in Settings › Path of Building; it then
   runs in that Flatpak, sandboxed.
3. Settings › General › **Start when you sign in** adds it to `~/.config/autostart`. Gear Lever or
   AppImageLauncher can add it to the app menu.

Settings go to `~/.config/PoEssential`. Updates replace the AppImage file in place, after the same
signature check as on Windows. How the Linux version works and what's been tested:
[docs/linux-port.md](docs/linux-port.md).

## Run from source

Needs [Node.js](https://nodejs.org) 20+.

```powershell
.\overlay\start-overlay.cmd
```

Then look for the gold diamond in the system tray. See [overlay/README.md](overlay/README.md) for
details and [importer/README.md](importer/README.md) for the library and CLIs.

## Run from source (Linux)

Needs Node.js 20+, a C compiler and curl, Path of Exile under Steam/Proton, and the Path of
Building Flatpak from Flathub (`community.pathofbuilding.PathOfBuilding`), which PoEssential uses
for Path of Building's numbers. Works on X11 and on Wayland desktops through Xwayland.

```bash
cd importer && npm ci --ignore-scripts && npm run build
cd ../overlay && npm ci --ignore-scripts && node node_modules/electron/install.js
npm run build:lua-runtime
npm start
```

`npm run package` builds an AppImage in `overlay/release/`. How the Linux version works, and
what's been tested: [docs/linux-port.md](docs/linux-port.md).

## Pull requests and checks

Every pull request to `main` runs these automatically. `main` only takes changes through a pull
request whose **Tests and build** check passed, and nobody can force-push to it or delete it.

- **Tests and build** (`.github/workflows/checks.yml`, Windows): the importer and overlay tests,
  TypeScript checks, a syntax check of the window scripts, and a packaged build without the
  installer. **Tests and build (Linux)** does the same on Ubuntu, with an unpacked AppImage build.
- **CodeQL** (GitHub code scanning): looks for security problems in the code and comments on the
  lines it flags. It also runs weekly.
- **Dependabot**: security fixes for vulnerable libraries as soon as they're known, plus grouped
  weekly update pull requests (`.github/dependabot.yml`).
- **Secret scanning**: blocks pushes that contain tokens or keys.

A pull request that changes the version in `overlay/package.json` builds that version as a draft
release once merged; the owner then signs and publishes it with `npm run sign-release` (installed
apps refuse unsigned updates; see [overlay/RELEASING.md](overlay/RELEASING.md)).

## Status

Steps 1–4 of the plan are done and work in game, with the start screen, the item targets
editor, a Windows installer and the managed Path of Building engine, and on Linux an AppImage (see
[docs/linux-port.md](docs/linux-port.md)). Next: switching loadouts by
character level and in-game highlighting (stash regex / filter rules).

## Licences and credits

- Ports logic from, and runs, [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding)
  (MIT). See `importer/NOTICE.md` and `overlay/NOTICE.md`.
- Game data from [RePoE](https://github.com/repoe-fork/repoe) (PoE1 and PoE2 exports). Check its licence before
  distributing.
- Loot filter bases: NeverSink's filters for PoE1 and for PoE2 (MIT).
- PoE2 passive tree ids from GGG's [poe2-skilltree-export](https://github.com/grindinggear/poe2-skilltree-export).
- Reading Mobalytics and Maxroll guide pages follows [guide2pob](https://github.com/maxrenke/guide2pob) (MIT).
  Those pages aren't a public API: when the sites change them, the import says so until it's updated.
- Path of Exile is a trademark of Grinding Gear Games.
