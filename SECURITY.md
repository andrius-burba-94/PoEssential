# Security

## Reporting a problem

Please report security problems privately, not in a public issue: on this repository's
**Security** tab, choose **Report a vulnerability**. Say what's affected, how to reproduce it
(a build code, guide link, item text or file helps most) and what it lets someone do.

You'll get an answer within a week. Fixes ship as a normal update, and the report is credited in
the release notes unless you'd rather not be named.

## Supported versions

Only the latest release gets fixes. The app offers updates itself, so please check that a
problem still happens on the latest version first.

## What counts

PoEssential reads things other people make: build codes and links, guide pages, Build Planner
files, item text and loot filters. Problems worth reporting include:

- a shared build, guide or item that runs code, reads or writes files, reaches the network, or
  freezes or crashes the app (also at every start, once saved);
- a way around the app's window protections (sandbox, Content-Security-Policy, the checks on
  messages between windows), or past the Path of Building sandbox (`overlay/pob/bridge.lua`);
- a way to get an update, or a Path of Building version, onto players' PCs that wasn't approved;
- anything that sends players' data anywhere other than described below, or that breaks Grinding
  Gear Games' rules for third-party tools (one action per key press, no memory reading). The price
  check's live search is a known exception, described below.

## What the price check sends

- **To pathofexile.com,** when you price a unique or press Search: the item's name (uniques), the
  ticked stats and their minimums, its type or base (as a base item also its item level, quality
  and rune sockets), its rarity, whether it's corrupted, mirrored or six-linked, the league, the currency and the listing status. Also a request for the list of
  leagues, which doesn't say which item it's for.
- **To web.poecdn.com:** requests for the Currency Exchange's public hourly files. They don't say
  which item it's for.
- **Pictures** of three orbs, downloaded once from the same place as item pictures, unless those are
  switched off.

Trade site and exchange requests carry PoEssential's name and version and no cookies, login, account
or character. Like any web request, they show your IP address and the app's language. Sellers' names
aren't read or saved. Live search can be switched off in Settings › Price check.

**Live search uses trade site addresses that Grinding Gear Games doesn't document for apps, and its
developer rules advise against that.** PoEssential follows the site's wait times, never retries by
itself and doesn't work around its bot protection.

While you type a minimum on the pop-up, the number keys, `.`, `,`, Backspace and Enter are caught so
they don't reach the game. They aren't logged. Any way to keep them caught, or to catch other keys, is
worth reporting.

## What a problem report includes

**Report a problem** in Settings opens a GitHub issue in your browser with the details filled in. The
app doesn't send it: nothing is posted until you submit it there. The details are the versions of
PoEssential, your system and Path of Building, which game, whether the hotkeys are on, and what the
last press did (with the item's name). The window shows them first.

The log is only added if you press **Copy log** and paste it. Folders, link addresses, your user name,
and character and guide names are taken out of it, and of the details. Anything private that's left in
is worth reporting.

## Earlier reviews

Reviews so far, and what they changed, are in [`security-audit/`](security-audit/).
