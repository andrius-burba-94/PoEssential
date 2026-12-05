# PoEssential security audit (Auditor B)

Date: 2026-12-05. Scope: `importer/` (TypeScript library) and `overlay/` (Electron 45 app, main process, renderers, preload, PoB bridge). `.claude/` and `.impeccable/` are development-only design tooling: nothing in `overlay/package.json`, `start-overlay.cmd` or the main process loads them, so they are out of scope.

Method: I started from the sinks (DOM writes, `ipcMain` handlers, `fork`, `koffi.load`, `luaL_loadbuffer`, `fetch`, `fs`, `shell.openExternal`, clipboard, `keybd_event`) and traced each one back to its sources. Static reading was backed by read-only probes: small Node scripts in my scratchpad that import the already-built `importer/dist` and `overlay/dist` modules. I did not launch the Electron app. I ran `npm audit --json` and `npm ls` in both packages and read the user's installed Path of Building (PoB) Lua sources (read-only) where the bridge depends on them. All line numbers refer to the source files.

## Threat model summary

- **Assets:** the user's Windows account (code execution as the user), availability of the overlay and tray app, clipboard contents, and local files (PoB builds, settings, log).
- **Untrusted inputs:**
  1. Build links and codes the user pastes, plus the bodies downloaded from eight allow-listed third-party sites.
  2. PoB build XML files on disk, auto-picked and re-read from `Documents\Path of Building\Builds`.
  3. Clipboard text, from the game's Ctrl+Alt+C or from the "Check item in clipboard" action.
  4. `settings.json` in `%APPDATA%`.
  5. IPC from the two renderers.
  6. Anything a renderer could be made to load.
- **Privileged capabilities reachable from the main process:**
  - Loading a native DLL (`lua51.dll`) from a folder whose path comes from IPC or settings (`koffi.load`).
  - Running PoB's Lua with the full standard library (`luaL_openlibs`: `os`, `io`, LuaJIT `ffi`).
  - Forking `electron.exe` with `ELECTRON_RUN_AS_NODE`.
  - Synthetic keystrokes (`keybd_event`), clipboard read/write/clear, `shell.openExternal`, file reads.
- **Trust boundaries:** renderer to main (IPC), main to PoB child process (Node IPC, then a Lua chunk), main to network (`fetch`), main to file system.
- **Not present:** no server, no listening socket, no accounts, no database, no custom protocol, no auto-updater, no packaging config (no electron-builder or forge, so no fuses, ASAR or code signing). The Path of Exile OAuth API is **not** used. No OAuth, token, password or `pathofexile.com` reference exists in `importer/src`, `overlay/src`, `overlay/pob` or `importer/scripts`. OAuth appears only as a future plan in `poe1-build-item-checker-notes.md:57-66, 319, 516`.

Electron baseline:
- Both windows set `contextIsolation: true` and `sandbox: true` (`main.ts:88`, `main.ts:116`).
- `nodeIntegration`, `webSecurity`, `allowRunningInsecureContent` and `experimentalFeatures` are left at their safe defaults.
- Both HTML files carry a meta CSP `default-src 'self'; style-src 'self'; script-src 'self'; font-src 'self'` (`overlay.html:5`, `settings.html:5`).
- The preload exposes wrapped functions, not raw `ipcRenderer`.

---

## The seven numbered vulnerability classes

### 1. Authentication bypass
- **Status:** Not Detected (not applicable).
- **Location:** whole codebase.
- **Attack vector:** None. The app has no login, signup, password reset, session, JWT, API key or OAuth flow, and makes no authenticated network call. Downloads go to public raw-paste endpoints with a fixed User-Agent (`importBuild.ts:29, 87-91`). There are no hardcoded credentials. The only "debug mode" is the `--self-test` / `--hold` command-line switch set (`main.ts:25-34, 580-679`), which needs control of the command line (local user) and only reads files named on that command line and writes PNG screenshots.
- **Impact:** None.
- **Confidence:** High.

### 2. Weak password handling
- **Status:** Not Detected (not applicable).
- **Location:** none. No password is stored, compared or sent. `settings.json` holds build XML, paths, hotkey and targets only (`store.ts:25-50`).
- **Attack vector:** None.
- **Impact:** None.
- **Confidence:** High.

