# Security audit, 2026-12-28: the price check

Scope: the price check on branch `price-check`, before its first commit (on top of `c6812f7`, version
0.9.40): the pop-up's new channel, typing, requests to pathofexile.com and web.poecdn.com, saved
files, the Trade link and the texts about them. Nothing was changed while auditing.

## Method

One reviewer. Code read in full for those parts; the existing tests run (178, none failing); Electron
45 without windows against a made-up local server (cookies, redirects, compressed answers, stalled
answers); odd values sent to the pop-up's actions, item reader, saved files and trade links. The live
trade site was not contacted.

## Verdict

**Safe to release once L1 and L4 are fixed** (they are, see "Applied"). Nothing Critical, High or
Medium. Requests carry the app's name and no cookies, and don't follow redirects. Only
pathofexile.com trade links can be opened. Outside text is only shown as text. The pop-up can send
only row numbers, minimums and places in lists (and, since the audit, "stats" or "base").

One statement in the 2026-12-19 report no longer holds: the app now contacts pathofexile.com itself,
not only through the browser. Live search uses addresses GGG doesn't document for apps, which the
owner accepted on 2026-12-28 (`docs/spec-price-check.md`).

## Findings

| # | Severity | Finding | Fix |
|---|---|---|---|
| L1 | Low | Number keys stay caught when the player switches programs after opening the pop-up from Settings | End typing whenever the program in front changes |
| L2 | Low | The league list has no size limit: 306 KB unpacked to about 660 MB of memory | Read at most 1 MB |
| L3 | Low | A picture's size is checked after unpacking: 0.6 MB became about 1.3 GB of memory | Stop reading at 2 MB |
| L4 | Low | Settings doesn't mention the orb pictures or the caught keys | Complete the texts |
| L5 | Low | Found when checking the fixes: with no league known, the league list was asked for again on every press after 10 seconds, whatever wait the site had asked for | After an error from the site, wait at least 10 minutes, or as long as it asks |

Info: many entries for one item in an hourly file were added slowly (50,000 took about 7 s); only
GGG's server could send that.

## Applied

All five, and the slow entries, in the same change as the price check, each with a test where one is
possible without the app.

## Not checked

The live trade site's answers and limits; typing in the real game or on Linux; a PC with a proxy; the
installed build.
