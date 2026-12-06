# PoEssential: code integrity audit (auditor A)

Date: 2026-12-06
Question: does the first-party code contain malicious, hidden or backdoor functionality (CWE-506, CWE-912) or supply-chain hooks?
Method: I read every in-scope file in full. I did not rely on any comment, commit message, README or earlier audit. Everything was read-only and the app was never run. Supporting checks:

- A scan for Trojan Source characters, meaning any byte outside printable ASCII, in every in-scope text file.
- Repo-wide greps for network, process, eval, dynamic-load, time-bomb and environment-condition patterns, used to confirm the inventory below is complete.
- A byte comparison of the shipped `release/win-unpacked/resources/*` against the source files.
- A read of `bundle/hostProcess.js` and a grep of `bundle/main.js` for call sites.
- A check that every regex in `importer/data/generated/stats.json` has the shape the generator produces.
- A check that the Ed25519 key pair on disk matches the public key built into the app.

Files in scope, all read in full:

- importer/src/** (21 files)
- importer/scripts/** (2)
- importer/tests/** (8 test files plus helpers/makeBuild.ts; the XML fixtures were grepped only)
- overlay/src/main/** (26)
- overlay/src/renderer/** (html, js, css, cjs; woff2 binaries not examined)
- overlay/pob/bridge.lua, overlay/pob/_SimpleGraphic.def.lua, overlay/pob/engines.json
- overlay/scripts/** (4)
- overlay/build/installer.nsh and app-config.json
- overlay/start-overlay.cmd, importer/run-all.cmd
- both package.json files and both tsconfig.json files
- .github/workflows/pob-engine.yml and release.yml
- .gitignore, .gitattributes

---

## Verdict (summary)

**I found no evidence of malicious, backdoor or deliberately hidden functionality.**

- Every outbound request goes to a host the feature needs: the 8 build-sharing sites, GitHub (raw / api / releases) for PoB and the optional update feed, and RePoE for the dev-time data build.
- No request sends user data. Requests carry only a build id or a PoB tag in the URL, plus a fixed User-Agent.
- There is no telemetry, no eval, `new Function` or computed import, no obfuscated or encoded strings, no time, user or machine conditions, and no Trojan Source characters.
- The app sends one keystroke: Ctrl+Alt+C, and only on the user's hotkey while PoE is in front.
- The app makes one registry change, the documented "start with Windows" HKCU Run value.
- The shipped resources are byte-identical to the source.

The issues I did find are design and hardening weaknesses. The most significant ones are in the CI/supply-chain path (F1–F3). They are listed below.

---

## 1. Inventory

### 1a. Outbound network destinations

| # | Where (file:line) | Destination | Data sent | Trigger |
|---|---|---|---|---|
| N1 | importer/src/importBuild.ts:92-96 (URL built in sites.ts:17-59, 72-82) | `pobb.in/pob/<id>`, `api.pob.codes/<id>/raw`, `poe.ninja/poe1/pob/raw/<id>`, `maxroll.gg/poe/api/pob/<id>`, `pastebin.com/raw/<id>`, `pastebinp.com/raw/<id>`, `rentry.co/paste/<id>/raw`, `poedb.tw/pob/<id>/raw` | GET. Build id in the path (`[\w-]+` only; query and fragment stripped). UA `PoEBuildChecker/0.1.0 (build importer)` (importBuild.ts:30). `redirect: "follow"`. Response capped at 4 MB. | The user pastes a link in Settings (main.ts:512 guide import, main.ts:559 character import) |
| N2 | overlay/src/main/pob/managed.ts:150-164 (fetchBytes), 242 (manifest), 218 + 69-73 (files), 285-300 (ensureTrees) | `raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/<tag>/manifest.xml` and `/<tag>/{src,runtime}/<file>` | GET only. UA `PoEssential (PoB engine)`. No user data. | Automatic: at startup (main.ts:849 → character.ts:141-143 → engineManager.ts:72-76), every 6 h, and when a build needs an older passive-tree version |
| N3 | overlay/src/main/pob/engineManager.ts:174-185 | `api.github.com/repos/PathOfBuildingCommunity/PathOfBuilding/releases/latest` | GET. UA `PoEssential`. | Every engine check (startup + 6 h) |
| N4 | engineManager.ts:159-171; URL from config.ts:27-31 | `github.com/<releasesRepo>/releases/download/pob-engines/pob-engines.json`, or any https `engineListUrl` from app-config.json | GET. UA `PoEssential`. The response must carry a valid Ed25519 signature (engineList.ts:71-88). | Only when app-config.json sets it. **Off in this build** (`build/app-config.json` and `release/.../app-config.json` are both `{}`) |
| N5 | overlay/src/main/appShell.ts:89-124 | electron-updater feed (GitHub releases of `releasesRepo`) | Standard updater requests. Sets autoDownload and autoInstallOnAppQuit. | Only if `resources/app-update.yml` exists. **Not present in this build**, so updates are off |
| N6 | overlay/src/main/engineCheck.ts:35, 39, 49 | api.github.com latest release; raw.githubusercontent manifest and files | GET only | Only with the `--engine-check` command-line flag (meant for CI) |
| N7 | overlay/src/main/main.ts:129-132 | Any `https://` URL, opened in the default browser | The URL | Only via window.open from the Settings page. The page contains no links. |
| Dev/CI | importer/scripts/build-data.ts:26-30 | `repoe-fork.github.io/<file>.min.json` | GET, UA `PoEBuildChecker/0.1.0 (data build)` | Manual `npm run data` |
| Dev/CI | importer/run-all.cmd:30, 42 | pobb.in (two fixed build ids) | GET | Manual test script |
| Dev/CI | .github/workflows/pob-engine.yml:50, 68-69, 77, 98-102, 115-129 | api.github.com; npm registry; Electron binary download; PoB raw files; `gh release`, `git push`, `gh pr`, `gh issue` | Repo content only | Schedule every 6 h, or manual dispatch |
| Dev/CI | .github/workflows/release.yml:30-31, 53; overlay/scripts/package.mjs:58, 106 | npm registry; Electron download; GitHub release upload (electron-builder publish) | Build artifacts | Version tag or manual |

Nothing else in first-party code opens a socket. The grep for `fetch(`, `http`, `net`, `ws`, `WebSocket`, `XMLHttpRequest` and similar found nothing beyond the rows above. I found no telemetry, crash reporting or analytics.

### 1b. File writes, renames and deletes

| Where | Path it can reach | Notes |
|---|---|---|
| store.ts:224-229 | `%APPDATA%\PoEssential\settings.json` (via `.tmp` and rename) | Atomic write |
| store.ts:214-216 | `settings.json.unreadable-<timestamp>` | Backup copy when the file is corrupt |
| diag.ts:31, 40-44, 51 | `userData\overlay.log`, rotated to `overlay.log.old` at 512 KB | Local log |
| appShell.ts:38-50 | Copies `%APPDATA%\@poe-build-checker\overlay\settings.json` to `userData\settings.json` | Packaged app only, once, and only if the target is missing |
| managed.ts:203, 209, 225, 250-251, 276-280, 297-299 | `userData\pob-engine\<version>[.partial]\<manifest file names>` | `<version>` must match `^\d{1,4}(\.\d{1,4}){1,3}$` (engineList.ts:38). File names go through `safeName` (managed.ts:42-50): no `..`, no absolute paths, no `\ : * ? " < > |` or control characters. |
| engineManager.ts:115-118 | `userData\pob-engine\state.json` | |
| engineManager.ts:221, 232, 242-257 | `rm -rf` of version folders inside enginesDir: a failed version, `.partial` leftovers, and older versions that contain `engine.json` | Limited to enginesDir. enginesDir can be redirected by `--engines-dir` (see F6). |
| engineCheck.ts:49, 84 | `%TEMP%\poessential-engine-check-<pid>\…`, plus the `--out <file>` given on the command line | `--engine-check` only |
| main.ts:38, 687-688, 742, 759, 765, 772 | userData moved to `%TEMP%\poe-overlay-selftest-<pid>`; PNG screenshots written to the `--shots <dir>` given on the command line (default `%TEMP%\poe-overlay-shots`) | `--self-test` only |
| Clipboard: main.ts:263, 283, 276; win32.ts:149-181 | System clipboard | Clear, write empty text (fallback), or restore the previous content (plain text is restored with the "exclude from history/cloud" formats) |
| Registry: appShell.ts:57-60 (via Electron `setLoginItemSettings`) | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\PoEssential` = `"<exe>" --hidden` | Turned on automatically on the first run (appShell.ts:62-67), see F7 |
| Registry: build/installer.nsh:4-9 | Deletes the same Run value and its `StartupApproved\Run` entry on uninstall (not on update) | |
| Build: package.mjs:32, 47-51; make-icon.mjs:70-71 | `overlay/bundle/`, `overlay/build/app-config.json`, `overlay/build/icon.png`, `overlay/release/` | Inside the repo |
| Build: engine-approve.mjs:25, sign-engine-list.mjs:24 | `overlay/pob/engines.json`, the given output file | Inside the repo / RUNNER_TEMP |
| Build: build-data.ts:22, 30, 202-205; make-demo.ts:38-41 | `importer/data/repoe/`, `importer/data/generated/`, `importer/examples/` | Inside the repo |

There are no writes outside the app's own folders, %TEMP%, the repo, and the paths given on the command line. Nothing writes to the PoB install or the Builds folder from JS.

### 1c. Process launches, code execution and native calls

| Where | What |
|---|---|
| engine.ts:100-105 | `utilityProcess.fork(bundle/hostProcess.js)`. Working directory is the PoB folder. Environment is the parent's plus `POB_DIR` and `BRIDGE_DIR`. |
| luaHost.ts:24-35 | `koffi.load(<pobDir>\lua51.dll)`, then `luaL_newstate` and `luaL_openlibs`. This is a **full** Lua standard library (os, io, ffi). |
| hostProcess.ts:28-43 | Sets `BRIDGE_DIR` (JSON-quoted), runs `bridge.lua`, then runs `luaCall(fn, args)` for each request. `fn` must match `^[A-Za-z_][\w.]*$` and comes only from engine.ts, which sends four fixed names. Arguments are quoted as Lua long-bracket strings by `luaLiteral` (luaHost.ts:56-68). I checked that quoting cannot break out, and the tests in security.test.ts:17-21 cover it. |
| bridge.lua:12, 39; _SimpleGraphic.def.lua:439-464 | `dofile` / `loadfile` of PoB's own Launch.lua and its modules, from the PoB folder. Stubs that do nothing for `SpawnProcess`, `OpenURL`, `LaunchSubScript`, `Copy`/`Paste`, `Restart` and `Exit`. `require("lcurl.safe")` returns nil (bridge.lua:30-37). |
| win32.ts:53-77 | koffi bindings to user32 and kernel32: GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId, OpenProcess (0x1000, query-limited), QueryFullProcessImageNameW, CloseHandle, GetAsyncKeyState, keybd_event, the clipboard functions, and GlobalAlloc/Lock/Unlock/Free and RtlMoveMemory. I found no ReadProcessMemory, hooks, SendInput, screen capture or registry APIs. |
| appShell.ts:94-95, 127-129 | `require("electron-updater")` (a constant module name); `quitAndInstall` only on a user click and only when an update is ready |
| main.ts:742, 759, 763, 772 | `webContents.capturePage()`, but only of the app's own windows, and only in `--self-test` |
| package.mjs:24, 28-29, 52 | `execSync` with the shell, on constant commands only (`npm run build`, `npx tsc`, `node scripts/make-icon.mjs`) |
| start-overlay.cmd / run-all.cmd | `npm install`, `node node_modules\electron\install.js`, `npx tsc`, `vitest`, `node dist\cli.js …`, then start electron |
| Workflows | `npm ci`, the Electron install script, `npx electron . --engine-check` (which runs the downloaded PoB lua51.dll), `node scripts/*.mjs`, `gh`, `git push --force` to `pob-engine/<v>` |

I found no `child_process` in the app at runtime, no PowerShell or cmd invocation, no `eval` or `new Function`, and no `import()` or `require()` with a computed name.

### 1d. Keystrokes, clipboard, registry and input monitoring

- **Keystrokes sent:** win32.ts:190-205 only. It presses VK_CONTROL (0x11) and VK_MENU (0x12) if they aren't already held, then VK_C (0x43) down and up, then releases what it pressed. That is one Ctrl+Alt+C. The only call site is main.ts:284, in `readItemFromGame` ← `onHotkey`. The hotkey is registered only while the foreground window's exe matches `PathOfExile*.exe` and its title is exactly "Path of Exile" (win32.ts:122-128; main.ts:409-433, 436-457).
- **Key-state reads:** `GetAsyncKeyState` for Ctrl and Alt only, at hotkey time (win32.ts:193). There is no keylogging.
- **Global shortcuts:** the user's hotkey (main.ts:418); `Escape` while the panel is visible (main.ts:195, unregistered at 208); a register/unregister probe that checks whether a hotkey is valid (main.ts:499-508).
- **Clipboard reads:**
  - On hotkey press: a full snapshot of every format (main.ts:245-253), held in memory only, to restore afterwards; then `readText` (289, 294).
  - On "Check item in clipboard" (tray item or Settings button): `readText` (main.ts:331-339).
  - The clipboard sequence number, which is a counter only (win32.ts:136-139).
  - There is no background clipboard polling.
- **Foreground polling:** every 300 ms (main.ts:436-457) the app reads the foreground window's title and exe path for any app (win32.ts:94-119). The title is only compared with "Path of Exile" and is never stored. The exe file name goes into in-memory diagnostics shown in Settings and is not written to the log (main.ts:442-446).
- **Cursor position:** polled every 50 ms only while the panel is visible (main.ts:227-238).
- **Registry:** only the Run value in 1b.
- **Local files read without an explicit pick:**
  - On first run, the newest `.xml` under `Documents\Path of Building\Builds` is imported automatically (character.ts:130, 215-225).
  - That folder is listed (2 levels deep, up to 200 entries) every time Settings refreshes (character.ts:407-410).
  - Legacy migration hashes the files in that folder (character.ts:199-213).
  - The tracked character file is re-read when it has changed (character.ts:310-327).
  - Known PoB install folders are probed for files (engine.ts:44-64).

---

## 2. Findings

### F1. CI auto-approves and auto-signs new PoB releases with no human review
- **Status:** weakness (supply chain). **Confidence:** high.
- **Location:** .github/workflows/pob-engine.yml:17-19, 71-102; overlay/src/main/engineCheck.ts:33-45; overlay/scripts/engine-approve.mjs; overlay/scripts/sign-engine-list.mjs.
- **What it does:** every 6 h, the workflow takes whatever PoB's "latest release" tag is. It downloads that tag's `manifest.xml` and **computes the pinned SHA-256 from that same download** (engineCheck.ts:39-45), which is trust on first use. It runs functional tests on it. If they pass, it signs the list and publishes it to the releases repo (lines 88-102) **before** any person reviews it; the PR to the built-in list comes afterwards (104-119). Installed apps fetch the signed list and switch to the new engine within hours. That engine is native code (lua51.dll) plus Lua with full os/io/ffi, running as the user.
- **Why it matters:** the signature only means "CI's functional tests passed". If the upstream PoB repo, a maintainer account, or GitHub raw delivery were compromised during the CI fetch, a malicious engine that still computes numbers would be signed and pushed to every user automatically (CWE-829 / CWE-494).
- **Current exposure:** dormant in this build. app-config.json is `{}`, so clients fetch no online list. It becomes active once `RELEASES_REPO` and `ENGINE_SIGNING_KEY` are configured.
- **Benign explanation:** chosen for timeliness and documented in the workflow header. It is not hidden.
- **Recommendation:** require a person to approve before publishing (an environment with required reviewers), or publish only from the merged built-in list.

### F2. CI runs third-party code next to write tokens and the signing secret
- **Status:** weakness. **Confidence:** high.
- **Location:** pob-engine.yml:26-29 (contents, PRs and issues: write), 39-40 (job-wide `GH_TOKEN: github.token`), 42 (`actions/checkout@v4`, which keeps the token in `.git/config`), 64-79 (`npm ci` with lifecycle scripts, the Electron download, and execution of the downloaded PoB lua51.dll), 88-97 (`ENGINE_SIGNING_KEY` exposed later in the **same job and runner**).
- **Why it matters:** code from the dependency install scripts or the PoB release under test runs with a write-capable GITHUB_TOKEN. It can also tamper with the workspace or `$GITHUB_ENV` (for example NODE_OPTIONS, or by overwriting `scripts/sign-engine-list.mjs`) before the signing step reads the secret (CWE-200 / CWE-829). Actions are pinned by tag, not by SHA.
- **Recommendation:** put the engine check in its own job with read-only permissions and `persist-credentials: false`. Pass only the result JSON as an artifact to a separate signing/publish job. Use `npm ci --ignore-scripts` where possible, and pin actions by SHA.

### F3. workflow_dispatch input interpolated into a PowerShell script
- **Status:** weakness (CWE-78). **Confidence:** high.
- **Location:** pob-engine.yml:48 (`$tag = "${{ inputs.tag }}"`).
- **What it does:** the input is pasted into the script text before it runs. The regex check on line 52 happens after the script has already been parsed, so it doesn't prevent injection.
- **Why it matters:** anyone with dispatch (write) rights can run commands under the job's write token. The impact is low because those users already have write access.
- **Fix:** pass the input through `env:` and read `$env:TAG`.

### F4. The bridge's "no network" control is partial
- **Status:** weakness (defence in depth). **Confidence:** medium.
- **Location:** overlay/pob/bridge.lua:30-37; overlay/src/main/pob/luaHost.ts:26-34; overlay/src/main/pob/managed.ts:105-119.
- **What it does:** only `require("lcurl.safe")` is neutralised. `needed()` does not exclude `lcurl.dll` or other runtime DLLs from the managed download. `luaL_openlibs` loads the full standard library. `package.cpath` includes `.\?.dll` (bridge.lua:10).
- **Why it matters:** PoB code calling `require("lcurl")` (without `.safe`), `os.execute`, `io.popen` or LuaJIT FFI would not be stopped. The comment "No network access from the bridge" overstates the control. This is only exploitable if the engine itself is malicious (see F1).
- **Benign explanation:** PoB itself only uses `lcurl.safe`, so the stub is functionally enough for real PoB.
- **Hardening:** set `os.execute`, `io.popen` and `package.loadlib` to nil, and block `lcurl*` by prefix after PoB starts.

### F5. Engine integrity is SHA-1 per file and isn't re-checked when loaded
- **Status:** weakness (low). **Confidence:** high.
- **Location:** managed.ts:123, 145-147, 224, 239; engineManager.ts:135-157.
- **What it does:** each file is checked against the SHA-1 listed in PoB's manifest; the manifest itself is pinned by SHA-256. The CRLF variant is also accepted, the same way PoB's own updater does it. After installation, the folder counts as trusted if its `engine.json` says the approved `manifestSha256`. The DLL and Lua files are not re-hashed before `lua51.dll` is loaded.
- **Why it matters:** SHA-1 collisions are practical, though a second preimage is not, so this is weak but not directly exploitable. Local tampering of `userData\pob-engine` would go undetected, but that attacker already has user-level access.
- **Benign explanation:** this mirrors PoB's own updater.

### F6. Test and CI command-line modes are compiled into the production app
- **Status:** weakness / clean-but-noteworthy (CWE-912). **Confidence:** high.
- **Location:** main.ts:29-40, 686-785, 809-842; engineCheck.ts:19-86.
- **What it does:** the packaged app accepts these flags:
  - `--self-test` with `--guide`, `--character` and `--item <file>` (reads any file), `--shots <dir>` (writes PNGs to any folder), `--hold`, `--custom-list`, `--managed-engine`, `--auto-character`
  - `--engines-dir <dir>`, which redirects the managed engine folder; cleanup then `rm -rf`s subfolders there that contain `engine.json` or end in `.partial`
  - `--engine-check [tag]`, which downloads the **latest PoB release, or any tag given, and runs it without consulting the approved or signed list**
- **Why it matters:** these modes are reachable by anyone who can start the exe with arguments (a shortcut, or the Run value). That person already has user-level code execution, so this isn't a remote backdoor. Still, `--engine-check` is a code path that skips the approval check.
- **Benign explanation:** the modes are documented in code as self-test and CI tooling.
- **Recommendation:** honour these flags only when `!app.isPackaged`, or use a separate CI entry point.

### F7. "Start with Windows" is turned on by default on first run
- **Status:** clean-but-noteworthy (persistence). **Confidence:** high.
- **Location:** appShell.ts:62-67; main.ts:848.
- **What it does:** on the first run, the installed app sets HKCU Run → `PoEssential --hidden` without asking.
- **Why it's acceptable:** it is visible and can be switched off in Settings (settings.html:192-196). The uninstaller removes it (installer.nsh). It is the only persistence mechanism. I found no scheduled tasks, services, or Startup-folder entries.
- **Consider:** asking for consent on first run.

### F8. Foreground window title and exe are polled for every app
- **Status:** clean-but-noteworthy (privacy, CWE-359). **Confidence:** high.
- **Location:** main.ts:436-457; win32.ts:94-133.
- **What it does:** every 300 ms the app reads the foreground window's title and exe path, whatever the app is. The title is only compared and never kept. The exe file name is shown in Settings → Troubleshooting and isn't logged. Nothing is transmitted.
- **Why it's acceptable:** the hotkey gating needs it.

### F9. The user's newest PoB build is imported automatically, and builds are stored locally
- **Status:** clean-but-noteworthy (privacy). **Confidence:** high.
- **Location:** character.ts:130, 215-225, 233-254; store.ts.
- **What it does:** on first run, without a click, it reads the newest file under `Documents\Path of Building\Builds` and stores its XML in settings.json. This is shown as "picked automatically". The data stays local and isn't uploaded.

### F10. The local log contains item text and user paths
- **Status:** clean-but-noteworthy (CWE-532-like). **Confidence:** high.
- **Location:** main.ts:317-319 (first 3 lines of each copied item), character.ts:171 and engine.ts:115 (PoB folder paths, which include the Windows user name), engine.ts:133 (PoB stderr).
- **What it does:** these go only to `userData\overlay.log`. I found no upload path.

### F11. Escape is taken as a global hotkey while the panel is open
- **Status:** clean-but-noteworthy. **Confidence:** high.
- **Location:** main.ts:195, 208.
- **What it does:** while the panel is visible, Esc closes it and the game does not receive that press. It is released when the panel closes. This is not a keylogger.

### F12. The dev-time game-data download has no integrity pin
- **Status:** weakness (low, CWE-494). **Confidence:** high.
- **Location:** importer/scripts/build-data.ts:21-32.
- **What it does:** downloads RePoE JSON over HTTPS with no hash. The output is data only, but its `re` strings are compiled with `new RegExp` at runtime (importer/src/stats/data.ts:93).
- **What I checked:** all 9,858 regex variants in the shipped `stats.json` have exactly the generator's shape (`^`, escaped literal text, number captures, `$`), so no regex was hand-inserted (no ReDoS or logic injection). The other generated files only have the expected top-level keys. They are loaded by data.ts:74-112 with `JSON.parse` only.

### F13. The signing private key sits in plaintext in the workspace
- **Status:** clean-but-noteworthy. **Confidence:** high.
- **Location:** keys/engine-signing-key.pem (gitignored by .gitignore:21-22; `git ls-files keys` returns nothing).
- **What I checked:** it is an Ed25519 key, and its public half matches `ENGINE_LIST_PUBLIC_KEY` in engineList.ts:33-36 and keys/engine-signing-key.pub.pem.
- **Why it matters:** anyone with this folder could sign engine lists. The impact is limited, because a signed entry can only select a tag and manifest hash from PoB's own GitHub repo (tag regex at engineList.ts:39; download host fixed at managed.ts:17). They could, for example, roll users back to an older PoB. Keep the key out of shared or synced folders.

### F14. Release and update channel
- **Status:** clean-but-noteworthy. **Confidence:** medium.
- **Location:** appShell.ts:89-129; package.mjs:56-107; release.yml.
- **What it does:** when enabled, electron-updater downloads and installs on quit, from GitHub releases. The installer is not code-signed. Whoever holds `RELEASES_TOKEN` controls code on users' machines. This is standard for Electron apps.
- **Current state:** **disabled in this build**. There is no `app-update.yml` and app-config is `{}`.
- **Good:** the Electron fuses are set hard (package.mjs:95-105): RunAsNode off, NODE_OPTIONS and inspect off, ASAR integrity on, app loaded only from the asar.

### F15. Minor hygiene items
- **Status:** clean-but-noteworthy (low).
- overlay/package.json:31-33: `allowScripts` is not a field npm enforces as far as I know, so `npm ci` still runs every dependency's install script. Please verify; it may give a false sense of protection.
- overlay/package.json:17: the `preview` script points to `scripts/serve-renderer.mjs`, which doesn't exist (a dangling reference, harmless).
- main.ts:129-132: the Settings window opens any `https://` URL in the browser, with no allow-list. Low risk: the page has no links and inserts all build-derived text with `textContent`, under a CSP of `script-src 'self'`.
- `release/win-unpacked/resources/elevate.exe` comes from electron-builder, not from this project.

### F16. Trojan Source and obfuscation check
- **Status:** clean. **Confidence:** high.
- **No hidden characters:** I found no bidi controls (U+202A–202E, U+2066–2069) and no zero-width characters (U+200B–200D, U+2060) in any in-scope file. The non-ASCII characters are typographic only (· — – … → − ✓ ✗ » and so on).
- **U+FEFF** appears only inside regexes that strip a BOM: importBuild.ts:35, xmltree.ts:36, engineList.ts:75, import.test.ts:96.
- **No obfuscation:** I found no base64, hex or char-code strings that build URLs or commands. The only base64 handling is PoB share-code decoding (codec.ts) and signature decoding (engineList.ts:80-81).

### F17. Security controls that are present and work
- **Status:** clean. Recorded because these are the controls a backdoor would typically weaken.
- **IPC:** every Settings IPC handler checks the sender's webContents, that it is the main frame, and the exact `file://` path of settings.html (main.ts:657-684). The overlay's `resize` message checks overlay.html the same way.
- **Windows:** both windows use `contextIsolation`, `sandbox: true` and no nodeIntegration. Navigation, redirects, webviews and window.open are blocked; permissions are denied (main.ts:787-798).
- **Settings file:** settings.json is validated field by field (store.ts:59-178).
- **PoB folder:** only a local drive path is accepted, never a network share (store.ts:89-94, used by main.ts:579-587, which uses the system folder dialog only).
- **Build import:** decompression is size-capped, downloads are capped at 4 MB, and the item parser was rewritten to avoid ReDoS (codec.ts, importBuild.ts, item.ts), with tests in security.test.ts.
- **Signed list:** the Ed25519 check has no bypass path. Every failure returns `undefined`, the cached list is re-verified on every start (engineManager.ts:129-132), and an unsigned list is never accepted by the app; `readListFile`, which falls back to plain JSON, is used by tools only.
- **Manifest:** paths are sanitised and Windows-only entries are kept (managed.ts:42-66). Installs are atomic via `.partial` and rename, and every file is hash-checked.

### F18. Shipped artifacts match the source
- **Status:** clean. **Confidence:** high for the files compared.
- These files in `overlay/release/win-unpacked/resources/` are byte-identical to the source: `pob/bridge.lua`, `pob/_SimpleGraphic.def.lua`, `engines.json`, and `data/{stats,mods,bases,item-classes}.json`.
- `overlay/bundle/hostProcess.js` matches hostProcess.ts and luaHost.ts.
- In `overlay/bundle/main.js`, every network, keystroke, file-write, login-item and openExternal call site corresponds to the source sites listed above. The only hosts in it are the 8 build sites, github.com, raw.githubusercontent.com and api.github.com.

---

## 3. Final verdict

**I found no evidence of malicious or hidden functionality** (CWE-506 / CWE-912) in the first-party code.

- Data sent off the machine is limited to a build id or PoB tag in GET URLs, plus fixed User-Agents.
- I found no exfiltration of clipboard, builds, paths or user names; no telemetry; no hidden network calls; no dynamic code loading from the network into JS; and no time bombs or environment-conditioned behaviour.
- The app sends one keystroke (Ctrl+Alt+C on the hotkey) and makes one registry change (the documented HKCU Run value).

The real risks are in the supply-chain design:

- **F1:** automated signing of whatever PoB publishes, with the hash taken at CI time.
- **F2:** CI runs third-party code next to write tokens and the signing secret.
- **F6:** CI and self-test command-line modes, including one that skips approval, ship in the production exe.
- **F4:** the Lua sandbox is only partial.

None of these looks deliberately hidden: each is commented in the code. But together they are where a future injection would most likely do harm.

### What I could not verify
- **Dependencies:** koffi, electron, electron-updater, fast-xml-parser, pako, the electron-builder output, and everything in node_modules (covered by the other auditor).
- **PoB upstream:** whether `manifestSha256 337ba167…01fdf` in engines.json really is upstream PoB v2.69.0's manifest. Checking it needs a download, which I did not do. I also could not check what PoB's Lua (Launch.lua and its modules) does at runtime. In particular, it may write `Settings.xml` or other files into its working directory, which **for the "use my own install" option is the user's own PoB folder**. The bridge never calls PoB's save functions, but PoB's own startup code was not in scope.
- **Binaries:** the contents of `app.asar` (I compared the unpacked bundle and resources instead), the NSIS installer exe and blockmap, and the woff2 font files.
- **AI tooling:** `.claude/` (agents, skills and scripts including `impeccable.cmd` and a 567 KB `live-browser.js`) and `.impeccable/`. These are AI-tooling files that can run during development sessions. They are outside the requested scope and not part of the shipped app, but they are a possible injection channel worth a separate look.
- **Repository:** git history and branch state (the workflows, engine code and other files are uncommitted or untracked in the working tree), and the GitHub-side settings (branch protection, which secrets and variables are configured).
- **Test fixtures:** the PoB test-build XML fixtures were grepped for URLs and script patterns (only pathofexile.com tree URLs, as expected), not read line by line.