### 3. Missing or flawed authorization (IPC is this app's "API")
- **Status:** Present.
- **Location:**
  - `overlay/src/main/main.ts:456-578` (`registerIpc`): no handler checks `event.sender` or `event.senderFrame.url`.
  - `overlay/src/renderer/preload.cjs:4-37`: the same preload, with **both** `poeOverlay` and the full `poeSettings` API, is attached to the overlay window (`main.ts:88`) and the Settings window (`main.ts:116`).
  - `main.ts:521-524` (`settings:pob-dir`) plus `character.ts:285-294`, `engine.ts:43-63`, `luaHost.ts:25`, `engine.ts:92-96`.
- **Attack vector:**
  - Any document running in either window can call every handler. That includes the overlay, which renders game-clipboard text, and any page a window is navigated to (see the Electron hardening section: there is no `will-navigate` guard).
  - The most privileged handler is `settings:pob-dir`. It accepts an arbitrary string, including a UNC path such as `\\host\share\pob`. `findPobInstall` only checks that `lua51.dll`, `Launch.lua` and `Modules\Main.lua` exist there (`engine.ts:52`). The path is then persisted (`character.ts:288`) and used as `cwd` and `POB_DIR` for the forked host (`engine.ts:93-94`). The host calls `koffi.load(join(pobDir, "lua51.dll"))` (`luaHost.ts:25`) and runs `Launch.lua` from that folder (`bridge.lua:39`).
  - The engine only starts when a character exists. The same caller can add one through `settings:character-import` with any PoB code (`main.ts:503`).
  - Merely probing a UNC path with `existsSync` also makes Windows authenticate to the remote host (SMB, or WebDAV via `\\host@SSL\...`).
  - The UI never calls `poeSettings.setPobDir` (`settings.js` only uses `locatePob`, which goes through a folder dialog), yet the preload exposes it (`preload.cjs:22`).
  - Separately, validation the UI performs is not enforced in main:
    - Hotkey rules live only in the renderer (`settings.js:434-440`). Main accepts any accelerator Windows accepts (`main.ts:478-492`), for example a bare letter key registered globally while the game is focused.
    - `settings:select` stores an arbitrary object unvalidated (`main.ts:468-472`, `guide.ts:236-239`). See the defensive-programming section for the resulting persistent startup failure.
- **Impact:** If any renderer runs attacker-controlled script or is navigated to attacker content, the attacker gets native code execution as the user through the DLL load. Short of that, they can tamper with settings and leak NTLM credentials. No XSS was found (see 4), so this is a privilege-design weakness that turns any renderer compromise into RCE rather than a standalone remote bug.
- **Confidence:** High for the code facts. Medium for exploitability, which depends on a renderer compromise or navigation.

IDOR does not apply: there is one local user and no multi-user data. The `settings:character-file` path check (`character.ts:192-197`) prevents `..` escape from the Builds folder. See File upload security for a junction nuance.

### 4. Cross-site scripting (CWE-80)
- **Status:** Not Detected.
- **Location:** `overlay/src/renderer/overlay.js`, `settings.js`, `targets.js`, `format.js`, `icons.js`.
- **Attack vector considered:**
  - Untrusted strings reach the DOM from item names, mod text, guide and loadout titles, set titles, PoB error messages, character labels and file names. They are:
    - **stored**, persisted in `settings.json` and re-rendered on every open;
    - **reflected**, from the clipboard into the overlay.
  - Every DOM write uses `document.createElement` plus `append(string)` (text nodes), `textContent`, `title`, `value`, or `setAttribute` with constant attribute names (`overlay.js:9-14`, `settings.js:7-12`, `targets.js:9-21`, `icons.js:33-48`).
  - A grep for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `DOMParser`, `srcdoc`, `href`/`src` assignment, `eval` and `new Function` across `src/renderer` found nothing.
  - **DOM-based:** the only `location` use is `location.hash`, used as a lookup key into `VIEWS` (`settings.js:345-347`). The hash is set by main (`main.ts:121`).
  - Class names derived from data are mapped through allow-lists (`rarityClass`), and a class-name value cannot execute script anyway.
  - The CSP (`script-src 'self'`) blocks inline script, which would back these up if ever bypassed.
- **Impact:** None found.
- **Confidence:** High.

### 5. SQL injection (CWE-89)
- **Status:** Not Detected (not applicable).
- **Location:** none. There is no database, ORM or query builder. Persistence is one JSON file (`store.ts`).
- **Confidence:** High.

