# PoEssential

**Hover an item. Press a key. Know if it's worth keeping.**

PoEssential is a small helper for **Path of Exile** and **Path of Exile 2**. It checks any item
against your build guide and shows what it would do to your character's damage, life and
defences. It all happens in game, right next to your cursor.

### [⬇ Download for Windows](https://github.com/andrius-burba-94/PoEssential/releases/latest/download/PoEssential-Setup.exe)

<sub>Windows 10 or 11 · [all versions](https://github.com/andrius-burba-94/PoEssential/releases)</sub>

![The in-game panel: a ring worth keeping, and a sword to skip](docs/in-game.png)

## How it works

1. **Add your guide.** Paste a link from pobb.in, poe.ninja, Maxroll, Mobalytics and friends, or
   a Path of Building code. In Path of Exile 2 you can also pick a guide from the game's own
   Build Planner.
2. **Add your character** from Path of Building (optional, but that's where the numbers come
   from). In Path of Exile 2, once Path of Building has imported your character from your account,
   PoEssential can import it again with its own Path of Building, so skills newer than yours
   come through.
3. **In game, hover an item and press `Ctrl+D`.** You get an answer: **Keep**, **Craft**,
   **Maybe** or **Skip**, and why.

## What you get

- **A straight answer.** Keep or skip, with the reason in one line.
- **Your guide's wishlist, checked.** Which stats the item has, which it's missing, and what
  you could add at the crafting bench.
- **Real numbers.** DPS, life and EHP before and after, calculated by Path of Building itself.
- **Your guide at a glance.** Every gear slot, flask, jewel and gem on one screen, laid out like
  your inventory, with the guide's other weapon sets (weapon swap, and Path of Exile 2's third set)
  one click away. The guide, its stage and your character are picked in one place at the top of
  the window.
- **Leveling to endgame.** Guides with several stages (campaign, early maps, endgame) just work.
- **Guides stay up to date.** A guide added from a link picks up the author's changes when you
  click **Check for updates**, and on its own every few hours. Maxroll and Mobalytics guides
  are checked only when you click, and **Open on Maxroll** (or Mobalytics, pobb.in…) takes you
  to the guide's page. Your picked stage and gear edits stay, and **Undo** puts the earlier
  version back.
- **Your rules, per slot.** Click a slot to change what counts as a good item there: must-have
  and nice-to-have stats, the base, or a specific unique. No guide? Make your own wishlist.
- **Passive tree.** Your character's and the guide's trees, side by side if you like, in the
  main window or a window of its own. Click passives to try changes and see what they do to your
  DPS, life and defences. Attribute passives show Path of Building's Strength, Dexterity and
  Intelligence colours. In Path of Exile 2, weapon set passives show in their set's colour (set I
  turquoise, set II pink, set III violet), and you can allocate into any set. Nothing is saved to
  your build. Maxroll guides bring their leveling path: step through the order the guide takes
  its passives in, on its tree or over yours.
- **Guide gap.** Why is your character weaker than the guide? Click **Guide gap** on the
  Home page (it opens inside the app, or in its own window): Path of Building tries each piece
  of the guide on your character, one at a time, and ranks what to fix first, by damage or by
  defence, with the guide's item or gem pictured. Each line shows its numbers, and which
  missing mods or gems matter most. The guide's own Path of Building settings (charges, enemy
  shocked…) are listed with what they're worth, and the comparison uses your settings on both.
  From a line: **Track in game** (when you check an item for that slot in game, the panel says which of the missing mods it has),
  **Trade search** (the official trade site, Instant Buyout in Path of Exile 1, in your league),
  a crafting bench hint when your item has room for a missing stat, and **Edit slot rule**.
- **Patch impact.** After Path of Building updates, click **Patch impact** on the Home page (inside the app, or in its own window): your build (or the
  guide's) runs in the old and the new version, and each change your build uses (a skill, an item
  base, a unique, a passive) is put back on its own to show what it does to your DPS, life and
  EHP. What's left, Path of Building's own calculation changes, is shown apart, with its release
  notes. When an update changes your numbers, PoEssential says so once, after you leave the game:
  a Windows notification, and the summary on the Patch impact button until you open it.
- **Loot filter.** Highlights your build's bases and uniques on top of the filter you already
  use, the weapons of every weapon set included. A preview shows how your drops will look on the
  ground before you create it. Pick extra bases from a list sorted by item level, choose how
  each kind of drop looks (colours, label size, beam, minimap icon, sound) and name the file.
- **Ready for Path of Exile 2 1.0.** The 1.0 passive tree and the new Duelist and Shadow
  classes, with their ascendancies.

![The main window: the guide's gear, flasks, charms, jewels and skill gems](docs/home.png)

![Item targets: pick a slot and decide what counts as a good item there](docs/item-targets.png)

![The passive tree: click passives to try changes, and Path of Building shows what they do](docs/passive-tree.png)

## Installing

1. [Download the installer](https://github.com/andrius-burba-94/PoEssential/releases/latest/download/PoEssential-Setup.exe)
   and run it.
2. Windows may say **"Windows protected your PC"** because the installer isn't signed yet.
   Click **More info**, then **Run anyway**.
3. Pick your game. A short tour (five clips, skippable) shows the basics when PoEssential
   starts, until you tick **Don't show this at start**; then add your guide, done. Watch it
   again any time in **Settings › How it works**.

**Updates:** when a new version is out, PoEssential asks before installing it: **Install now**,
**Not now** (installs when you close PoEssential), **Ask me later** or **Skip this version**.
You can also check any time in **Settings › General › Updates**. Running a newer installer
over an older version works too; your settings are kept.

Play the game in **windowed fullscreen**, or the panel can't show on top of it.

## Is it safe?

- **It only does what you'd do yourself.** One key press sends one item copy (`Ctrl+Alt+C`) to
  the game and reads the text. That's it.
- **Nothing reads the game's memory or files.**
- **Your builds stay on your PC.** Path of Building runs locally, and your build files are only
  read, never changed.
- **Item pictures and passive tree icons are downloaded once and saved on your PC**: Path of
  Exile 1's item pictures from GGG's own image server and its passive icons from
  [poedb.tw](https://poedb.tw), Path of Exile 2's from [poe2db.tw](https://poe2db.tw). You can turn
  them off in Settings.

## Open source

PoEssential is free and open source under the [MIT License](LICENSE). Found a bug or have an idea?
[Open an issue](https://github.com/andrius-burba-94/PoEssential/issues). Want to build it yourself
or poke around the code? Start with [DEVELOPING.md](DEVELOPING.md).

Built on the shoulders of:

- [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding) and its
  [PoE2 edition](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2): the numbers
- [RePoE](https://github.com/repoe-fork/repoe) and GGG's
  [PoE2 passive tree export](https://github.com/grindinggear/poe2-skilltree-export): game data
- [poe2db.tw](https://poe2db.tw) and [poedb.tw](https://poedb.tw): Path of Exile 2 item pictures,
  and the passive tree's icons
- [NeverSink's filters](https://github.com/NeverSinkDev/NeverSink-Filter): the loot filter base
- [Alegreya Sans](https://github.com/huertatipografica/Alegreya-Sans): the font

Licences and details: [importer/NOTICE.md](importer/NOTICE.md) and [overlay/NOTICE.md](overlay/NOTICE.md).
The installed app lists every library it ships in `THIRD-PARTY-NOTICES.md`.

---

<sub>This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</sub>
