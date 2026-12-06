# Supply-chain and CI integrity audit (C): PoEssential

- Date: 2026-12-06
- Scope: working tree as it is now (branch `main`, HEAD `00c5a88`, plus uncommitted and untracked changes) and the full git history.
- Method: read-only. Nothing was installed, no project file was modified, and git config was not changed. Public npm registry metadata and Electron's SHASUMS256.txt were fetched. No project code or user data was sent anywhere.
- Helper scripts (scratchpad, outside the repo): `lockcheck.mjs`, `scripts-scan.mjs`, `verify-installed.mjs`, `regcheck.ps1`.
- References: OpenSSF Scorecard; SLSA v1.0; GitHub "Security hardening for GitHub Actions"; CWE-506, CWE-829, CWE-494, CWE-1357; npm signatures and provenance.

## Verdict

**I found no malicious code, typosquatted package, tampered lockfile, poisoned workflow, rogue hook or hidden binary.**

- Every installed npm file matches the registry tarball named by the lockfile's sha512 integrity hash.
- The registry signatures of those tarballs verify.
- The Electron binary is byte-identical to the official v45.6.1 release.

There are real **weaknesses**, all in the trust design:

- Runtime auto-download of native code (PoB's `lua51.dll`).
- A CI job that signs and publishes approvals automatically after running that downloaded code with secrets in reach.
- Unsigned auto-updates.
- Actions pinned to tags, not commit SHAs.
- Two `${{ }}` interpolations in `run:` steps.

---

## Task 1: Dependencies

### 1.1 Direct dependencies and name check

Commands:
- Read `importer/package.json` and `overlay/package.json`.
- `npm view <pkg>@<ver> name version maintainers repository.url dist.attestations.provenance.predicateType time.created scripts --json` (regcheck.ps1).

| Package (locked version) | Folder / type | Repository | npm maintainers | SLSA provenance | Verdict |
|---|---|---|---|---|---|
| fast-xml-parser 5.12.1 | importer dep | NaturalIntelligence/fast-xml-parser | amitgupta | yes | genuine |
| pako 2.2.0 | importer dep | nodeca/pako | vitaly | no | genuine |
| @types/node 22.20.7 | dev (both) | DefinitelyTyped | types | no | genuine |
| @types/pako 2.0.4 | importer dev | DefinitelyTyped | types | no | genuine |
| tsx 4.23.15 | importer dev | privatenumber/tsx | hirokiosame | yes | genuine |
| typescript 5.9.3 | dev (both) | microsoft/TypeScript | typescript-bot, jakebailey, ... | no | genuine |
| vitest 2.1.9 | importer dev | vitest-dev/vitest | antfu, patak, vitestbot, ... | yes | genuine |
| koffi 3.3.8 | overlay dep | Koromix/koffi | koromix | no | genuine |
| @koromix/koffi-win32-x64 3.3.8 | optional dependency of koffi | Koromix/koffi | koromix | no | genuine (koffi's own per-platform scope) |
| electron-updater 6.8.11 | overlay dep | electron-userland/electron-builder | develar, onegoldfishh | yes | genuine |
| electron 45.6.1 | overlay dev | electron/electron | electronhq, electron-nightly | no | genuine |
| electron-builder 26.18.0 | overlay dev | electron-userland/electron-builder | stefanjudis, develar, onegoldfishh | yes | genuine |
| esbuild 0.28.2 (+ @esbuild/win32-x64) | overlay dev; transitive in importer via tsx | evanw/esbuild | esbuild | yes | genuine |
| @poe-build-checker/importer | overlay dev, `file:../importer` | local | - | - | intended link |

Transitive packages that are new or unfamiliar:
- **fast-xml-parser 5.12's dependencies**: `@nodable/entities`, `fast-xml-builder`, `is-unsafe`, `path-expression-matcher`, `xml-naming`, `strnum`, `anynum`.
  - All are published by the same maintainer as fast-xml-parser (`amitgupta`), with NaturalIntelligence or nodable repositories.
  - Several were created in 2026 and some lack provenance.
  - Legitimate, but young (noteworthy).
- **`@electron-internal/extract-zip` 1.0.11**: Electron 45's own dependency (electron/extract-zip). Maintainers marshallofsound, electron-cfa, electronhq; has SLSA provenance. Genuine.
- I reviewed the rest of the tree (341 lock entries in overlay, 132 in importer). Every name is the well-known package (electron-builder's usual dependency set, vitest/vite/rollup, and so on). No look-alike scopes, no misspellings.

### 1.2 Lockfiles

Command: `node lockcheck.mjs <lock>`. The working-tree overlay lock was also diffed against HEAD.

| | importer/package-lock.json | overlay/package-lock.json |
|---|---|---|
| lockfileVersion | 3 | 3 |
| Entries | 132 | 341 (339 with a tarball) |
| Hosts in `resolved` | only `https://registry.npmjs.org` (132) | only `https://registry.npmjs.org` (339) |
| Integrity | sha512 on all 132 | sha512 on all 339 |
| git / http / tarball / file sources | none | only `node_modules/@poe-build-checker/importer -> ../importer` (link: true), the intended one |
| Tarball URL matches name and version | all | all |

Overlay lock changes since HEAD: about 300 entries added, none removed. They match exactly what electron-builder 26.18.0, electron-updater 6.8.11 and esbuild 0.28.2 pull in.

**Tamper check on installed files** (`node verify-installed.mjs <dir> %LOCALAPPDATA%\npm-cache`). For every installed package the script:
1. located the tarball in npm's content-addressed cache by the lockfile integrity;
2. re-hashed the tarball (sha512 equals the lockfile integrity);
3. compared every file in the tarball with the installed file (SHA-256).

Results:
- importer: **60/60 identical**, 0 mismatches, 0 unverifiable.
- overlay: **295/295 identical**, 0 mismatches, 0 unverifiable.
- This includes `@koromix/koffi-win32-x64/win32_x64/koffi.node` (SHA-256 B3D02113...84E4), `@esbuild/win32-x64/esbuild.exe`, and electron-winstaller's vendor executables.

### 1.3 npm audit

npm 11.21.3, Node v26.14.0 (local).

| Command | importer | overlay |
|---|---|---|
| `npm.cmd audit signatures` | 60 packages with verified registry signatures; 28 verified attestations; exit 0 | 355 packages with verified registry signatures; 76 verified attestations; exit 0 |
| `npm.cmd audit --omit=dev` | 0 vulnerabilities | 0 vulnerabilities |
| `npm.cmd audit` (with dev dependencies, for information) | 6 issues: vitest 2.x chain (@vitest/mocker, vite, vite-node, esbuild 0.21.5 dev-server, tinypool, rated critical) | 12 issues: glob, minimatch and tar (high) via electron-builder, app-builder-lib, electron-winstaller and temp |

Everything flagged is a build or test tool. None of it ships in the app; shipped runtime dependencies have no advisories.

### 1.4 Install scripts

Commands:
- `npm.cmd query ":attr(scripts, [postinstall]), :attr(scripts, [install]), :attr(scripts, [preinstall])"` in both folders.
- `node scripts-scan.mjs` (walks node_modules, including nested and binding.gyp).

| Package | Hook | What it does |
|---|---|---|
| koffi 3.3.8 | install: `node ./cnoke.cjs -P . -D src/koffi --prebuild --release` | koffi's bundled build helper. With `--prebuild` it runs `node -e "require(<koffi dir>)"` to check the prebuilt `@koromix/koffi-<platform>` binary loads, then stops. If that fails it builds from the bundled C sources with a locally installed CMake. In this version, header download is stubbed to throw "Cannot download API headers", so it does no network I/O. |
| esbuild 0.28.2 (overlay and importer) and esbuild 0.21.5 (importer, under vite) | postinstall: `node install.js` | Checks the matching `@esbuild/<platform>` optional package is present and has the right version, and may optimise the bin shim. Only if the platform package is missing does it fetch `https://registry.npmjs.org/@esbuild/<pkg>/-/<pkg>-<ver>.tgz`. |
| electron-winstaller 5.4.0 | install: `node ./script/select-7z-arch.js` | Copies `vendor/7z-<arch>.exe/.dll` to `vendor/7z.exe/.dll`. Local file copy only. |
| fsevents 2.3.3 (importer, optional) | install script | macOS only; not installed on Windows. |
| electron 45.6.1 | **none** | Confirmed in the package.json and the registry: Electron 45 ships `install.js` but no postinstall. The repo runs it explicitly (CI, start-overlay.cmd). It downloads `electron-v45.6.1-<platform>.zip` with `@electron/get`, verifies it against the package's bundled `checksums.json` (SHA-256), and extracts it with `@electron-internal/extract-zip`. Remote checksums are used only if `electron_use_remote_checksums` is set. |

All other hits were `prepare` or `prepublish` scripts. npm does not run those for registry dependencies.

Project scripts:
- importer: build, typecheck, test, cli, check, data. **No lifecycle hooks.**
- overlay: build, test, start, self-test, engine-check, package, package:dir, preview. **No lifecycle hooks.**
- `preview` points to `scripts/serve-renderer.mjs`, which does not exist in the tree (stale, harmless).

`allowScripts` (overlay only) is `{ "koffi@3.3.8": true }`.
- npm 11.21.3, the local version, enforces this RFC-868 field and blocks dependency install scripts by default (confirmed in `lib/utils/resolve-allow-scripts.js` and `docs/.../npm-install-scripts.md`).
- So locally, only koffi's install script runs in overlay. esbuild's and electron-winstaller's are skipped, which is harmless: the 7z.exe they would copy is already in the tarball, and esbuild works without its postinstall.
- importer has **no** `allowScripts`. Under npm 11.21 that still means default-block.

### 1.5 Electron binary and Authenticode

- `overlay/node_modules/electron/dist/version` = `45.6.1`; `path.txt` = `electron.exe`; 73 files in dist.
- Cached download `%LOCALAPPDATA%\electron\Cache\f99b...\electron-v45.6.1-win32-x64.zip`: SHA-256 `e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d`.
  - It equals the entry in electron's `checksums.json`.
  - It equals the **official SHASUMS256.txt** from `github.com/electron/electron/releases/download/v45.6.1/` (`e7677a96...091348d *electron-v45.6.1-win32-x64.zip`).
- `electron.exe` inside that zip (streamed and hashed, not extracted) has SHA-256 `31ad458e4d8d04164652574f4cbf9cf05e3e661975110e58585bbdcd1b035f32`. The installed `dist/electron.exe` has the **same hash** (31AD458E...035F32, 250,806,784 bytes). `ffmpeg.dll` also matches.
- `Get-AuthenticodeSignature`:
  - electron.exe: NotSigned
  - koffi.node: NotSigned
  - esbuild.exe: NotSigned
  - ffmpeg.dll: NotSigned
  - This is normal for these upstreams: Electron does not Authenticode-sign its Windows release zips; apps are expected to sign. Integrity comes from the hash chain above.
- The locally built `overlay/release/PoEssential-Setup-0.1.0.exe` and `win-unpacked/PoEssential.exe` are also NotSigned (see F5).

---

## Task 2: CI (`.github/workflows/*.yml`, untracked, not yet pushed)

### release.yml

- Triggers: `push` of tags `v*`, and `workflow_dispatch`.
- `permissions: contents: read` at workflow level. Good least privilege.
- Actions:
  - `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4` are pinned to **tags, not SHAs** (Scorecard "Pinned-Dependencies").
  - All are GitHub-owned. No third-party actions.
- Steps:
  - `npm ci` in both folders, without `--ignore-scripts`.
  - `node node_modules/electron/install.js` (checksum-verified, see 1.5).
  - Tests.
  - `npm run package` with `GH_TOKEN: secrets.RELEASES_TOKEN` and `POESSENTIAL_PUBLISH` set only for tag refs when `vars.RELEASES_REPO` is set.
  - Uploads installer artifacts.
- Interpolation: `"v$v" -ne "${{ github.ref_name }}"` and the throw message embed the tag name in a pwsh script. Git ref names may contain `$ ( ) ; ' "`. Only people who can push tags (write access) control it. Low risk; prefer `env: REF_NAME: ${{ github.ref_name }}`.
- Secret exposure: RELEASES_TOKEN is in scope only in the package step. That step runs esbuild and electron-builder, and electron-builder downloads its NSIS and helper binaries from GitHub. No PR or `pull_request_target` trigger, so untrusted forks cannot reach it.

### pob-engine.yml

- Triggers: `schedule` (every 6 hours), and `workflow_dispatch` with input `tag`. No PR triggers.
- `permissions`: `contents: write`, `pull-requests: write`, `issues: write` at **workflow level**, for every step.
- Job-level `env: GH_TOKEN: ${{ github.token }}`, so the write token is in the environment of every step:
  - `npm ci` and its install scripts;
  - Electron;
  - the downloaded PoB code.
- `actions/checkout@v4` uses the default `persist-credentials: true`, so the token is also written to `.git/config` for all later steps.
- **Script injection**: the step "Find the release to check" does `$tag = "${{ inputs.tag }}"`.
  - The input is spliced into the pwsh source before the regex check (`^v?\d+(\.\d+)+$`) runs, so the check does not protect against it.
  - Anyone who can dispatch the workflow (write access) can run code with the contents/PR/issues write token. Low exploitability, but it is the pattern GitHub's hardening guide forbids.
  - Later `${{ steps.find.outputs.tag }}` and `${{ steps.approve.outputs.version }}` are derived from the regex-validated tag. Safe.
- **What runs from outside the repo**:
  - The engine check runs `electron . --engine-check`. That downloads PathOfBuildingCommunity/PathOfBuilding's manifest.xml and files for the newest release tag from `raw.githubusercontent.com` (managed.ts), including **native DLLs such as `lua51.dll`**, and executes them in-process via koffi along with all PoB Lua (with `os` and `io` libraries open).
  - The SHA-1 checks only prove the files match PoB's own manifest at that moment. Nothing pins them to known-good content: this is trust on first use.
  - The same job then runs "Publish the signed list" with `ENGINE_SIGNING_KEY` and `RELEASES_TOKEN`.
  - Code that ran in an earlier step on the same runner can tamper with later steps, for example by appending `NODE_OPTIONS=--require ...` to `$GITHUB_ENV`, or by editing `scripts/sign-engine-list.mjs` or `node_modules` in the workspace. It can then read both secrets.
  - The workflow also opens a PR with `git push --force origin pob-engine/<v>`.
- **Automation without a human gate**: when the check passes, the new PoB version is **signed and published to installed apps automatically** ("switch within hours, without an app update"). The PR to the built-in list is the only reviewed path, and the online list bypasses it.
- Secret leakage to logs or PRs: none seen. Secrets are passed via `env:`, not interpolated, and not echoed. The issue body interpolates only `github.server_url`, `github.repository` and `github.run_id`, which are safe.
- **npm version in CI**: `setup-node` with `node-version: 22` uses the npm bundled with Node 22, which is very likely 10.x. npm 10 ignores `allowScripts`, so CI runs every dependency install script (esbuild, electron-winstaller, koffi) and importer's esbuild postinstalls. The local script policy is not enforced in CI.

---

## Task 3: Repository contents and history

### 3.1 Commits

`git log --all --format="%h %an <%ae> %ad %s"`:

```
00c5a88 andrius-burba-94 <187437479+andrius-burba-94@users.noreply.github.com> Sun Dec 6 01:21:14 2026 +0200 Security hardening from the 2026-12-05 audit
f92429b andrius-burba-94 <...noreply...> Sat Dec 5 22:10:03 2026 +0200 Start screen, slot editor, plain stat names and fixable-socket advice
a93c41f andrius-burba-94 <...noreply...> Sat Dec 5 21:37:54 2026 +0200 Design update: one verdict panel and a reworked Settings window
eeebf40 andrius-burba-94 <...noreply...> Sat Dec 5 21:01:13 2026 +0200 PoEssential: guide import, stat matching, in-game overlay and PoB numbers
```

- One author identity, matching the local git config and the remote owner.
- One branch (`main`, equal to `origin/main`). No stashes, no other refs.
- `git fsck --unreachable` shows nothing. The reflog shows only these 4 commits and their pushes.
- No file was ever deleted from history (`--diff-filter=D` is empty).
- No commit is signed (`%G?` = N) (see F9).

### 3.2 Binary and opaque files

From `git ls-files` plus sizes, and the untracked files.

| File(s) | Size | Origin | Can it execute? |
|---|---|---|---|
| `overlay/src/renderer/fonts/alegreya-sans*-*.woff2` (10 files) | 15-17 KB each | Alegreya Sans / Sans SC (Google Fonts, OFL), latin/latin-ext subsets; all have the `wOF2` magic | No (data parsed by Chromium's font sanitizer). Not hash-verified against upstream. |
| `importer/data/generated/{stats,mods,bases,item-classes}.json` | 2.5 MB, 1.5 MB, 133 KB, 8 KB | Generated by `importer/scripts/build-data.ts` from repoe-fork.github.io (meta header says so) | No: read with JSON.parse as data |
| `.claude/skills/impeccable/scripts/data/font-index.json` | 1.1 MB | Impeccable skill's font catalogue | No |
| `.claude/skills/impeccable/scripts/live-browser.js` | 567 KB, 12,909 lines, readable | Impeccable skill: script it injects into a localhost page during "live" design mode. Only URLs are `http://localhost` and the w3.org namespace. | Runs in a browser page only when the skill's live mode is used |
| `.claude/skills/impeccable/scripts/modern-screenshot.umd.js` | 29 KB, minified | The `modern-screenshot` library (UMD build) vendored by the skill | Same: browser, on demand |
| `.claude/skills/impeccable/scripts/impeccable`, `impeccable.cmd` | 15 KB, 17 KB | Impeccable skill launchers (see 3.3) | Yes, when invoked |
| `overlay/build/icon.png` (untracked) | 1.5 KB | Generated by `overlay/scripts/make-icon.mjs` (pure-JS PNG writer, reviewed) | No |
| `overlay/pob/_SimpleGraphic.def.lua`, `bridge.lua` | 12 KB, 7 KB | Project Lua stubs and bridge run inside PoB's Lua state. No `os.execute`, `io.popen` or `loadstring` found. | Yes, inside PoB host |

There are no `.exe`, `.dll`, `.node`, archives or encoded blobs in git. Checks run:
- no string of 120+ base64 characters in source;
- no bidi or zero-width characters (only 4 deliberate `﻿` BOM-strip literals in regexes and tests).

### 3.3 Things tools execute automatically

| Item | Present / committed | Assessment |
|---|---|---|
| `.claude/settings.json`, `.claude/settings.local.json` | **absent** | No Claude Code hooks or permissions are defined in the project. |
| `.claude/agents/*.md` (5 files) | committed | Impeccable subagent prompt definitions. No commands, URLs or suspicious instructions found. They only act when invoked. |
| `.claude/skills/impeccable/**` | committed | Impeccable design skill v0.1.36 (pbakaus/impeccable). See below. |
| `.impeccable/` | present, **git-ignored** (its own `.gitignore` is `*`) | A critique markdown file only. |
| `.vscode/`, `.idea/`, `.husky/`, `.npmrc`, `.yarnrc*`, `.envrc`, `.env*` | **absent** (`.vscode/` is also git-ignored) | Nothing auto-runs. `npm config list` shows only `prefix`, so the registry is the default. |
| `.gitattributes` | committed | `* text=auto eol=lf`; `*.cmd`/`*.bat` use `eol=crlf`; generated JSON uses `-diff linguist-generated`. **No `filter=`, `ident` or other drivers.** |
| `.git/hooks/*` | only the stock `*.sample` files | No active hooks. No `core.hooksPath` in local or global config. The only filters are Git for Windows' system git-lfs entries. |
| package.json lifecycle scripts | none in either project | See 1.4. |
| `overlay/start-overlay.cmd` | committed | Runs only when double-clicked. It runs `npm install` in importer and overlay if node_modules is missing, `npm run build`, `node node_modules\electron\install.js`, `npx tsc`, then starts `node_modules\electron\dist\electron.exe .`. No downloads beyond npm and Electron, no hidden commands. |
| `importer/run-all.cmd` | committed | Runs only when started by hand: `npm install`, tsc, vitest, build, then CLI runs against local examples and two pobb.in URLs (`https://pobb.in/eQVFNoqVZrza`, `https://pobb.in/rZyQXZvFVUJm`) to download public build codes as data. |

About the Impeccable skill:
- It does not auto-run. Its launcher downloads a native "engine" from `https://github.com/pbakaus/impeccable/releases/download` and verifies it against the committed `engine-checksums.txt` (SHA-256; certutil on Windows), refusing unverifiable downloads.
- Overrides exist: `IMPECCABLE_BIN` runs any binary as-is, and `IMPECCABLE_DOWNLOAD_BASE` changes the host but still hash-checks.
- The engine is already cached at `~/.impeccable/bin/0.1.36/impeccable.exe`. Its SHA-256 `C6165BA0...E2D1` matches `engine-checksums.txt`, and its Authenticode status is **Valid**.
- `reference/hooks.md` documents an optional `hooks on` command that would write a PostToolUse hook into `.claude/settings.local.json`. That has **not** been done (no settings file exists).

### 3.4 Private key

- `keys/engine-signing-key.pem` (119 bytes, unencrypted PKCS#8 Ed25519) and `keys/engine-signing-key.pub.pem` exist on disk.
- `git check-ignore -v keys/engine-signing-key.pem` gives `.gitignore:20:keys/`, so it is ignored. `git ls-files keys` is empty, so it is not tracked.
- History is clean:
  - `git log --all -p -S "PRIVATE KEY"`: no hits.
  - No path matching key, pem, secret, .env, cred, p12, pfx or token has ever been in history.
  - `git grep "PRIVATE KEY"`: none.
  - No unreachable objects.
- The private key derives the public key embedded in `overlay/src/main/pob/engineList.ts` (checked without printing key material).
- File ACL: SYSTEM, Administrators and the user. Not encrypted at rest (see F8).
- Caveat: `.gitignore` itself is an uncommitted modification. The `keys/` rule exists only in the working tree until committed (`git add -A` before committing the ignore change would still honour it, because git reads the working-tree `.gitignore`).

---

## Task 4: Packaging

### `overlay/scripts/package.mjs`

1. `npm run build` in importer and `npx tsc` in overlay (via `execSync`, fixed strings).
2. esbuild bundles `dist/main/main.js` and `dist/main/pob/hostProcess.js` into `bundle/`. `electron`, `koffi` and `electron-updater` are external.
3. Writes `build/app-config.json`:
   - `releasesRepo` is validated as `owner/repo`;
   - `engineListUrl` comes from the environment;
   - the app later accepts it only if it starts with `https://`.
4. If `build/icon.png` is missing, runs `make-icon.mjs`.
5. Runs electron-builder:
   - NSIS x64, `oneClick`, `perMachine: false`, `allowElevation: false`, `requestedExecutionLevel: asInvoker`;
   - desktop and Start-menu shortcuts "PoEssential", `runAfterFinish`, `deleteAppDataOnUninstall: false`;
   - asar with `**/*.node` unpacked;
   - extraResources: PoB bridge Lua, `engines.json`, generated data JSON, `app-config.json`, NOTICE;
   - Electron fuses hardened: RunAsNode off, NODE_OPTIONS off, inspect args off, embedded asar integrity on, only load app from asar on, cookie encryption on;
   - GitHub publish provider when a releases repo is set.
6. **No code-signing configuration.**

### `overlay/build/installer.nsh`

The only custom macro is `customUnInstall`. When not run as part of an update, it deletes `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\PoEssential` and `...\Explorer\StartupApproved\Run\PoEssential`. Nothing runs on install.

### What the installer does

Standard electron-builder per-user NSIS behaviour:
- Install: copies files to `%LOCALAPPDATA%\Programs\PoEssential`, writes the uninstall entry under HKCU `...\Uninstall`, creates desktop and Start-menu shortcuts, launches the app.
- Uninstall: removes files, shortcuts and the uninstall key, plus the two Run values above. Keeps `%APPDATA%\PoEssential`.
- The bundled `resources/elevate.exe` is electron-builder's standard helper.

Nothing beyond the documented behaviour happens in the installer. The **app** (not the installer) does three more things on first run:
- turns on "start with Windows" by default (`applyStartupDefault`, HKCU Run with `--hidden`); the user can switch it off;
- copies settings from the run-from-source profile;
- if a releases repo is configured, auto-downloads and auto-installs app updates (electron-updater, `autoDownload` and `autoInstallOnAppQuit`), and downloads and loads PoB engine files.

The current local build has `app-config.json` = `{}` and no `app-update.yml`, so updates and the online list are off in that build.

---

## Findings

**F1. Managed engine auto-downloads and loads native code (lua51.dll) and Lua from GitHub at runtime**
- Status: weakness (CWE-494, CWE-829, CWE-1357)
- Location: `overlay/src/main/pob/managed.ts`, `luaHost.ts`, `engineManager.ts`
- Attack vector: compromise of PathOfBuildingCommunity/PathOfBuilding (or a maintainer account) before a version is approved. The app downloads every manifest file not in its skip list, including runtime DLLs, verifies them against PoB's own SHA-1 manifest, and then `koffi.load(lua51.dll)`s it in a utility process with full user rights. The approval pins exactly what upstream served at check time.
- Impact: arbitrary code execution on every player's PC for any PoB release that gets approved.
- Mitigations present: manifest pinned by SHA-256 in a signed or built-in list; per-file SHA-1; atomic install; path sanitisation.
- Confidence: high (design reading).

**F2. pob-engine.yml signs and publishes approvals automatically, after running untrusted downloaded code in the same job that holds the signing key**
- Status: weakness (CWE-829; SLSA build isolation; GitHub hardening guide)
- Location: `.github/workflows/pob-engine.yml` (Engine check step, then "Publish the signed list")
- Attack vector: a malicious PoB release runs in "Engine check" and persists into later steps (`$GITHUB_ENV` NODE_OPTIONS, modified workspace scripts or node_modules). It then steals `ENGINE_SIGNING_KEY` and `RELEASES_TOKEN`, or simply passes the check and is auto-signed.
- Impact: forged engine lists accepted by all installs; release-repo write (installer replacement; see F5).
- Fix:
  - Split into separate jobs: check without secrets, upload the result as an artifact, then sign in a separate job gated on a protected environment with required reviewers.
  - Sign only data that the signing job recomputes itself, such as the manifest hash.
- Confidence: high.

**F3. Over-broad token exposure in pob-engine.yml**
- Status: weakness (Scorecard Token-Permissions)
- Location: pob-engine.yml, workflow-level `permissions` (contents/pull-requests/issues write), job-level `GH_TOKEN: github.token`, checkout `persist-credentials` default
- Attack vector: any step (npm install scripts, Electron, PoB Lua and DLLs) can use the write token. It can push branches or tags (not workflow files) and open PRs or issues.
- Fix: set `permissions: {}` at the top level and grant per job or step; pass `GH_TOKEN` only to the steps that call `gh`; use `persist-credentials: false` and supply the token only for the push.
- Confidence: high.

**F4. Script injection via `${{ inputs.tag }}` and `${{ github.ref_name }}` in `run:`**
- Status: weakness (GitHub hardening guide; CWE-78)
- Location: pob-engine.yml "Find the release to check" (`$tag = "${{ inputs.tag }}"`); release.yml "Check the version matches the tag"
- Attack vector: someone with write access dispatches with a crafted input, or pushes a crafted tag name. pwsh evaluates `$(...)` inside the double-quoted string, before the regex check.
- Impact: code execution with that job's token. Low, because it already requires write access.
- Fix: pass values via `env:` and reference them as `$env:INPUT_TAG`.
- Confidence: high.

**F5. Unsigned installer and unsigned auto-updates**
- Status: weakness (Scorecard Signed-Releases; CWE-494)
- Location: `overlay/scripts/package.mjs` (no `win.signtoolOptions` or `azureSignOptions`, no `publisherName`); `appShell.ts`
- Attack vector: electron-updater on Windows can check the publisher only when the app is signed. Unsigned, update trust rests solely on the GitHub release (`latest.yml` sha512 from the same release). Anyone holding `RELEASES_TOKEN`, or anyone who takes over the releases repo, can ship an update that installs silently on quit.
- Impact: code execution on all installs.
- Fix: Authenticode-sign (Azure Trusted Signing or similar) and set `publisherName`; protect the releases repo with a fine-grained token and tag protection.
- Confidence: high.

**F6. GitHub Actions pinned by tag, not commit SHA**
- Status: weakness (Scorecard Pinned-Dependencies)
- Location: both workflows (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`)
- Impact: a moved tag would run new code with secrets in scope. All are GitHub-owned, so the risk is low.
- Fix: pin to full SHAs with a version comment and add Dependabot for `github-actions`.
- Confidence: high.

**F7. CI does not enforce the install-script policy**
- Status: weakness / noteworthy
- Location: workflows use `npm ci` on Node 22's bundled npm (very likely 10.x), which ignores `allowScripts`; importer has no `allowScripts` at all
- Impact: dependency install scripts (esbuild, electron-winstaller, koffi) run in CI with `GH_TOKEN` in the environment (pob-engine). Today these scripts are benign (1.4), but a future malicious dependency version would run.
- Fix: `npm ci --ignore-scripts` plus explicit `node node_modules/electron/install.js` and koffi's build step if needed; or pin npm 11.x in CI and add `allowScripts` to importer.
- Confidence: medium (the exact npm version on the runner was not observed).

**F8. Engine-list signing private key is stored unencrypted on the dev machine**
- Status: noteworthy
- Location: `keys/engine-signing-key.pem` (git-ignored, never committed)
- Impact: if the machine, a backup or a sync tool leaks it, the attacker can forge engine lists (which then lead to F1). The same key is meant to live in a CI secret too, so there are two copies.
- Fix: keep one copy (CI or a hardware/OS key store); consider an encrypted PEM; commit the `.gitignore` change.
- Confidence: high.

**F9. Unsigned commits; branch protection unknown**
- Status: noteworthy (SLSA v1.0 source track; Scorecard Branch-Protection and Code-Review)
- Location: all 4 commits (`%G?` = N)
- Impact: limited provenance for AI-authored history. The auto-PR path in pob-engine depends on review discipline.
- Confidence: high for signatures; branch protection not verifiable (private remote).

**F10. Dev-only vulnerable tooling**
- Status: noteworthy
- Location: vitest 2.1.9 chain (tinypool, rated critical; vite/esbuild dev server); electron-builder chain (tar rated high, glob, minimatch)
- Impact: not shipped. Relevant only when running tests or packaging on untrusted input.
- Fix: upgrade vitest (5.x) and electron-builder when practical.
- Confidence: high.

**F11. Young transitive packages without provenance**
- Status: noteworthy
- Location: fast-xml-parser 5.12's new dependencies, e.g. `@nodable/entities`, `path-expression-matcher`, `xml-naming`, `anynum` (created in 2026, no SLSA attestation)
- Impact: these are genuine (same maintainer as fast-xml-parser), but each new package is a single-maintainer takeover target.
- Fix: keep the lockfile pinned and review bumps.
- Confidence: high.

**F12. App enables auto-start by default; the installer adds desktop and Start-menu shortcuts**
- Status: noteworthy (documented in code and partially undone by the uninstaller)
- Location: `appShell.ts` `applyStartupDefault`; `installer.nsh`
- Impact: none security-wise. A user-consent and transparency point.
- Confidence: high.

**F13. Impeccable skill can download and run a native binary when an agent invokes it**
- Status: noteworthy
- Location: `.claude/skills/impeccable/scripts/impeccable[.cmd]`
- Impact: runs only on explicit skill use. It is SHA-256-verified against a committed checksum file, and the cached binary is Authenticode-valid and matches the checksum. If the repo and skill are cloned elsewhere, `IMPECCABLE_BIN` lets any environment-specified binary run. No hooks are installed.
- Confidence: high.

## What I could not verify

- Branch protection, Actions settings, existing repo secrets and variables, and whether the releases repo exists: the remote is private and not queried.
- The npm version on GitHub's `windows-latest` with Node 22 (inferred, not observed).
- That the woff2 fonts are byte-identical to upstream Alegreya Sans (no reference hashes; they are passive data).
- That `importer/data/generated/*.json` reproduces exactly from RePoE (not regenerated; they are data only, read with JSON.parse).
- That PoB 2.69.0's pinned manifest SHA-256 (`337ba167...`) is benign upstream content. I did not download PoB.
- Behaviour of electron-builder's own downloads (NSIS and winCodeSign archives) during packaging. I did not run packaging.
- Files that install scripts create beyond the tarball contents. The tarball comparison covers only files shipped in tarballs. Electron's `dist` is covered separately by the zip hash check.