### 6. Command injection (CWE-78)
- **Status:** Not Detected.
- **Location:** `engine.ts:92-96`, the only process creation (`fork(HOST, [], {...})`).
- **Attack vector considered:**
  - `fork` runs a fixed module path with an empty argument list and no shell. The environment is `{ ...process.env, POB_DIR, BRIDGE_DIR, ELECTRON_RUN_AS_NODE }`.
  - `POB_DIR` comes from IPC or settings, but it is only used as `cwd` and as a path for `chdir`/`koffi.load`, never as a command string.
  - `BRIDGE_DIR` is app-relative and is embedded into Lua via `JSON.stringify` (`hostProcess.ts:23`). The value is not attacker-controlled.
  - PoB's `SpawnProcess`, `OpenURL`, `ConExecute` and `LaunchSubScript` are stubbed as no-ops in `overlay/pob/_SimpleGraphic.def.lua:427, 496, 502, 506`.
  - There is no `exec` or `spawn` with a shell anywhere in `src`. The inherited `process.env` (for example `NODE_OPTIONS`) is only influenceable by a local user.
- **Impact:** None as command injection. The closely related risk, loading a native library from an attacker-chosen path (CWE-114/CWE-427), is reported under 3 and API security.
- **Confidence:** High.

### 7. Code injection (CWE-94)
- **Status:** Not Detected (with one Low robustness defect and one Inconclusive dependency, both below).
- **Location:**
  - `overlay/src/main/pob/luaHost.ts:56-71` (`luaLiteral`, `luaCall`) and `hostProcess.ts:28-36`: build XML and game item text become Lua source here.
  - `overlay/pob/bridge.lua:88-90, 125-127`.
  - `importer/src/stats/data.ts:83`: `new RegExp` from bundled data.
- **Attack vector considered:**
  - Untrusted strings are embedded as Lua long-bracket literals. The level is chosen so the string does not contain `]` `=`×level `]` (`luaHost.ts:61-65`).
  - **Probe result:** strings ending in `]` (or `]` followed by `level` `=` signs) close the literal one character early. For example `luaLiteral("abc]")` gives `"[[\nabc]]]"` and `luaLiteral("x]=]")` gives `"[[\nx]=]]]"`. What remains after the early close is always only `=`* followed by `]`, which is a Lua syntax error and never executable code. Result: a call failure, not injection.
  - The function name is constrained to `^[A-Za-z_][\w.]*$` (`luaHost.ts:69`). That still allows any global, for example `os.execute` (probe: `luaCall("os.execute",["calc"])` produces `return os.execute([[\ncalc]])`), but only the main process chooses `fn` (`engine.ts:156-170`). No renderer or untrusted data reaches it.
  - In the PoB code I read, build XML is handed to PoB's own loader (`SetMode("BUILD", ..., xml)`), not evaluated. In the installed PoB, `main:LoadTree` allow-lists `treeVersion` (`Modules/Main.lua:367-377`; `Classes/TreeTab.lua:513`). PoB's only `loadstring` on external data is the account-import JSON path (`Classes/ImportTab.lua:790`), which the bridge never invokes.
  - Dynamic `RegExp` compilation uses committed data (`data/generated/*.json`), not user input.
- **Impact:** None as injection. The literal edge case causes "PoB couldn't calculate" for affected inputs.
- **Confidence:** High for the TypeScript side, Medium for PoB internals. Their behaviour against hostile XML is out of this repository; see Inconclusive items.

---

## Scope areas

### CSRF (desktop equivalent: cross-origin or unsolicited triggering of privileged actions)
- **Status:** Not Detected as classic CSRF. Related exposure is reported under 3.
- **Location:** there is no HTTP server, socket listener, custom protocol or `setAsDefaultProtocolClient`. A grep for `createServer`, `.listen(`, `protocol.handle` and `registerFileProtocol` found nothing. The `second-instance` handler ignores the second instance's argv (`main.ts:719`).
- **Attack vector:** None from websites. The desktop analogue, a page loaded into an app window invoking privileged IPC without any sender check, is covered under 3 and Electron hardening.
- **Impact:** None standalone.
- **Confidence:** High.

### Defensive programming and error handling

