# Price check: spec

**Status:** built (0.9.46). **Games:** PoE1 and PoE2. **Systems:** Windows and
Linux.

## Problem

A drop isn't for the player's build, but it might sell. To find out, they leave the game, open the
trade site and fill in the item by hand, or they run a second overlay. Mid-map, most throw it away
or hoard it. In the owner's 313 item checks, 259 were rares, so gear matters more than currency.

**Already there:** the hotkey, the item copy, the panel beside the cursor, the item reader, combined
life and resistance totals, trade site links, and the saved League and Status (Instant Buyout by
default). No guide or character is needed for a price.

## Decided

- **Design B, "Listings first":** stats, Search and Trade on top, the ten cheapest listings below.
- Rares and magic items wait for a click on Search. Which stats matter is a judgement, and a wrong
  guess gives a wrong price and uses up a limited number of searches.
- Exchange items list no live sellers or stock.
- Both games. PoE1's exchange feed was measured: 612 items in the current league over three hours,
  about 60 KB per hourly file.
- In PoE1, prices are shown in and converted to chaos instead of exalted.
- Live search is on from the start, with an off switch in Settings.
- The owner accepts the undocumented trade endpoints, search limits that may be shared with the
  player's browser, and having no registered app ID.

## What the player does and sees

1. They hover an item and press the price key, **Ctrl+G** by default. *Assumption, to check in game:
   neither game uses it.* The key can be changed or removed in Settings.
2. The pop-up opens beside the cursor. Only one of the two pop-ups is open at a time. It always names
   the item and the league, and always has a **Trade** button, which opens the same search on the
   official site in the browser.
3. What comes next depends on the item:

| Item | On the key press | What it shows |
|---|---|---|
| Sold on the Currency Exchange | The price, with no click | Average price and the hour it's from, how many were traded that hour ("344 traded per hour"), 7-day change with a small graph (one sampled hour per day, or since the league began) |
| Unique | One live search by name | The ten cheapest listings. Its rolls are ticked when three or fewer can differ between copies, else listed unticked ("any rolls"). Numbers that are the same on every copy are left out (PoE2, whose uniques are in the data) |
| Rare or magic gear, jewels | The stats, some ticked. **No search is sent until they search** | Then the ten cheapest listings |
| Anything else | No search is sent | "PoEssential can't price this kind of item yet", and Trade |

**As a base item.** Rare and magic gear can also be searched as a base to craft on: the same base with
at least its item level (82 is enough in PoE2, 81 for wands and staves, 86 in PoE1), quality above 20%,
extra rune sockets and any fractured stat. Normal gear is always searched that way, among normal items.

"Anything else" is gems, maps and waystones that aren't on the exchange, PoE1 cluster
jewels, and unidentified items ("Identify it first"). A key press may also fetch the hourly exchange
data and the league list. Neither request says which item it's for.

**Which stats of a rare are ticked.** At most four, in this order. *Assumption: a starting rule, to
adjust once the owner has tried it.*
1. A weapon's DPS, when a line on the weapon raises it (so not on wands and caster staves). It
   replaces the separate damage lines.
2. Total life, when its line is in its best three tiers or two lines add up to it.
3. Any other stat in its best three tiers, best tier first. Stats with three tiers or fewer are left
   unticked, because every roll would qualify.

