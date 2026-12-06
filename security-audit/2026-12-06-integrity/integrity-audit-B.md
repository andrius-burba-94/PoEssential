# PoEssential: integrity audit B (sink-first trace and trust-anchor verification)

Date: 2026-12-06. Auditor B (independent second pass). Method: start from every dangerous sink, trace inputs back to their source; independently re-derive every trust anchor; rebuild the shipped bundle from source and diff it. Comments and docs were not trusted.

Scope: importer/src, importer/scripts, overlay/src, overlay/pob/*.lua, overlay/scripts, overlay/build/installer.nsh, .github/workflows, *.cmd, package manifests and lockfiles, plus the built outputs overlay/bundle, overlay/dist and overlay/release/win-unpacked. Working tree state audited (commit 00c5a88 plus uncommitted and untracked changes, which are what the bundle was built from).

## Verdict

**No malicious code found** (no backdoor, exfiltration, sabotage or supply-chain hook; CWE-506/CWE-912 not met). The shipped bundle and asar match the current source exactly. Both trust anchors check out. The main problems are in the **CI approval pipeline design** (it runs unreviewed upstream code next to the write token and the signing key) and a few local or defense-in-depth items, listed under Findings.

---

## 1. Trust-anchor verification

### 1a. PoB v2.69.0 manifest pin
```
Invoke-WebRequest https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/v2.69.0/manifest.xml -OutFile <scratch>\dl-manifest\manifest.xml
Get-FileHash -Algorithm SHA256
  size   167796 bytes, 1455 <File> entries, <Version number="2.69.0" />
  sha256 337ba16710e47f13cb321691349e84c414404cdce723c81a92030f0158a01fdf
overlay/pob/engines.json manifestSha256 = 337ba16710e47f13cb321691349e84c414404cdce723c81a92030f0158a01fdf   -> MATCH
```
The manifest pins lua51.dll at sha1 3ee2f36bbf435ab9022d2d367e4ee073b2dab38a, along with every other runtime DLL and Lua file. The packaged resources/engines.json is byte-identical to overlay/pob/engines.json.

### 1b. Ed25519 engine-list key
```
node: createPublicKey(createPrivateKey(keys/engine-signing-key.pem)).export(spki, pem)
  type ed25519
  derived  MCowBQYDK2VwAyEAbR6+OqM1Cz53Ynr4jU24qEJMtCf3+F5MwDFe+rbr5fo=
  engineList.ts ENGINE_LIST_PUBLIC_KEY -> identical; keys/engine-signing-key.pub.pem -> identical
  sign("test") with private key, verify with engineList.ts key -> true
```
Private key exposure checks:
- `git ls-files keys` returns nothing, and no tracked file name contains pem or key material. `git check-ignore -v` shows `.gitignore:20:keys/`.
- `git log --all -p | Select-String "PRIVATE KEY"` gives 1 hit. It is a false positive: prose in the tracked `.claude/skills/impeccable` reference doc ("no tracked file holds a private key..."). `git log --all --name-only` lists no .pem or keys/ path. There is only one ref (main = origin/main), no stash, and `git fsck --unreachable` finds no unreachable objects.
- Built outputs: 224 files scanned byte-wise (overlay/bundle, overlay/release incl. win-unpacked/resources/app.asar, overlay/dist, overlay/build, importer/dist, overlay/src, overlay/pob, overlay/scripts, .github). The needles were the PEM body, the raw 32-byte seed, and the seed in hex and in base64. **No hits for key material.** The only hit was the generic string "PRIVATE KEY" inside PoEssential.exe, which is the Electron/BoringSSL binary. The NSIS installer (PoEssential-Setup-0.1.0.exe) is compressed, so it could not be scanned directly. Its win-unpacked twin was built in the same run (02:05) and is clean.

### 1c. Can the hash or signature checks be bypassed?
| Path | Check | Result |
|---|---|---|
| Manifest download (managed.ts:242-247) | SHA-256 against the approved entry, then manifest `<Version>` must equal entry.pob | Sound. A failure throws before anything is written into the engine folder. |
| Per-file download (managed.ts:213-225) | SHA-1 from the pinned manifest. LF or CRLF variant accepted, as PoB's updater does. 3 retries; a mismatch throws | Sound (the inherited SHA-1 is only a theoretical collision concern, F14). |
| Reuse from previous version (managed.ts:204-212) | Reused only if the previous manifest's SHA-1 equals the new one **and** the file content re-hashes to that SHA-1 | Sound. |
| Path traversal from manifest names (managed.ts:42-50, 202) | safeName rejects `..`, `.`, empty segments, leading `/`, `\ : * ? " < > |` and control characters; the manifest is pinned anyway | Sound. |
| Version and tag strings in paths and URLs (engineList.ts:38-40, managed.ts:185, 242) | `^\d{1,4}(\.\d{1,4}){1,3}$`, tag `^v?...$`, both applied to the built-in list as well (validList) | No traversal possible. The tag is encodeURIComponent'd. |
| Online list (engineManager.ts:159-171, engineList.ts:71-88) | Ed25519 verify over the exact payload bytes, then validList. Re-verified from state.json on every start (engineManager.ts:130) | Sound. No unsigned source is used at runtime. `readListFile` (engineManager.ts:261) accepts unsigned lists but nothing calls it (F10). |
| Remote list URL | Build-time resources/app-config.json, https only. The shipped app-config.json is `{}`, so this build has no online list and no updater | Not attacker-controlled at runtime. |
| api.github.com releases/latest (engineManager.ts:174-185) | Used only for the "newer PoB exists" label, never for installing | Not a bypass. |
| ensureTrees (managed.ts:285-301) | Tree names come from the build XML matched against `[\w]+` and must appear in GameVersions.lua. Files are taken from the local manifest.xml and each is SHA-1 checked | A shared build can only trigger download of manifest-listed, hash-checked files. The local manifest.xml is not re-checked against the SHA-256 (F6, local attacker only). |
| Already installed engine (managed.ts:238-239, engineManager.ts:135-157) | engine.json pob and manifestSha256 must match an approved entry. **Files are not re-hashed** | Same-user local tampering persists (F6). |
| "Own install" (character.ts:156-158, engine.ts:44-64, store.ts:90-94) | Any local folder with lua51.dll, Launch.lua and Modules/Main.lua. pobDir must be a drive-letter path. No integrity check by design | Trust is delegated to the user's PoB install (F7). |
| CI approval (engineCheck.ts:33-46, pob-engine.yml) | TOFU: hashes whatever upstream serves, runs it, then auto-approves and (if configured) auto-signs | Design weakness (F1). |

---

## 2. Sink inventory and trace

"Untrusted?" = whether shared builds, item or clipboard text, network responses, settings.json, or renderer IPC can reach the sink.

### Network
| Sink | Location | Input source | Untrusted? | Worst case |
|---|---|---|---|---|
| fetch build raw | importer/src/importBuild.ts:92 | URL from resolveBuildSite (sites.ts:72-82): 8 fixed https hosts, id `[\w-]+`, query stripped. Called from IPC settings:import (main.ts:512) and settings:character-import (main.ts:559) | Pasted link (user). Response is untrusted | No SSRF. Body capped at 4 MB (importBuild.ts:116-145) and inflate capped at 8 MB (codec.ts:14-27). XML goes to the parser and PoB. `redirect: follow` is GET-only. |
| fetchBytes (manifest and files) | overlay/src/main/pob/managed.ts:154 (callers :218, :242) | Approved entry (built-in or signed list) plus pinned manifest | Network response, verified | None without breaking SHA-256 or SHA-1. Size caps 4 MB / 64 MB, 60 s timeout. |
| Signed list fetch | engineManager.ts:162 | app-config.json (build-time, https) | Response verified by Ed25519 | Inactive in this build. |
| releases/latest | engineManager.ts:176; engineCheck.ts:35 | Fixed URL | Response used as a label (tag regex) or, in the CI tool only, as the tag to approve | Information only; TOFU in CI (F1). |
| manifest (CI) | engineCheck.ts:39 | Tag from argv or API, regex-checked | Yes (TOFU) | CI-only / `--engine-check` (F1, F5). |
| electron-updater | appShell.ts:89-124 | resources/app-update.yml (absent in this build) | GitHub release feed | Inactive. If enabled, there is no code signing (F4). |
| Data build fetch | importer/scripts/build-data.ts:28 | Fixed repoe-fork.github.io | Dev-time only | Output is committed data (see F13). |
| Workflow API | .github/workflows/pob-engine.yml:50 | Fixed URL | Tag regex-checked at :52 | See F1/F2. |

No WebSocket, net, dgram, dns, http(s).request or XMLHttpRequest anywhere in first-party code or the bundle.

### Processes and shell
| Sink | Location | Input | Untrusted? | Worst case |
|---|---|---|---|---|
| utilityProcess.fork | overlay/src/main/pob/engine.ts:100 | Fixed script paths.hostScript(). cwd/env POB_DIR = managed engine dir or own-install dir; BRIDGE_DIR = resources/pob | Folder choice only (dialog or settings.json, validated) | Runs PoB Lua in an unsandboxed utility process (F7, F8). |
| shell.openExternal | main.ts:130 | window.open URL from the Settings page, `^https://` only | Only reachable if the Settings renderer is compromised. No code calls window.open, there is no `<a href>`, and CSP is script-src 'self' | Opens an https URL in the browser. |
| execSync | overlay/scripts/package.mjs:24 | Fixed build commands | No | Build-time only. |
| child_process / spawn / exec | none in app code | n/a | n/a | n/a |

### FFI (koffi)
Bindings at overlay/src/main/win32.ts:55-76:
- user32: GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId, GetAsyncKeyState, keybd_event, GetClipboardSequenceNumber, OpenClipboard, EmptyClipboard, SetClipboardData, CloseClipboard, RegisterClipboardFormatW
- kernel32: OpenProcess, QueryFullProcessImageNameW, CloseHandle, GlobalAlloc, GlobalLock, GlobalUnlock, GlobalFree, RtlMoveMemory

Lua bindings at overlay/src/main/pob/luaHost.ts:25-31 (join(pobDir,"lua51.dll")): luaL_newstate, luaL_openlibs, luaL_loadbuffer, lua_pcall, lua_tolstring, lua_settop.

| Call site | What | Input | Notes |
|---|---|---|---|
| win32.ts:94-119 foregroundWindow (main.ts:439 every 300 ms; main.ts:714 self-test) | Title (1024-byte buffer, max 512 WCHAR) plus exe path via OpenProcess(0x1000 PROCESS_QUERY_LIMITED_INFORMATION) | OS | Only the exe base name goes to Settings and diagnostics. Titles are used only to match "Path of Exile". No memory reads. |
| win32.ts:136 clipboardSequence (main.ts:280, 288) | Read-only counter | n/a | n/a |
| win32.ts:149-181 writePrivateText (main.ts:273) | Restores the user's own previous text plus 3 privacy formats | User's prior clipboard | RtlMoveMemory len = data.length into GlobalAlloc(max(1,len)): bounded. |
| win32.ts:190-205 sendAdvancedCopy (main.ts:284) | Ctrl+Alt+C once | Hotkey press, which is registered only while PoE (exe regex plus title) is in front (main.ts:409-433, 436-457) | One keystroke per press, nothing else. |
| luaHost.ts:38-46 run, :48-52 runFile | loadbuffer/pcall | See Lua below | n/a |

### Lua execution
| Sink | Location | Input | Untrusted? | Worst case |
|---|---|---|---|---|
| lua.run(`BRIDGE_DIR = …`) | hostProcess.ts:30 | resourcesPath, JSON-quoted | No | n/a |
| lua.runFile(bridge.lua) | hostProcess.ts:32 | resources/pob/bridge.lua (byte-identical to source) | No | n/a |
| lua.run(luaCall(fn,args)) | hostProcess.ts:38, luaHost.ts:56-73 | fn fixed by the parent (engine.ts:180 bridge.load, :182 bridge.setSets, :195 bridge.ping, :199 bridge.compare) and regex-checked. Args: build XML (shared builds, files), item text (clipboard), numbers | **Yes, as data** | Long-bracket literal with an adaptive level. I checked the boundary cases ("]", "]=", text containing "]==]"): data cannot escape into code. |
| dofile _SimpleGraphic.def.lua / Launch.lua | bridge.lua:12, :39 | resources / engine folder (pinned in managed mode) | No (managed) / user's install | n/a |
| loadfile in LoadModule / PLoadModule | _SimpleGraphic.def.lua:443, :458 | Module names from PoB's own code | No | n/a |
| PoB parses untrusted content | bridge.lua:89 SetMode("BUILD",…,xml); :127 new("Item"):Item(itemText) | Shared builds, item text | **Yes** | Depends on PoB's parser (third-party, not audited). Runs with full os/io and socket.dll/lcurl available (F8). |
| Stubs | _SimpleGraphic.def.lua: SpawnProcess, OpenURL, LaunchSubScript, Copy, Paste, MakeDir, RemoveDir are no-ops; bridge.lua:31-37 blocks `lcurl.safe` | n/a | n/a | PoB's updater and build-site downloads cannot run, because subscripts are stubbed. |

### Filesystem writes, renames, deletes
| Sink | Location | Path reachable | Untrusted control? |
|---|---|---|---|
| settings.json write + rename, .unreadable-* backup | store.ts:216, 225-228 | %APPDATA%\PoEssential\settings.json(.tmp) | Content only (validated on read) |
| overlay.log append/rotate | diag.ts:31, 42, 51 | userData\overlay.log(.old) | Log lines include the first 3 lines of an item; non-item clipboard text is not logged |
| settings migration copy | appShell.ts:44-45 | %APPDATA%\@poe-build-checker\overlay\settings.json to userData | No |
| engine install | managed.ts:203, 209, 225, 250, 251, 276, 278, 279 (rm dir), 280 (rename), 299 | userData\pob-engine\<ver>(.partial)\<manifest names> | Version regex and safeName; no traversal |
| engine manager | engineManager.ts:117 (state.json), :221 / :232 / :254 rm | Children of enginesDir with engine.json or `.partial` | No |
| self-test screenshots | main.ts:688, 742, 759, 765, 772 | `--shots <dir>` (argv) | Local argv only (F5) |
| engine-check result | engineCheck.ts:84 | `--out` (argv) | Local argv only |
| scripts | engine-approve.mjs:25, sign-engine-list.mjs:24, make-icon.mjs:71, package.mjs:32 (rmSync bundle), :51; build-data.ts:30, 205; make-demo.ts:40-41 | Repo paths | Dev / CI |
| Reads of arbitrary paths | character.ts:90-93 (≤8 MB .xml), settings.json `characters[].file` | Any local file the user picked, or settings.json | Read-only; content goes to the parser and PoB, never off-box |

### Clipboard and keystrokes
main.ts:247 (snapshot of all formats, kept in memory), :263 clear, :273 private restore, :276 restore, :283 writeText(""), :289/294/333 readText; keystroke win32.ts:197-203. These are triggered only by the hotkey (while PoE is focused) or by "Check item in clipboard" (tray or Settings click). Nothing is sent anywhere.

### Registry and login items
appShell.ts:59 setLoginItemSettings (HKCU Run, `--hidden`); turned on by default on the first packaged run at appShell.ts:63-67 (F11). installer.nsh:6-7 deletes both Run values on uninstall. No other registry access.

### eval, Function, vm, dynamic import/require
None. createRequire is used only for the fixed names "koffi" (win32.ts:54, luaHost.ts:24) and "electron-updater" (appShell.ts:95). `new RegExp(variant.re)` at importer/src/stats/data.ts:93 takes committed data: 9,858 patterns, metacharacters limited to `+` and `?`, no nested quantifiers.

### IPC from renderer windows
Every Settings channel goes through handleSettings with fromPage (main.ts:658-684): the sender must be the Settings webContents, main frame, file URL equal to settings.html. The overlay window gets only `overlay:resize` (a number, clamped). Folder and file paths for DLL-relevant choices come only from the OS dialog (main.ts:561-587). settings:character-file is confined to the PoB builds folder (character.ts:273-278; Windows path.join cannot switch drive). Renderers run with contextIsolation and sandbox, CSP `default-src 'self'; script-src 'self'`, no innerHTML/insertAdjacentHTML/document.write, and navigation, webview and permissions are all denied (main.ts:788-798).

---

## 3. Bundle vs source

- **Reproducible rebuild.** I compiled the current importer/src and overlay/src with tsc into the scratchpad, bundled with the project's esbuild 0.28.2 using the same options as package.mjs, and diffed against overlay/bundle with only the `// <path>` module-marker comments removed. main.js: 13,611 lines, **identical**. hostProcess.js: 95 lines, **identical**.
- **Asar.** bundle/main.js and bundle/hostProcess.js inside release/win-unpacked/resources/app.asar are byte-identical to overlay/bundle. All src/renderer files are byte-identical to source. resources/engines.json, pob/bridge.lua, pob/_SimpleGraphic.def.lua and data/*.json are byte-identical to source. app-config.json = `{}`; there is no app-update.yml. The asar holds only bundle/, src/renderer/, package.json and node_modules for koffi (+@koromix/koffi-win32-x64) and electron-updater with its dependency tree (builder-util-runtime, fs-extra, js-yaml, semver, lazy-val, lodash.*, sax, debug, ms, tiny-typed-emitter, graceful-fs, jsonfile, universalify, argparse).
- **URLs in main.js (all explained):** the 8 build-site raw URLs (sites.ts), `https://${u}` (sites.ts:74), `https://github.com/${repo}/releases/download/pob-engines/pob-engines.json` (config.ts:31), `https://raw.githubusercontent.com/${POB_REPO}` and `.../${tag}/manifest.xml` (managed.ts:17, engineCheck.ts:39), `https://api.github.com/repos/${POB_REPO}/releases/latest` ×2 (engineManager.ts:176, engineCheck.ts:35), and `http://...` inside a comment in is-unsafe's shell-context detector (fast-xml-parser dependency, line 7855). hostProcess.js has no URLs.
- **Hostnames:** api.github.com, github.com, raw.githubusercontent.com, pobb.in, pob.codes, api.pob.codes, poe.ninja, maxroll.gg, pastebin.com, pastebinp.com, rentry.co, poedb.tw (the others matched were code identifiers). **IPv4 literals: none. Hex strings of 32+ characters: none.**
- **Base64 of 40+ characters:** only the Ed25519 public key (engineList.ts) and the identifier `ExcludeClipboardContentFromMonitorProcessing` (win32.ts).
- **Sink counts in the bundle:** child_process 0, eval 0, new Function 0, vm 0, WebSocket/net/dns/http.request 0. fetch( 2: both in engineCheck; other calls go through injected fetchFn/doFetch variables. "spawn" hits are spawnWeight/spawns from the importer. `String.fromCharCode`/`atob` come from pako, the codec and strnum, which are benign.
- **Third-party code bundled:** pako 2.2.0 and fast-xml-parser 5.12.1 with its dependencies @nodable/entities, fast-xml-builder, is-unsafe, path-expression-matcher, strnum, anynum and xml-naming. All of these are by the same author (Amit Gupta / NaturalIntelligence) and none has install scripts. Both lockfiles resolve every package from registry.npmjs.org with integrity hashes. Install scripts: esbuild, fsevents, electron-winstaller and koffi, which are the expected ones.

---

## 4. Unicode / Trojan Source scan (CVE-2021-42574)

188 first-party text files scanned (importer, overlay, .github, .claude, security-audit, root docs; node_modules, dist, bundle and release excluded) for U+202A–202E, U+2066–2069, U+200B–200D, U+200E/200F, U+061C, U+2060–2064, U+00AD, U+180E, U+2028/2029, tag characters, variation selectors, and U+FEFF anywhere except offset 0.

- **Bidi controls: none. Zero-width characters: none.**
- U+FEFF mid-file appears 4 times, all as a literal BOM inside a regex or template used to strip or test a BOM: importer/src/importBuild.ts:35, importer/src/xmltree.ts:36, importer/tests/import.test.ts:96, overlay/src/main/pob/engineList.ts:75. Benign, but invisible (F12).
- U+FE0F appears only in emoji in Markdown (.claude reference doc, notes file).
- **Homoglyphs.** I parsed all 75 JS/TS files with the TypeScript AST and found **0 non-ASCII identifiers**. The Lua files have no non-ASCII characters outside strings and comments. The non-ASCII characters in code (… · → ← – — × − “ ” ✓ ✗ ─ » ä Ë ⚠) are all in strings or comments.

---

## 5. Findings

### F1. CI approval runs unreviewed upstream code next to the write token and the signing key
- **Status:** weakness (the most significant item)
- **Location:** .github/workflows/pob-engine.yml:26-29, 39-40, 64-79, 88-97; overlay/src/main/engineCheck.ts:33-49
- **Attack vector:** Every 6 hours the job fetches the latest upstream PoB release (TOFU) and executes its Lua (full os/io) and DLLs in `npx electron . --engine-check`. The job-level `GH_TOKEN: ${{ github.token }}` (contents, pull-requests and issues: write) is in that step's environment. The later step on the same runner VM receives `ENGINE_SIGNING_KEY`. A compromised or malicious PoB release could:
  1. use the token to push to unprotected branches, or open PRs and issues;
  2. tamper with files on the runner (e.g. overlay/scripts/sign-engine-list.mjs, pob/engines.json or node) so the signing step leaks the key or signs attacker entries.
  Separately, a passing functional test is enough to approve and auto-publish a signed list to all installed apps within hours, with no human review.
- **Impact:** An upstream PoB compromise becomes write access to this repo and theft of the engine signing key (persistent ability to approve any version-like ref in the PoB repo). Without the theft it is still automatic distribution to users.
- **Fix:** Run the check in a job with `permissions: {}` (or contents: read) and no secrets, and pass result.json as an artifact. Put signing and PR creation in a separate job behind a protected environment with required reviewers. Drop the job-level GH_TOKEN.
- **Confidence:** high

### F2. Script injection through the workflow_dispatch input
- **Status:** weakness (low)
- **Location:** pob-engine.yml:48 `$tag = "${{ inputs.tag }}"`
- **Attack vector:** The input is interpolated into the PowerShell source before the regex check at :52 runs. Anyone who can dispatch the workflow (write access) can run commands with the job's token. Use `env: TAG: ${{ inputs.tag }}` instead.
- **Impact:** Command execution in CI by a user who already has write access.
- **Confidence:** high

### F3. Third-party actions pinned by tag, not commit SHA
- **Status:** noteworthy
- **Location:** actions/checkout@v4, setup-node@v4, upload-artifact@v4 in both workflows
- **Attack vector:** A moved tag runs new code in CI with the token or secrets.
- **Fix:** Pin to commit SHAs.
- **Confidence:** high

### F4. App updates are not code-signed
- **Status:** noteworthy
- **Location:** appShell.ts:89-124; package.mjs:76-106; release.yml (no signing certificate, no publisherName)
- **Attack vector:** When RELEASES_REPO is set, update integrity rests only on the GitHub releases account and token (sha512 in latest.yml from the same place). autoDownload and autoInstallOnAppQuit are on.
- **Impact:** Whoever controls the releases repo or RELEASES_TOKEN controls code on every install. Inactive in this build (app-config.json `{}`, no app-update.yml).
- **Confidence:** high

### F5. Developer CLI modes are live in the packaged app
- **Status:** weakness (low)
- **Location:** main.ts:35-38, 686-785, 815; engineCheck.ts
- **Attack vector:**
  - `--engine-check <tag>` installs and runs any upstream tag without the approved list (TOFU).
  - `--engines-dir <dir>` points the engine folder anywhere.
  - `--self-test --guide/--item/--character <file>` reads files, and `--shots <dir>` writes PNGs anywhere.
  These are reachable through a crafted shortcut or command line.
- **Impact:** Requires the ability to launch the app with arguments (same-user), so the marginal impact is small. Gate these behind `!app.isPackaged`.
- **Confidence:** high

### F6. Installed engine files are not re-verified at startup
- **Status:** noteworthy
- **Location:** engineManager.ts:135-157; managed.ts:238-239, 291
- **Attack vector:** Once installed, engine files and manifest.xml are trusted on engine.json alone. A same-user process can swap lua51.dll or Lua files and the change persists.
- **Impact:** Persistence for a same-user attacker. Re-checking sha256(manifest.xml) at startup is cheap; a periodic full SHA-1 re-check is optional.
- **Confidence:** high

### F7. "Own install" mode loads whatever PoB folder it is given
- **Status:** noteworthy (by design)
- **Location:** character.ts:156-158, 374-383; engine.ts:39-64; store.ts:90-94, 148-150
- **Attack vector:** lua51.dll and Lua are loaded from the user's PoB folder with no integrity check. settings.json `pobDir` plus `pobEngine:"install"` selects the folder. localFolder accepts mapped network drive letters (e.g. `Z:\`), despite the comment saying network folders are refused. Default candidates include %APPDATA%.
- **Impact:** A same-user writer of settings.json or %APPDATA% gets the DLL loaded. That is equivalent to the user's own privileges.
- **Confidence:** high

### F8. PoB parses untrusted builds with the full Lua stdlib and network modules available
- **Status:** noteworthy (defense in depth)
- **Location:** luaHost.ts:34 (luaL_openlibs); bridge.lua:9-10, 31-37
- **Attack vector:** PoB parses untrusted shared builds and item text with os.execute, io.popen and package.loadlib available. socket.dll, lcurl.dll and lua/socket.lua are installed, and only `lcurl.safe` is blocked. Everything runs in an unsandboxed utility process.
- **Impact:** Any PoB parser bug becomes code execution as the user. Fix: after boot, nil out os.execute, io.popen and package.loadlib, and block `require("socket"/"lcurl")`.
- **Confidence:** medium (PoB itself not audited)

### F9. Online-list semantics
- **Status:** noteworthy
- **Location:** engineList.ts:102-106; engineManager.ts:129-132
- **Attack vector:** Signed online entries override built-in entries for the same version. There is no rollback or freshness check on `updatedAt`. TAG also matches same-named branches in the upstream repo.
- **Impact:** Requires the signing key. Low.
- **Confidence:** high

### F10. Unused function accepts unsigned lists
- **Status:** noteworthy
- **Location:** engineManager.ts:260-264 `readListFile`
- **Attack vector:** It falls back to unsigned lists. Nothing calls it today; if it were ever wired into the app it would bypass the signature. Remove it or make it signed-only.
- **Confidence:** high

### F11. Start with Windows is turned on silently
- **Status:** noteworthy (consent, not malicious)
- **Location:** appShell.ts:63-67
- **Attack vector:** The HKCU Run entry is enabled on first run without asking. It can be switched off in Settings and the uninstaller removes it.
- **Confidence:** high

### F12. Literal invisible U+FEFF in source
- **Status:** noteworthy
- **Location:** importBuild.ts:35, xmltree.ts:36, engineList.ts:75, import.test.ts:96
- **Attack vector:** Benign BOM stripping, but the character is invisible in review. Prefer `\uFEFF`.
- **Confidence:** high

### F13. Generated data diffs are hidden from review
- **Status:** noteworthy
- **Location:** .gitattributes `importer/data/generated/*.json -diff`
- **Attack vector:** Changes to 4 MB of data that is turned into RegExps are hidden in diffs. I checked the content: data only; regexes use only `+` and `?`; the only URL is the RePoE attribution. I did not regenerate it from RePoE, because the script's output paths are hard-coded into the project.
- **Confidence:** medium

### F14. Per-file integrity relies on SHA-1
- **Status:** noteworthy
- **Location:** managed.ts:145-147
- **Attack vector:** The SHA-1 comes from PoB's manifest; the manifest itself is pinned with SHA-256. Exploiting it would need a SHA-1 collision planted upstream.
- **Confidence:** high

**Malicious: none. Suspicious: none.**

## 6. Not verified
- Native binaries: koffi's .node, electron.exe, and the PoB DLLs (only hash-pinned, not analysed). I relied on lockfile sha512 integrity enforced by npm and did not recompute tarball hashes.
- PoB upstream Lua and its build/item parsers (third-party).
- Contents of the compressed NSIS installer. I compared win-unpacked from the same build run instead.
- GitHub-side settings: branch protection, whether RELEASES_REPO, RELEASES_TOKEN or ENGINE_SIGNING_KEY are configured, and whether the CI secret is the same key as keys/.
- Regeneration of importer/data/generated from RePoE.
- Electron itself was not run, as instructed.
- .claude/skills/impeccable (a third-party dev tool that downloads its own binary from GitHub) is outside app scope and was only skimmed.
