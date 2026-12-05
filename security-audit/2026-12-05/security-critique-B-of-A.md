# Critique of Auditor A's report, and the decision list (Auditor B)

Date: 2026-12-05. No project file was modified and the app was not run.

What I checked, all read-only:
- Re-read every line A cites.
- Ran new timing probes against the built `dist` code: `scratchpad/probe/probe4.mjs`, plus `probe2.mjs` and `probe3.mjs` from phase 1.
- Read the Electron 45.3.4 type definitions shipped in `overlay/node_modules/electron/electron.d.ts`.
- Read the locally installed Path of Building (PoB) Community sources.

## 0. The key correction (applies to A's report and to mine)

**Dropping a file or link onto a window does not navigate it in Electron 45 by default.** `electron.d.ts:20446-20450` (v45.3.4) documents the web preference `navigateOnDragDrop` as "Whether dragging and dropping a file or link onto the page causes a navigation. Default is `false`." Electron has defaulted this to off since PR #12655. The app never sets it: a grep of `overlay/src` finds no `navigateOnDragDrop`, and both windows' `webPreferences` are at `main.ts:88` and `main.ts:116`.

So the trigger in A's **E-1** (Medium, "RCE after one user drag-and-drop") does not exist in the default configuration. The same goes for my own finding 1 (my item I2).

I looked for other ways a window could be made to navigate and found none:
- the renderers contain no `<a href>` and no `<form>`;
- `location` is only read, never assigned (`settings.js:345`);
- new windows from the Settings window are denied (`main.ts:123-126`).

What remains true:
- There is still no `will-navigate` guard.
- The preload would still be injected into any page the window navigated to.
- IPC still never checks the sender.
- `settings:pob-dir` still leads to a native DLL load from any folder, including a network (UNC) path.

That chain is now a **design weakness that turns any future renderer compromise into code execution**. I found no way to trigger it today. **Severity: Low.** The impact if triggered is high, which is why it stays on the must-fix list: the fix is cheap.

## 1. Verdict on each of A's "Present" findings

