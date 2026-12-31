# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Electron desktop app for Windows and Linux; its UI is HTML/CSS/JS in `overlay/src/renderer/`.)

## Users

Two primary groups, equally important:

- **Guide followers**: Path of Exile 1 and 2 players following a build guide (pobb.in, poe.ninja,
  Maxroll, Mobalytics…) from leveling to endgame. Mid-map, they hover a drop or a trade item and
  need to know whether it fits the guide's item for that slot. Between maps, they want to know
  what their character is still missing compared with the guide.
- **Own-build players**: players with their own Path of Building build who mostly want to know what
  an item does to their character's DPS, life and EHP.

Both use it **in game, mid-action**: PoE runs in Windowed Fullscreen, the overlay appears next to
the cursor on a hotkey, and attention returns to the game within seconds. Outside the fight they
use the main window to plan: the guide's gear, the passive tree, the guide gap, patch impact and
the loot filter.

The product is **public**: strangers install it without help, so first-run setup, empty states and
error messages must stand on their own.

## Product Purpose

PoEssential helps players follow a build guide in Path of Exile 1 and 2, with the numbers from Path
of Building. Its core is "keep or skip?" for any item in one keypress:
- how the item matches the guide's item for that slot (stats, values, tiers, open affixes, bench
  crafts), and
- what equipping it would do to the player's own character, calculated by Path of Building.

Around that, the main window answers the planning questions: what the guide wants per slot (item
targets, trade search), how the player's tree differs from the guide's (passive tree), why the
character is weaker than the guide and what to fix first (guide gap), what a game update changed
for the build (patch impact), and which drops to look out for (loot filter).

Success for the item check is an **instant verdict**, readable in about one second, with details
underneath for when the player wants them.

## Positioning

- Combines guide matching (from any PoB guide, including multi-loadout leveling guides) with the
  player's own PoB numbers in one in-game panel, plus the planning tools around it.
- Runs Path of Building headless (its own copy, kept up to date, or the player's own install), so
  the numbers are PoB's.
- Keeps characters in sync with their PoB build files.
- One action per key press, no memory reading. Live price search uses trade site addresses that GGG
  doesn't document for apps; the player can switch it off.

## Operating Context

Windows desktop, Path of Exile 1 or 2 in Windowed Fullscreen, Path of Building as PoEssential's own
copy (or the player's install) for character numbers. Also Linux (X11 or Wayland through
Xwayland): the game under Steam's Proton, Path of Building as PoEssential's own copy (or the
player's Flathub Flatpak). The workflow:
1. The player imports a guide (link or PoB code) and picks a loadout or sets.
2. They pick a character (a saved PoB build, a PoB file, or a code).
3. In game, they hover an item and press the hotkey (default Ctrl+B, user-set).
4. The panel shows next to the cursor and stays open while hovered. Esc or moving away closes it.
5. To see what an item sells for, they press the price key instead (default Ctrl+G, user-set).

Surfaces:
- the in-game overlay panel (Guide Check + "Your character · if equipped"),
- the in-game price check pop-up, in the same window: the Currency Exchange's average price, or the
  stats to search by and the ten cheapest listings,
- the main window: Home (the guide's gear, stage and character), Item targets, Passive tree,
  Guide gap, Patch impact, Loot filter and Settings; the tree, guide gap and patch impact can also
  open in windows of their own,
- the tray menu,
- the tour: five short videos with a few sentences each, shown at start until the player hides it.

## Capabilities and Constraints

- **Overlay window:** click-through until hovered, never takes keyboard focus, sits above the game,
  about 470 px wide, height follows its content (up to ~1000 px), dark game backdrop behind it.
- **Hotkeys:** the item check and price check send one Ctrl+C (no Alt: it pins the item tooltip) per press; the
  hideout key (default F5, user-set) sends one chat command, `/hideout`. They're registered only while PoE is
  the active window. While a minimum is typed on the price pop-up, the number keys, Backspace and
  Enter are caught too; the game stays the active window.
- **PoB numbers:** arrive ~30–150 ms after the guide check. The panel updates in place, so the
  layout must not jump.
- **Prices** don't come from Path of Building: exchange prices are GGG's public hourly files, listings
  the official trade site's. Listings are always called asking prices; the app never says what an
  item is "worth".
- **Terminology:** follows PoE (prefix/suffix, tier, implicit, crafted, Full DPS, EHP, spell
  suppression, loadout, item set).
- **Not built yet:** account sign-in of its own (GGG app registration is closed). In Path of
  Exile 2, characters come from Path of Building's account import instead.

## Brand Commitments

- **Name:** PoEssential. Tagline: "The PoEssential companion for every exile."
- **Look:** the overlay and windows use Path of Exile's own visual language, which the user
  made binding: dark panels, gold frame lines and diamond ornaments, small-caps display type, and
  PoE item-rarity colours (rare yellow, unique orange, magic blue).
- **Disclaimer:** "This product isn't affiliated with or endorsed by Grinding Gear Games in any
  way." It must stay visible in the app (GGG requirement). Never use GGG logos or official-looking
  branding.

## Evidence on Hand

- Real PoB test builds in `importer/tests/fixtures/pob-testbuilds/`, and example items in
  `importer/examples/items/`.
- Self-test screenshots come from `electron . --self-test` (see `overlay/README.md`).
- No testimonials, user numbers or press exist; don't invent any.

## Product Principles

1. **Verdict first, detail second.** The answer to "keep or skip?" must land in about a second;
   numbers and reasons sit underneath.
2. **Never get in the way of the game.** No focus stealing, no accidental clicks reaching the
   game, quick to dismiss.
3. **Say why.** Every verdict or warning names its cause (the stat, the tier, the gem that loses
   its socket).
4. **Trust through PoB.** Numbers come from Path of Building and match what players see there.
5. **Stand on its own.** A stranger must be able to set it up and recover from errors without
   help.

## Accessibility & Inclusion

- Status never relies on colour alone: icons and +/− signs carry the meaning, for colour-blind
  players.
- Text must stay readable over any game scene at a glance: high contrast on dark panels.
