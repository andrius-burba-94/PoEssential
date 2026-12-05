# Third-party notices

## Path of Building Community

Parts of this package port logic from Path of Building Community
(https://github.com/PathOfBuildingCommunity/PathOfBuilding):

- share-code encoding (`src/Classes/ImportTab.lua`)
- the build-site table (`src/Modules/BuildSiteTools.lua`)
- loadout resolution (`buildMode:SyncLoadouts` / `GetLoadoutByName` in `src/Modules/Build.lua`)
- item text parsing rules (`ItemClass:ParseRaw` in `src/Classes/Item.lua`)

The XML files in `tests/fixtures/pob-testbuilds/` are copied unchanged from that repository's
`spec/TestBuilds/3.13/`.

Path of Building Community is released under the MIT License. Copy the full licence text and
copyright line from https://github.com/PathOfBuildingCommunity/PathOfBuilding/blob/dev/LICENSE.md
into this file before you distribute the package.

## RePoE

`data/generated/*.json` is built from RePoE's PoE1 export (https://repoe-fork.github.io/,
https://github.com/repoe-fork/repoe), which is extracted from Path of Exile's game files. Check
RePoE's licence before you distribute the data, and credit it.

## Path of Exile

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
