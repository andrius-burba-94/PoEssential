# Security audit, 2026-12-19: is PoEssential safe to use and share?

Scope: `main` at `5cbe517` (version 0.9.7), the 85 changes since the last audits
(`../2026-12-05/DECISION.md`, `../2026-12-06-integrity/REPORT.md`), and the GitHub repository's
settings. Read-only: nothing was changed while auditing.

## Method

| Pass | What | How |
|---|---|---|
| 1 | The app's windows and privileged main process: windows, page guards, CSP, all 72 IPC channels, the picture protocol, links, file writes, DOM, hotkey and clipboard | Independent reviewer, code read in full for those parts |
| 2 | Untrusted input, network and Path of Building: every outbound request, size caps, new parsers (Maxroll, Mobalytics, Build Planner, account import), regex timing, picture caches, engine verification, Lua bridge | Independent reviewer; suspicious regexes timed |
| 3 | Release and supply chain: workflows, auto-release, auto-update, installer, fuses, lockfiles, GitHub settings | Independent reviewer; read-only `gh api` |
| Own | `npm audit`, Dependabot, code scanning and secret scanning alerts, secrets and keys in the repo and its history, invisible characters; then each Medium and Low finding re-checked against the code, the Medium input finding re-timed | Commands and own reproduction |

## Verdict

**Safe to use, and safe to share from 0.9.8 on**, which fixes the one input finding below (see
"Applied"). Nothing Critical or High was found.

