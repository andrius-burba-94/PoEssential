# Guide gap report: spec

**Status:** built: the report in 0.9.6, the line actions (section 7) in 0.9.7. **Games:** PoE1 and PoE2.

## 1. The problem

The question guide followers ask most often is: *"Why is my character so much weaker than the
guide?"* The usual forum answer is "load both into Path of Building and compare them line by
line". That takes an hour, and you need to know PoB well.

No tool we found ranks the differences by what they cost. PoEssential already has everything
needed: the guide and its stages, the player's character, the player's own PoB, and the item and
passive tree what-if calls.

**The report answers one question: what should I fix first, and how much will it give me?**

## 2. Decisions

| Topic | Decision |
|---|---|
| Direction | **Add to your character.** Put one guide piece (item, skill setup or passive group) into the character at a time and measure the gain. |
| PoB settings | **Show them first.** List what the guide's numbers assume (enemy shocked, charges, flasks…), with what each is worth. Then compare everything with the **player's settings on both builds**. |
| Gear detail | **One line per slot.** Hovering shows which missing guide mods carry most of the gain. |
| Passives | **Grouped by notable or keystone**, with the small passives on the way to it. |
| Ranking | **Damage and Defence tabs.** No weighting between them. |
| Guide stage | **The stage picked at the top of the window**, with a hint when the character's level fits another stage better. |
| Line actions | Hunt target, trade search, mark as skipped, craft hint, edit slot rule. Gaps that close move to "Closed since last time". |
| Placement | **Its own window**, opened from a button on Home. It looks and works like the patch impact window ([spec-patch-impact.md](spec-patch-impact.md)). |

## 3. Inputs

- **Character:** the one picked at the top of the main window (a saved PoB build, a PoB file, a
  code, or a PoE2 account import), with its own PoB settings (config set).
- **Guide stage:** the picked guide and stage, with its item set, skill set, tree and config set.
- **How fresh the character is.** The report is only as good as the character data. The header
  says how old it is ("Character data from 3 h ago") and has a **Refresh** button:
  - PoB file: read the file again.
  - Account import (PoE2): import again with our PoB.
  - Pasted code: ask for a new code.

  *Proposed default, not yet confirmed.*

## 4. What the window shows

Top to bottom:

1. **Header.** Character name and level, against guide name and stage. Three totals, each as
   "yours → guide (with your settings)": Full DPS, Life (or ES), EHP.
   - Stage hint, when it applies: "You're level 92: compare with *Endgame*?" (one click).
2. **"The guide's numbers assume"** (PoB settings). Each config option the guide sets
   differently from the character, with the share of the guide's DPS or EHP it's worth:
   "Enemy is shocked: +22% DPS", "3 frenzy charges: +15% DPS". The guide's own totals are
   shown, so the player can see where "the guide says 4M DPS" came from. Options worth under 1%
   are folded into "N more small differences".
3. **Tabs: Damage | Defence.** The ranked list of gaps (section 5), biggest first.
   - Last line: **"Other"**, the part of the total gap the lines don't explain (changes
     interact, so the lines don't add up exactly). Hover explains this in one sentence.
4. **Closed since last time.** Gaps that were on the list in the previous report and are now
   closed, with what they were worth then: "Gloves: closed (+12% DPS)". Collapsed when empty.
5. **Skipped.** Lines the player marked as skipped, collapsed, with **Show again**.

Each line: what differs, then the number for the active tab ("+31% DPS", "+640 Life /
+9% EHP"). Hovering shows PoB's before and after for every stat that changes, the same rows the
in-game panel uses. Status never relies on colour alone: signs and icons carry it.

## 5. The kinds of gaps

| Kind | One line per | Example | Hover adds |
|---|---|---|---|
| Gear | slot (weapons of every weapon set, armour, jewellery) | "Gloves: +31% DPS" | the missing guide mods ranked by their share (5.2) |
| Jewels | jewel socket the guide fills | "Jewel (Witch start): +6% DPS" | the same as gear |
| Flasks and charms | slot | "Flask 3: Diamond Flask, +9% DPS" | |
| Skill setups | skill group, matched by its active skill | "Fireball setup: +18% DPS" | each gem difference with its own number: missing support, gem level, quality |
| Missing skill groups | group the character doesn't have (auras, heralds, curses…) | "Add Wrath: +11% DPS" | the guide's gems for it |
| Passives | notable, keystone or jewel socket, with the small passives on the way | "Ancestral Might + 3 on the way: +8% DPS" | the passives, and "needs 4 points (you have 2 unspent)" |
| Small passives | everything left that isn't on a notable's path | "9 other small passives: +3%" | the list |
| Ascendancy | missing ascendancy notable | "Ascendancy: Bastion of Hope: +14% EHP" | |

PoE1 extras that count as their own lines when they differ: masteries (with their notable),
Pantheon, Bandit. Lines worth under 1% on both tabs are left out, and their sum goes into
"Other".

## 6. How the numbers are worked out

All numbers come from the player's PoB (the managed engine), in **its own PoB process**, the way
the passive tree window already runs, so the in-game panel is never blocked.

### 6.1 Baselines

- **B** = the character with the character's settings.
- **G** = the guide stage with the **character's** settings (the fair target).
- **Total gap** = G − B, per stat. This is the number in the header.
- The guide with its own settings is calculated too, for section 4.2 only.

### 6.2 Gear lines

- For each slot where the guide's item differs, swap the guide's item into the character with
  the misc calculator (`calcFunc({ repSlotName, repItem })`, as `bridge.compare` does). The
  gain is that result minus B.
- **Mods on hover.** For each guide mod the character's item lacks (the Keep/Skip check
  already works these out), add just that mod line to the character's own item text, re-read
  the item and calculate. When the item has no open prefix or suffix for it, the hover says so
  ("needs an open suffix") and the number is still shown.
