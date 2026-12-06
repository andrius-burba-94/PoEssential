# PoEssential

**The PoEssential companion for every exile.** Hover any item in Path of Exile 1, press a key,
and see how it compares with your build guide, plus what it would do to your own character's
DPS, life and EHP.

- **Guide check:** which of the guide's mods the item has, at what value and tier, what's
  missing, open prefixes and suffixes, and what the bench can craft.
- **Your character:** Path of Building's own numbers (DPS, life, EHP, resistances), with warnings
  for resistance caps, requirements and socket links.
- **Guides with several loadouts** (leveling → endgame) follow PoB's own rules, imported from
  pobb.in, poe.ninja, Maxroll, pastebin, a PoB code or an `.xml` file.
- **Characters** come from your saved Path of Building builds and stay in sync when you re-save.
- **A PoE-styled overlay** that follows GGG's third-party rules: one action per key press, no
  memory reading.

> This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

## Layout

| Folder | What's in it |
|---|---|
| [`importer/`](importer/) | TypeScript library: PoB build import (codes, links, XML, loadouts), item parsing, stat matching with bundled RePoE data, guide targets, and the `pob-import` / `pob-check` CLIs. 85 tests. |
| [`overlay/`](overlay/) | Electron tray app: hotkey, PoE-styled overlay, settings window, the Windows installer, and headless Path of Building (its own auto-updated copy, or the player's install). |
| [`poe1-build-item-checker-notes.md`](poe1-build-item-checker-notes.md) | Research, requirements and the plan, with what's done. |

## Install (Windows)

Run `PoEssential-Setup-<version>.exe`. The wizard asks whether to install for you only (no
admin prompt) or for everyone, where to install, whether PoEssential starts with Windows
(quietly, in the tray) and whether to add a desktop shortcut, then offers to start it. The
uninstaller asks whether to remove your settings too. Path of Building doesn't need to be installed:
PoEssential downloads its own copy on first start (about 76 MB, from PoB's official GitHub
releases) and keeps it up to date. See [overlay/RELEASING.md](overlay/RELEASING.md) for how
installers and PoB updates are built and published.

## Run from source

Needs [Node.js](https://nodejs.org) 20+.

```powershell
.\overlay\start-overlay.cmd
```

Then look for the gold diamond in the system tray. See [overlay/README.md](overlay/README.md) for
details and [importer/README.md](importer/README.md) for the library and CLIs.

## Status

Steps 1–4 of the plan are done and work in game, with the start screen, the item targets
editor, a Windows installer and the managed Path of Building engine. Next: switching loadouts by
character level and in-game highlighting (stash regex / filter rules).

## Licences and credits

- Ports logic from, and runs, [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding)
  (MIT). See `importer/NOTICE.md`.
- Game data from [RePoE](https://github.com/repoe-fork/repoe). Check its licence before
  distributing.
- Path of Exile is a trademark of Grinding Gear Games.
