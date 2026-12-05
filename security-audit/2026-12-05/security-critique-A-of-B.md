# Auditor A's critique of Auditor B's report, and the fix decision

Date: 2026-12-05. I re-read every cited line. No project file was modified and the app was not run. One open question was settled from the official Electron documentation, and that correction affects **both** reports (see 3.1).

---

## 1. B's "Present" findings: verdicts

| B rank | B finding (B's severity) | Verdict | Evidence and notes |
|---|---|---|---|
| 1 | IPC without sender validation, both windows get the Settings API, `settings:pob-dir` leads to a UNC `lua51.dll` load; "combined with no `will-navigate` guard, any renderer compromise or navigation leads to RCE" (Medium) | **AGREE on the facts, ADJUST to Low** | The code facts are right: `main.ts:456-578` (no sender checks), `main.ts:17-18, 88, 116` (one preload for both windows), `preload.cjs:22` (`setPobDir`), `main.ts:521-524`, `character.ts:285-294`, `engine.ts:43-63, 92-96`, `luaHost.ts:25`. The **navigation half fails**: Electron's `navigateOnDragDrop` web preference is "Default is `false`" (electronjs.org WebPreferences docs, checked 2026-12-05; introduced by electron#12655). The app never sets it (`main.ts:88, 116`). Dropping a file or link onto either window therefore does **not** navigate. No `<a>`, form or `location` write exists in the renderers, and no XSS sink exists. Navigation and IPC abuse are only reachable by a renderer that is already compromised, which nobody found. That makes this a defense-in-depth gap: it removes the only RCE gadget, but there is no live chain. My own E-1 (Medium) contains the same error and is withdrawn to Low. |
| 2 | Cubic ReDoS `item.ts:265` plus quadratic `item.ts:274` (Medium) | **AGREE** | Independently reproduced: n=2,000 → 2.0 s, n=5,000 → 37.7 s (B: 2.2 s and 31.8 s). Same input shape; the difference is machine variance. B's ~30 min projection for 20k follows from cubic growth (4³ × ~32 s ≈ 34 min), so it is sound. The `item.ts:274` brace pattern `/\{(\w*):?([^}]*)\}/g` is quadratic on `{{{{…` (each start scans to the end); I confirm it by reading. B **missed** two more quadratic patterns: `item.ts:254` (`/\s*\}$/`, 50k spaces → 2.7 s, measured) and `guide.ts:51` `cleanLabel` (`/\s*\{[\w,]+\}\s*/g` on XML titles). Persistence is confirmed: the stored guide is re-parsed in `GuideState` at `main.ts:699`. Medium is right because this is the only finding triggered from outside (a shared link or code). |
| 3 | No download, code or inflate size limits (Low) | **AGREE** | `importBuild.ts:96`, `codec.ts:27-38`. B's measurement (≈400 KB code → 300 MiB, ≈0.9 GiB RSS) is consistent with zlib's ~1000:1 ceiling and with pako buffering every 64 KiB chunk and then copying into one array (`pako/lib/inflate.js:24, 348, 367`), which gives peak ≈ 2× output. B's extra point is valid: the whole XML is rewritten to settings.json on every overlay show (`main.ts:151`, `store.ts:81-86`). The failure mode is settled in 3.2. |
| 4 | Settings and IPC values without schema validation; `settings:select` `{choice:null}` causes a persistent invisible-app DoS (Low) | **AGREE; I missed this** | Confirmed path: `guide.select` persists first (`guide.ts:236-238`), then `refresh()` → `makeLoadout(build, null)` dereferences `choice.treeSpecIndex` (`loadouts.ts:196`). A non-string `key` hits `keyOrName.toLowerCase()` (`slots.ts:98`). At the next launch `new GuideState(store)` (`main.ts:699`) throws inside `whenReady().then`, **before** `registerIpc()` (`:700`) and the tray (`:711`). `requestSingleInstanceLock()` is already held (`main.ts:34`), so a relaunch only fires `second-instance` → a Settings window whose IPC is not registered. Needs a compromised renderer or a settings.json edit, so Low. Add my D-5: a corrupt settings.json is silently replaced by defaults and then overwritten (`store.ts:73-79`). |
| 5 | Electron 45.3.4 behind 45.6.1, no auto-update (Low) | **AGREE** | Same sources and conclusion as mine. Because the windows only ever load local content (see 3.1), Low is right. |
| 6 | fast-xml-parser 4.5.7, GHSA-7cfw-w2rf-f3jc reachable; the overlay's `npm audit` misses it because of the `file:` link (Low) | **AGREE; the audit blind spot is a good catch I missed** | `xmltree.ts:31`. The overlay's `npm audit` reports 0 because `@poe-build-checker/importer` is a junction to `../importer`. Neither of us reproduced the validator's cost (Inconclusive), so Low is right. |
| 7 | Clipboard restore re-publishes the previous text (clipboard history, cloud sync, defeats a password manager's auto-clear), destroys non-text content, accepts any writer within 600 ms (Low) | **AGREE; the re-publish point is new to me** | `main.ts:236, 246-247`. `clipboard.writeText(previous)` creates a fresh clipboard event that Windows clipboard history and sync will record, and it puts back a secret the password manager may already have cleared. I had only the data-loss and race parts (my D-8, Info). Low is fair: privacy only, triggered by the user's own key press. |
| 8 | No permission handler (auto-approve), no `setWindowOpenHandler` on the overlay, `openExternal` allows any https host (Low) | **ADJUST to Info** | The facts are correct (`main.ts:73-95, 123-126`), and Electron does grant permission requests by default when no handler is set. All three need script running in a renderer, and with 3.1 nothing can get it there. These are checklist gaps, not exposures. |
| 9 | Lua long-bracket literal closes early for strings ending in `]` (Low) | **AGREE; Low/Info** | Reproduced identically (`luaLiteral("abc]")` → `[[\nabc]]]`). The leftover is always a suffix of `]=*]`, so it is a syntax error and never code. A functional defect. |
| 10 | Log records a timeline of every foreground executable, unbounded per session (Info) | **AGREE; I missed it** | `main.ts:392` logs `{exe, poe}` on every change; rotation happens only at startup (`diag.ts:28`). |
| 11 | Hardening gaps (`file://`, meta-only CSP, DevTools, no fuses/ASAR/signing, depends on RunAsNode) (Info) | **AGREE** | Matches my B-6. |
| 12 | PoE detection by exe name and title; 300 ms focus race (Info) | **AGREE** | `win32.ts:99-105`, `main.ts:383-403`. Local only. |
| 13 | Builds-folder containment is lexical (junctions); auto-pick and sync load files without user action (Info) | **AGREE** | `character.ts:192-197, 134-144, 229-246`. |
| 14 | Prototype-member lookups on plain-object maps (Info) | **AGREE** | `item.ts:120-129` (`FLAG_LINES["constructor"]` is truthy, so the line is mis-parsed as a flag). There is no pollution, and fast-xml-parser rejects dangerous names (`OrderedObjParser.js:752-753`). |
| 15 | Error messages expose paths and PoB stderr in the app's own UI (Info) | **AGREE** | `engine.ts:129`, `main.ts:463, 499`. |
| 16 | Dev-only advisories (Info) | **AGREE** | The audit output is identical to mine. |
| (A1) | `targets:catalog` caches every arbitrary slot string without a bound (Info) | **AGREE; I missed it** | `catalog.ts:80-84`. The key is capped at 60 chars (`main.ts:545`), but the number of entries is unbounded. Compromised renderer only. Info. |

**Overstated by B:** rank 1 and rank 8, both because B treated drag-and-drop navigation as plausible. That was also my error. B listed it as Inconclusive (I2), which was appropriately cautious.

**Understated or incomplete in B:** the ReDoS surface (two more quadratic patterns, listed above); the PoB child is never killed after a request times out, so one looping build blocks every later compare (`engine.ts:142-146`, my D-7); redirects can downgrade to `http://`, which lets an on-path attacker feed the D-1/D-2 payloads (`importBuild.ts:90`, my N-2; B mentioned only the redirect itself).

---

## 2. Coverage differences

**B found, I missed. All confirmed after checking the code:**
- `settings:select` / settings.json schema crash leading to a persistent invisible app (B D3). Confirmed, Low.
- The clipboard restore re-publishes secrets to history and sync. Confirmed, Low.
- Foreground-executable timeline in `overlay.log`. Confirmed, Info.
- The `npm audit` blind spot from the `file:` link. Confirmed, Info (process).
- Quadratic brace regex at `item.ts:274`. Confirmed by reading, folded into D-1.
- PoE spoofing by exe name; unbounded `targets:catalog` cache; Documents and log paths exposed in `fullState`. Confirmed, Info.

**I found, B missed:**
- Quadratic regexes at `item.ts:254` (measured) and `guide.ts:51` (folded into D-1).
- The PoB child is not killed when a request times out (`engine.ts:142-146`). Info.
- Corrupt settings.json is silently reset, and the next update overwrites it (`store.ts:73-86`), losing every saved guide and character. Info.
- Redirects can downgrade https to http, so on-path tampering can deliver the DoS payloads (`importBuild.ts:87-94`). Info.

---

## 3. Open questions resolved

### 3.1 Does dropping a file or link onto a BrowserWindow navigate it (Electron 45, no `will-navigate` handler)?
**No.** The WebPreferences documentation gives `navigateOnDragDrop` as "Whether dragging and dropping a file or link onto the page causes a navigation. Default is `false`." The behaviour dates from electron#12655 ("Disable navigating on drag/drop"). PoEssential leaves it unset (`main.ts:88, 116`). With no links, forms or HTML sinks in the renderers, there is no navigation path that does not already require script execution in the renderer. **Consequence:** A's E-1 and B's rank-1 "navigation" chain are withdrawn. The missing `will-navigate` guard, the shared preload and the `setPobDir` export remain as Low, defense-in-depth findings. Confidence: High (official docs; not verified at runtime).

### 3.2 Do `res.text()` and inflate bombs fail with caught errors or crash with OOM?
**Mostly caught errors, after a long main-thread freeze and a large memory spike. A real OOM is possible only for multi-MB compressed inputs.**
- pako keeps every 64 KiB output chunk and then flattens them into one `Uint8Array` (`pako/lib/inflate.js:24, 348, 367`; `utils/common.js:30`). Peak memory is therefore about 2× the output.
- Failing ArrayBuffer allocations throw a catchable `RangeError`. `codec.ts:28-37` catches it, then **retries with `inflateRaw`**, doubling the cost, and raises `BuildImportError`.
- If inflation succeeds, `TextDecoder.decode` (`codec.ts:38`, outside the try) throws a catchable `RangeError` once the text passes V8's maximum string length (~2²⁹ characters, about 512 MiB). That error propagates to the IPC handler's try/catch (`main.ts:459-464, 494-501`).
- `res.text()` is limited in practice by the 15 s abort timer (`importBuild.ts:85`) and the same string limit, and surfaces as `DOWNLOAD_FAILED` (`importBuild.ts:97-104`).
- A clean crash is therefore unlikely for inputs of a few hundred KB. A pasted or downloaded body of several MB that expands to more than the free RAM can still exhaust system memory (paging, or a fatal OOM) before any error is thrown.

Confidence: Medium (code reading plus B's measurement; not executed at gigabyte scale).

### 3.3 Still open (both auditors)
- The real-world cost of GHSA-7cfw-w2rf-f3jc.
- Path of Building's own handling of hostile build XML (third-party code; spot checks found no eval path).

---

## 4. Decision: what needs to be applied (ranked by severity)

### MUST FIX
1. **Medium: ReDoS in item and label parsing** (`item.ts:265`, also `item.ts:254, 274` and `guide.ts:51`). Rewrite these patterns so they run in linear time. This is the only finding an outside party can trigger, through a shared build link or code, and the hang persists across restarts because the stored guide is re-parsed at launch.

### SHOULD FIX
2. **Low: input size limits.** Cap the download body, pasted-code length, inflated output and XML size before parsing (`importBuild.ts:96`, `codec.ts:27-38`), and drop the `inflateRaw` retry for oversized output. This prevents memory-exhaustion DoS and also covers the fast-xml-parser quadratic advisory.
3. **Low: privileged IPC surface.** Remove the unused `settings:pob-dir` handler and its `setPobDir` export. Reject UNC/network paths for `pobDir` (including the value read from settings.json). Give the overlay window its own preload exposing only `poeOverlay`. Check `event.senderFrame` in the handlers. This removes the only route to native code execution, even though no live chain exists today.
4. **Low: startup resilience and validation.** Validate `Selection` and the settings.json shape. Keep a guide or refresh error from aborting `whenReady` before the IPC handlers and tray are set up. Back up a corrupt settings.json instead of silently overwriting it (`store.ts:73-86`, `guide.ts:174-184`, `main.ts:468-472, 681-713`). Fixes a persistent invisible-app DoS and silent data loss.
5. **Low: update Electron to 45.6.1.** Picks up the backported Chromium and V8 security fixes on a supported release line; a drop-in patch update.
6. **Low: clipboard privacy.** Restore the clipboard only when it still holds the copied item. Preserve non-text formats. Avoid re-publishing the previous text into clipboard history and sync. Fixes the data loss and the secret re-exposure on every key press.
7. **Low: fast-xml-parser.** Upgrade to a release outside the GHSA-7cfw-w2rf-f3jc range, and run `npm audit` from `importer/`, because the overlay-side audit cannot see it. If an upgrade is not possible, item 2's size cap is the mitigation.
8. **Info, cheap: Electron checklist items.** Deny all `will-navigate`/`will-frame-navigate`, add a deny-all `setWindowOpenHandler` on the overlay, add a deny-all permission handler, and restrict `openExternal` to an allowlist of hosts. Each is a few lines and closes Electron checklist items 5, 13 and 14 (the open-window rule is item 14).
9. **Info: `luaLiteral` early close.** Fix the boundary bug for values ending in `]`; it makes some items or builds fail in PoB for no reason.
10. **Info: foreground logging.** Log only PoE focus changes, not every executable, and rotate the log at runtime. Removes an unneeded usage timeline.
11. **Info: PoB child timeouts.** Kill and restart the child after a request times out (`engine.ts:142-146`), so one bad build cannot block every later compare.

### ACCEPT (no change)
- **Following redirects** (`importBuild.ts:90`): hosts are allow-listed and the response is only used if it parses as a build. Size caps (item 2) cover the residual risk, and https-to-http downgrades are tolerable.
- **No fuses, ASAR integrity, code signing or auto-update; `file://` pages; meta-only CSP; DevTools enabled**: the app is unpackaged and launched from source by the local user, RunAsNode is required by design, and no remote content is ever loaded.
- **PoE detection by exe name and the 300 ms focus race**: local-only and minor, and inherent to the approach GGG permits.
- **Builds-folder junctions, auto-pick and sync**: intended behaviour; a planted junction already requires local write access.
- **Prototype-member lookups, paths and stderr shown in the app's own UI, unbounded `targets:catalog` cache**: mis-parsing or local information only.
- **Dev-only advisories** (vitest, vite, tinypool, esbuild): not shipped. Upgrade them when convenient; there is no runtime exposure.
