# Code integrity audit, 2026-12-06: was malicious code introduced through the AI?

All code in this repository was written by an AI assistant. This audit asks one question:
does it contain malicious, hidden or backdoor functionality, or supply-chain hooks?

## Method

Three independent audits ran separately, each with a different method, none told what the
others found. Every reported finding was then re-checked against the code.

| Pass | Method | Report |
|---|---|---|
| A | Read every first-party file in full (source, tests, scripts, Lua, workflows, installer script) looking for malicious or hidden behaviour | `integrity-audit-A.md` |
| B | Started from every dangerous sink (network, processes, FFI, Lua, file deletes, clipboard, keystrokes, registry) and traced inputs back; independently verified the trust anchors; rebuilt the bundle from source and compared it with what ships | `integrity-audit-B.md` |
| C | Supply chain and CI: package names, lockfiles, registry signatures, installed files vs registry tarballs, install scripts, the Electron binary, workflows, git history, auto-run files | `integrity-audit-C.md` |
| Own scan | Automated sweep: invisible/bidi Unicode, every URL/host, every risky API call | below |

Rules applied: CWE-506 (embedded malicious code), CWE-912 (hidden functionality), CWE-829,
CWE-494, CWE-345, CWE-200/359, CWE-22, CWE-78/94, CVE-2021-42574 (Trojan Source), OWASP Code
Review Guide v2, OWASP Top 10 for LLM applications (supply chain), OpenSSF Scorecard, SLSA v1.0,
GitHub's Actions security-hardening guide.

## Verdict

**No malicious, hidden or backdoor code was found by any of the four passes.**

What was verified (not just read):

- **Network:** the app only talks to the 8 build sites, GitHub (PoB's files, the PoB release
  check, the optional update feed), and nothing else. Every request is a GET with a build id or
  a PoB tag and a fixed User-Agent. No telemetry; no clipboard, path, user name or build data
  leaves the machine.
- **Input and system access:** one keystroke (Ctrl+Alt+C), only on the user's hotkey while
  Path of Exile is in front. One registry value (the documented "start with Windows", removed by
  the uninstaller). No shell, cmd or PowerShell calls in the app; no `eval`, computed imports or
  encoded strings; no conditions on dates, user or machine names.
- **Invisible characters:** none of the Trojan Source kind. Four literal byte-order-mark
  characters exist, each inside code that strips a leading byte-order mark (item 8 below).
- **What ships matches the source:** the bundle rebuilt from source is byte-identical to the
  shipped one; shipped resources (bridge.lua, engines.json, data) are byte-identical to source.
  All 9,858 regexes in the generated game data have the generator's shape.
- **Trust anchors:** the PoB 2.69.0 manifest hash in `overlay/pob/engines.json` was confirmed by
  an independent download (`337ba167…01fdf`). The public key in `engineList.ts` is the public half
  of `keys/engine-signing-key.pem`. The private key is git-ignored, in no commit, stash or
  unreachable object, and in none of 224 built files.
- **Dependencies:** every package is the genuine one (no typosquats); every lockfile entry
  resolves to registry.npmjs.org with a sha512 hash; `npm audit signatures` verifies all of them;
  every installed file is identical to the registry tarball; the Electron binary matches the
  official SHA-256 for v45.6.1. No active git hooks, `.claude` hooks, `.npmrc` or `.vscode`
  files.

## Weaknesses to fix (all confirmed)

None of these is hidden or malicious. Most are in the CI workflow added in the last change,
which hasn't been pushed or run yet.

### Must fix before the workflows are pushed or public releases are enabled

1. **The PoB approval workflow trusts upstream completely and holds secrets while running it**
   (A F1/F2, B 1, C F1/F2/F3). `pob-engine.yml` downloads the newest PoB release and runs it
   (including native `lua51.dll`) in a job that has a write-scoped GitHub token, then signs and
   publishes the approved list in the same job with `ENGINE_SIGNING_KEY`. A compromised PoB
   release could steal the key or token, and would reach players within hours with no human
   review. Fix: run the check in a job with read-only permissions, no secrets and no persisted
   credentials; sign and publish in a separate job that needs a reviewer's approval (a GitHub
   Environment with a required reviewer).
2. **Script injection in workflows** (all three). `${{ inputs.tag }}`, step outputs and
   `${{ github.ref_name }}` are pasted into PowerShell scripts (`pob-engine.yml:48, 77, 108, 125`,
   `release.yml:44`). Exploiting it needs write access to the repo. Fix: pass them through
   environment variables.
3. **Test modes work in the installed app** (A F6, B 3). `--engine-check <tag>` downloads and
   runs an unapproved PoB version; `--engines-dir`, `--shots`, `--guide`, `--item` reach any
   path. Someone has to launch the app with arguments. Fix: only honour them when run from source.