**D1. Catastrophic (cubic) regex backtracking in the item parser, reachable from imported builds**
- **Status:** Present.
- **Location:** `importer/src/item.ts:265`, `const tags = /[—–-]\s*([A-Za-z, ]+)\s*$/.exec(body)`, inside `parseAdvancedHeader`. It runs for any item line starting with `"{ "` (`item.ts:136-138`) in either format. Every `<Item>` in build XML is parsed with `parseItemText` (`parseBuild.ts:121`). Secondary quadratic pattern: `item.ts:274` (`/\{(\w*):?([^}]*)\}/g` on `{{{{...`).
- **Attack vector:** A guide link (pastebin, rentry, pobb.in and others) or PoB code shared on Reddit or Discord contains an item line `{ -` followed by N spaces and `! }`. Measured with the shipped `dist` code:

  | Input | Time |
  |---|---|
  | Isolated regex, N=2,000 | 2.2 s |
  | `parseBuildXml` on a 2,228-byte build | 2.4 s |
  | N=5,000 | 31.8 s |
  | N=20,000 | did not finish in more than 2 minutes (projected ~30 min, cubic growth) |
  | Brace pattern, 40,000 chars | 1.6 s |

  The parse runs synchronously on the Electron **main** thread:
  - guide import: `main.ts:458-467`, `guide.ts:186-187`;
  - character import and file sync: `character.ts:153, 237`;
  - the stored guide is re-parsed in the `GuideState` constructor at every launch: `guide.ts:174-184`, `main.ts:699`.

  Anything that completes (for example N≈5,000, about 30 s) is saved and re-hangs every start. An auto-picked or synced PoB file in the Builds folder (`character.ts:134-144, 229-246`) is another source. "Check item in clipboard" (`main.ts:278-286`) is a third, for text copied from a web page.
- **Impact:** Denial of service. The tray, overlay and settings freeze (the event loop is blocked) for seconds to hours. A saved guide hangs it repeatedly. No confidentiality or integrity impact.
- **Confidence:** High (reproduced).

**D2. No size limits on downloads, codes or XML; decompression bomb**
- **Status:** Present.
- **Location:**
  - `importer/src/importBuild.ts:82-108`: `await res.text()` with no byte cap; only a 15 s abort.
  - `importer/src/codec.ts:27-38`: `inflate`/`inflateRaw` with no output limit, then `TextDecoder` to a string.
  - `xmltree.ts:29-43`.
  - `store.ts:81-86`: the whole XML is persisted into `settings.json` and rewritten synchronously on every update, including each overlay show (`main.ts:151`).
- **Attack vector:** A pasted code or a downloaded paste that inflates massively. Measured: a 407,692-character code inflates to 300 MiB in 1.2 s, with about 900 MiB RSS growth before any XML parsing. A larger payload, or the XML validator and parser working on a few hundred MiB, exhausts memory or hits V8's string limit.
- **Impact:** Main-process memory exhaustion or crash, or very large `settings.json` writes. Availability only.
- **Confidence:** High.

**D3. Settings and IPC data are trusted without schema validation, causing a persistent startup failure**
- **Status:** Present.
- **Location:** `store.ts:73-79` (JSON parsed and spread as-is), `main.ts:468-472` (`settings:select` stores whatever the renderer sends), `guide.ts:250-260` (`refresh` dereferences `sel.choice.treeSpecIndex` via `loadouts.ts:192-201`, and `getLoadout` calls `keyOrName.toLowerCase()`, `slots.ts:96-98`), `guide.ts:174-184`.
- **Attack vector:** A compromised renderer, or anyone able to edit `settings.json`, stores `{kind:"sets", choice:null}` or a non-string `key`, or a wrong-typed field such as `"characters": 5`. The next `refresh()` throws. At startup this throws inside `app.whenReady().then(...)` before `registerIpc()` and the tray are created (`main.ts:699-713`). The app is left running invisibly, holding the single-instance lock, so relaunching does nothing useful until `settings.json` is deleted.
- **Impact:** Persistent local DoS. A same-user file editor already has more power, so this matters mainly as an IPC-trust issue.
- **Confidence:** High (code path), not run.

**D4. Lua long-bracket literal boundary bug**
- **Status:** Present.
- **Location:** `luaHost.ts:56-66`.
- **Attack vector:** Arguments ending in `]` (or `]=`… matching the chosen level) produce a Lua syntax error. See 7.
- **Impact:** Comparison or load fails for such inputs. Not injection.
- **Confidence:** High (probe).

**D5. Error handling and information exposure**
- **Status:** Present (Info).
- **Location:**
  - Raw error messages go back to the renderer as `lastError` (`main.ts:463, 499`) and the engine `reason`, which includes up to 300 characters of PoB stderr (`engine.ts:129`, shown at `settings.js:277`).
  - `fullState` exposes the log path and the user's Documents path (`diag.ts:18`, `character.ts:317`).
  - Rendering is text-only, so nothing executes.
- **Impact:** Minor local path disclosure to the app's own UI.
- **Confidence:** High.

