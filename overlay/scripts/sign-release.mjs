// Signs a release that CI left as a draft, then publishes it. Run on the PC that holds the key:
//   npm run sign-release                 (the version in package.json)
//   npm run sign-release -- v1.2.3       (another draft)
//   npm run sign-release -- v1.2.3 --no-publish   (sign and upload only)
// The Ed25519 private key (PEM) is read from $UPDATE_SIGNING_KEY_FILE (default:
// ../keys/update-signing-key.pem); it never goes to GitHub. Installed apps refuse any update whose
// latest.yml doesn't carry a valid signature for that version and installer (see
// src/main/updateSignature.ts, which also holds the public key this script checks against).
import { execFileSync } from "node:child_process";
import { createPrivateKey } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  const setup = `PoEssential-Setup-${version}.exe`;
  gh("release", "download", tag, "--repo", repo, "--dir", dir, "--pattern", "latest.yml", "--pattern", setup, "--pattern", "PoEssential-Setup.exe");

  // electron-builder's latest.yml: top-level version, path and sha512 name the installer.
  const ymlPath = join(dir, "latest.yml");
  const lines = readFileSync(ymlPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => !l.startsWith(`${sig.SIGNATURE_FIELD}:`));
  const field = (name) => lines.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2).trim();
  if (field("version") !== version) fail(`latest.yml says version ${field("version")}, not ${version}.`);
  if (field("path") !== setup) fail(`latest.yml names ${field("path")}, not ${setup}.`);
  const sha512 = await sig.fileSha512(join(dir, setup));
  if (field("sha512") !== sha512) fail(`${setup} doesn't match the SHA-512 in latest.yml.`);
  if ((await sig.fileSha512(join(dir, "PoEssential-Setup.exe"))) !== sha512) fail("PoEssential-Setup.exe isn't the same file as the versioned installer.");

  const signature = sig.signUpdate(version, sha512, key);
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  lines.push(`${sig.SIGNATURE_FIELD}: '${signature}'`, "");
  writeFileSync(ymlPath, lines.join("\n"));

  // Read back as the app reads it, and checked with the app's own public keys.
  const yaml = createRequire(import.meta.url)("js-yaml");
  const info = yaml.load(readFileSync(ymlPath, "utf8"));
  const problem = await sig.checkUpdateFile(join(dir, setup), info);
  if (problem) fail(`self-check failed: ${problem}. Is this the key whose public half is in src/main/updateSignature.ts?`);

  gh("release", "upload", tag, ymlPath, "--repo", repo, "--clobber");
  console.log(`Signed ${setup} (commit ${release.targetCommitish}).`);
  if (publish) {
    gh("release", "edit", tag, "--repo", repo, "--draft=false", "--latest");
    console.log(`Published ${tag}: https://github.com/${repo}/releases/tag/${tag}`);
  } else {
    console.log(`${tag} is still a draft: publish it on GitHub, or run this again without --no-publish.`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
