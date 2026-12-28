# PoE build importer

Imports Path of Building builds (PoE1, and PoE2 after `setGame("poe2")`) for PoEssential:
- share codes, build-site links and `.xml` files
- builds with several loadouts, using PoB's own rules
- items, tree specs, gem groups, config sets and PoB's saved stats

## Use it

Quickest: double-click `run-all.cmd`, or run `.\run-all.cmd` in this folder. It installs,
typechecks, tests and builds, then imports the demo build, a real PoB test build and two live
pobb.in links.

If PowerShell says "running scripts is disabled", use `npm.cmd` / `npx.cmd` instead of
`npm` / `npx`. That needs no policy change.

```powershell
npm install
npm test
npx tsx src/cli.ts examples/demo-loadouts.code.txt --all
npx tsx src/cli.ts https://pobb.in/<id> --mods
npx tsx src/cli.ts path\to\build.xml --loadout "Endgame {3}"
npx tsx src/cli.ts <code> --json
```

From code:

```ts
import { importBuild, getLoadout, equippedItems, skillsInSlot } from "@poe-build-checker/importer";

const { build, source, hash } = await importBuild(userInput); // link, code or XML
for (const loadout of build.loadouts) console.log(loadout.label, loadout.levelRange);
const endgame = getLoadout(build, "tag:3");
for (const { slot, item } of equippedItems(build, endgame!)) console.log(slot, item.parsed?.name);
const weaponGems = skillsInSlot(build, endgame!, "Weapon 1"); // for socket/link checks
```

## What it does

| Step | Module | Notes |
|---|---|---|
| Detect input | `importBuild.ts` | XML (`<…`), URL, or code. |
| Build sites | `sites.ts` | pobb.in, pob.codes, poe.ninja, Maxroll, Pastebin, PastebinP, Rentry and poedb.tw, matching PoB's `BuildSiteTools.lua`. Downloads send an identifiable User-Agent and have a 15 s timeout. |
| Decode | `codec.ts` | Swaps `-`/`_` to `+`/`/`, decodes base64, then zlib-inflates (falls back to raw deflate). `encodeBuildCode` does the reverse. |
| Parse XML | `parseBuild.ts`, `xmltree.ts` | `<Build>` + `<PlayerStat>`, `<Items>`/`<ItemSet>`/`<Slot>`, `<Skills>`/`<SkillSet>`, `<Tree>`/`<Spec>` (nodes, masteries, jewel sockets), `<Config>`/`<ConfigSet>`, `<Notes>`. Also reads legacy layouts (no sets). |
| Items | `item.ts` | PoB internal format and in-game Ctrl+C / Ctrl+Alt+C text. See below. |
| Loadouts | `loadouts.ts` | Port of PoB's `SyncLoadouts` / `GetLoadoutByName`. See below. |
| Slots | `slots.ts` | Equipped items per loadout (swap slots only when the set uses them, tree jewels as `Jewel <nodeId>`), plus gem groups per slot. |

**Item parser:** reads rarity, name, base, item level, quality, sockets, requirements,
implicits and explicits, crafted/fractured flags, `{range}`, `{variant}`, `{tags}`,
influences and corrupted. From Ctrl+Alt+C copies it also reads affix names and tiers.

**Loadout rules:**
- `{id}` tags link sets, and `{2,3}` shares a set between loadouts.
- Otherwise identical titles link sets.
- A kind with only one set joins every loadout.

**Errors and warnings:**
- Fatal problems throw `BuildImportError` with a code: `EMPTY_INPUT`, `UNSUPPORTED_URL`,
  `DOWNLOAD_FAILED`, `INVALID_CODE`, `INVALID_XML` or `NOT_A_BUILD` (PoE2 builds are rejected
  with a clear message).
- Smaller problems go into `build.warnings` and don't stop the import: an unreadable item, a slot
  pointing at a missing item, a duplicate link id, or using the fallback loadouts.

## Checking items (`pob-check`)

```powershell
npx.cmd tsx src/check-cli.ts examples/demo-loadouts.code.txt --item examples/items/ring-ctrl-alt-c.txt
npx.cmd tsx src/check-cli.ts https://pobb.in/<id> --item my-item.txt --level 60
npx.cmd tsx src/check-cli.ts build.xml --item - --slot "Ring 2" --tree 3 --items 2   # item text from stdin
```

It prints the same content the overlay's Guide Check panel will show, for every slot the item
fits, best first:
- **Verdict:** Strong match / Usable / Usable, needs a craft / Weak match, or for uniques
  Guide unique / Not the guide's item.
- **One row per guide stat:** ✓ match, ! low roll, ✗ missing. Each row shows your value against
  the guide's, the tier, prefix or suffix, and for a missing stat whether the bench can craft it.
  For uniques it shows roll quality.