- **No malicious or hidden behaviour.** No telemetry. Every request goes to a fixed host: the build
  sites, GitHub (Path of Building's files, the approved-engine list, app updates), GGG's and
  poedb's picture servers, and, only when the player clicks Trade search, pathofexile.com in the
  browser. Nothing personal is sent; pictures reveal which item art is looked up (they can be
  turned off in Settings).
- **The app's windows are locked down.** All 6 windows run sandboxed with context isolation, a
  strict Content-Security-Policy (no inline script, no remote sources), and navigation, pop-ups
  and permissions denied app-wide. Every IPC channel checks which page sent it. No page writes
  HTML from data.
- **Shared builds can't run code.** Path of Building runs in a separate process whose Lua has no
  commands, files, network or native libraries; guide and item text only ever reach it as
  strings. Only approved Path of Building versions run, pinned by SHA-256 and a signed list.
- **The game's rules hold.** One Ctrl+Alt+C per key press, only while the game is in front; no
  memory reading.
- **Every fix from the earlier audits still holds** (listed at the end).

The two Medium findings are a shared guide that can freeze the app at every start (fix before
sharing), and updates that rely only on the GitHub account (settings changes, and code signing
when affordable).

## Findings

### Medium

**M1. A shared guide can freeze the app at every start (quadratic regex).**
`importer/src/guides/toPob.ts:217` (`repairGuideXml`) matches
`/<Item id="(\d+)">\n([\s\S]*?)\n<\/Item>/g` on the saved guide's XML. It runs in the main
process at every start (`overlay/src/main/guide.ts:384, 408-412`). Its only gate is three text
checks (`toPob.ts:192, 214`), which a crafted guide passes by putting the markers in an XML
comment. A guide author shares a Path of Building code or link with many `<Item id="1">` and no
closing tag; it imports fine and is saved. Timed (own run): 68 KB of XML 0.09 s, 137 KB 0.41 s,
274 KB 1.37 s, growing with the square of the size; the 8 MB XML cap allows roughly 20 minutes.
The repeated text compresses to a short code. The app hangs on every launch until the player
deletes settings.json by hand. **Fix:** the item bodies are XML-escaped, so `([^<]*)` makes it
linear; also only repair when the marker is in the build's `<Notes>`, and add a timing test next
to the earlier ReDoS tests.

**M2. Updates rely only on the GitHub account: releases are unsigned and can be changed.**
`app-update.yml` has no `publisherName`, so electron-updater checks only the sha512 in
`latest.yml`, which comes from the same release. Immutable releases are off; no rule protects
tags; `release.yml:16` publishes any pushed `v*` tag, on any commit; there is no reviewer gate
on publishing. Anyone with the owner's GitHub session or a token with write access (including a
coding agent's `gh` login) could ship a build every installed copy is offered. Players approve
each update, but can't tell a bad one apart. **Fix, cheapest first:** a tag ruleset so only the
owner (or the release workflow) creates `v*` tags; GitHub environment with a required reviewer on
the `publish` job; immutable releases (first move the `pob-engines` list, which is re-uploaded,
to its own place, and drop `--clobber` on the push path); code signing with `publisherName`
(needs a certificate, e.g. Azure Trusted Signing). Keep 2FA on the account.

### Low

| # | Finding | Evidence | Fix |
|---|---|---|---|
| L1 | Same quadratic pattern in the Lua bridge: a crafted guide keeps the guide's Path of Building busy until its 120 s time limit (no numbers for that guide; the app stays responsive) | `overlay/pob/bridge.lua:162` (`fillUniques`, `(.-)</Item>`) | Match only items that start with the marker, or scan with `string.find` from each opener |
| L2 | A Mobalytics page with thousands of variants freezes import (measured 8,000 variants, 20 MB: 9.4 s) | `importer/src/guides/mobalytics.ts:173-174`: no cap; `tabLabel` scans the whole page per variant | Cap variants (Maxroll's importer already caps) |
| L3 | Crafted Build Planner notes strip slowly (about 0.27 s per crafted file each time Settings lists the folder) | `importer/src/guides/buildFile.ts:59-67` repeats until nothing changes | Cap passes, or strip in one linear pass |
| L4 | The approved-engine signing key is a repository secret; its `engine-list` environment has no reviewer and no branch limit, so any workflow a writer pushes can read it. Worst case: forcing an older approved-upstream Path of Building (the app only accepts pinned upstream versions) | `gh api …/environments/engine-list`: `protection_rules: []`, `deployment_branch_policy: null`; secret listed under the repository | Move the secret into the environment, require a reviewer, limit to `main` |
| L5 | The release job treats any GitHub error as "not released" and then replaces the existing release's installer (`--clobber`) | `.github/workflows/release.yml:65, 162-164` | Treat only "not found" as unreleased; never clobber on the push path |
| L6 | "Open folder" in Loot filter opens the saved path without checking it's a folder; a hand-edited settings.json could point it at a program | `overlay/src/main/main.ts:689-691`; `store.ts:144-148` | Check it's a directory (same for the Build Planner folder) |
| L7 | The merge gate is thin: no approvals required, admins can bypass, code scanning doesn't block merges (the CodeQL finding in #94 was merged before its fix) | `Protect main` ruleset | Add "code scanning results" to the ruleset (block on Medium+ security alerts) |

### Info

- **No way to report a vulnerability privately**: private vulnerability reporting is off and there's
  no SECURITY.md. Worth adding before sharing widely.
- `semver` 7.7.4 via electron-updater (Dependabot #41, moderate ReDoS): not reachable, since
  electron-updater never parses version ranges and its input is the release feed. Fixable with an
  npm override to 7.8.6.
- Two literal invisible U+FEFF characters are back in source (`importer/src/guides/buildFile.ts:98`,
  `overlay/scripts/build-poe2-filters.mjs:46`); the 2026-12-06 audit had made them visible escapes.
- Game-data lookups by untrusted keys (`constructor`, `__proto__`) hit built-in properties: an
  import fails, nothing is polluted (`buildFile.ts:130`, `toPob.ts:47`, `maxroll.ts:45`). Use
  `Object.hasOwn`.
- Build downloads follow redirects to any host (`importBuild.ts:162`); the result is still only
  data, size-capped.
- The hotkey is only checked in the page; a hand-edited settings.json could bind a single key
  (it never sends input, so no game-rule issue). Sub-frame navigation has no handler (no page has
  frames). `allowScripts` names koffi 3.3.8 while 3.5.0 is installed (scripts are off anyway).
  The filter's temporary file is overwritten without checking it's ours (local only). A stale
  comment mentions the removed preview engine (`overlay/src/main/character.ts:377`).
- The engine signing private key is still on this PC in `keys/` (git-ignored, in no commit).
  Keep a copy in a password manager and consider deleting the local file.

## Applied (2026-12-19, version 0.9.8)

The code findings are fixed; the repository settings in M2, L4 and L7 and the SECURITY.md are
the owner's to change.

- **M1:** the guide repair matches item bodies with `[^<]*` (bodies are XML-escaped), so it's
  linear, and runs only when the XML starts with `<PathOfBuilding2>` and the marker is in its
  `<Notes>`. Test: 200,000 unclosed `<Item>` tags in well under 0.5 s; the marker outside the
  Notes doesn't start a repair (`importer/tests/security.test.ts`).
- **L1:** `fillUniques` matches with `[^<]*` too. Timed in Path of Building's LuaJIT: 20,000
  unclosed tags took 75 s before, 10 ms now; on a real guide with name-only uniques the old and
  new patterns find the same 4 items with the same text.
- **L2:** Mobalytics reads at most 30 variants.
- **L3:** Build Planner markup is stripped in at most 8 passes, then any `<`, `>`, `{`, `}` left
  goes. Test: 4,000 nested layers in well under 0.5 s, no markup left.
- **L5:** the release job treats only GitHub's "release not found" as unreleased (any other error
  stops the run), and never changes a published release: only a draft left by an interrupted run
  gets its files. Checked with a stand-in `gh` for each case.
- **L6:** both "Open folder" buttons open the path only if it is a folder.
- **Info:** `semver` overridden to 7.8.6 (`npm audit`: 0 in the overlay, shipped and build-time);
  the two literal U+FEFF are `\uFEFF` escapes again; game-data lookups use `Object.hasOwn`; the
  stale preview-engine comment is gone.

Tests: importer 175, overlay 118, all passing; the `--gap` self-test passes with real Path of
Building.

## Earlier fixes confirmed

From 2026-12-05: ReDoS rewrites and input caps (4 MB downloads, 8 M characters of XML, 2 M
characters of code, 8 MB inflate, 64 KB items); IPC sender checks and the overlay's own preload;
`settings:pob-dir` gone, PoB folder local only; navigation, window-open and permission guards;
clipboard handling; settings.json validation; Electron and fast-xml-parser updated; `luaLiteral`.
From 2026-12-06: workflows split (Path of Building checked without secrets, signing only after a
person merges), no `${{ }}` in scripts, actions pinned to commit SHAs, `permissions: {}`,
`npm ci --ignore-scripts`; Lua sandbox (no commands, files, network, FFI or native loads);
network drives refused; dev flags off in the installed app; Electron fuses and asar integrity
(read from the 0.9.7 build); no private key, test or source map in the build; lockfiles resolve
only to registry.npmjs.org with integrity hashes. The temporary Path of Building preview engine
(0.6.14) is gone (0.6.22).

## Not checked

The installer CI published (only the local 0.9.7 build was inspected); the owner's 2FA and token
scopes; the insides of native binaries (Electron, koffi, Path of Building's DLLs); Path of
Building's own Lua beyond the bridge's sandbox; the app at runtime for the review passes (the
Medium input finding was reproduced by running the function); `fillUniques` timing under LuaJIT.
