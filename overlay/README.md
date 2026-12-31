# PoEssential: the app

The PoEssential desktop app for Path of Exile 1 and 2. In game, hover an item and press **Ctrl+B**:
a PoE-styled panel shows how the item compares with your guide's item for that slot and what it
does to your character. The main window holds the guide, item targets, passive tree, guide gap,
patch impact and loot filter. It uses `../importer` for guides, stats and the matcher.

## Start it

Double-click **`start-overlay.cmd`**, or run `.\start-overlay.cmd` in this folder. It builds
everything and starts the app. On Linux: `npm run build:lua-runtime` once, then `npm start` (see
[DEVELOPING.md](../DEVELOPING.md#run-from-source-linux)).

- **Tray icon:** the app lives in the system tray as a gold diamond icon, bottom right near the
  clock. Windows may hide it under the **^** arrow. On Linux it's in the desktop's tray (GNOME needs
  the AppIndicator extension for one).
- **Tray menu:** Settings, Loadout, "Check item in clipboard" and Quit.
- **First start:** the **Build & Guide** window opens. Paste a pobb.in / poe.ninja / Maxroll
  link or a PoB code and click **Import**, then pick a loadout. Guides that don't link their sets
  open "Pick tree, items and skills myself", where you can also pick sets by character level.
- **In game:** PoE must run in **Windowed Fullscreen**. Hover an item and press **Ctrl+B**. Close
  the panel with **Esc**, by moving the mouse away, or by pressing Ctrl+B again.
- **Without the game:** copy an item's text and use **Check item in clipboard** (tray menu or
  settings window).
- **Change the hotkey:** click **Change** and press the keys you want. It refuses keys that
  clash with the game or that another program (e.g. Awakened PoE Trade) already uses.
- **Troubleshooting:** the **Status** section of the settings window shows whether PoE is
  detected, whether the hotkey is on, and what happened on the last press. Everything is also
  logged to `%APPDATA%\@poe-build-checker\overlay\overlay.log` (Linux: `~/.config/@poe-build-checker/overlay/`).
  For programs other than PoE only their file name is logged.

## Price check

Hover an item and press **Ctrl+G** (change or remove the key in Settings › Price check).
- **Items sold on the Currency Exchange** show their average price in the last full hour with trades,
  how many were traded, and seven days of prices, from GGG's public hourly files.
- **Uniques** show the ten cheapest listings straight away, by their own rolls when three or fewer can
  differ. **Rare and magic gear** opens with its best stats ticked, or can be searched **As a base
  item**, as normal gear always is; nothing is sent until you click **Search**.
- Each stat of rare and magic gear shows its **tier** and what that tier can roll. Every resistance has
  its own line, and **Total resistance** can be ticked to search by all of them together.
- Minimums start at the item's own values; the pop-up's heading and Settings can start them 10% or 20%
  below.
- Change a minimum with minus and plus, or click it and type: Enter searches, Esc cancels. The league
  and the price currency can be changed on the pop-up.
- **Trade** opens the same search in your browser. With live search off, that and the exchange prices
  still work.

Waits the trade site asks for are kept in `trade-limits.json`, and exchange hours in `price-hours`,
both in the app's settings folder.

## Your character's DPS / life / EHP (Path of Building)

Under **Characters** in the settings window you can keep several characters (yours, an alt, a
friend's) and switch between them there or from the tray menu (**Character**). Add one by:
- **A saved PoB build:** picked from the list of builds in Path of Building's default folder
  (`Documents\Path of Building\Builds`).
- **Open a PoB file:** any `.xml` build from any folder, e.g. one someone sent you.
- **A PoB code or link** (pobb.in, poe.ninja, Maxroll, pastebin…), including other people's
  characters.

Defaults and syncing:
- **First start:** with no character yet, the most recently saved build in PoB's folder is used
  automatically.
- **Kept in sync:** characters from a PoB file follow the file. Re-import your character in PoB
  (Import/Export → Import character) and save, and the overlay reloads it on the next item check.
  Characters from a code or link are a snapshot.

- **Stats:** DPS (Full DPS: every skill the build uses, or one skill picked under "DPS to compare"), DoT and hit DPS, life, ES, mana, EHP,
- **Stats:** DPS (Full DPS when the build uses it), DoT and hit DPS, life, ES, mana, EHP,
  resistances, suppression, block, armour, evasion and movement speed. Each shows before → after
  with the change; rows that don't change are greyed out.
- **Warnings:** a capped resistance dropping below cap, suppression under 100%, unmet
  Str/Dex/Int requirements (and which item or gem needs them), reservation over 100%, and the
  item not having the sockets or links for the gems you have in that slot.
- **Slot:** it uses the slot the guide check chose, with the other slots summarised underneath.

**How it works:**
- **No new runtime:** it runs **your installed Path of Building** (found in
  `%APPDATA%\Path of Building Community`) headless in a background process, using PoB's own
  `lua51.dll` (LuaJIT). Nothing extra is downloaded or compiled.
- **Same maths as PoB's tooltip:** it uses the "equipping this item will give you" calculation
  (`calcsTab:GetMiscCalculator()` with the item swapped into the slot).
- **Read-only:** PoB's files and settings are never written.
- **Speed:** starting PoB takes about 6 s and loading a character a few more, once, in the
  background. After that each item takes **about 30–150 ms**.

**Passive tree tab** (`src/renderer/tree.js`, `src/main/passiveTree.ts`): PoB's own tree
(node positions, links, stats) drawn on a canvas, for the guide build and the character. It runs
in a second PoB process, started when the tab or the tree window opens and stopped after five
idle minutes, so trying changes never touches the build the hotkey uses. A click allocates or
removes a passive with PoB's own pathing (`spec:AllocNode` / `DeallocNode`); hovering shows
what PoB's tooltip would (`GetMiscCalculator` with `addNodes` / `removeNodes`); "Compare side
by side" shows both trees and what the character would get from the guide's passives. A
Maxroll guide's leveling path (the planner's passive history, kept by the importer as each
spec's `poessentialOrder`, which PoB ignores) shows as numbered steps with a slider; while the
slider stops part way, the guide's later passives are hidden and its tree takes no clicks. The guide's loadout is picked in the
window's Guide menu, the same choice the overlay follows. PoE2's weapon
set passives follow PoB (`allocMode`): set I crimson, set II sky blue, set III violet (allocated
attribute passives take PoB's colours for Strength, Dexterity and Intelligence, read from
`spec.hashOverrides` by the bridge's `attributeNodes`; in a set, a dark gap parts their face from
the set's ring); "Clicks allocate to"
picks the set (`treeToggle(id, set)`, `treeHover(id, set)`) with PoB's rules (a set's path never
crosses the other set's passives; keystones, jewel sockets and ascendancy passives take normal
points), and PoB then calculates with that weapon set (`treeWeaponSet`), since a set's passives
only count while it's in use. The comparison passes the other tree's sets too. Nothing is
saved. While the app window is open, the tree the tab opens on is loaded ahead of time in the
background (`warmUp`: after an import, a loadout or character change, or when the window opens),
so the tab opens without the cold PoB start. Test it with real PoB: `--self-test --tree` (with
`--character` / `--guide`; add `--tree-warm` to load it the warmed-up way).

Files:
- `pob/bridge.lua`: the headless bridge, adapted from PoB's MIT-licensed
  `src/HeadlessWrapper.lua` v2.69.0.
- `pob/_SimpleGraphic.def.lua`: copied unchanged from PoB v2.69.0.
- `src/main/pob/`: the koffi Lua host, the child process, the engine client and the stat/warning
  logic (`impact.ts`, tested).

## How it works, and GGG's rules

| | |
|---|---|
| Hotkey | Registered only while the chosen game (`PathOfExile*.exe` with the window title "Path of Exile", or "Path of Exile 2" for PoE2) is the active window. This is checked about three times a second by reading the foreground window's title and process name. The other game is ignored: both use the same exe names. |
| Game | Picked at start in a small chooser (or `--game poe1` / `--game poe2`, or the remembered choice in `%APPDATA%\PoEssential\game.json`). Switching restarts the app. PoE1's settings, log and PoB engine stay in `%APPDATA%\PoEssential`; PoE2's are in its `poe2` subfolder. Tests and `--engine-check` take `--game poe2` too (PoE2 builds in `importer/tests/fixtures/pob-testbuilds-poe2`, items in `importer/examples/items-poe2`). |
| Item copy | One press sends exactly one **Ctrl+C** to the game (PoE2 copies the full text with tiers and affix names; no Alt, which would pin the tooltip), reads the item from the clipboard, and then puts back what you had copied before. Nothing is automated or repeated, and the game's memory and files are never touched. |
| Hideout | One press of the hideout key (**F5** by default) sends exactly one chat command: Enter, a paste of `/hideout`, Enter. GGG's [macro rules](https://www.pathofexile.com/developer/docs#policy) count a single chat command as one action. The clipboard is put back half a second later. |
| Overlay | Frameless, transparent, always on top, click-through and never focused, so the game keeps keyboard and mouse. It appears next to the cursor. |
| Data | Settings and the imported guide (its XML) are saved in `%APPDATA%\@poe-build-checker\overlay\settings.json`. Requests to GGG: the trade site's list of leagues, live price searches (undocumented addresses, only when you price a unique or search; can be switched off), and the Currency Exchange's public hourly files. These go without cookies or a login. Path of Exile 1 item pictures also come from GGG's web.poecdn.com. See [SECURITY.md](../SECURITY.md). |
| Disclaimer | Shown in the settings window and the tray menu: "This product isn't affiliated with or endorsed by Grinding Gear Games in any way." |

## For development

- `npm run build`: compiles `src/main` (TypeScript) into `dist/main`. The renderer
  (`src/renderer`) is plain HTML, CSS and JS.
- **Design preview.** `npm run preview` serves `src/renderer` with mock data (`preview/`) at
  http://localhost:5178: `settings.html` (`?game=poe1`, `?empty=1`, `?custom=1`, `?nochar=1`,
  `?pob=error`), `overlay.html?case=keep|skip|unique|loading|nopob|message` and `chooser.html`.
  `settings.html#tour` opens the tour. Use it to check layouts at any window size; it isn't part
  of the app.
- **The tour** (`src/renderer/tour.js`, `tour.css`): five screens, each a short video and a few
  sentences. It opens with the main window once per start until **Don't show this at start**
  is ticked in it (one choice for both games, kept in `game.json`), and any time from
  Settings › How it works › **Watch the tour**. Its character screen also opens by itself, from
  **How to add my character?** on the start screen and in the character menu. The videos are in
  `src/renderer/tour/<game>/` and are made by [`tour-videos/`](tour-videos/README.md) from the
  real windows, with HyperFrames. Full screen is the one permission the main window may ask for.
- **Self-test.** It sends no keys and doesn't touch your saved settings. It imports a guide,
  checks the items, saves screenshots of the overlay and the settings window, then exits.
  `--test-display <name or number>` opens its windows on that monitor (e.g. `P2425DE`), so a run
  stays off your main screen. Use absolute paths:
  ```powershell
  node_modules\electron\dist\electron.exe . --self-test --guide C:\path\guide.txt --item C:\path\item1.txt --item C:\path\item2.txt --shots C:\path\shots
  ```
- **Stack:** Electron 45. System calls (Windows: user32/kernel32; Linux: X11, XTest, XFixes) go
  through `koffi` 3, which needs no compiler (`src/main/platform/`).
  npm 11 blocks install scripts by default: koffi's is approved in `package.json` (`allowScripts`),
  and Electron's binary is fetched with `node node_modules\electron\install.js` (start-overlay.cmd
  does this).

## Not done yet

- **Official character sign-in:** waits for GGG to issue an app ID. Until then the character
  comes from PoB, with gear changes picked up when you re-pick it.
- **PoB extras:** jewel and cluster-jewel swaps aren't evaluated by PoB yet (they need tree
  re-calculation), and gem colours aren't checked, only links and socket counts.
- **Custom targets:** the Item Targets editor UI, Quick Setup window and auto-switching loadouts
  by level from Client.txt.
- **Releases:** an installer or auto-update, the app icon and bundled PoE-like fonts (it uses
  Georgia small caps for now).