**Resistances** (owner's choice, 29 December 2026). Fire, cold, lightning and chaos each have their own
row, with an implicit added in. A line that gives several, such as "to all Elemental Resistances",
keeps its own. **Total resistance** adds all of them up, chaos included, and is never ticked from the
start. It is left out when the item has only one resistance. Lines added by runes aren't counted.

**Tiers** (owner's choice, 29 December 2026). A rare or magic item's stats are listed one to a line,
each with its tier and what that tier can roll ("T3 31–35%"). They come from the game's text, or from
the roll and the base when the text has none. Two affixes in one row show both tiers and no range
("T1 + T2"). Runes, implicits, bench crafts, DPS and total resistance have no tier.

- **Minimum:** the item's own value (owner's choice, 28 December 2026). The pop-up's heading says so,
  and there the player can also start 10% or 20% below it, rounded down; Settings has the same choice.
  Values under 10, such as +3 to skill levels, stay as they are. A stat that isn't ticked shows the
  item's own value. When nothing matches, the pop-up suggests starting 10% below.
- **Lines with two numbers** (owner's choice, 30 December 2026). "Adds 7 to 10 Physical Damage to
  Attacks" is shown as the game writes it, and its minimum as "avg 8.5": the trade site compares the
  average of the two.
- **Item type:** any item of that type ("any ring"). "Only this base" can be ticked.
- **Corrupted or mirrored:** the search asks for the same state as the item. A PoE1 item with six
  links is searched with six links.
- **Not ticked:** lines added by runes. Lines the app can't search are marked as such.
- **Nothing qualifies:** "No high rolls to search by. Tick a stat to search."

**Typing a minimum.** A minimum is changed with minus and plus, or typed. After a click into a field,
the number keys, Backspace, Enter and Esc go to the pop-up, and the field and frame show it. The game
stays the active window throughout. Enter searches. Esc leaves the field, and a second Esc closes the
pop-up. Moving the mouse off the pop-up also ends typing at once, so flask keys never stay caught in a
fight, and the pop-up then closes like the item check. Clicking in the game closes it.

**League and currency.** Both can be changed in the pop-up and in Settings, and both places show the
same saved choice. The league is also the one Item targets and Guide gap search in. It looks quiet in
the pop-up, but clearly clickable. The currency choice is for listings: any currency (default), or
only those priced in exalted, chaos or divine.

**After a change** to a stat, the league or the currency, the old listings stay but are shown as out
of date until the player searches again. Nothing is sent by itself. An exchange price has no search,
so it switches league at once from the data already there.

**Prices in other currencies** also show their value in exalted (chaos in PoE1), in a column of their
own, so the ten can be compared at a glance. The rate is the exchange feed's latest hourly average.
Without one, prices are shown as listed, and the pop-up says there is no exchange rate. Listings keep
the trade site's order.

**What a divine buys** (owner's request, 2 January 2027). Under the item's name, every price check
says "1 divine = 346 exalted or 20.6 chaos" and the hour it's from (chaos first in PoE1), for the league
picked. It's the exchange feed's average from the newest hour under a day old, so a key press on any item
may download the last full hour. Without one: "There is no divine rate right now." Rates in this line
aren't repeated under the listings. An exchange item also gets a row at the same hour's rate: "1 divine
buys 349", or "In divine 2.5 divine" once it costs one or more. The three orbs don't, the line has them.

**Colour** makes the price the first thing the eye finds. It also marks the 7-day change and graph
(up or down), out-of-date listings and warnings. Each also has a sign, icon or words.

**Saying honestly what a price is.** Exchange: "Average price 0.99 exalted, 14:00 to 15:00". Listings
are only what sellers ask: "Cheapest asking price: 5 exalted. 38 listed." Under it: "Asking prices,
not sales. It may sell for less." Each listing shows its price and age. A unique searched without
rolls adds "any rolls". The pop-up never says what an item is "worth" and never turns listings into
one estimate.

### When it goes wrong

| Case | What the player sees (Trade stays). With listings already on show, a short line beside Trade says it, so nothing moves |
|---|---|
| No listings | "No listings match all 4 stats. Untick one or lower a minimum." With a currency picked, it also suggests any currency. Never "worthless" |
| One to four listings | The listings, with "Only 2 listings, so this is a rough guide" |
| No exchange trades in the last full hour | The latest of the last six hours that has some, named. If none: "No trades in the last six hours" |
| Slow | The pop-up is already open and says it's searching. After 8 seconds: "The trade site didn't answer", and Search again |
| Too many searches | "Too many searches for now. You can search again in 45 seconds.", counting down. Search is off until then |
| Refused or blocked | "The trade site refused the search. Use Trade to open it in your browser." Search says when it can be used again, also after a restart. Until a search works, uniques wait for a click too |
| Offline | A search: "Couldn't reach the trade site.", since the site may be down too. An exchange price: "Couldn't load the exchange's prices.", or a saved price with its hour |
| Wrong league | The league is on every pop-up and can be changed there. If none is known, the pop-up asks for one, or says it couldn't load the leagues when there is no connection |
| Live search switched off | Exchange prices as usual. Gear shows its stats and Trade, with no Search |

The app never retries by itself and never works around the site's bot protection.

**Settings** gets a Price check section: the key, live search on or off with a sentence on what is
sent and where, the league and the currency. **Hotkey help** covers both keys and gets **Price the
item in my clipboard**.

## Done when

Checked without the live trade site, using recorded or made-up answers, in both games:

1. The price key opens the pop-up on an item with no guide and no character set up.
2. Over ten presses on the owner's PC, the typical time from key press to pop-up is under 100 ms,
   and the pop-up never waits for the network to open.
3. One press sends one Ctrl+C, reads the clipboard the same way as the item check and puts the old
   content back.
4. An exchange item shows average price, hour, number traded and 7-day change, and no live search is
   sent. It never looks back more than six hours for the price.
5. A unique sends one search on the key press. A rare sends none until the player searches. One
   search asks for ten listings at most.
6. For seven agreed test rares (attack weapon, caster weapon, body armour, boots, ring, jewel, and one
   with only low rolls), the ticked stats and minimums are exactly what the rules above give.
7. Changing a stat, a minimum, the league or the currency marks the listings as out of date and sends
   no search. The next search and the Trade link both use the change.
8. The game stays the active window the whole time: opening the pop-up, ticking stats, minus and plus,
   and typing.
9. Number keys typed into a field don't act in the game. After Enter, Esc or moving the mouse away,
   they work in the game again without a click. Checked on Windows and Linux.
10. The league and currency picked in the pop-up show in Settings, the other way round too, and both
    are kept after a restart.
11. A listing in another currency shows its price as listed and its exalted value at the feed's rate.
    Without a rate it shows only the listed price and says so.
12. Every screen with listings says they are asking prices. No text says what the item is worth.
13. Every case in the "goes wrong" table shows its message, and a stranger can tell what to do next.
14. During a wait the site asked for, or the cool-down after a refusal, no search goes out, whatever
    is pressed or clicked, also after a restart. None is sent by itself when the wait ends.
15. With live search off, no search or listing request is sent for any item.
16. All requests, the league list included, carry the app's name and version, and no cookies or
    login. With no key press or click, no price or listing request is sent in 30 minutes of play.
17. Pricing the same item again within 5 minutes, with the same choices, shows the earlier answer and
    its age without a new request. Search asks again, unless the player only went back to earlier choices.
18. The price key can't be set to the item check's key. If another program holds the price key,
    Settings says so and the item check still works.
19. The item check looks and behaves as before.
20. The pop-up matches design B, is readable over a bright map and needs no scrolling at 1080p. In
    greyscale, every state can still be told apart.
21. The documents below are updated in the same release.

**For the owner to try in game,** in each game:

- A. A currency item: is the price close to the in-game exchange?
- B. A common unique: do listings appear, and does Trade show the same ones?
- C. Five rares: are the ticked stats the ones you'd have picked?
- D. Type a minimum and press Enter: do results come, and can you move at once without clicking?
- E. Change the league and the currency, and search: do the listings fit?
- F. Several searches in a row, until the wait message shows: does it work again afterwards?
- G. Ctrl+G does nothing else in the game, in a map, in town and with the stash open.

If B fails because the site refuses the app, exchange prices and Trade can still ship, with live
search left out.

## Documents and texts that must change

- **`PRODUCT.md`** says the app "follows GGG's third-party rules", and **`SECURITY.md`** counts
  breaking those rules as a security problem. Live search uses addresses GGG's documents rule out,
  so both must say so plainly. One action per key press and no memory reading still hold.
  `PRODUCT.md` also needs the second hotkey, the pop-up, that prices don't come from PoB.
- **`docs/research-notes.md`** (sections 1, 2 and 3.4: "don't call it from the app"): record the
  owner's decision, its date and its conditions.
- **`docs/spec-guide-gap.md`**: "The app itself never calls the trade API" (section 7) and the
  prices line (section 9). Prices per gap stay out.
- **`docs/features.md`**, **`README.md`** (features and "Is it safe?"), **`overlay/README.md`** ("No GGG
  API calls are made yet" is already untrue: the league list is one), and **How it works** in Settings:
  what is sent, where and when.
- **A new dated security review** of the new requests, the answers they bring in, and a pop-up that
  takes clicks and typing. The older reports stay as they are. Code comments that say the app never
  calls the trade site's API need correcting.

## Not now

- Seller names, whispers, buying, or stock.
- An estimated value, or a price in the item check panel.
- A price for gems, maps, waystones, cluster jewels and unidentified items.
- PoE1 influences as search options, and loosening a search by itself when nothing matches.
- Wiki and poedb links, price history of gear, price alerts, stash pricing, prices in Guide gap.
