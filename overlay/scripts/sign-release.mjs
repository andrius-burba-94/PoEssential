// Signs a release that CI left as a draft, publishes it and starts the website's update. Run on the
// PC that holds the key:
//   npm run sign-release                 (the version in package.json)
//   npm run sign-release -- v1.2.3       (another draft)
//   npm run sign-release -- v1.2.3 --no-publish   (sign and upload only)
// The Ed25519 private key (PEM) is read from $UPDATE_SIGNING_KEY_FILE (default:
// ../keys/update-signing-key.pem); it never goes to GitHub. Installed apps refuse any update whose
// latest.yml (Windows) or latest-linux.yml (Linux AppImage) doesn't carry a valid signature for
// that version and file (see
// src/main/updateSignature.ts, which also holds the public key this script checks against).
import { execFileSync } from "node:child_process";
import { createPrivateKey } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const args = process.argv.slice(2);
const publish = !args.includes("--no-publish");
const version = (args.find((a) => !a.startsWith("--")) ?? `v${JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version}`).replace(/^v/, "");
const tag = `v${version}`;
const repo = process.env.POESSENTIAL_RELEASES_REPO || "andrius-burba-94/PoEssential";
const siteRepo = "andrius-burba-94/poessential-site";
const keyFile = process.env.UPDATE_SIGNING_KEY_FILE ?? join(root, "..", "keys", "update-signing-key.pem");

const fail = (message) => {
  console.error(`sign-release: ${message}`);
  process.exit(1);
};
const gh = (...a) => execFileSync("gh", a, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) fail(`"${tag}" isn't a version like v1.2.3.`);
let sig;
try {
  sig = await import(pathToFileURL(join(root, "dist", "main", "updateSignature.js")).href);
} catch {
  fail("build first (npm run build): dist/main/updateSignature.js is missing.");
}
let key;
try {
  key = createPrivateKey(readFileSync(keyFile, "utf8"));
} catch {
  fail(`no signing key at ${keyFile}.`);
}

const release = JSON.parse(gh("release", "view", tag, "--repo", repo, "--json", "isDraft,targetCommitish"));
if (!release.isDraft) fail(`${tag} is already published. A published release is never changed: release a new version.`);

const dir = mkdtempSync(join(tmpdir(), "poessential-sign-"));
try {
  const yaml = createRequire(import.meta.url)("js-yaml");

  /**
   * Signs one update feed: electron-builder's yml names the file in `path` and its SHA-512 at the
   * top level; the signature covers the system (`platform`), the version and that SHA-512. Versions
   * before 0.9.50 look for the older signature without the system, so that one is added too. `copy` is the same file under a
   * name without the version (for download links), checked to be identical.
   */
  const signFeed = async ({ yml, file, copy, platform }) => {
    gh("release", "download", tag, "--repo", repo, "--dir", dir, "--pattern", yml, "--pattern", file, "--pattern", copy, "--clobber");
    const ymlPath = join(dir, yml);
    if (!existsSync(ymlPath) || !existsSync(join(dir, file))) fail(`the draft has no ${yml} or ${file}.`);
    const lines = readFileSync(ymlPath, "utf8")
      .split(/\r?\n/)
      .filter((l) => !l.startsWith(`${sig.SIGNATURE_FIELD}:`) && !l.startsWith(`${sig.OLD_SIGNATURE_FIELD}:`));
    const field = (name) => lines.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2).trim();
    if (field("version") !== version) fail(`${yml} says version ${field("version")}, not ${version}.`);
    if (field("path") !== file) fail(`${yml} names ${field("path")}, not ${file}.`);
    const sha512 = await sig.fileSha512(join(dir, file));
    if (field("sha512") !== sha512) fail(`${file} doesn't match the SHA-512 in ${yml}.`);
    if ((await sig.fileSha512(join(dir, copy))) !== sha512) fail(`${copy} isn't the same file as ${file}.`);

    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    lines.push(
      `${sig.OLD_SIGNATURE_FIELD}: '${sig.signUpdate(version, sha512, "old", key)}'`,
      `${sig.SIGNATURE_FIELD}: '${sig.signUpdate(version, sha512, platform, key)}'`,
      "",
    );
    writeFileSync(ymlPath, lines.join("\n"));

    // Read back as the app reads it, and checked with the app's own public keys.
    const info = yaml.load(readFileSync(ymlPath, "utf8"));
    for (const p of ["old", platform]) {
      const problem = await sig.checkUpdateFile(join(dir, file), info, p);
      if (problem) fail(`self-check of ${yml} failed (${p}): ${problem}. Is this the key whose public half is in src/main/updateSignature.ts?`);
    }
    return ymlPath;
  };

  // Windows: the installer. Linux: the AppImage (installed copies check it the same way before installing).
  const windows = await signFeed({ yml: "latest.yml", file: `PoEssential-Setup-${version}.exe`, copy: "PoEssential-Setup.exe", platform: "win32" });
  const linux = await signFeed({ yml: "latest-linux.yml", file: `PoEssential-${version}-x86_64.AppImage`, copy: "PoEssential-x86_64.AppImage", platform: "linux" });

  // Both signed files in one upload: the release never has one signed and the other not.
  gh("release", "upload", tag, windows, linux, "--repo", repo, "--clobber");
  console.log(`Signed PoEssential-Setup-${version}.exe and PoEssential-${version}-x86_64.AppImage (commit ${release.targetCommitish}).`);
  if (publish) {
    gh("release", "edit", tag, "--repo", repo, "--draft=false", "--latest");
    console.log(`Published ${tag}: https://github.com/${repo}/releases/tag/${tag}`);
    // The website also looks for new versions on a timer, but GitHub can run that hours late. The
    // release is out by now, so a problem here is only reported.
    try {
      console.log(`Started the website's update: ${gh("workflow", "run", "update.yml", "--repo", siteRepo).trim()}`);
    } catch {
      console.warn(`The website's update didn't start, for the reason above. ${tag} is published all the same.
If you switched "update" off for this version: start "deploy" with the commit left empty, and once that has succeeded switch "update" on again.
Otherwise start "update" by hand, and switch it on first if it's off: https://github.com/${siteRepo}/actions`);
    }
  } else {
    console.log(`${tag} is still a draft: publish it on GitHub, or run this again without --no-publish.`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
