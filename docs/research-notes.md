# PoE1 Build Item Checker: research and requirements

Goal: press a hotkey while hovering an item in PoE1 and get an overlay that shows how the item
compares to the item your guide/PoB suggests for that slot. Which guide stats it has, how close
the values are, and (optionally) the DPS/EHP change.

Researched 2026-12-04. Repo stats are as seen on GitHub that day.

---

## 1. Existing projects

### Closest matches (item vs. build)

| Project | Game | How it works | Guide/PoB as target? | Stack / License | Notes |
|---|---|---|---|---|---|
| [ets-public/poe2-upgrade-checker](https://github.com/ets-public/poe2-upgrade-checker) | PoE2 + **PoE1 (beta, since 0.5.1)** | F2 on item → one Ctrl+C → swaps the item into the build in **headless PoB** and compares Full DPS / EHP / resists | **Yes**: pobb.in links/codes, guide `.build` files | Electron + LuaJIT + C# `pobhost.exe`, **GPL-3.0**, ~49★ | Closest existing tool. Bundles a pinned, unmodified PoB (`tools/get-pob.js`). Popup near cursor + always-on-top window. Needs Windowed Fullscreen. |
| [VanderoSkyo/PoE-Assistant](https://github.com/VanderoSkyo/PoE-Assistant) | **PoE1** | Ctrl+C → runs real PoB calc in embedded LuaJIT (Python `lupa`) | No, only your own public character | Python, MIT, early alpha | Good reference for embedding PoB from Python and auto-updating PoB (`pob_updater.py`). |
| [VolatilePulse/PoB-Item-Tester](https://github.com/VolatilePulse/PoB-Item-Tester) | PoE1 | Copy item, then Ctrl+Win+C → PoB item preview with stat changes | No, your own character | AutoHotkey + Lua, MIT, ~107★ | Older but proven. Also a "DPS trade search" helper. |
| [arewoz/ExileLens](https://github.com/arewoz/ExileLens) | PoE2 only | Shift+C → PoB2 calc → upgrade/downgrade/sidegrade/uncertain verdict | Own local PoB2 build file | Python + PySide6 overlay, MIT | Useful UI reference (verdict + uncertainty). |
| [AnarKits/Rook](https://github.com/AnarKits/Rook) | PoE2 only | Compare tab with a per-item verdict, using PoB saved totals | Own builds | | Lets you mark "I'm wearing this" from copied items when PoB isn't available. |

**Gap none of them fill:** a "guide checklist" view. They answer "is this better for my build
(DPS/EHP)?", not "does this match what the guide says: which suggested mods are present, at what
tier/value, what's missing?" That is the gap this project covers. Doing it with static stat
matching is also much lighter than running PoB.

### Building blocks (reuse these)

| Project | What to take from it |
|---|---|
| [SnosMe/awakened-poe-trade](https://github.com/SnosMe/awakened-poe-trade) (MIT, TypeScript/Electron/Vue) | The best PoE1 **item text parser**, mapping mod lines to trade stat IDs, **overlay window** handling, global hotkeys, clipboard capture and restore, PoE window detection. Forking it and adding a "Build" widget is probably the fastest path. |
| [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding) | Build format, item DB, calc engine (`HeadlessWrapper.lua`), and the Trader feature's stat-weight logic. |
| [juddisjudd/pob-mcp](https://raw.githubusercontent.com/juddisjudd/pob-mcp/HEAD/README.md) (MIT, PoE2) | A clean **headless PoB bridge**: luajit subprocess running a fork of `HeadlessWrapper.lua` over JSON-RPC on stdio. Has `equip_item_raw` (raw item text into a slot, returns new stats) and `load_build` from pobb.in, poe.ninja, pastebin, maxroll and others. Same pattern works for PoE1 PoB. |
| [ElyelxD/Exile-Build-PoE](https://github.com/ElyelxD/Exile-Build-PoE) (GPL-3.0, Electron/React/TS) | PoB import from pobb.in, pastebin, raw code and XML, plus a build-progress overlay (gems/tree/gear). No item comparison. |
| [PathPilot](https://maex-z9.github.io/PathPilotWebsite/) (MIT, C#/.NET/Avalonia) | The same idea in .NET: PoB import plus a click-through overlay. Build comparison is only "planned". |
| [repoe-fork/repoe](https://github.com/repoe-fork/repoe) ([hosted JSON](https://repoe-fork.github.io/)) | Game data: `mods.json` (tiers, ranges, spawn weights), `stats.json`, `base_items.json`, `uniques.json`, stat translations. Needed for tier and "max roll" info. |
| Trade stats endpoint `https://www.pathofexile.com/api/trade/data/stats` | Canonical list of stat IDs with text templates, e.g. `{"id":"explicit.stat_3299347043","text":"+# to maximum Life"}`. A useful reference for stat IDs, but **not part of GGG's developer docs**, so don't call it from the app (3.4). Use bundled RePoE-derived data instead. |
| Other overlays for reference: [Sidekick](https://github.com/Sidekick-Poe/Sidekick) (C#), [PoE-Overlay Community Fork](https://github.com/wratho/PoE-Overlay-Community-Fork), Lailloken UI (AHK, item-info and leveling tracker), exile-leveling (PoB-driven leveling web app) | |

---

## 2. Constraints you have to design around

From GGG's [developer docs / third-party policy](https://www.pathofexile.com/developer/docs):

- **No true "on hover".** "Reading from the screen or clipboard may only be performed once per
  manual key press." Automatic triggers (timers, polling, screen reading/OCR) are not allowed.
  So it has to be **hover + hotkey**, the same as APT's Ctrl+D.
- **One set action per macro invocation.** Sending a single Ctrl+C or Ctrl+Alt+C per hotkey press
  is fine.
- **No memory reading, packet sniffing or game-file modification.** Breaking this means account
  termination.
- Public apps must say they're **not affiliated with or endorsed by Grinding Gear Games**.
- **Only documented endpoints.** GGG's docs: "It is against our Terms of Use (section 7i) to
  reverse-engineer endpoints outside of this documentation." So **no**
  `character-window/get-items`, `get-passive-skills`, and no POESESSID. PoB itself still uses
  those for account-name import, so we can't copy that path. Character data comes only from the
  official OAuth API (3.6).
  **Exception, decided by the owner on 28 December 2026:** the price check
  ([spec](spec-price-check.md)) searches `/api/trade2` and `/api/trade`, which these docs don't list.
  Path of Building, Awakened PoE Trade and Exiled Exchange 2 do the same; that shows GGG tolerates it,
  not that it's allowed. Conditions: only on the player's key press or click, no login or cookies, the
  app's own name, the site's wait times followed, no way around a refusal, and an off switch. The
  league list (`/data/leagues`) was already in use.
- **Desktop app means public OAuth client**: "must use a public OAuth client". That means
  Authorization Code + PKCE only, a local redirect URI, and no `service:*` scopes (so no public
  stash API). See 3.6 for details.
- **App registration is currently closed**: "We are currently unable to process new
  applications." The OAuth character import must be built so it can switch on once you have a
  client ID. Until then, character import goes through PoB codes (3.6, source B).
- **Every API request** must send `User-Agent: OAuth <clientId>/<version> (contact: <email>)`
  and follow the rate-limit headers. Every 4xx response counts against you (3.6).
- No GGG logos or wording that suggests the app is official. One product per registered
  application. Never embed keys in the distributed binary.
- The overlay needs PoE in **Windowed Fullscreen** (a transparent always-on-top window can't draw
  over exclusive fullscreen).

---

## 3. Components needed

### 3.1 Item capture
- Global hotkey (configurable). Check that PoE is the foreground window
  (`PathOfExile.exe` / `PathOfExile_x64Steam.exe` / `PathOfExileSteam.exe`).
- Send **Ctrl+Alt+C** (advanced item description). It includes **mod names, prefix/suffix, tier
  and roll ranges**, which makes tier comparison much easier than plain Ctrl+C.
- Read the clipboard, then restore the user's previous clipboard contents.

### 3.2 Item parser
- Parse rarity, item class, base type, ilvl, quality, sockets/links/colours, influences,
  implicits, enchants, explicits, crafted/fractured/synthesised, corrupted/mirrored, unique name.
- **Reuse APT's parser** rather than writing your own. Edge cases (hybrid mods, local vs. global,
  multi-line mods, cluster jewels, flasks, Veiled mods) take months to get right.

### 3.3 Build / guide import

Everything below was checked against PoB Community's source (`dev` branch, 2026-12-05):
`Classes/ImportTab.lua`, `Modules/BuildSiteTools.lua`, `Modules/Build.lua`, `Classes/ItemsTab.lua`,
`SkillsTab.lua`, `ConfigTab.lua`, `TreeTab.lua`. Copy PoB's behaviour exactly, so a code that works
in PoB works here too.

**Pipeline:** input → work out the source → download → decode → parse XML → build model →
resolve loadouts → user picks a loadout.

**1. Inputs.** A URL, a raw code, an `.xml` file (drag and drop or file picker), or pasted XML.
Check in this order: does it match a site URL (table below)? Does it start with `<?xml` or
`<PathOfBuilding`? Otherwise treat it as a code.

**2. Build sites.** These mirror PoB's `buildSites.websiteList`. Ship them as a data file so new
sites can be added without a release.

| Site | URL the user pastes | Raw download (returns a code) |
|---|---|---|
| pobb.in | `https://pobb.in/<id>` | `https://pobb.in/pob/<id>` |
| pob.codes | `https://pob.codes/b/<id>` | `https://api.pob.codes/<id>/raw` |
| poe.ninja | `https://poe.ninja/poe1/pob/<id>` (also `/pob/<id>`) | `https://poe.ninja/poe1/pob/raw/<id>` |
| Maxroll | `https://maxroll.gg/poe/pob/<id>` | `https://maxroll.gg/poe/api/pob/<id>` |
| Pastebin | `https://pastebin.com/<id>` | `https://pastebin.com/raw/<id>` |
| PastebinP | `https://pastebinp.com/<id>` | `https://pastebinp.com/raw/<id>` |
| Rentry | `https://rentry.co/<id>` | `https://rentry.co/paste/<id>/raw` |
| poedb.tw | `https://poedb.tw/<…>` | `https://poedb.tw/pob/<id>/raw` |

These are third-party sites, not GGG's API. Still send an identifiable User-Agent, cache
responses, and only download when the user asks.

**3. Decode.** This is exactly what PoB does:
`Inflate(base64.decode(code:gsub("-","+"):gsub("_","/")))`.
- Trim whitespace, swap `-`→`+` and `_`→`/`, pad with `=` if needed, then base64-decode.
- Zlib-inflate, then read the result as UTF-8 XML. In JS use `pako.inflate`; in .NET use
  `ZLibStream`.
- Encoding (for an "export" feature) is the reverse: Deflate, base64, then `+`→`-` and `/`→`_`.
- If inflating fails, show "Not a valid PoB code" and never crash.

**4. XML to model.** The root element is `<PathOfBuilding>`. Skip elements you don't know.
One broken item marks only that item as unparsed; the rest of the import still succeeds.

- `<Build>`: `level`, `className`, `ascendClassName`, `bandit`, `pantheonMajorGod`,
  `pantheonMinorGod`, `mainSocketGroup`, `targetVersion`.
  - Its `<PlayerStat stat value>` children are **PoB's calculated numbers for the sets that were
    active when the build was saved**. This gives you the guide's DPS/Life/EHP without running
    PoB, but only for that one loadout.
- `<Items activeItemSet>`:
  - `<Item id variant variantAlt…variantAlt5>` holds **raw item text in the same format as the
    in-game copy** (so one parser handles both sides), plus `<ModRange id range>` children for
    unique roll positions.
  - `<ItemSet id title useSecondWeaponSet>` contains `<Slot name itemId active itemPbURL>` and
    `<SocketIdURL nodeId …>`.
  - Old builds have `<Slot>` directly under `<Items>` (no item sets). Treat that as one set.
- `<Skills activeSkillSet>` → `<SkillSet id title>` → `<Skill slot label enabled mainActiveSkill
  includeInFullDPS …>` → `<Gem nameSpec skillId level quality enabled …>`.
  - **`Skill@slot` ties a gem group to an item slot.** You need it to check sockets and links
    when the hovered item would replace that slot (3.6).
- `<Tree activeSpec>` → one `<Spec>` per passive tree (`treeVersion`, class, nodes, jewel
  sockets). *Read `PassiveSpec` Save/Load for the exact attribute names before writing this
  part; I didn't confirm them.*
- `<Config activeConfigSet>` → `<ConfigSet id title>` → `<Input name number|string|boolean>`
  and `<Placeholder>`.
- `<Notes>`: guide text, shown in the build window.
- **Slot names** (PoB `baseSlots`):
  - `Weapon 1`, `Weapon 2` and their `… Swap` versions
  - `Helmet`, `Body Armour`, `Gloves`, `Boots`, `Amulet`, `Ring 1`, `Ring 2`, `Belt`,
    `Flask 1`–`Flask 5`
  - `Ring 3` (only with the extra ring slot), `<slot> Abyssal Socket <n>`, `Jewel <nodeId>`
  - version- or league-specific slots PoB defines (e.g. `Graft 1/2`)
  - Treat any slot name you don't recognise as a generic slot.

**5. Loadouts (multi-set builds).** This copies PoB's `SyncLoadouts` / `GetLoadoutByName` in
`Build.lua`.
- A build has four kinds of set: tree specs, item sets, skill sets and config sets. A *loadout*
  is one of each.
- **Brace tags link sets.** A title tag matching `\{([A-Za-z0-9,]+)\}` puts the set into the
  loadout with that ID.
  - `Endgame {3}` on the tree, items and skills, plus `Mapping {3}` on the config, form
    loadout 3.
  - **A comma list shares one set between loadouts.** `{2,3}` puts that set in both, e.g. one
    config used by two stages.
- **Without tags, identical titles link sets** across the four kinds.
- **A kind with exactly one set** joins every loadout. Most guides have one config set.
- **A tagged group wins** over an untagged set with the same name.
- **Naming:** the loadout's name is the tree title with the tag removed, or "Default" if that
  leaves nothing.
- **Fallback for older or hand-made builds** where nothing links: offer the item sets as the
  choice, and use the tree, skill and config sets marked `active…`.
- **Model:** `Loadout { id, name, treeSpecId, itemSetId, skillSetId, configSetId }`. The overlay
  compares against the loadout's item set; PoB calculations use all four sets.
- **Test fixtures (must pass):**
  - a build with defaults only
  - title-only matching
  - `{1}`…`{4}` tags
  - a shared `{1,2}` config
  - a single config set
  - a legacy `<Slot>`-only build
  - a unique with variants
  - an item that won't parse
  - `useSecondWeaponSet`

**6. Level stages.** Guides name loadouts like "Act 1–4" or "Lv 70+".
- Read level ranges from the names where you can; otherwise let the user set them.
- Switching on level-up comes from reading `Client.txt`. GGG's overlay rules cover reading log
  files: the user must know what the app does with it.
- The loadout switch has to be a *user-visible* setting with an off switch. Never send keys to
  the game because of it.

**7. Re-import.** Remember the source URL and offer "Re-import guide". Hash the code and flag
"the guide was updated" when the hash changes.

**8. Slot mapping for the overlay.**
- Rings check against all ring slots and show the best.
- Weapons check against both hands of a weapon set when the guide holds a weapon in each, and
  otherwise against the main hand only (`check/hands.ts`, the same rules as PoB's
  `IsItemValidForSlot`):
  - PoE1: any two one-handers, but a wand only with a wand.
  - PoE2: claws, daggers, flails and one-hand axes, maces and swords. Wands and spears are main
    hand only; a sceptre goes in the off hand next to a wand. Two-handed axes, maces and swords
    go in both hands when the guide does it (Giant's Blood).
- Against the character, a weapon is also compared in both hands when the character holds two
  (`pickHands` in `overlay/src/main/pob/impact.ts`).
- Two-handed weapons check against Weapon 1, which empties the off hand.
- Flasks check against the best of slots 1–5.
- Jewels and abyss jewels check against the guide's jewel list. Don't run a PoB calculation
  for every socket in v1.

### 3.4 Stat normalization
- Turn each mod line into a `statId + values` pair. **Ship the stat list as bundled data,
  built from RePoE's stat translations and mods**, turning `#` into a regex. That also gives you
  mod tiers.
  - Don't call `www.pathofexile.com/api/trade/*` at runtime. The trade site's endpoints aren't
    part of GGG's developer docs, and section 2 says only documented endpoints.
    *Changed 28 December 2026 for the price check only, see section 2.*
  - APT's bundled stats file is a useful cross-check for the text templates.
  - The same stat list feeds the "Add a stat" search in the Item Targets editor (3.5b).
- Handle **local vs. global** stats (e.g. local armour on gear vs. global % armour), hybrid mods,
  and stats that are worded differently but mean the same thing.
- **Pseudo stats** matter a lot for guide matching: total elemental resistance, total life
  (including from Strength), total attributes. Guides say "cap res"; you don't care which ring
  supplies it.

### 3.5 Comparison engine (the core of the project)
For the hovered item and the guide item in the matching slot:
- **Unique**: name match, then each roll vs. its range (RePoE `uniques.json` / PoB unique DB). Show
  "perfect roll %".
- **Rare/magic**: for each guide mod, show:
  - ✅ present / ⚠️ present but lower / ❌ missing
  - value vs. guide value (e.g. `+78 / +90 life`), and tier vs. best tier at this ilvl (from
    Ctrl+Alt+C plus RePoE `mods.json`)
  - mods the item has that the guide doesn't ask for (neutral or "wasted affix")
  - open prefix/suffix count (a crafting hint)
- Base type, influence, ilvl, sockets/links/colours vs. the guide item.
- A summary score. Guides don't rank their mods, so offer **weights**:
  - simple: user marks must-have / nice-to-have per mod
  - better: derive weights from PoB (stat weights from the Trader feature logic, or
    per-stat DPS/EHP sensitivity run headless). See 3.6.
- Compare against **what you're wearing** too. The equipped items come from your imported
  character (3.6).

### 3.5b Custom item targets and first-run setup

Users can set the stats they want on each slot themselves. The overlay then checks items
against those choices instead of, or on top of, a guide.

**First run: Quick Setup window.** It offers three choices and remembers recent builds.
1. **Import a guide**: goes to the Build & Character window and the importer in 3.3.
2. **Import my character**: official sign-in, or a PoB code of your character (3.6 A/B).
3. **Start a new build**: goes to the Item Targets editor. It can start empty, copy from
   your equipped gear (needs a character), or copy from a guide and then be edited.

Steps: 1 Source → 2 Loadout or stats → 3 Hotkeys. The window opens again from the tray menu.

**Item Targets editor** (per slot):
- **Base type:** "Any …" or specific bases, a minimum item level, or "a unique instead"
  (matched by name).
- **Wanted stats:** search the bundled stat list (3.4), including **pseudo totals** (total
  life, total elemental/all resistance, total attributes). Each stat has:
  - a minimum value (and an optional maximum)
  - a priority: **Must** or **Nice**
- **Match rule:** "every Must, and at least N of the Nice stats". Optionally, weights for a
  0–100 score.
- **Ring 2 uses the same targets** (linked by default). The same applies to dual-wielded
  weapons.
- **Copy from guide** / **Copy from equipped** fill in the slot. Copying from an item turns its
  mods into stats with min = the item's current value, so "find me something at least this
  good" takes one click.
- The preview column shows how the overlay will judge the slot, plus the last item checked
  against it.
- **Export:** a stash/vendor search regex and an item-filter rule (3.9). Pseudo totals can't be
  searched in game, so the regex is an approximation; say so in the UI.

**Data model:**
```ts
TargetSet { id, name, source: "custom" | "guide", guideRef?: { url, loadoutId }, slots: Record<SlotName, SlotTarget> }
SlotTarget {
  bases: string[] | "any"; minIlvl?: number; unique?: string;
  stats: { statId: string; kind: "explicit"|"implicit"|"crafted"|"pseudo"|"enchant"; min?: number; max?: number;
           priority: "must" | "nice"; weight?: number }[];
  rule: { niceAtLeast: number };
  linkedTo?: SlotName;              // Ring 2 -> Ring 1
}
```

**Guide plus user edits:**
- Editing a guide slot saves an **override layer** (`source: "guide"` plus per-slot overrides)
  instead of changing the imported guide.
- Re-importing or updating the guide keeps the user's overrides. Each slot shows "edited" with a
  "reset to guide" option.
- When a guide is imported, its slot items become targets automatically. Each mod becomes a
  stat: min = the guide item's value, priority = Must, and anything the user marks optional
  becomes Nice.

**How it fits the overlay:**
- The **Guide Check** panel reads the active TargetSet: guide, custom or overridden.
- The **Your character** panel (PoB numbers) doesn't depend on targets, so it works the same for
  a custom build as long as a character is connected.

**Storage:** local JSON per target set, plus export/import as a file to share. Share codes
are possible later, but there's no server in v1.

### 3.6 Your character and PoB calculations (damage, life, EHP…)

This part answers "how much would this weapon raise **my** damage and hit points?". It needs
two things: your full character (items, tree, gems, config), and PoB's calculation engine.

#### Character sources, best first

**A. Official API (`account:characters`), following GGG's docs exactly.**
- **Client:** a public client, because this is a desktop app. Never ship a client secret.
- **Sign-in:** Authorization Code + PKCE.
  - `code_verifier` is at least 32 random bytes; `code_challenge = base64url(SHA256(verifier))`;
    `code_challenge_method=S256` is required.
  - Generate a random `state` and check it when the browser comes back.
  - The redirect is a local listener at the registered `http://127.0.0.1:<port>/callback`.
  - The authorization code lasts 30 seconds. Exchange it right away with
    `POST https://www.pathofexile.com/oauth/token`, sending `grant_type=authorization_code`,
    `client_id`, `code`, `redirect_uri` and `code_verifier`.
- **Tokens:**
  - Access tokens last 10 hours.
  - Public clients may get a 7-day refresh token. GGG can turn refresh tokens off for apps that
    can't store them securely; then just ask the user to sign in again.
  - Store tokens in Windows Credential Manager/DPAPI (e.g. `keytar`), never in plain files.
  - 401 means expired or revoked: sign in again. 403 means a scope is missing.
- **Scopes:** only `account:profile account:characters` (least privilege).
- **Calls:**
  - `GET https://api.pathofexile.com/character` lists characters; the user picks one.
  - `GET https://api.pathofexile.com/character/<name>` returns one character. Leave out the realm
    for PoE1 PC; add `/xbox` or `/sony` for console.
  - The response holds `equipment`, `inventory`, `jewels` and `passives`. `passives` includes
    `hashes`, `hashes_ex`, `mastery_effects`, `jewel_data`, `bandit_choice`,
    `pantheon_major/minor` and `alternate_ascendancy`.
  - Items carry `implicitMods` / `explicitMods` / `enchantMods` and more, `sockets`,
    `socketedItems`, `inventoryId`, `frameTypeId` and `ilvl`. The docs **don't list** the
    `inventoryId` values or a `craftedMods`/`fracturedMods` key. Mod flags mark
    crafted/fractured instead, so map slots from real responses, not from memory.
- **Every request** sends `User-Agent: OAuth <clientId>/<version> (contact: <email>)`.
- **Rate limits:**
  - Parse `X-Rate-Limit-Policy`, `X-Rate-Limit-Rules`, `X-Rate-Limit-<rule>`
    (max:period:penalty) and `X-Rate-Limit-<rule>-State` (hits:period:active_penalty).
  - Wait before you would hit a limit. On a 429, wait for `Retry-After`.
  - Count your own 4xx responses: all of them, 401/403/429 included, count toward getting
    restricted.
  - Rate limits are shared across all public clients, so keep requests to a minimum.
- **No polling.** Sync only when the user clicks "Sync character", and cache the result.
- **Blocker:** registration is closed right now. Build and test this path, but keep it behind
  a flag until GGG issues a client ID. A registered app covers one product.

**B. A PoB code of your own character (works today).**
- In PoB, import your character (PoB has its own "Authorize with Path of Exile"), copy the
  share code, and paste it here. A poe.ninja character page's PoB link also works.
- It goes through the same importer as 3.3, and keeps your own PoB config.
- The only downside is that refreshing is manual.

**C. Manual fallback.**
- Press Ctrl+Shift+D on each worn item (one clipboard read per key press).
- This gives you items only, with no tree or gems, so static matching works but there's no
  DPS/EHP.

#### PoB engine (headless)
- **Process:** bundle LuaJIT and a **pinned** PoB Community release, and run its
  `src/HeadlessWrapper.lua` as a long-lived child process. Talk to it with JSON-RPC over stdio
  (the pob-mcp pattern). Update the pin each league.
- **Loading:** the wrapper provides `loadBuildFromXML(xml, name)` and
  `loadBuildFromJSON(characterJSON)`. The JSON loader runs PoB's own `ImportItemsAndSkills` and
  `ImportPassiveTreeAndJewels`, so it turns character JSON into a full build.
  *Verify with a recorded `/character/<name>` response that the OAuth JSON shape is what
  `loadBuildFromJSON` expects. PoB's OAuth import feeds the same functions, but confirm it.*
- **Config matters a lot for DPS** (enemy type, charges, flasks, buffs, conditions). Characters
  from source A have no config, so apply the **guide loadout's ConfigSet** to them by default.
  Let the user switch to "my PoB config" when they came in through source B.
- **Evaluating an item:** use the same path as PoB's own item tooltip, which runs the misc
  calculator with one slot's item replaced. *Find the exact call in
  `ItemsTab:AddItemTooltip`; I believe it's `calcFunc({ repSlotName=…, repItem=… })` but haven't
  confirmed it.* It's much faster than rebuilding everything.
  - Run it once per possible slot (see 3.3 §8) and show the best.
- **Checks PoB doesn't do for you:**
  - **Sockets, links and colours.** PoB still calculates gems that a new item couldn't actually
    hold. Look up the skill groups whose `Skill@slot` is the replaced slot. If the new item
    can't hold them (count, links, colours), warn, and calculate again with that group disabled
    so the real loss shows.
  - **Requirements.** After the swap, check level/Str/Dex/Int for *every* equipped item and gem.
    Removing an item that gave attributes can break other items' requirements.
- **Performance:** load once per loadout or character change. Aim for under 300 ms per item
  check. Show the guide-match result immediately and fill in PoB numbers when they arrive.

### 3.7 Stats to report

Stat keys and labels come from PoB's `Modules/BuildDisplayStats.lua` (`displayStats`). Use PoB's
key names in code so values map 1:1.

| Group | PoB key | Label | When to show |
|---|---|---|---|
| Offence | `FullDPS` | Full DPS | **Always.** Headline number: sums every skill flagged `includeInFullDPS` |
| | `CombinedDPS` | Combined DPS | Main skill, hit + DoT |
| | `TotalDPS` | Hit DPS | If it changes |
| | `TotalDot` | DoT DPS | If it changes (poison/bleed/ignite builds: always) |
| | `AverageHit` | Average Hit | Slam or one-shot builds |
| Defence | `Life` | Total Life | **Always** (ES instead for CI builds) |
| | `EnergyShield` | Energy Shield | **Always** when above 0 |
| | `Mana` | Total Mana | MoM / mana-stacking builds |
| | `Ward` | Ward | When above 0 |
| | `TotalEHP` | Effective Hit Pool | **Always** |
| | `FireResist` `ColdResist` `LightningResist` `ChaosResist` | Resistances | **Always**, with cap state and overcap |
| | `EffectiveSpellSuppressionChance` | Spell Suppression | **Always** when the build uses it |
| | `EffectiveBlockChance`, `EffectiveSpellBlockChance` | Block / Spell Block | If it changes |
| | `Armour`, `Evasion` | Armour / Evasion | If it changes |
| Other | `PowerCharges(Max)`, `FrenzyCharges(Max)`, `EnduranceCharges(Max)` | Charges | If max changes (PoB saves these, `extraSaveStats`) |
| Minions | `minionDisplayStats` | | Use this list for minion builds |

**Warnings matter more than percentages.** Put these above the numbers:
- A resistance drops **below its cap** (75%, or the build's max).
- Spell suppression drops below 100% when it was at 100%.
- Any equipped item or gem **no longer meets its requirements** after the swap.
- The item **can't hold the gem group** in that slot (sockets, links, colours).
- Reservation goes over the limit, or unreserved mana drops below the main skill's cost.
  *(Check PoB's output keys for this.)*
- Advanced row: max hit taken per damage type. PoB calculates it; check the key names.

**Display.** Each row shows `now → with item → Δ`. Use % for DPS/EHP and absolute numbers for
life/res. Always show the sign (+/−), so the meaning never depends on colour alone. Grey out
rows that don't change.

**Build progress.** Compare the guide's `<PlayerStat>` values for the selected loadout with
your character's PoB numbers, e.g. "Full DPS 1.4M of the guide's 6.2M; Life 5.1k of 6.0k".

### 3.8 Overlay UI
- Transparent, frameless, always-on-top window, click-through when idle. It appears near the
  cursor and closes on Esc or mouse move. Handle DPI scaling and multiple monitors.
- Layout: guide item next to the hovered item, with per-mod rows (✅/⚠️/❌, value bars, tier),
  plus a verdict line (and ΔDPS/ΔEHP if 3.6 is on).
- A separate settings window: build import, item-set selection, hotkeys, weights.
- **Visual style: PoE-native.** Mockup: https://claude.ai/artifact/1TJLrHjK6Gs8pshsdHTfCb
  - The hovered item is drawn as an in-game tooltip, with a status icon at the end of each mod
    line. A "Guide Check" panel in the same frame sits next to it.
  - Panel contents: verdict (`4/6`, "Usable, needs a craft"), one row per guide mod
    (icon · mod · `value / guide value` · tier), and crafting room (open prefixes/suffixes).
  - Under it, a **"Your character · if equipped"** panel shows PoB stats (3.7) as
    `now → with item  Δ`, with threshold warnings (sockets/links, res cap, requirements) below.
  - The **Quick Setup** window opens on first run: import a guide, import my character, or
    start a new build.
  - The **Item Targets** editor: a slot list, base type and item level, wanted stats with
    min and Must/Nice, an "Add a stat" search, the match rule, a preview, and search/filter
    export.
  - The Build & Character window has: guide import, a loadout picker that shows which tree,
    items, skills and config sets each `{id}` links, character sign-in or a pasted PoB code,
    build progress against the guide's `PlayerStat`s, and gear vs. guide for every slot.
  - For uniques: an exact-match check plus a roll-quality bar, and a "Next up" line from the
    next item set.
  - Tokens: background `#0b0a09`, frame `#6b5a3a`, gold title `#c8aa6e`, rare `#ffff77`, unique
    `#c8743a`, magic/mod `#8888ff`, property grey `#7f7f7f`, text `#e6e2d8`. Status: match
    `#5fd3a6` ✓, low roll `#e8b04b` ⚠, missing `#e07a5f` ✕. Icons differ by shape, not just
    colour.
  - Fonts: Fontin SmallCaps feel via *Alegreya Sans SC* for headers and item text, *Alegreya
    Sans* for body. Check licences before you bundle them; both are OFL Google Fonts.
- Stack options:
  - **Electron + TypeScript**: reuse or fork APT. Fastest path, heaviest app.
  - **Tauri (Rust) + TS UI**: lighter, but you have to write the overlay and hotkey plumbing.
  - **.NET + Avalonia/WPF**: Sidekick and PathPilot are references.

### 3.9 "Free" features that need no overlay (good MVP wins)
- **Stash/inventory search string generator**: PoE1's Ctrl+F highlight box accepts regex (the
  approach poe.re uses). Generate a regex from the guide's mods so matching items light up in the
  stash, inventory or vendor. *(Confirm the current character limit in game.)*
- **Item filter snippet**: generate rules with `HasExplicitMod` / `BaseType` from the guide's
  items so good drops are highlighted.
- **Leveling stage auto-switch**: read `Client.txt` (the game's log file, which leveling tools
  commonly use) for "is now level N" and switch to the matching guide item set.

### 3.10 Data and maintenance
- Each league: refresh trade stats, RePoE data and the pinned PoB version. Support a
  "PoE1 vs. PoE2" data split from the start if you might expand later.
- Auto-updater (electron-updater / Tauri updater / Velopack for .NET).

### 3.11 PoE2 1.0.0 (checked 2026-12-11)
Where our PoE2 sources stood on 1.0.0's preview day:
- **RePoE (PoE2):** still **0.5.5.10** (`https://repoe-fork.github.io/poe2/version.txt`; last
  export 2026-11-19). A `--refresh` of `build-data.ts`/`build-art.ts` gave byte-identical data
  (1,800 stats, 2,083 mods, 1,836 bases, 118 item classes; art: 3,049 bases and gems, 441
  uniques), so nothing was committed. 1.0's new bases, mods and stat texts need a RePoE export
  first; re-run both scripts with `--refresh` once `version.txt` says 1.0.
- **GGG's tree export:** release tag **1.0.0** ("1.0.0 preview", 2026-12-11) is now on `main`.
  Compared with 0.5.5: 5,422 passives (+638, -128 string ids; the 4,784 kept ids keep their
  numbers), 68 jewel sockets (was 31), no `edges` key, and Duelist (Master at Arms, Knight) and
  Shadow (Assassin, Infiltrator) get ascendancies.
- **Path of Building (PoE2):** **v0.25.0** (2026-12-11) adds the 1.0 tree (`1_0`), Duelist and
  Shadow, and a third weapon set. Not approved yet: we stay on v0.24.0 (tree `0_5`) until the
  engine workflow tests and approves it.

What we changed:
- `build-guide-data.ts` read the tree export from `main`, so it would have mixed 1.0 passive ids
  with PoB 0.24's 0.5 tree. It now uses the newest release tag for PoB's tree version (`0_5` ->
  `0.5.5`; `1_0` -> `1.0.0` once v0.25.0 is approved), so guide-data stays in step with the
  engine. Regenerated: same content as before (4,912 passives, 8 classes, 967 gems), meta now
  names the tag. A trial run against v0.25.0 gives 5,422 passives, 10 classes and 971 gems.
- Third weapon set: PoB-PoE2 0.25 names its slots `Weapon 1 Set 3` / `Weapon 2 Set 3` (sockets
  `Weapon 1 Set 3 Jewel Socket N`) and saves `<ItemSet weaponSet="1|2|3">` instead of
  `useSecondWeaponSet`. The importer reads both (`PobItemSet.weaponSet`), treats Set 3 slots as
  alternate weapon slots, offers them to weapons, and maps the Build Planner's `Weapon3` /
  `Offhand3`. `overlay/pob/bridge.lua` compares in the weapon set PoB shows (number or flag).
- Third weapon set in guides (app 0.6.24, checked 2026-12-15 against 40 live Maxroll planners):
  Maxroll's passive history marks each weapon set's passives `{ id, set: 1 | 2 | 3 }` (one
  planner, Eviscerate Master at Arms, uses all three: 25 passives each) and its gear `Weapon3`.
  Before 0.6.24 set 1 and set 3 passives went into the main tree (PoB counted 144 normal points
  instead of 94); now every source (Maxroll, Mobalytics `set3Tree` / `set3` gear, Build Planner
  `weapon_set: 3`) gives `weaponSet1..3`, written as PoB's `<WeaponSet1..3 nodes>`. A passive in
  the main tree or in two sets stays a normal passive. Mobalytics' third set follows its first
  two (`setN`); its pages sit behind Cloudflare, so that shape isn't checked against a live page.
- Mobalytics jewels (checked 2026-12-28 on two live guides, fetched as the app does): `jewelSlug` is
  the base's name (`ruby`, `time-lost-ruby`) or the unique's (`heart-of-the-well`), and a rare's
  mods are the game's mod ids in `prefixSlugs` / `suffixSlugs`, without rolls. Before that fix every
  jewel came in as a Diamond with no stats. The mod's range is kept as text ("(8-12)% increased…"):
  the card shows it and the item check starts from its lowest roll. RePoE's text for a Time-Lost
  jewel's mods leaves out "Small / Notable Passive Skills in Radius also grant", so guide-data.json
  takes those lines from PoB's ModJewel.lua. PoB ignores a radius jewel's mods without a `Radius:`
  line (checked in 0.28.0: +50 life per notable in radius did nothing until `Radius: Small`).
- Mobalytics items (same guides): the anoint is `anointment-<passive's string id>`, runes are name slugs,
  item level and quality sit in `stats`, "Corrupted" in the item's `modifiers`, "fractured" and
  "desecrated" in each mod's. The base's own implicits aren't on the page: they come from our data.
  PoB works out what runes give from their names. For uniques, `fillUniques` (bridge.lua) takes
  PoB's own text and adds the guide's quality, sockets, runes, enchants and corruption after it
  (PoB reads those lines anywhere in the text).
- What matters most (checked on a live Maxroll planner): `equipment.variants[].priority[slot]` ranks
  stats by the game's stat ids. Most authors leave `required` empty and fill `optional`, so that list
  counts when nothing is required. Mobalytics has `mustHave` on each mod, false everywhere when the
  author doesn't use it. Stats left out become "nice"; the saved XML has them as
  `<Item poessentialNice="2,4">` and a stage's levels as `<Spec poessentialLevels="6-14">`.
- PoB-PoE2 0.28 tags lines of its uniques with `{version:n}` and option groups (`{group:n}`);
  `item.ts` picks the newest version, as PoB does. Before that, a rebuild mixed old and new mods.
- PoE2 1.0 renamed five uniques (PoB's `data.renamedUniques`: Infernoclasp is Molten Tenet now). Builds
  with an old name are read with the new one (`currentUniqueName`), else the item check turned down
  the very item the guide wants; `bridge.lua` finds PoB's text by the old name too.
- Author's notes: both sites save Lexical rich text (`{ root: { children } }`), read by
  `guides/notes.ts`. Mobalytics has one per variant, in `content[].data.childrenVariants[].description`
  (the tabs with the variants' ids), usually none or under 50 words; the author is the document's
  `author.name`. Maxroll has `widgetNotes` per profile (skills, equipment, passives, ascendancy; about
  1,000 words) and `slotMetadata[slot].notes`; its planner page names no author. They're saved as
  `<PoEssentialNotes>` in the guide's XML, which PoB skips. The long sections of a guide's page stay
  on the page.
- Still not read from guides. Mobalytics: ascendancy choices (`choiceNodes` says "option 2" of two, and
  nothing on the page says which effect that is) and charms 4 to 6 (PoB has three slots; they look
  like swaps). Maxroll: `gemOrder`.
- PoE2 item jewel sockets (`Ring 1 Jewel Socket 1`, already in PoB-PoE2 v0.24.0) now count as sockets in
  their item, like PoE1's abyssal sockets.

Then (same day): the engine workflow learned PoE2's Path of Building (it had only ever checked
PoE1's), checked v0.25.0 in CI (install, start, both PoE2 test builds, item comparisons) and
proposed it; `guide-data.json` was rebuilt from v0.25.0 and tree export 1.0.0: 5,422 passives,
10 classes (Shadow: `Shadow1` Assassin, `Shadow2` Infiltrator; Duelist: `Duelist1` Master at Arms,
`Duelist2` Knight), 971 gems, 68 jewel sockets. Guides for the new classes import (they failed
with "This guide's class (Shadow2) isn't one PoEssential knows"), and guides now use tree `1_0`.

Launch-day audit (2026-12-11) of what 1.0 changed against every PoE2 source we use:
- **Item data isn't datamined into our sources yet.** RePoE (PoE2) is still 0.5.5.10 (its recent
  exports are PoE1 3.30). Path of Building (PoE2) 0.25 has the 1.0 tree, classes and some gems,
  but none of 1.0's item changes: one "Shield" class (201 bases), 3 charm slots, 31 swords, 14
  daggers, 13 traps. GGG's trade data (`/api/trade2/data/items`) has 28 bases we don't (new
  swords such as Kopis, Claymore, Montante; daggers Phantom Kris, Charged Dirk; a few armours)
  but not the shield split, and none of the 1.0 gems named in the notes (Cluster Trap, Void
  Dagger, Rift Slash, the Lineage supports).
- **What that means now:** items on a new 1.0 base are checked by their mod lines only (no base
  implicits, tiers or picture); new 1.0 gems in guides aren't recognised; guides' new uniques
  get no mods from PoB until PoB adds them.
- **Fixed now:** item classes newer than the data map to the closest known one
  (`classFromLine`: "Tower Shields", "Crest Shields", "Targes" -> Shield), so a copied 1.0
  shield still finds the off-hand slot.
- **Charm slots:** 1.0 allows up to 6 (was 3); PoB 0.25 still has Charm 1-3, so guides can't
  carry more yet. When PoB adds them, extend `FLASKS.poe2` in `overlay/src/renderer/settings.js`.
- **Loot filter:** NeverSink shipped the PoE2 1.0.0 filters on 2026-12-11 (new economy tiers,
  1.0 items, stronger support and spirit gem highlights) and the 1.0.0a fix hours later; we bundle
  1.0.0 since app 0.6.4 and 1.0.0a since 0.6.10, with NeverSink's colour styles (all but
  CustomSounds, which needs sound files). FilterBlade serves 1.0.0a plus its own daily economy
  updates (version "1.0.0a.2026.346.5"), so a FilterBlade download is newer than what we bundle.
- **Loot filter strictness (app 0.6.16; styles applied in the app since 0.6.18):** NeverSink's GitHub files have the levelling hiders
  (`$type->leveling->progressivehide`) switched off at every strictness; FilterBlade's builds
  switch them on from Semi-strict (6 normal-item hiders) and Strict (6 more for magic). So with
  the GitHub files every strictness acted like Regular in the campaign. Since 0.6.16 the PoE2
  filters come from FilterBlade's build 1.0.0a.2026.347.13 (all seven strictnesses, Sunprism).
  The app ships those seven files once, plus a table per colour style
  (`resources/filters-poe2/styles/<id>.json`: each block's look, with the 59 blocks whose look
  changes with strictness listed per strictness), and applies the style when it writes the
  filter (`overlay/src/main/filterStyles.ts`). All NeverSink filters list the same 547 blocks in
  the same order, so block k takes the style's look for block k. A full copy per style and
  strictness would be 63 files and about 18 MB; this is 3 MB. `overlay/scripts/build-poe2-filters.mjs`
  makes the tables and checks that every style and strictness comes out the same as taking the
  looks straight from NeverSink's style file, and that the download's own style leaves it unchanged.
  To update: download the seven strictnesses from FilterBlade in one style, clone
  NeverSink-Filter-for-PoE2, `npm run build` in `overlay/`, run the script, then
  `build-filter-bases.ts --game poe2`.
  Since app 0.9.38 we bundle 1.0.3b.2026.361.5 (downloaded in Aura; 1.0.3 since 0.9.34).
- **Icons, beams and sound of everything else** (`overlay/src/main/filterAdjust.ts`): the player's
  settings rewrite the main filter's look lines when our file is written, in blocks that show only.
  The game has three map icon sizes (0 is the largest) and labels stop at 45, where most of
  NeverSink's are, so labels only shrink. Drops without a `SetFontSize` keep the game's 32, so a
  first `Show` / `Continue` block gives them a scaled one. PoE1 imports the player's own file by
  name, so that one can't be changed.
- **Runeforged bases:** PoE2 1.0 adds Runeforged and Runemastered versions of most armour and
  some weapon bases (tag `runeforged`, with ward). The "similar bases" ladder keeps them apart
  from the plain ones; before 0.6.16 they sat in between, so Silk Robe's neighbours were its
  Runeforged twins.

Still to do when RePoE exports 1.0: refresh the data (`build-data.ts` and `build-art.ts`
`--game poe2 --refresh`), check new item classes and slots against `slots.ts` /
`check/catalog.ts`, and copy a few 1.0 items into `importer/examples/items-poe2/`. When a
newer PoB-PoE2 brings 1.0's items, gems and uniques, the engine workflow proposes it; then
re-run `build-guide-data.ts --refresh`.

**2026-12-14: RePoE (PoE2) exports 1.0.0.2.8.** `build-art.ts --game poe2 --refresh` now gives
every gem in PoB-PoE2 0.26.0 a picture (1,247 names; 316 had none before, Charged Slash and
Defensive Stance among them), so the hand-written table of 11 PoE2 1.0 gem pictures is gone:
RePoE has the same paths. The art index also lists names without accents (PoB writes "Oisin's
Oath", the game "Oisín's Oath") and, after released items, gems RePoE marks legacy or
unreleased that PoB still has (PoE1 "Item Quantity", "Blade Trap"). Transfigured PoE1 gems
("Fireball of Radiation") use their base gem's picture, as the game does. All 836 PoE1 gem
names in PoB 2.69.1 have a picture too.

**2026-12-15: gem pictures checked by what shows, not just by name.** "A picture" above counted
222 PoE2 gems whose item art is the game's placeholder (`Gems/New/BlankGem`, a plain grey gem:
Purity of Fire, Molten Crash, Sword Slash, Parry...), and names from older builds missed.
- **Skill icons:** where a gem's item has only a `Blank*Gem` picture, `build-art.ts` takes
  its skill icon from RePoE's `skill_gems.json` (`icon_dds_file`), stored with its full path
  (`Art/2DArt/SkillIcons/VesselofWrath`). poe2db serves those without the `4k/` folder. Only
  "Spreading Frost" and "Removed Skill" have no icon (neither is in PoB).
- **Older names:** builds from PoB-PoE2 0.25 and older name 60 gems differently ("Living
  Lightning", now "Living Lightning I"). `art.json`'s `s` finds a gem by PoB's `skillId`,
  which 55 of them kept. The other 5 are written into `build-art.ts` as 1.0 renames
  (Cold/Lightning/Fire Penetration → Elemental Penetration; Galvanic Shards ↔ Shockburst
  Rounds swapped names).
- **Guide sites** name a gem's first tier without the "I" (Mobalytics `living-lightning`), so
  those gems went into the guide XML by name alone, and Path of Building couldn't read them
  either. `findGem` accepts the unnumbered name now, and `repairGuideXml` gives saved guides'
  readable names PoB's ids once the data knows them ("Sword Slash" and "Parry" since 0.26).
- Checked: every gem name in PoB-PoE2 0.23.1–0.26.0 and PoB 2.69.0–2.69.1 gets its own
  picture, and all 1,619 of those pictures download (poe2db / GGG's server, HTTP 200).

Same day, `build-data.ts --game poe2 --refresh`: 1,875 bases (+114 such as Kopis, Claymore,
Phantom Kris and 14 traps; -75, mostly `[DNT]` placeholders), 2,065 mods, 124 item classes.
- **Stat texts not taken:** RePoE's 1.0 `stat_translations/stat_descriptions` has no English
  text and no trade ids for any of its 11,375 entries (0.8 MB, was 3.3 MB), so it gave 0 stats.
  `stats.json` stays the 0.5.5.10 one; check again on RePoE's next export. Of 535 stat ids
  that 1.0 mods use, 76 have no text in it, so 1,913 of 2,065 mods can be read.
- **Shields:** the one "Shield" class is now `TowerShield` (56 bases), `Targe` (43) and
  `CrestShield` (45), as PoB-PoE2 0.26 splits them. `SHIELDS` in `stats/normalize.ts` lists
  them for the off-hand slots, armour category, loot filter, and lets a shield of one kind
  stand in for another (they were one class before).
- **Traps** (`TrapTool`) are two-handed weapons, as in PoB; they fit no slot before.
- `build-guide-data.ts` rebuilt against PoB 0.26.0 and the new RePoE files: 1,247 gems (was
  971; Shroud and Conceal now get PoB's ids), 10,322 mod texts, 5,486 base ids, 550 implicits.

---

## 4. Suggested path

1. **Importer library and fixtures** (3.3): site table, decode/encode, XML model, loadout
   resolution, and the fixture set. A CLI prints the loadouts and each loadout's items.
   **Done (2026-12-05):** `importer/` (TypeScript), with 65 passing tests including PoB's own
   test builds. Live site downloads are only tested with a mocked fetch.
2. **Static matching** of a pasted item against the selected loadout (3.4–3.5).
   **Done (2026-12-05):**
   - Stat data is bundled from RePoE.
   - The normalizer handles local/global stats, pseudo totals, tiers, open affixes and bench
     craftability.
   - Guide items become targets; there's a matcher and a `pob-check` CLI.
   - Sets can be picked separately for unlinked guides, including by level.
   - 85 tests pass, among them every item of PoB's five real test builds matching itself.
     Also checked live against a pobb.in leveling guide.
3. **Overlay MVP**: hotkey → Ctrl+Alt+C → guide check overlay.
   **Done (2026-12-05):** `overlay/` (Electron 45 + koffi).
   - Tray app with a hotkey that's only active while PoE is the active window, and one
     Ctrl+Alt+C plus one clipboard read per press.
   - Click-through PoE-styled panel next to the cursor.
   - Build & Guide settings window (import, loadouts, pick sets yourself or by level, hotkey,
     clipboard test).
   - Checked with screenshot self-tests, and **confirmed working in game (Steam client)**:
     the hotkey, the copy, the panel showing every time, and staying open while hovered.
   - Fixed along the way: the panel only showed the first time (a hidden window's page stopped
     drawing), and the settings menu bar swallowed Alt combinations.
   - Added a click-to-record hotkey, a diagnostics panel and an `overlay.log`.
4. **PoB engine and your character via PoB code** (3.6 B, 3.7): Δ Full DPS / EHP / Life /
   resists, plus warnings. This works today.
   **Done (2026-12-05):**
   - Runs the user's installed PoB 2.69 headless through its own `lua51.dll` (koffi) in a child
     process.
   - Uses PoB's misc calculator with `repSlotName`/`repItem`.
   - The character comes from a saved PoB build or a PoB code/link.
   - Warnings for res caps, suppression, requirements, reservation, and sockets/links.
   - Timing: 25–150 ms per item after a one-time load of about 13 s.
   - Self-tested with screenshots. Not yet tried in game.
5. **Official OAuth character import** (3.6 A), switched on once GGG issues a client ID.
6. **Quality and polish**: pseudo stats, tiers, weights, regex/filter export, level-stage
   switching, auto-update, and the disclaimer.

**Build vs. contribute:** for "upgrade by DPS against a guide" in PoE1,
[poe2-upgrade-checker](https://github.com/ets-public/poe2-upgrade-checker) already gets close
(GPL-3.0, so a fork must stay GPL). For the "guide checklist" view, a fork of
**Awakened PoE Trade** (MIT) with a new Build widget reuses the most mature parser and overlay.

## 5. Open questions
- Should it work for uniques-heavy leveling guides only, or also endgame rares (where weights
  matter most)?
- Is ΔDPS/ΔEHP a must-have, or is the mod checklist enough?
- Electron vs. Tauri vs. .NET: depends on which language you want to write in.
