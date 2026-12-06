# Security audit, 2026-12-05: agreed decision

Two independent audits (A, B) of PoEssential, then each critiqued the other. Full reports:
`security-audit-A.md`, `security-audit-B.md`, `security-critique-A-of-B.md`, `security-critique-B-of-A.md`.

## Headline

No remote compromise path on its own. Both audits rank the same top issues independently.
Both critiques corrected the original top finding: Electron 45's `navigateOnDragDrop`
defaults to `false` (confirmed in `overlay/node_modules/electron/electron.d.ts:20446`), so
dropping a link/file does not navigate a window, and the "renderer → IPC → load a DLL from a
network share" chain now needs a renderer bug nobody found. It stays a cheap, high-impact
hardening item.

Not detected (both auditors): authentication bypass, password handling, missing auth for
accounts (none exist), XSS (text-only DOM writes + `script-src 'self'`), SQL injection,
command injection, Lua code injection, CSRF, crypto/randomness problems, XML entity attacks,
global prototype pollution. Path of Exile OAuth is not used.

Where A and B disagreed (IPC hardening and size caps: SHOULD vs MUST), the reconciled call is
MUST: both are cheap, and the caps also bound the regex inputs.

## MUST FIX

1. **ReDoS in item and label parsing (Medium).** `importer/src/item.ts:265` is cubic
   (~30–38 s for a 5,000-space line, both auditors measured); `item.ts:254`, `item.ts:274`
   and `overlay/src/main/guide.ts:51` (`cleanLabel`) are quadratic. A shared guide freezes the
   app, on every launch (saved guide re-parsed) and on every game focus change (tray update).
   Replace the patterns and cap line/title lengths before any regex runs.
2. **IPC privilege (Low today, high impact).** Remove or restrict `settings:pob-dir`
   (no UNC/network paths for the PoB folder, which decides which DLL is loaded), check the
   sender window on every handler, give the overlay window only its own small API.
3. **Size caps (Low).** Cap download size, pasted code size, decompressed output (a 400 KB
   code inflates to 300 MiB, +0.9 GB memory) and XML size.

## SHOULD FIX

4. Validate settings.json and IPC `Selection` values; back up an unreadable settings.json
   instead of overwriting it (a bad `settings:select` makes every launch fail invisibly while
   holding the single-instance lock).
5. Update Electron 45.3.4 → 45.6.1 (Chromium/V8 security backports; 45 is still supported).
6. Upgrade fast-xml-parser 4.5.7 past GHSA-7cfw-w2rf-f3jc (reachable with build XML).
7. Electron checklist: deny `will-navigate`, deny-all window-open handler on the overlay,
   deny-by-default permission handler.
8. Clipboard: only restore when the clipboard still holds the copied item; don't re-publish
   the previous text to clipboard history; keep non-text content.
9. Kill and restart the PoB child when a request times out.
10. Fix the `luaLiteral` early-close for values ending in `]` (syntax error, not injection).
11. Log only game focus changes (not every foreground program); rotate the log in-session.

## Applied (2026-12-06)

All 11 items above are fixed:

1. `item.ts` header/tag/brace parsing rewritten with string operations and brace-free scans;
   item text capped at 64 KB and lines at 1,000 characters; `cleanLabel` cuts titles to 300
   characters and uses linear patterns. Tests: 20,000-space and 30,000-brace inputs parse in
   well under 0.5 s (`importer/tests/security.test.ts`, `overlay/src/main/security.test.ts`).
2. `settings:pob-dir` removed; the PoB folder can only come from the system folder dialog and
   must be on a local drive (UNC paths refused, also in settings.json). Every IPC call checks it
   comes from the Settings page's main frame (`overlay:resize` from the overlay page); the overlay
   window has its own preload (`preload-overlay.cjs`) with only its three calls.
3. Caps: download 4 MB (streamed, stops early), pasted input and XML 8 M characters, pasted
   code 2 M characters, inflated output 8 MB (stops while inflating, raw-deflate retry capped
   too), build files 8 MB.
4. settings.json validated field by field (`validateSettings`); an unreadable file is kept as
   `settings.json.unreadable-<time>` and Settings says so; `settings:select` validated; a saved
   choice that no longer fits the guide falls back to the default instead of failing startup.
5. Electron 45.6.1.
6. fast-xml-parser 5.12.1 (`npm audit` in importer: 0 runtime vulnerabilities).
7. All web contents: navigation, redirects and webviews denied; window.open denied by default
   (Settings keeps opening https links in the browser); permission requests and checks denied.
8. The copy is detected with Windows' clipboard change counter, so nothing is cleared first;
   the old content is restored only if the clipboard still holds the copied item; plain text
   goes back marked private (excluded from clipboard history, cloud sync and monitors); images
   and formatted content are restored as they were.
9. A request that times out stops the PoB child; the next item starts a fresh one.
10. `luaLiteral` picks a longer bracket when the text ends in `]` (+ `=`s).
11. Only game focus changes are logged; the log rotates at 512 KB while running; log lines are
    capped at 2,000 characters.

### Packaging follow-up (2026-12-06)

With the Windows installer, two accepted items are now done: Electron fuses are set in packaged
builds (RunAsNode, `NODE_OPTIONS` and inspector arguments off; embedded asar integrity on; app
only from `app.asar`), possible because Path of Building now runs in an Electron utility
process. Code signing and auto-update are prepared (see `overlay/RELEASING.md`); signing still
needs a certificate. The managed PoB engine only runs versions from an approved list pinned by
SHA-256, with a signed online list (Ed25519).

## ACCEPT (no change now)

Redirect re-validation (hosts allow-listed, caps cover the rest); fuses/ASAR/signing/
auto-update/`file://`/DevTools (app is unpackaged and run from source; RunAsNode is needed);
`openExternal` to any https host; game detection by exe name; junctions in the Builds
folder; prototype-member lookups; local paths in error messages; PoB's own build loaders
(loading untrusted builds is PoB's normal job; network calls are stubbed); dev-only
dependency advisories (vitest/vite/esbuild, not shipped); `npm install` vs `npm ci`.
