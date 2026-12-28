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

Path of Building Community's licence
(https://github.com/PathOfBuildingCommunity/PathOfBuilding/blob/dev/LICENSE.md):

```
Copyright (c) 2016 David Gowor

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

PoEssential doesn't ship Path of Building itself: it downloads PoB's own releases from PoB's
GitHub repository on the player's PC (see `overlay/RELEASING.md`).

## Path of Building (PoE2)

`data/generated-poe2/guide-data.json` (scripts/build-guide-data.ts) is built from Path of
Building's PoE2 edition (https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2): its
class table, gems and unique items. It is released under the same MIT License, with the same
copyright line as above (Copyright (c) 2016 David Gowor).

## Path of Exile 2 passive tree

`data/generated-poe2/guide-data.json` also uses Grinding Gear Games' official export of the PoE2
passive tree for developers (https://github.com/grindinggear/poe2-skilltree-export), at the
release that matches Path of Building's tree: passive ids, jewel sockets and ascendancies. The
data belongs to Grinding Gear Games.

## RePoE

`data/generated/*.json` and `data/generated-poe2/*.json` are built from RePoE's exports
(https://repoe-fork.github.io/ for PoE1, https://repoe-fork.github.io/poe2/ for PoE2;
https://github.com/repoe-fork/repoe), which are extracted from the games' files. RePoE's code
is released under the MIT License:

```
Copyright (c) 2016 brather1ng

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

As RePoE's licence notes, the contents of its generated data files are owned by Grinding Gear
Games and are used in accordance with GGG's terms of use.

## Exiled Exchange 2

`data/generated-poe2/trade-types.json` and the caster weapon lines in `data/generated-poe2/stats.json`
are made from the PoE2 stat list of [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2):
which stats the official trade site has, and under which ids.

```
MIT License

Copyright (c) 2020 Alexander Drozdov

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Path of Exile

`data/*/art.json` only lists which game picture each item uses (from RePoE, above). The pictures
themselves belong to Grinding Gear Games. The app ships none as files, apart from the few that
appear in the tour's videos (screen recordings of the app); it downloads them on the player's PC
and keeps them there: Path of Exile 1's item pictures from GGG's public image server, Path of
Exile 2's item pictures from poe2db.tw (GGG's server doesn't offer them by name), and the passive
tree's icons from the fan sites poedb.tw (PoE1) and poe2db.tw (PoE2). Players can turn the
pictures off in Settings.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