| A's ID | A's severity | Verdict | Evidence and notes |
|---|---|---|---|
| E-1 navigation chain | Medium | **ADJUST to Low (defence in depth)** | The drop-to-navigate default is false (section 0). The code facts are correct: no `will-navigate` handler, the preload is re-injected on navigation, and the path from `setPobDir` to `koffi.load` is real (`main.ts:521-524`, `character.ts:285-294`, `engine.ts:52, 92-96`, `luaHost.ts:25`). Step 3 of A's chain is also correct: `setPobDir` requires `found.dir === dir` (`character.ts:287`), and an exact UNC string passes that check. |
| D-1 item-header ReDoS | Medium | **AGREE, and A understates it** | A copied the regex verbatim, and its numbers match mine: n=5000 gave 37.7 s for A and 31.8 s for me end-to-end through `parseBuildXml`. A's additional patterns are also confirmed (`probe4.mjs`): `item.ts:254` `/\s*\}$/` takes 0.57 s at 25k, 2.3 s at 50k and 9.5 s at 100k characters (quadratic). `guide.ts:51` `cleanLabel` takes the same times (quadratic). A missed how often `cleanLabel` runs: on every `guide.settingsState()` and every `check()`, so on every `updateTray()` (`main.ts:407`, run on every focus switch into or out of the game, `main.ts:395-399`) and every `pushSettingsState()`. Its input is the raw item-set title, which becomes the loadout label (`loadouts.ts:154`). A 100 KB title therefore freezes the whole app for about 9 s on **every** game focus change, not only at import or startup. I also found a fourth pattern A did not list: `item.ts:274` `/\{(\w*):?([^}]*)\}/g` takes 1.6 s for 40k `{` characters. |
| 3 / N-1 IPC authorization | Low | **AGREE** | `main.ts:456-578` has no `senderFrame` check. `preload.cjs` gives both windows both APIs. `setPobDir` is exposed (`preload.cjs:22`) but unused by the UI. |
| 7b `pobDir` decides which code is loaded | Low | **AGREE, but it double-counts 3 and E-1** | It is the same sink. A's "no privilege gain via settings.json" is correct. The one unexpected capability is loading from a UNC or WebDAV path. |
| D-2 no size caps, zlib bomb | Low | **AGREE; correct A's failure mode** | Measured: a 407,692-character code inflates to 300 MiB in 1.2 s with about +0.9 GB RSS, and the decode **succeeds**. Anything below V8's string cap (~536M characters) is not a caught `RangeError`: it goes on to the XML validator and parser and into `settings.json`. Larger outputs risk a fatal, uncatchable process OOM, because pako concatenates its chunks (about 2× peak memory). |
| G-2 fast-xml-parser advisory GHSA-7cfw | Low | **AGREE** | Reachable through `xmltree.ts:31`. Neither of us reproduced the cost. GHSA-474x does not apply (no `stopNodes`). |
| G-1 Electron 45.3.4 | Low | **AGREE** | The 45.x line is supported until 2027-04-27. 45.4.1, 45.5.0, 45.6.0 and 45.6.1 all carry Chromium and V8 backports, with no CVE IDs published. |
| N-2 redirects not re-validated | Low/Info | **ADJUST to Info** | The "status-code oracle" is shown to the local user (`importBuild.ts:93-94`), not to the attacker. A blind GET would need an open redirect on one of eight allow-listed hosts. The http downgrade concern is real, but the downloaded content is untrusted anyway, so a downgrade gives an attacker nothing they couldn't already get from a hostile paste. |
| B-6 hardening gaps | Info | **AGREE** | No permission handler, no `setWindowOpenHandler` on the overlay window, `openExternal` checks the scheme but not the host, `file://` pages, unpackaged (default fuses, RunAsNode relied on), DevTools not disabled, `npm install` rather than `npm ci`. |
| D-8 clipboard | Info | **AGREE, and A understates it (should be Low)** | A misses that `clipboard.writeText(previous)` (`main.ts:246`) **re-publishes** the user's previous clipboard text as a new clipboard event. That creates a fresh Windows clipboard-history and cloud-sync entry, and it can undo a password manager's auto-clear. |
| D-5 settings robustness | Info | **AGREE; I missed the data-loss part** | `store.ts:73-79` silently falls back to defaults on a parse error, and the next `update()` (`store.ts:81-86`) overwrites the file. A also misses the consequence I found: `settings:select` with `{kind:"sets", choice:null}` makes every launch throw before IPC and the tray exist (`guide.ts:174-184, 250-260`, `loadouts.ts:196`, `main.ts:699-713`). The app then stays running invisibly, holding the single-instance lock. That is Low, not Info. |
| D-7 child not killed on timeout | Info | **AGREE; I missed it, now confirmed** | `engine.ts:141-145`: the timer rejects and deletes the pending request but never kills the child. `hostProcess.ts:28-36` handles messages synchronously, so a build that makes PoB loop poisons every later compare until restart. |
| I-1 `luaLiteral` closes early | Info | **AGREE** | Same result as my probe. The leftover text is always `=*]`, a syntax error, never executable code. |
| D-6 error disclosure | Info | **AGREE** | |
| D-3 `__proto__` as a local key | Info | **AGREE, with one small error** | A says very deep nesting throws a `RangeError` in `xmltree.ts` recursion. In fact fast-xml-parser throws "Maximum nested tags exceeded" first (my probe at depths 5,000 and 20,000), before any recursion. Either way the error is caught. |
| G-3 dev-only advisories | Info | **AGREE** | |

**Overstated by A:** E-1 (the trigger does not exist by default), N-2 (the oracle), and D-2's "caught `RangeError`" outcome.
**Understated by A:** D-1 (`cleanLabel` runs on every tray update), D-8 (clipboard re-publication), and D-5 (persistent startup failure).
**Wrong:** the D-3 mechanism detail.

## 2. Coverage differences

**Missed by A, found by me:**
- Clipboard re-publication of the previous clipboard text.
- The persistent invisible-app startup failure via `settings:select` or a tampered settings value.
- The quadratic brace regex at `item.ts:274`.
- The measured zip-bomb behaviour.
- `npm audit` in `overlay/` is blind to the importer's runtime dependencies, because the importer is linked with `file:` (it reported 0 vulnerabilities).
- The diagnostics log records a timestamped timeline of every foreground executable (`main.ts:389-393`).
- Prototype-member lookups on plain-object maps (`item.ts:120-129`) cause mis-parsing only (Info).
- PoE detection by exe name and window title can be spoofed (Info; A covered only the timing race).

**Missed by me, found by A (all now confirmed):**
- `item.ts:254` quadratic regex: confirmed, 9.5 s at 100k characters.
- `guide.ts:51` `cleanLabel` quadratic regex: confirmed, 9.4 s at 100k characters, and it repeats as described above.
- D-7, the child is not killed on timeout: confirmed.
- D-5, the silent overwrite of an unreadable `settings.json`: confirmed.
- The `preview` script points to a missing file: trivia.

N-2 (redirects not re-validated) was already in my item A2.

## 3. Open questions resolved