**D6. Prototype-member lookups on plain-object maps**
- **Status:** Present (Info).
- **Location:** `item.ts:120-129` (`FLAG_LINES[line]`, `INFLUENCES[line]`), `normalize.ts:69` (`data.bases[baseType]`), `parseBuild.ts:137` (`slots[slot.name]`).
- **Attack vector:** Lines such as `constructor` or `toString` are treated as flags. A slot named `__proto__` only re-prototypes a local object. The probe confirmed `Object.prototype` is not polluted. fast-xml-parser 4.5.7 rejects `__proto__` element and attribute names: it throws `[SECURITY] Invalid name`, which surfaces as an import error.
- **Impact:** Mis-parsing only.
- **Confidence:** High.

### Cryptography and randomness
- **Status:** Not Detected.
- **Location:** `character.ts:1, 75, 121, 159` (`createHash("sha256")` for change detection, `randomUUID()` for record ids), `importBuild.ts:115-118` (WebCrypto SHA-256 for change detection).
- **Attack vector:** None. The hashes are not used for authentication or integrity against an attacker, and ids come from a CSPRNG. There is no `Math.random` in security-relevant code, no custom crypto, no secrets or keys, and no TLS overrides (`NODE_TLS_REJECT_UNAUTHORIZED` and `rejectUnauthorized` are absent). All `rawUrl` targets are `https://` (`sites.ts:21-57`), even when the pasted link was `http://`.
- **Confidence:** High.

### File upload security (desktop: file dialogs, file paths and file content)

**F1. Arbitrary native-library folder accepted from IPC and settings (CWE-114/CWE-427)**
- **Status:** Present.
- **Location:** `main.ts:521-524`, `character.ts:285-294`, `engine.ts:43-63, 92-96`, `luaHost.ts:25`, `bridge.lua:10` (`package.cpath = ".\\?.dll;"`, so further DLLs load from that folder).
- **Attack vector:** See 3. Any folder, local or UNC, with three marker files is accepted, and its `lua51.dll` is loaded into a child `electron.exe`. The folder dialog path (`main.ts:525-531`) has the same lack of restrictions, but there the user picks the folder.
- **Impact:** Native code execution as the user if the call can be made by an attacker.
- **Confidence:** High (code). Exploitation needs renderer compromise or settings write.

**F2. Builds-folder containment check is lexical only**
- **Status:** Present (Info).
- **Location:** `character.ts:192-197` (`relative(dir, join(dir, file)).startsWith("..")`).
- **Attack vector:** `..` traversal is blocked, but junctions or symlinks inside `Documents\Path of Building\Builds` are followed by `readFileSync`. Planting one requires local write access. Content must still parse as PoB XML, and only labels and stats are reflected.
- **Impact:** Negligible.
- **Confidence:** Medium.

**F3. Dialog-chosen and auto-picked files**
- **Status:** Not Detected as a vulnerability (by design).
- **Location:** `main.ts:505-515`, `character.ts:184-189`.
- **Details:** `importFromFile` requires an absolute `.xml` path. The file content is untrusted and flows into D1 and D2 and into PoB via `bridge.load` (Inconclusive item I1). `autoPick` loads the newest file in the Builds folder without user action (`character.ts:102, 134-144`), and `syncFromFile` re-reads it on every compare (`character.ts:229-246`). This widens D1 and I1 to "any build saved into the Builds folder", for example one downloaded with PoB's own importer.
- **Confidence:** High.

### API security (IPC, network fetching, clipboard, FFI)

**A1. IPC surface.** Present. See 3 and F1.
- There is no sender validation, both windows get every API, the `setPobDir` export is unused, and validation is client-side only.
- Positive: `targets:set-slot` input is sanitized (`targets.ts:38-81`, with caps on counts and lengths), slot names are truncated (`main.ts:545`), the level is clamped (`main.ts:474`), and clipboard contents are never returned to a renderer.
- `targets:catalog` caches per arbitrary slot string without a bound (`catalog.ts:82-84`): minor memory growth from a compromised renderer.
- **Confidence:** High.

**A2. Network fetching (SSRF, redirects, limits)**
- **Status:** Present (Low), size limits only. SSRF is Not Detected.
- **Location:** `sites.ts:17-82`, `importBuild.ts:53-108`.
- **Details:**
  - Only eight host patterns are accepted, and ids are restricted to `[\w-]+` or `\w+`, so there is no path, host or scheme injection. The request URL is rebuilt from fixed `https://` templates.
  - `redirect: "follow"` with no re-check of the final host, so a listed site can redirect anywhere (`importBuild.ts:90`). On a desktop with no internal-service trust, the practical effect is limited to an extra outbound request from the user's IP. The user's own links are already fetched from the user's machine anyway.
  - No response-size cap (D2).
  - The User-Agent is generic and carries no personal data.
  - Main uses Node's global `fetch` (undici), not Electron `net`, so OS proxy and enterprise TLS settings are not honoured. Functional only.