- **Not in guide:** lines the guide doesn't ask for.
- **Open prefixes and suffixes.**

| Module | What it does |
|---|---|
| `scripts/build-guide-data.ts` | PoE2 only, after `build-data.ts --game poe2`: `data/generated-poe2/guide-data.json` for guide imports (passive string ids -> PoB ids from GGG's tree export, at the release tag matching the approved PoB's newest tree, e.g. PoB tree `0_5` -> tag `0.5.5`, never the export's `main` branch, which can run ahead to the next game version; classes, gems and unique bases from the newest approved Path of Building (PoE2); RePoE mod texts, base metadata paths and implicits). Run when a league or approved PoB version changes; `--tree-tag <tag>` picks another export release. |
| `scripts/build-data.ts` | Builds `data/generated/*.json` from RePoE (stat texts with trade ids, about 5,600 affixes with tiers, spawn tags and bench crafts, bases, item classes). Run once per league: `npm run data -- --refresh`. Strips the game's `[Link\|Text]` markup. Writes nothing when an export looks broken (no English stat texts or trade ids, or over 10% fewer stats, mods, bases or base implicit lines than the committed files): RePoE's PoE2 export 1.0.0.2.4 has empty stat texts (repoe-fork/repoe-fork#83), so until it's fixed rebuild PoE2 with `--keep-stats`. `--out <dir>` writes elsewhere to compare; `--allow-fewer` writes anyway. |
| `scripts/build-trade-types.ts` | `data/generated(-poe2)/trade-types.json`: which kinds of item line the trade site lists each stat under (explicit, implicit, fractured, crafted, enchant), so the app's trade searches find a stat on any of them. PoE1 from RePoE's trade ids; RePoE's PoE2 export has none, so PoE2 is made from Exiled Exchange 2's stat list (MIT, see `NOTICE.md`), with the ids that differ by kind of item and lines known only by their text. Run after `build-data.ts`: `npx tsx scripts/build-trade-types.ts [--game poe2]`. |
| `scripts/build-filter-bases.ts` | `data/generated(-poe2)/filter-bases.json`: the base names the game's loot filters accept, from the trade site's item list plus the `BaseType` names in the bundled NeverSink filters. The loot filter writes no other names, because one unknown name makes the game refuse the whole filter and RePoE can lag behind a patch (PoE2 1.0 dropped "Steeltoe Boots"). Run after a game patch or a NeverSink update: `npx tsx scripts/build-filter-bases.ts [--game poe2] --refresh`. |
| `src/stats/normalize.ts` | Matches mod text to stats. Tells local from global stats by item class ("+# to Armour" on a body armour vs a belt), finds bases of magic items, resolves PoB `(min-max)` rolls and Ctrl+Alt+C ranges, and reads "reduced" as negative. Unknown lines fall back to `text:` keys. |
| `src/stats/pseudo.ts` | Totals: life (including Str/2), mana, elemental, all and per-element resistances, and attributes. |
| `src/stats/affixes.ts` | Prefix or suffix and tier (the first matching spawn tag decides, influence tags included), hybrid and crafted mods, open affixes, and bench craftability. |
| `src/check/targets.ts` | Guide item to requirements. Rares: base plus each explicit stat at the guide's value, with elemental resistances folded into one total and crafted lines as nice-to-have. Uniques: name plus roll ranges. Also covers target sets with user overrides that survive a re-import. |
| `src/check/checkItem.ts` | `checkItem`, `checkAgainstTargets` (picks slots by item class, never compares a sword with a shield) and `checkAgainstLoadout`. |
| `src/loadouts.ts` | `makeLoadout` (pick tree, item, skill and config sets one by one) and `setsForLevel` (pick them from names like "Level 12-40"). |

## Differences from PoB

These are deliberate:
- **Outdated trees still link by title.** PoB adds a "[3.x] " prefix to outdated trees, which
  stops them from linking by title. We match plain titles.
- **Trees that share a title each get a loadout,** e.g. "Default (tree 2)". PoB lists them but
  always picks the first tree with that title.
- **Every build gets loadouts.** When nothing links, PoB shows no loadouts. We offer one per item
  set, using the active tree, skill and config sets, so the overlay always has something to
  compare against.

## Not done yet

- Multi-line stats (about 430 game texts) fall back to text matching.
- Tiers for hybrid mods, and for mods the base can't normally roll (e.g. Essence-only), are left blank.
- Weights or a 0–100 score for custom targets (Must/Nice only for now).
- PoB alt variants (`variantAlt`…) aren't applied when filtering a unique's mods.
- The automated tests use a mocked `fetch`. Live downloads were checked by hand against two public
  pobb.in builds (run-all step 7). The other sites haven't been called live.

See NOTICE.md for the Path of Building licence (MIT) and fixture origin.
