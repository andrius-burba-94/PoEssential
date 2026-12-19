# Patch impact report: spec

**Status:** the real report (section 7) is built: old vs new PoB, a line per changed skill, item
base, list unique, passive and the game's numbers (Data/Misc.lua), passives the new tree dropped,
and Other with PoB's changed code files; and the notification (one per update, after leaving the
game, only for changes of 0.5% or 1 life and more, and only for updates installed in the last 14
days; Home's button shows the summary until the report is opened). Not built yet: patch-note
quotes, the early estimate, the accuracy check, and installing an older version for players who
installed after an update. **Games:** PoE1 and PoE2.

## 1. The problem

Every patch changes skills, uniques and passives, and players find out what it did to their
build by playing, by reading hundreds of lines of patch notes, or by waiting for their guide's
author. The top complaint at the PoE2 1.0 launch was last-minute nerfs to builds.

No tool we found says: *"This patch costs your build 18% DPS, mostly from this change, and here
is the patch note."*

## 2. Decisions

| Topic | Decision |
|---|---|
| Real numbers | The same build in the **old and the new Path of Building**. The app already keeps the previous engine when it updates. |
| Early numbers | Until the new PoB is approved, an **early estimate**: the current PoB with the patch's changes applied to its data by us. |
| Patch notes | **Quoted on every line**, in both modes, so the player sees which change is behind each number. |
| Who translates the notes | **Our CI**: it fetches the notes, an LLM drafts the data edits, a maintainer reviews them in a PR, and the app downloads a signed file. No API keys in the app. |
| Early estimate coverage | **Everything we can**, mechanic changes included, with a marker on every line: *exact*, *approximate* or *not estimated*. A subtle overall warning too. |
| Accuracy | When the real PoB lands, **CI compares** the early estimate with the real numbers on our own test builds and publishes the result. No player data leaves their PC. |
| Breakdown | **Total, then one line per change** with its own number. Before and after stats on hover. |
| Passive tree reworks | Passives that no longer exist get **their own line** ("refund and reallocate"). They still count in the total. |
| Whose build | **Selectable**, like "Numbers are for" on Home: my character or the guide build. |
| Which patches | **Every patch that changes numbers**: league launches, mid-league patches and hotfixes. |
| Placement | **Its own window.** One Windows notification after a patch, and a link on Home. |

## 3. How a patch flows through

```
GGG posts patch notes
  → CI: fetch notes, draft data edits (LLM), check them against PoB, open a PR
  → maintainer reviews and merges
  → CI: sign and publish the patch file
  → app: downloads it, shows the EARLY ESTIMATE (notification, Home link)
PoB releases its update for the patch
  → pob-engine.yml tests it, a maintainer approves it (as today)
  → app: installs the new engine, keeps the old one, shows the REAL report
  → CI: accuracy check (estimate vs real on test builds), added to the patch file
```

Patch notes usually come out 1 to 3 days before a league launch. PoB's update comes on launch
day or a few days later. Hotfixes often get no PoB update for days, so the early estimate may be
all there is for a while.

## 4. The patch file

One signed JSON file per game, listing recent patches. It's published like the engine list
(`publish-engine-list.yml`), to the same releases repo, signed with the same kind of Ed25519 key
and checked the same way (`verifySignedList`).

```jsonc
{
  "schema": 1,
  "game": "poe1",
  "patches": [{
    "id": "3.28.0",
    "title": "3.28.0: Path of Exile: …",
    "published": "2026-12-…",
    "source": "https://www.pathofexile.com/forum/view-thread/…",
    "pobBefore": "2.70.0",          // the PoB version the estimate is built on
    "pobAfter": "2.71.0",           // filled in once the real PoB is approved
    "accuracy": { "builds": 24, "medianErrorPct": 4.1, "worstLine": "…" },  // filled in later
    "lines": [{
      "id": "l42",
      "section": "Skill Gem Changes",
      "quote": "Cast on Critical Strike Support now has 20% less …",
      "target": { "kind": "gem", "name": "Cast On Critical Strike Support" },
      "confidence": "exact",        // exact | approximate | none
      "appliesToExisting": true,    // uniques and mods: does it change items already owned?
      "edits": [ /* data edit operations, section 5 */ ]
    }]
  }]
}
```

`kind` is one of: `gem`, `unique`, `passive` (including keystones and ascendancy), `base`
(implicits and base stats), `mod`, `mechanic`.