- Same unique in both: no line, unless the guide's variant or rolls differ enough to matter.

### 6.3 Skill setups

New bridge call. Match the character's skill groups to the guide's by active skill. For each
difference, change the group in place (swap or add the support, set level or quality),
recalculate, record, and restore. Groups the character doesn't have at all are added whole.

When the character's main skill isn't the guide's, damage lines use the guide's skill if the
character has it, and otherwise the header says so: "Your main skill is Spark, the guide's is
Arc: damage gaps can't be compared."

### 6.4 Passives

- **Missing passives** = the guide's allocated passives the character doesn't have.
- **Groups.** Each missing notable, keystone or jewel socket gets the missing small passives
  on the shortest path that joins it to the character's tree through the guide's passives.
  Small passives left over form the "other small passives" line.
- **Numbers.** `treeWhatIf` with `addNodes` for the group (weapon set passives keep the guide's
  set, which treeWhatIf already handles).
- **Points.** The hover says how many points the group needs, against the character's unspent
  points. Passives the character has and the guide doesn't are not lines (the report is about
  adding). The passives section ends with "You have 12 passives the guide doesn't take:
  **Compare trees**", which opens the side-by-side tree view.

### 6.5 PoB settings (section 4.2)

Compare the two config sets option by option. For each option that differs, calculate the
guide with that option set to the character's value. The difference is what the guide's
numbers owe to that assumption.

### 6.6 Speed

About 20 to 60 calculations per report, at roughly 50 to 150 ms each. Lines appear as they
finish, largest first once all are in. Results are cached by (character hash, guide hash,
stage, settings), so opening the window again is instant until something changes.

## 7. Line actions

Each shows only where it applies, as a small icon button with a tooltip, revealed on row hover.

| Action | On | What it does |
|---|---|---|
| **Track in game** (was "Hunt this") | gear, flasks | Marks the slot as tracked (one per slot; the code calls it a hunt). The detail panel says in words what that does. The in-game panel then adds "Closes a gap you're tracking (Belt, +22% EHP)" to items that have the stats the character's item lacks (or the guide's unique), or "Has 1 of 2 mods you're tracking". One click again stops hunting; a hunt ends when its gap closes. The loot filter is left alone: the slot's base already lights up there, and unidentified drops show no mods. |
| **Trade search** | gear, jewels, uniques | Opens the official trade site in the browser: a unique by name, or the guide's base with the stats the character's item lacks or rolls lower (must-haves first, at most four) at the guide's minimums. Both games search Instant Buyout unless the player picks another Status (the trade site's five, shared with Item targets). The league is the current one unless the player picks another. Guide gap itself never searches the trade site; only the [price check](spec-price-check.md) does. |
| **Skip** | every line | Moves the line to "Skipped" (for example a mirror-tier item the player won't chase). Stored per character and guide. |
| **Craft hint** | gear, PoE1 only | Only when the character's item has an open prefix or suffix and a missing key mod is on the crafting bench: "Craft '+1 to Maximum Frenzy Charges' on your gloves (open suffix)". PoE2 has no crafting bench, so no hint there. |
| **Edit slot rule** | gear, jewels, flasks | Opens the Item targets tab on that slot. |

**Closed since last time** needs no button. The last report per (character, guide, stage) is
stored. When a new report runs, every line that was over 1% and now isn't moves to the closed
list, with the number it had before.

## 8. Edge cases

- **No character:** the Home button is disabled with the reason ("Add your character first").
- **No PoB numbers** (engine missing or failing): the window says so and offers Settings.
- **The guide stage leaves a slot empty:** no line for it.
- **Different class or ascendancy:** ascendancy lines are left out, with a note.
- **Guide items above the character's level:** the line shows "needs level 68".
- **Huge gaps** (a level 40 character against an endgame stage): the stage hint shows first.
- **Weapons that come in pairs.** When the guide uses a two-handed weapon and the character a
  one-hander and a shield (or the other way round), both weapon slots are swapped together as
  one "Weapons" line. Each weapon set is its own line.
- **Jewel sockets the character hasn't reached.** A jewel line needs the socket allocated. If it
  isn't, the jewel is folded into that socket's passive group line ("Jewel socket + jewel + 2
  on the way").

## 9. Not in the first version

- Prices or cost per gap, and "best gain per divine". The [price check](spec-price-check.md) prices one item at a time; pricing every gap would need many searches.
- Respec planning (which of your passives to refund).
- Timeless jewels and PoE1 cluster jewel trees beyond treating the jewel as an item.

## 10. To check before building

1. **Skill setup edits.** Can a socket group's gem list be changed and restored in place
   without reloading the build? Check `SkillsTab` and `ProcessSocketGroup` in both PoB repos.
2. **Config what-ifs.** The cheapest way to recalculate with one config option changed
   (`configTab.input`, then `BuildModList`, then restore) without disturbing the loaded build.
3. **Trade links.** Checked for PoE1 (`/trade/search/<league>?q=<json>` opens a ready search,
   2026-12-19). PoE2's (`/trade2/search/poe2/<league>`) and its Instant Buyout option aren't
   checked yet.
4. **Loot filter "hunted" style.** Checked: not worth it. Rare mods can't be seen on
   unidentified drops, and the slot's base already lights up as a build base, so Track in game
   stays in the in-game panel.

## 11. Build order

1. Bridge calls: skill setup what-if, config what-if, and a batch call that returns many
   results in one round trip.
2. The report engine in the main process: baselines, gap lines, grouping, caching. Pure parts
   (grouping, ranking, "Other", closed gaps) get unit tests without PoB, like `impact.ts`.
3. The window: header, settings section, tabs, hover cards.
4. Line actions, then closed-gap tracking.