### Should fix

4. **The Lua sandbox is partial** (A F4, B 4). `bridge.lua` blocks only `lcurl.safe`. PoB's Lua
   has `os.execute`, `io.popen`, `os.remove`, sockets and LuaJIT's FFI available, and the managed
   engine downloads `lcurl.dll`, `libcurl.dll` and `socket.dll`. Shared builds are parsed by PoB
   as XML (not run as code), so this is defence in depth. Fix: remove `os.execute`, `io.popen`,
   `package.loadlib`, block `require` of `ffi`, `socket*` and `lcurl*`, and stop downloading the
   network DLLs.
5. **Actions pinned by tag, not commit SHA; CI install scripts run** (C F6/F7). Fix: pin
   `actions/checkout` and `actions/setup-node` (and upload-artifact) to full SHAs; use
   `npm ci --ignore-scripts` in CI and run Electron's installer explicitly.
6. **"Use my own install" accepts a network drive mapped to a letter** (B 5). The local-folder
   check rejects `\\server\share` but not `Z:\` mapped to one. Fix: check the drive type
   (GetDriveTypeW) and refuse network drives.
7. **Unused code that accepts unsigned lists** (B 5). `readListFile` in `engineManager.ts` falls
   back to an unsigned list. It's unused. Fix: remove it.
8. **Invisible characters in source** (own scan, B 4). Literal U+FEFF in `importBuild.ts:35`,
   `xmltree.ts:36`, `engineList.ts:75` and `tests/import.test.ts:96`. Fix: write them as
   `\uFEFF` so reviewers can see them.

### Applied (2026-12-06)

All 8 are fixed and checked:

1. `pob-engine.yml` split into find / check / propose / report jobs. The check (which runs PoB)
   is read-only with no secrets or stored credentials. propose recomputes the manifest hash
   itself and only opens a pull request. Signing moved to `publish-engine-list.yml`, which runs
   on main after a person merges, runs no PoB code, and is the only job with the signing key.
   Tested: `engine-approve.mjs` accepts the genuine 2.69.0 result and refuses a forged hash and
   an injected tag.
2. Every event value reaches scripts through environment variables; no `${{ }}` remains in any
   `run:` block (checked by parsing all three workflows).
3. The installed app drops all arguments except `--hidden` unless `POESSENTIAL_DEV_FLAGS=1`;
   `--engine-check` never runs in the installed app. Tested: the packaged self-test runs with
   the variable.
4. `bridge.lua` sandbox: no `os.execute`, `io.popen`, `io.output`, `package.loadlib`, FFI,
   sockets or curl; file writes, `os.remove`, `os.rename` and `os.exit` refused. `lcurl.dll`,
   `libcurl.dll`, `socket.dll` are no longer downloaded. Tested by probing a booted PoB; the
   engine check passes with identical numbers, and so does the own-install path.
5. Actions pinned to commit SHAs (checkout 3d3c42e, setup-node 8fccf15, upload-artifact
   cf430e0, download-artifact 9000827, resolved from the official repos' latest releases);
   workflows start with `permissions: {}`; `npm ci --ignore-scripts` with Electron's installer
   run explicitly.
6. PoB folders on network drives (including shares mapped to a letter and redirected AppData)
   are skipped (`GetDriveTypeW`), on top of the UNC check.
7. `readListFile` removed.
8. The four literal U+FEFF characters are now `﻿` escapes; the invisible-character scan
   finds none.

Tests: importer 98, overlay 43, all passing.

### Accept, or decide

- **Installer and updates aren't code-signed** (C F5, B). Needs a certificate (e.g. Azure Trusted
  Signing); until then update trust rests on the releases repo and its token.
- **Per-file SHA-1 checks.** That's PoB's own manifest format; the manifest itself is pinned by
  SHA-256, and a SHA-1 second-preimage attack isn't practical. Installed engine files aren't
  re-hashed at each start; anything that can change them can also change the app.
- **"Start with Windows" is on by default** in the installed app (requested behaviour).
- **The signing private key is an unencrypted file** in `keys/` (git-ignored). Keep a copy in a
  password manager and in the CI secret; the folder is deleted with this session.
- **Commits aren't signed**; the `.gitignore` rule for `keys/` is not committed yet.
- **Development tools:** the Impeccable skill in `.claude/` can download a checksum-verified
  binary when invoked (the cached copy matches and is validly signed). It doesn't ship.

## Not verified

Native binaries' internals (Electron, koffi, PoB's DLLs), PoB's own Lua beyond the calls listed,
the compressed installer's inside (the unpacked build from the same run was checked), the fonts
and generated data against upstream, GitHub repository settings, secrets and branch protection.
