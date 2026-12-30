# Installers, updates and the Path of Building engine

## Build an installer

```powershell
cd overlay
npm run package        # release/PoEssential-Setup-<version>.exe (release/ is emptied first)
npm run package:dir    # release/win-unpacked/ only, faster, for testing
```

`scripts/package.mjs` compiles both packages, bundles the main process with esbuild and runs
electron-builder. The installer is an NSIS wizard:

1. Welcome (with the GGG disclaimer).
2. Install for me only (no admin prompt) or for everyone on the PC.
3. Install folder.
4. Options (`build/installer.nsh`): start with Windows, desktop shortcut. The choice is written
   to `installer-choices.json` next to the exe and applied by the app on its next start
   (`applyInstallerChoices` in `src/main/appShell.ts`); afterwards Settings → App decides.
5. Finish, with "Run PoEssential".

The uninstaller asks whether to also remove the player's settings (`%APPDATA%\PoEssential`,
including the managed PoB copy) and always removes the "start with Windows" entry. Updates skip
the wizard pages and keep the player's choices. The side artwork comes from
`scripts/make-installer-art.mjs`, the icon from `scripts/make-icon.mjs`.

Packaged builds lock Electron down with fuses (no RunAsNode, no `NODE_OPTIONS`, no inspector,
the app only loads from its integrity-checked `app.asar`). Path of Building runs in an Electron
utility process, so none of that is needed at runtime.

Building on Windows from a very deep folder can fail in NSIS ("could not open file … .nsh")
because NSIS can't open paths over 260 characters. Build from a shorter path, for example via
`subst P: <repo>` and `cd P:\overlay`.

Test a packaged build without installing it. The installed app ignores test flags unless
`POESSENTIAL_DEV_FLAGS=1` is set (`--engine-check` only runs from source):

```powershell
$env:POESSENTIAL_DEV_FLAGS = "1"
.\release\win-unpacked\PoEssential.exe --self-test --managed-engine --character <build.xml> --item <item.txt>
```

### Build-tool overrides

`overlay/package.json` forces patched versions inside electron-builder's own dependencies
(`overrides`), because electron-builder 26 still asks for vulnerable ones: `tar` 8 (high-severity
fixes) and `minimatch` 11 for the affected 7.x to 11.0.7 range. These only run while building
the installer; none of them ship in the app. The vulnerable `glob` 7 (its `ignore` advisory) is
replaced by moving the two packages that used it up a major: `@electron/asar` 4 (glob 14;
electron-builder loads it with `import()`, so it being ESM-only is fine, and its API is the same)
and, under `temp`, `rimraf` 6 (glob 15). `temp` is only used by the Squirrel target, which this
app doesn't build. Checked with an installer build: `app.asar` held the same files as before.
Drop the overrides once electron-builder updates these itself.

## Releasing