- **Confidence:** High.

**A3. Clipboard handling**
- **Status:** Present (Low).
- **Location:** `main.ts:235-249`.
- **Details:**
  - Each hotkey press reads the previous clipboard text, clears it, sends Ctrl+Alt+C, then polls for up to 600 ms and accepts the first non-empty text from any writer.
  - It then re-writes the previous text with `clipboard.writeText(previous)`. A secret the user had copied (for example from a password manager) is republished as a new clipboard event. That makes it a fresh Windows clipboard-history and cloud-sync entry, and it can undo a password manager's auto-clear if the clear falls in the window.
  - Non-text clipboard content (images, files, rich formats) is destroyed (`clipboard.clear()` or text-only restore).
  - The first three lines of each item are logged (`main.ts:264-266`). Non-item clipboard text is not logged, which is good.
- **Impact:** Privacy and data-loss issues. No remote exploit.
- **Confidence:** High.

**A4. FFI and synthetic input**
- **Status:** Present (Info).
- **Location:** `win32.ts:43-54, 99-105, 119-134`.
- **Details:** Signatures are correct and buffers sized (titles 1024 B for 512 wide chars; image name 2048 B for 1024). PoE detection uses exe basename plus window title only, so any local process named `PathOfExile.exe` with title "Path of Exile" receives the hotkey's Ctrl+Alt+C and has its clipboard output parsed. There is also a 300 ms polling race between focus change and keystroke (`main.ts:383-403`): the keystroke can reach a newly focused non-game window.
- **Impact:** Local only, minor.
- **Confidence:** High.

**A5. Logging**
- **Status:** Present (Info).
- **Location:** `diag.ts:34-42`, `main.ts:389-393`.
- **Details:** Every foreground-application change is appended to `overlay.log` with a timestamp, building a usage timeline of which programs the user runs. Rotation happens only at startup above 512 KiB (`diag.ts:28`), so the log grows without bound within a session.
- **Confidence:** High.

### Electron hardening (current checklist, 20 items)

| # | Item | Finding |
|---|---|---|
| 1 | Only secure content | Local `file://` pages only (`main.ts:93, 121`). OK. |
| 2 | No Node integration | Defaults (off). OK. |
| 3 | Context isolation | Explicitly on (`main.ts:88, 116`). OK. |
| 4 | Sandbox | Explicitly on. OK. |
| 5 | Permission request handler | **Absent.** No `setPermissionRequestHandler` or `setPermissionCheckHandler`, so Electron auto-approves all requests (camera, mic, geolocation, notifications) for whatever is loaded. Low, relevant only with E1. |
| 6 | webSecurity | Default on. OK. |
| 7 | CSP | Present as meta only. `script-src 'self'` is good. `base-uri` and `form-action` are unset (not covered by `default-src`). Meta CSP does not apply to a page the window navigates to. Info. |
| 8-10 | insecure content, experimental and Blink features | Defaults. OK. |
| 11-12 | `<webview>` | Not used. OK. |
| 13 | Limit navigation | **Absent.** No `will-navigate` or `will-frame-navigate` handler on either window, and the renderers have no `dragover`/`drop` prevention (grep of `src/renderer`: none). **E1:** a window that navigates, for example from a file or link dropped onto the Settings window or onto the overlay while it takes the mouse, loads that document **with the same preload**. The navigated page therefore gets `window.poeSettings` and can drive 3 and F1. Medium, conditional on user interaction; not dynamically verified. |
| 14 | Limit new windows | Settings: `setWindowOpenHandler` denies, then calls `shell.openExternal` for any `https://` URL (`main.ts:123-126`). Overlay: **no handler** (`createOverlay`, `main.ts:73-95`), so default `window.open` behaviour applies. Low. |
| 15 | openExternal | Restricted to `https://` URLs, otherwise unvalidated. Reachable only via `window.open` from renderer script, and no app link uses it. Info. |
| 16 | Current Electron | `electron` pinned exactly at **45.3.4** (`overlay/package.json:22`). See Dependencies. |
| 17 | Validate IPC sender | **Absent** (3). |
| 18 | Avoid `file://` | Uses `loadFile` (`file://`). Info. |
| 19 | Fuses | Not packaged: run with stock `electron.exe .` (`start-overlay.cmd:23`). Default fuses apply (RunAsNode, NODE_OPTIONS, `--inspect` enabled, no ASAR integrity, no cookie encryption). The design **depends** on RunAsNode (`ELECTRON_RUN_AS_NODE` fork, `engine.ts:94`). No code signing, no ASAR. Info. |
| 20 | Don't expose Electron APIs to untrusted content | Only wrapped calls are exposed. OK, but see 13 and 17. |