## 5. Data edits (early estimate)

The bridge gets a new call that applies a list of edits to the loaded PoB's data, then
recalculates. The edits are undone by reloading the engine's data, so they never stay.

| Edit | Example | Difficulty |
|---|---|---|
| Replace a passive's stat lines | the "Ancestral Might" notable's lines | Easy: PoB stores them as readable mod text and parses them |
| Replace a unique's mod lines | change one line on a unique | Easy, same reason |
| Change a base item's implicit or base stats | | Easy to medium |
| Change a gem's stat values per level | the "less damage" value at levels 1 to 20 | Medium to hard: gems are tables of internal stat ids per level |
| Change a gem's tags, cost or cast time | | Medium |
| Mechanic approximation | "no longer works with totems", modelled by disabling the skill for totems | Hard. Written by hand in review, always marked *approximate* |
| Not possible | anything that needs new PoB code | Line shown with its quote and *not estimated* |

**Confidence markers:**
- **Exact:** a plain value change applied straight to PoB's data.
- **Approximate:** a mechanic modelled by hand, or a value the notes give only loosely ("slightly
  reduced").
- **Not estimated:** quote only, and the line says why ("needs Path of Building's update").

**Items already owned.** Unique and mod changes in PoE1 often don't change items people already
have, and the patch notes usually say so. The two builds are treated differently:

- **My character.** Its items are stored as full item text, so a change that doesn't apply to
  existing items doesn't touch them. Such a line is shown as "New copies of this unique: …"
  with its number on hover, and is **not** counted in the total.
- **The guide build.** Guides from Maxroll, Mobalytics and the Build Planner save uniques by
  name only, and PoEssential fills in their text from PoB's own unique list
  (`importer/src/guides/toPob.ts`, `fillUniques` in the bridge). A player following the guide
  would buy a new copy, so for the guide the **new** version counts, in both modes.
- **Explicit mods on rares** are stored as text too, so changes to mod values only affect new
  items. They're listed as "New items only", never counted.

## 6. The CI pipeline (`patch-notes.yml`)

1. **Trigger:** manual (a maintainer pastes the patch notes URL), plus an hourly check of GGG's
   announcement forums for new patch notes threads. CI fetches each thread once. The app never
   fetches patch notes.
2. **Draft:** the LLM gets the notes and, for each named thing, PoB's current data for it (the
   gem's stat table, the unique's lines, the node's lines). It returns lines in the section 4
   format, edits included.
3. **Check:** CI loads the approved PoB, applies each line's edits to a test build that uses
   that thing, and confirms they apply cleanly and change something. Lines that fail become
   *not estimated*.
4. **PR:** "Patch notes 3.28.0: draft edits". It has a readable table (quote, target, edit,
   confidence, the number on a test build) so a maintainer can review hundreds of lines quickly.
   The maintainer fixes or downgrades lines, and writes mechanic approximations by hand.
5. **Publish:** on merge, sign and upload, like the engine list.

*Open: which LLM provider, and the cost per patch (a league patch is a few hundred lines).*

## 7. The real report (old vs new PoB)

- **Total:** load the same build XML in the old and the new engine. The difference is the
  headline number. This is exact. It includes undocumented changes and PoB's own fixes.
  Guide uniques saved by name get the new engine's text, as section 5 explains.
- **Per-change lines:** compare the two engines' data for everything the build uses (its gems at
  their levels, its uniques, its allocated passives and their masteries, its bases). For each
  thing that changed, load its **old** data into the **new** engine and recalculate. The
  difference is that change's share.
  - When the data format changed between versions and the old data can't be loaded, the line
    is shown without a number, and its share goes into "Other".
- **Quotes:** each changed thing is matched to its patch note line by target. A data change with
  no matching line is shown as **Undocumented change** ("not in the patch notes").
- **Other** ("Changes to Path of Building's own maths"): total minus the lines. It covers
  interactions between changes and changes in PoB's calculation code, explained in plain words on
  the card, with the changed code files named by what they work out (damage, defences, triggered
  skills…) and the screen-only ones set apart. The release notes for the new version are a button
  by the versions, at the top of the report.