Bump `version` in `overlay/package.json` in a pull request (the feature's own PR is fine) and
merge it. The merge to `main` starts `.github/workflows/release.yml`, which

1. checks that release `vX.Y.Z` doesn't exist yet (a merge without a new version releases nothing),
2. tests and builds the installer, and on Ubuntu the Linux AppImage (both kept as workflow
   artifacts too),
3. uploads the installer, `PoEssential-Setup.exe` (the README's always-newest link), the blockmap,
   `latest.yml`, the AppImage, `PoEssential-x86_64.AppImage` and `latest-linux.yml` to a **draft**
   release `vX.Y.Z`. Players see nothing yet.

Then, on the PC that holds the update signing key, once the workflow is done:

```powershell
cd overlay
npm run sign-release          # the version in package.json; or: npm run sign-release -- v1.2.3
```

`scripts/sign-release.mjs` downloads the draft's installer and `latest.yml`, and its AppImage and
`latest-linux.yml`, checks each pair belongs together, signs each version and file SHA-512, adds
the signatures (`poessentialSignature2`, and `poessentialSignature` for versions before 0.9.50), checks them with the app's own public key, uploads both
in one go and publishes the release (which creates the tag on the merged commit). Installed apps then offer the update (see
"App updates" below). `--no-publish` signs and uploads but leaves the draft for you to publish.

After publishing, it starts the `update` workflow of the website
([poessential-site](https://github.com/andrius-burba-94/poessential-site)), which puts the new
version on poessential.com within minutes and keeps the site's words and pictures. If the version
makes something the site says untrue (a hotkey, for example), follow "What stays by hand" in the
site's [`docs/PLAN.md`](https://github.com/andrius-burba-94/poessential-site/blob/main/docs/PLAN.md),
step 9, before publishing.

Pushing a tag by hand (`git tag v1.2.3`, `git push origin v1.2.3`) builds a draft for that
version the same way. Publishing creates the release's tag too; that run sees the release is
already out and does nothing. A re-run replaces a draft's files (sign it again afterwards); a published
release is never changed. Run from the Actions page, the workflow only builds.

Installers aren't code-signed yet, so Windows SmartScreen shows "Windows protected your PC"
(More info → Run anyway). Signing (for example Azure Trusted Signing) removes that; set it up in
electron-builder's `win.azureSignOptions` before a wide release.

## App updates

Every update must be signed with the owner's update key (Ed25519). The private half is
`keys/update-signing-key.pem`, on the owner's PC only: it is never a GitHub secret, so someone
who takes over the GitHub account or a workflow can upload a release but can't sign one. The
public half is in `src/main/updateSignature.ts`. Once an installer (or on Linux the AppImage, from
`latest-linux.yml`) is downloaded, the app checks the signature in `latest.yml` against the system,
that version and the file's own SHA-512, and only then lets it install; until it passes, installing
on quit stays off (`src/main/updateGuard.ts`). It checks the file again right before it runs, since
with "Not now" that can be days later. Anything else (unsigned, a changed file, an older signed one
passed off as newer, the other system's file, another key) isn't installed and the player sees "The
update failed its safety check". If electron-updater ever stops offering what this needs, updates
turn off instead of installing unchecked. Versions up to 0.9.15 don't check; from 0.9.16 on, they do.
Versions 0.9.16 to 0.9.49 look for a signature that doesn't name the system, so releases carry both.

Linux (AppImage): the update replaces the AppImage file in place (a name without a
version, like `PoEssential.AppImage`, is kept). Builds made without `POESSENTIAL_RELEASES_REPO`
(e.g. a local `npm run package`) have no update feed and never check.

Installed apps check the releases repo's latest release (`latest.yml`, via electron-updater) at
start and every 6 hours, and download nothing until the player says so. A new version opens a
small "Update available" window (`src/renderer/update.html`), held back while Path of Exile is
in front:

- **Install now:** downloads it, then restarts PoEssential into it (a silent install).
- **Not now:** downloads it in the background; it installs the next time PoEssential closes
  (Quit in the tray), or straight away with "Restart to update" in Settings › App.
- **Ask me later** (or closing the window): asks again after a day.
- **Skip this version:** never asks about this version again; the next one asks as usual.

The answers live in `%APPDATA%\PoEssential\update.json` (both games). Settings › General ›
Updates can always install a version that was skipped or put off, and its **Check for updates**
button checks right away: a new version opens the same window, even one that was skipped or put
off, and otherwise the line says it's up to date and when it last checked. The logic is in `src/main/appShell.ts`
and `src/main/updatePrefs.ts`.

Running a newer installer by hand also updates in place, with no need to uninstall first: it
closes the running app, removes the old version's files and installs the new one, and the
settings in `%APPDATA%` are kept. Keep the same "for me / for everyone" choice and folder as
before (the defaults), or the old copy stays where it was. Its Options page is shown again, so
"start with Windows" and the desktop shortcut follow what's ticked there.

## The managed Path of Building engine

PoEssential runs Path of Building Community's own calculation code. By default it keeps its own
copy in `%APPDATA%\PoEssential\pob-engine\<version>\` (about 70 MB for PoE1, 55 MB for PoE2), instead of relying on the
player's PoB install:

- **What's downloaded:** the files listed in PoB's `manifest.xml` for a release, at the exact commit
  that was approved (a tag can be moved later), from PoB's GitHub repository, the same way PoB's own updater does it, minus what headless calculations
  don't use (images, fonts, GUI libraries, timeless-jewel tables). Every file's SHA-1 is checked
  against the manifest. Older passive tree versions are fetched when a build uses one.
- **Which versions:** only versions in the approved list. Each entry pins that release's commit, and
  its `manifest.xml` by SHA-256, so every file is pinned. The list ships with the app
  (`pob/engines.json`) and can also come signed from the releases repo (Ed25519; public key in
  `src/main/pob/engineList.ts`), so a new PoB reaches players without an app update. A list names
  its `game` and when it changed (`updatedAt`): the app only takes its own game's, never one older
  than it has, and the one that changed last counts alone, so leaving a version out withdraws it.
- **Switching:** a new version is downloaded in the background, started once as a test, and
  only then used. The previous version stays as a fallback; older ones are removed.
- **Players' choice:** Settings → Your character → "Use my own Path of Building install
  instead" switches to the player's PoB install (for PoB's beta branch or a modified copy).

### Approving new PoB releases

`.github/workflows/pob-engine.yml` runs every 6 hours, for both games: Path of Building
Community (PoE1, `pob/engines.json`) and Path of Building (PoE2, the PathOfBuilding-PoE2
repository, `pob/engines-poe2.json`). For each game whose latest release isn't approved yet:

1. **check** runs `electron . --game <poe1|poe2> --engine-check <tag>`: installs the release as
   players would, checks that the sandbox below holds, loads that game's test builds and compares its example items. This job runs code from outside
   the repo, so it has read-only permissions, no secrets and no stored git credentials.
2. **propose** looks up the release's commit and manifest hash itself (it uses only the "passed" flag
   from the check, and stops if the check saw other ones) and opens a pull request adding the version to that game's list.
   It then starts the Checks workflow on that branch: a pull request opened with the workflow's
   own token starts no other workflows by itself, and `main` requires the "Tests and build"
   check, so without this the pull request would stay blocked.
3. If the check fails, an issue is opened and players stay on the last approved version.

**Nothing reaches players until you merge that pull request.** Merging triggers
`publish-engine-list.yml`, which signs the list and uploads it to the releases repo. It runs no
PoB code, and the signing key exists only in that job. For a second gate, add a required
reviewer to the `engine-list` environment (Settings → Environments).

All workflows start with no permissions, give each job only what it needs, pin actions to
commit SHAs, pass event values to scripts as environment variables, and install npm packages
with `--ignore-scripts`.

The managed engine runs PoB in a sandbox (`pob/bridge.lua`): no `os.execute`, `io.popen`,
native libraries (`package.loadlib`, `package.cpath`, FFI), bytecode, sockets or curl, no debug
library beyond `traceback`, and no writing or deleting files. PoB's network libraries aren't
downloaded. `bridge.sandbox()` tries the ways out; the engine check fails if one is open. On Windows
PoB's own `lua51.dll` runs outside this sandbox, so approving a release means trusting its DLLs.

Run it by hand from the Actions page (pick the game, and optionally a tag; on a branch other
than `main` it only checks and never proposes), or locally:
`npm run engine-check -- v2.70.0` (add `--game poe2` for PoE2; without a tag, PoB's latest).
Merging an approval publishes both signed lists (`pob-engines.json`, `pob-engines-poe2.json`).

## One-time setup for public releases

Nothing here is needed to build installers for yourself. For other players:

1. **Where releases go:** this repo, `andrius-burba-94/PoEssential` (public). The code and the
   installers live together, like Path of Building.
2. In this repo's GitHub settings:
   - variable `RELEASES_REPO` = `andrius-burba-94/PoEssential` (this repo). Releases here are
     published with the workflow's own `GITHUB_TOKEN`; no personal token is needed.
   - environment `engine-list` (Settings → Environments), with yourself as a required reviewer
     and deployments limited to `main`; in it, secret `ENGINE_SIGNING_KEY` = the contents of
     `keys/engine-signing-key.pem` (the private half of the engine-list key; it's git-ignored and
     exists only on the machine that made it. Keep a copy in your password manager). Keep it an
     environment secret, not a repository one, so no other workflow can read it.
   - only if `RELEASES_REPO` ever points at a *different* repo: secret `RELEASES_TOKEN` = a
     fine-grained token with *Contents: read and write* on that repo only
3. Build or tag a release. Apps built with `RELEASES_REPO` set check that repo for app updates
   and for the signed list (release `pob-engines`, asset `pob-engines.json`). That release is a
   pre-release, so it never becomes the repo's "Latest" (which the update check follows).

If the signing key is ever lost, make a new pair (see `scripts/sign-engine-list.mjs`), put the
new public key in `src/main/pob/engineList.ts` and release an app update; until then, apps use
their built-in list.

**Back up `keys/update-signing-key.pem`** (a password manager is fine). Without it no installed
copy can be updated: players would have to download a new installer by hand. To move to a new
key, add its public half to `UPDATE_PUBLIC_KEYS` (keeping the old one), release that version
signed with the old key, and sign later releases with the new one. If the key may have leaked,
do the same straight away and drop the old public key one release later.