Other items:
- DevTools are not disabled in production (no `devTools: false`). The menus are removed (`main.ts:120`), so there is no default shortcut. Info.
- There is no auto-update mechanism, so security updates depend on the user re-running `start-overlay.cmd` with a changed lockfile.
- `start-overlay.cmd` runs `npm install` rather than `npm ci` on first run (`start-overlay.cmd:7-17`). Lockfile integrity hashes still apply. Info.

### Dependencies and currency
- **Electron 45.3.4:** Electron 45 is a supported line today (43, 44 and 45 are supported; 45 reaches end of support on 2027-04-27 per endoflife.date). However, 45.3.4 is several releases behind the newest 45.x, **45.6.1** (2026-12-03, Chromium 156.0.8078.129). Releases since then include 45.4.1 (Nov 19), 45.5.0 (Nov 24) and 45.6.0 (Dec 2), each with "Backported fixes from upstream ... Chromium ... V8". Electron patches only the newest minor of each supported major. The release pages I read did not name CVEs, so I cannot list specific fixed vulnerabilities. Present, Low. Confidence High for version lag, Low for specific exploitable bugs.
- **fast-xml-parser 4.5.7** (runtime; `importer/package.json:26` is `^4.5.0`). `npm audit` (importer) reports:
  - GHSA-7cfw-w2rf-f3jc: quadratic-time DoS in the **XMLValidator** attribute scanner with default options, affecting `<=5.12.0`. **Reachable:** `XMLValidator.validate` runs on every untrusted build (`xmltree.ts:31`). My simple probe did not trigger it, so the exact cost is unmeasured.
  - GHSA-474x-hrwr-fgx4: stop-node scanning. Not applicable, because no `stopNodes` are configured (`xmltree.ts:15-27`).

  Positive, verified by probe: this version rejects external entities, caps entity size (10,000 B), expansions (1,000) and total expansion (100,000 B), caps nesting depth, and rejects `__proto__` names. Billion-laughs and XXE are therefore Not Detected.
- **Audit blind spot:** `npm audit` in `overlay/` reports **0** vulnerabilities because `@poe-build-checker/importer` is a `file:` link. Its runtime dependency (fast-xml-parser) is not audited from the app's side. Info.
- **pako 2.2.0, koffi 3.3.8:** no advisories reported by `npm audit`.
- **Dev-only advisories (importer):** `vitest@2.1.9` and its transitive dependencies `tinypool`, `vite@5.4.21`, `@vitest/mocker`, `vite-node` and `esbuild`. Severities: 2 critical, 1 high, 4 moderate in total, for example GHSA-5xrq-8626-4rwp (Vitest UI server), GHSA-5gmw-xhrv-c9v3 and GHSA-85c8-ppgw-ccpr (tinypool), and launch-editor issues in vite. None of these ship or run in the app. They affect developers running tests or dev servers. Info.

---

## Inconclusive items
- **I1. PoB's handling of hostile build XML inside a full-stdlib LuaJIT.** `bridge.load` passes untrusted XML (guides added as characters, auto-picked or synced PoB files) into the user's PoB (`bridge.lua:88-90`) running with `luaL_openlibs` (`luaHost.ts:34`). The overlay stubs process, URL and sub-script launching, and I found no eval on the build-load path (treeVersion is allow-listed). I did not audit all of PoB's loaders. This is the same trust PoB itself applies when opening a build, but the overlay makes it automatic (auto-pick and sync).
- **I2. Drag-and-drop navigation (E1).** It follows from the absence of navigation guards and Electron and Chromium default drop behaviour, but I did not run the app to confirm which drop types navigate a sandboxed `file://` window.
- **I3. GHSA-7cfw-w2rf-f3jc real-world cost.** Reachable, but not reproduced with my naive input.

---

## Severity-ranked "Present" findings