- **Drag-and-drop navigation:** resolved as **not a trigger**. `navigateOnDragDrop` defaults to false in Electron 45.3.4 (`electron.d.ts:20446-20450`) and the app does not enable it. A missing `will-navigate` handler is still a checklist gap.
- **PoB's own build loaders:** a **low, realistic-but-accepted risk**. Loading untrusted shared builds is PoB's core purpose, so the trust level is the same as opening a build in PoB itself. In the installed PoB:
  - `treeVersion` is checked against an allow-list (`Modules/Main.lua:367-377`, `Classes/TreeTab.lua:513`);
  - the XML parser is pure Lua (`lua/xml.lua`);
  - `loadstring` is used only on PoB's own data files and on the unused account-import JSON path (`Classes/ImportTab.lua:790`);
  - every network use goes through `require("lcurl.safe")`, which the bridge stubs out (`bridge.lua:31-37`), or through `LaunchSubScript`, which is a no-op. `socket.dll` is used only by `LaunchServer.lua`, which the bridge never loads.

  What the overlay adds is automation: it auto-picks the newest build and re-syncs it, and a stuck child is never killed (D-7).
- **fast-xml-parser entity expansion and XXE:** verified as handled. The probes hit the built-in limits: entity size 10,000 B, 1,000 expansions, 100,000 B total, and external entities are rejected.

## 4. Decision list, ranked by severity

### MUST FIX
1. **Item and title parsing ReDoS (Medium).** Replace the super-linear patterns at `item.ts:254`, `item.ts:265` and `item.ts:274`, and in `guide.ts:51` `cleanLabel`, with linear ones. Cap line and title lengths before any regex runs. Reason: hostile shared guides trigger it reproducibly; it freezes the main process (31-38 s at 5 KB, cubic growth); it recurs at every launch and on every game focus change.
2. **`settings:pob-dir` and IPC privilege (Low today, high impact).** Remove the unused `setPobDir` IPC channel, or restrict it to local, non-UNC paths. Validate `event.senderFrame` on all handlers. Give the overlay window a preload that exposes only `poeOverlay`. Reason: today this is the only path from a renderer bug to native code execution and NTLM leakage, and the change is cheap.
3. **Download, inflate and XML size caps (Low).** Cap the response body, the inflated output and the XML length before parsing. Reason: 400 KB already becomes 300 MiB in the main process, and larger inputs risk an uncatchable OOM. This also bounds the ReDoS inputs.

### SHOULD FIX
4. **Settings robustness (Low).** Validate the `Selection` and the types of loaded settings, and back up an unreadable `settings.json` instead of overwriting it. Reason: persistent invisible-app startup failure, and silent data loss.
5. **Electron 45.3.4 to latest 45.x, currently 45.6.1 (Low).** Reason: missing Chromium and V8 backports; the bump is cheap.
6. **fast-xml-parser to 5.12.1 or later (Low).** Reason: the reachable validator DoS (GHSA-7cfw); this is a major-version bump.
7. **Navigation and permission lockdown (Low).** Deny `will-navigate`, add a deny-all `setWindowOpenHandler` on the overlay window, and add a deny-by-default permission handler. Reason: checklist items 5, 13 and 14; cheap defence in depth.
8. **Clipboard restore (Low).** Do not re-write the previous text unless it actually changed, and preserve non-text formats. Reason: clipboard-history re-publication and loss of the user's clipboard data.
9. **Kill and restart the PoB child on request timeout (Info/Low).** Reason: one looping build blocks every later comparison.
10. **`luaLiteral` boundary fix (Info).** Reason: a trivial correctness fix; inputs ending in `]` currently fail.
11. **Diagnostics log (Info).** Log only game and non-game transitions, and rotate within a session. Reason: the log currently builds an app-usage timeline and grows without bound.

### ACCEPT (no change now)
- **Redirect host re-validation (Info):** the hosts are allow-listed, the content is untrusted anyway, and there is no oracle visible to the attacker.
- **Fuses, ASAR, signing, `file://`, DevTools, auto-update:** the app is unpackaged and run by the local user. Revisit if it is ever packaged; RunAsNode is required by the current design.
- **Missing `base-uri` in the CSP, and `openExternal` allowing any https host:** there is no injection point and no trigger.
- **Builds-folder junctions, PoE exe/title spoofing, prototype-member lookups, error and path disclosure:** local-only or cosmetic.
- **PoB's own loaders:** the same trust as running PoB itself.
- **Dev-only advisories (vitest, vite, tinypool, esbuild):** not shipped. Upgrade when convenient and don't run `vitest --ui`.
- **`npm install` rather than `npm ci`, and the `file:` audit blind spot:** process notes. Run `npm audit` inside `importer/` as well.