- **What changed, in words:** every line and every no-effect change carries plain-English points
  (patch/describe.ts): unique and passive lines as "was → now", skill and base data as sentences
  (stats, gem levels, skill types, tags, requirements). PoB's raw lines stay in a fold under them.
  No-effect changes open one by one to show theirs.

### Passive tree reworks

When the new tree no longer has passives the build allocated, PoB drops them and leaves the
points unspent. That shows as its own line: "−12% DPS: 5 passives no longer exist. Refund and
reallocate them", listing the passives. It's in the total, apart from the real nerfs.
Passives that still exist but changed are normal lines.

### Keeping the old engine

- The engine manager already keeps the previous version. It must keep the **pre-patch** engine
  until every build the player has picked (characters and guides) has a stored report, or for
  14 days.
- A player who installs after the patch has no old engine. The app downloads the previous
  approved version on demand (it's in the engine list).
- Reports are stored as JSON, so the window can list past patches without keeping old engines.

## 8. Accuracy check

When `pob-engine.yml` approves the PoB for a patch, CI runs the early estimate and the real
engine on the test builds that use something the patch changed. Today there are only 5 PoE1
builds (`importer/tests/fixtures/pob-testbuilds/`) and 2 PoE2 builds (`pob-testbuilds-poe2/`),
too few to say much, so the check also uses public builds from popular guides (pobb.in links
kept in a list in the repo, about 30 per game, refreshed each league). It writes the result into the patch file's
`accuracy`. The window shows it in one line: "Last patch, early numbers were within 4% of Path
of Building's." Lines that were far off are noted in the PR for next time.

## 9. The window

Top to bottom:

1. **Patch picker** (latest first, past patches listed) and **Numbers are for: My character |
   The guide build**.
2. **Mode:** "Early estimate (before Path of Building's update)" or "Path of Building 2.71".
   In early mode a subtle line under it: "Early numbers can be a little off. Last patch they
   were within 4%."
3. **Totals:** Full DPS, Life (or ES), EHP, before → after, with the change.
4. **Lines**, ranked by impact: marker (icon and word, never colour alone), the patch note
   quote, the number. Hover shows before and after for every stat that changes. Then in order:
   the passive tree rework line, undocumented changes, *not estimated* lines (quote only), and
   "Other".
5. **For the guide build:** "Your guide's author updated it on Dec 14" or "Not updated since
   this patch", from guide sync.

### Notification

PoEssential doesn't show Windows notifications yet; this is the first (Electron's
`Notification`). One per patch per build, the first time the app runs after the patch file or
the new engine arrives: "Patch 3.28: −18% DPS for Sunder Slayer. See what changed". Never
while PoE is the active window; it waits until it isn't. Clicking it opens the window. Home
shows a link with the same summary until the window has been opened.

## 10. Edge cases

- **The build doesn't load in the new PoB:** show the error and the patch lines that touch the
  build, without numbers.
- **The guide uses an older tree version:** both engines convert it the same way. The tree
  rework line explains any passives lost.
- **A hotfix with no PoB update for days:** early estimate only, which is the expected case.
- **PoE1 and PoE2:** separate patch files and pipelines. Each game follows its own PoB.
- **Several patches between two app starts:** one report per patch, plus a combined total
  across them.

## 11. Not in the first version

- What the guide author changed in response (a diff of the guide before and after its update).
- Suggestions on how to make up for a nerf.

## 12. To check before building

1. **Data edits at run time.** Can gem stat tables, unique lines and node lines be replaced in a
   loaded PoB and recalculated, then restored, in both PoB repos? Unique and node lines look
   easy, gem tables less so.
2. **Old data into the new engine.** How often does PoB's data format change between versions?
   Test on the last few PoB releases for both games.
3. **Two engines at once.** Memory and start-up time of running the old and new PoB side by side.
4. **Patch notes source.** The forum layout for patch notes threads in both games, and that one
   fetch per thread from CI fits GGG's rules.
5. **LLM drafting quality.** Run it on the last two league patches and compare with what PoB
   actually changed.

## 13. Build order

1. **Real report first:** keep the pre-patch engine, build the old vs new total, then per-change
   lines from the data diff, then the window. This works with no CI pipeline at all.
2. **Quotes:** the patch file with quotes and targets only, written by hand for one patch, to
   label the real report's lines.
3. **Early estimate:** the data edits bridge call, then the CI drafting pipeline and review PR.
4. **Accuracy check** in CI.
5. **Notification** and Home link.