| Rank | Severity | Finding | Evidence |
|---|---|---|---|
| 1 | Medium | IPC has no sender validation, both windows get the full Settings API, and `settings:pob-dir` accepts any folder (including UNC) whose `lua51.dll` is then loaded by koffi. Combined with no `will-navigate` guard, any renderer compromise or navigation leads to native code execution as the user (plus NTLM leak via UNC probing). | `main.ts:456-578`, `main.ts:521-524`; `preload.cjs:4-37, 22`; `main.ts:88, 116`; `character.ts:285-294`; `engine.ts:43-63, 92-96`; `luaHost.ts:25`; `bridge.lua:10, 39`; no `will-navigate` anywhere in `src/main` |
| 2 | Medium | Cubic ReDoS in the item header regex. A ~5 KB item line in a shared guide freezes the main process ~30 s per parse (20 KB, about 30 min). Re-parsed at each start once saved. Plus a quadratic brace regex. | `item.ts:265`, `item.ts:274`, `item.ts:136-138`; `parseBuild.ts:121`; `guide.ts:174-187`; `character.ts:153, 237`; `main.ts:278-286` |
| 3 | Low | No size limits on downloads, codes or XML, and zlib inflate is unbounded (400 KB code to 300 MiB, about 0.9 GB RSS). Whole XML persisted to `settings.json`. | `importBuild.ts:96`, `codec.ts:27-38`, `store.ts:81-86`, `main.ts:151` |
| 4 | Low | Renderer- or settings-supplied values trusted without schema validation. `settings:select` with `choice:null` makes every launch throw before IPC and tray exist (persistent invisible-app DoS). Hotkey rules enforced client-side only. | `main.ts:468-472, 478-492, 699-713`; `guide.ts:174-184, 250-260`; `loadouts.ts:192-201`; `slots.ts:96-98`; `store.ts:73-79`; `settings.js:434-440` |
| 5 | Low | Electron pinned at 45.3.4 while 45.6.1 is current, missing several Chromium and V8 backport releases. No auto-update. | `overlay/package.json:22`; `start-overlay.cmd` |
| 6 | Low | fast-xml-parser 4.5.7 has a reachable moderate advisory (GHSA-7cfw-w2rf-f3jc, XMLValidator quadratic DoS). The overlay's `npm audit` misses it because of the `file:` link. | `importer/package.json:26`; `xmltree.ts:31` |
| 7 | Low | Clipboard restore re-publishes the previous clipboard text (clipboard history and cloud sync, can defeat password-manager auto-clear), destroys non-text clipboard content, and accepts any writer within 600 ms. | `main.ts:235-249` |
| 8 | Low | No permission request handler (auto-approve), no `setWindowOpenHandler` on the overlay window, and `openExternal` allows any https URL. | `main.ts:73-95, 123-126` |
| 9 | Low | Lua long-bracket literal closes early for strings ending in `]`, causing a syntax error (no injection). | `luaHost.ts:56-66` |
| 10 | Info | Diagnostics log records a timestamped timeline of every foreground executable plus item text; unbounded within a session. | `main.ts:389-393, 264-266`; `diag.ts:28, 34-42` |
| 11 | Info | Hardening gaps: `file://` instead of a custom protocol; meta-only CSP without `base-uri`/`form-action`; DevTools not disabled; not packaged, so no fuses, ASAR integrity or signing, and the design depends on the RunAsNode fuse. | `main.ts:93, 121, 94`; `overlay.html:5`; `settings.html:5`; `start-overlay.cmd:23` |
| 12 | Info | Local spoofing and race: PoE detection by exe name and title only; the keystroke can reach a newly focused window within the 300 ms poll. | `win32.ts:99-105, 119-134`; `main.ts:383-403` |
| 13 | Info | Builds-folder containment is lexical, so junctions are followed. Auto-pick and sync load untrusted Builds-folder files without user action. | `character.ts:192-197, 102, 134-144, 229-246` |
| 14 | Info | Prototype-member lookups on plain-object maps cause mis-parsing only (no pollution, verified). | `item.ts:120-129`; `parseBuild.ts:137`; `normalize.ts:69` |
| 15 | Info | Error and engine messages expose local paths and PoB stderr to the app's own UI. | `main.ts:463, 499`; `engine.ts:129`; `character.ts:317` |
| 16 | Info | Dev-only dependency advisories (vitest, vite, tinypool, esbuild; 2 critical, 1 high, 4 moderate); not shipped. | `importer/package.json:34`; `npm audit` output |

Sources consulted for currency: [endoflife.date/electron](https://endoflife.date/electron), [Electron releases (v45)](https://releases.electronjs.org/releases/stable?version=45), [v45.6.1 notes](https://releases.electronjs.org/release/v45.6.1), [v45.4.1 notes](https://releases.electronjs.org/release/v45.4.1), [Electron security checklist](https://www.electronjs.org/docs/latest/tutorial/security), and the GitHub advisory links returned by `npm audit`.
