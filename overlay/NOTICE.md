# Third-party notices (app)

What the PoEssential app itself uses from others. Game data and Path of Building logic used by the
importer are in [`../importer/NOTICE.md`](../importer/NOTICE.md). The installer ships both, with the
licence text of every bundled code library, as `resources/THIRD-PARTY-NOTICES.md`.

## Path of Building Community (headless bridge)

`pob/bridge.lua` is based on Path of Building Community's `src/HeadlessWrapper.lua`, and
`pob/_SimpleGraphic.def.lua` is PoB's `src/_SimpleGraphic.def.lua`
(https://github.com/PathOfBuildingCommunity/PathOfBuilding), released under the MIT License:
Copyright (c) 2016 David Gowor. The full licence text is in `../importer/NOTICE.md`.

## LuaJIT and luautf8 (Linux)

On Linux, `resources/lua-runtime/linux-*/` holds what `scripts/build-lua-runtime.sh` builds:
`libluajit-5.1.so.2` from LuaJIT (https://luajit.org), Copyright (C) 2005-2026 Mike Pall, released
under the MIT License (copied next to it as `luajit-COPYRIGHT.txt`), and `lua-utf8.so` from luautf8
(https://github.com/starwing/luautf8), Copyright (c) 2018 Xavier Wang, released under the MIT
License (copied next to it as `lua-utf8-LICENSE.txt`).

## Alegreya Sans and Alegreya Sans SC (fonts)

`src/renderer/fonts/` holds Alegreya Sans and Alegreya Sans SC, Copyright 2013 The Alegreya Sans
Project Authors (https://github.com/huertatipografica/Alegreya-Sans), licensed under the SIL Open
Font License, Version 1.1. The licence text is in `src/renderer/fonts/OFL.txt`.

## NeverSink's loot filters

`resources/filters/` and `resources/filters-poe2/` hold NeverSink's filters
(https://github.com/NeverSinkDev/NeverSink-Filter and NeverSink-Filter-for-PoE2), MIT License. The licence text is next to them
in `NeverSink-LICENSE.txt`. The PoE2 files are NeverSink's filter as FilterBlade (https://www.filterblade.xyz) builds it;
`resources/filters-poe2/styles/` holds the colours of NeverSink's style presets, taken from NeverSink's style files
(see `scripts/build-poe2-filters.mjs`).

## Electron and Chromium

The app runs on Electron (MIT License) and Chromium. Their licences are installed next to the
app as `LICENSE.electron.txt` and `LICENSES.chromium.html`.

## Code libraries

The libraries built into the app (for example fast-xml-parser, pako, electron-updater and koffi)
are listed with their licence texts in `resources/THIRD-PARTY-NOTICES.md` in the installed app,
written by `scripts/package.mjs` from each library's own files at build time.
