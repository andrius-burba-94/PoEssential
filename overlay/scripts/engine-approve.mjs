// Adds a PoB release that passed the engine check to the built-in approved list.
//   node scripts/engine-approve.mjs <engine-check.json> <tag> [--game poe1|poe2]
// PoE1: Path of Building Community, pob/engines.json. PoE2: Path of Building (PoE2),
// pob/engines-poe2.json.
// Prints "changed=true|false" and "version=<x>" lines (for $GITHUB_OUTPUT).
//
// The check result comes from a job that ran PoB's code, so only its "passed" flag is used.
// The tag is validated here and the manifest hash is recomputed from GitHub; if it differs
// from what the check job saw, nothing is approved.
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const gameAt = args.indexOf("--game");
const gameId = gameAt >= 0 ? args.splice(gameAt, 2)[1] : "poe1";
if (gameId !== "poe1" && gameId !== "poe2") throw new Error(`--game must be poe1 or poe2, not ${gameId}`);
const POB_REPO = gameId === "poe2" ? "PathOfBuildingCommunity/PathOfBuilding-PoE2" : "PathOfBuildingCommunity/PathOfBuilding";
const LIST = gameId === "poe2" ? "engines-poe2.json" : "engines.json";
const [resultPath, tag] = args;
if (!/^v\d{1,4}(\.\d{1,4}){1,3}$/.test(tag ?? "")) throw new Error(`Not a PoB release tag: ${tag}`);
const version = tag.slice(1);

const result = JSON.parse(readFileSync(resultPath, "utf8"));
if (result.game !== undefined && result.game !== gameId) {
  console.error(`The engine check was for ${result.game}, not ${gameId}; nothing approved.`);
  process.exit(1);
}
if (result.passed !== true) {
  console.error("The engine check didn't pass; nothing approved.");
  process.exit(1);
}

const res = await fetch(`https://raw.githubusercontent.com/${POB_REPO}/${tag}/manifest.xml`);
if (!res.ok) throw new Error(`Couldn't download PoB ${tag}'s manifest: ${res.status}`);
const manifest = Buffer.from(await res.arrayBuffer());
const manifestSha256 = createHash("sha256").update(manifest).digest("hex");
// Every regex character in the version is escaped (the tag check above already allows only
// digits and dots; this keeps it safe if that check ever changes).
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
if (!new RegExp(`<Version\\b[^>]*\\bnumber="${escapeRegex(version)}"`).test(manifest.toString("utf8"))) {
  throw new Error(`PoB ${tag}'s manifest doesn't say version ${version}.`);
}
if (result.entry?.manifestSha256 !== manifestSha256 || result.entry?.tag !== tag) {
  throw new Error(`The checked release (${result.entry?.tag} ${result.entry?.manifestSha256}) isn't ${tag} ${manifestSha256}; not approving.`);
}

const listPath = join(dirname(fileURLToPath(import.meta.url)), "..", "pob", LIST);
const list = JSON.parse(readFileSync(listPath, "utf8"));
const existing = list.engines.find((e) => e.pob === version);
if (existing && existing.manifestSha256 === manifestSha256) {
  console.log("changed=false");
  console.log(`version=${version}`);
  process.exit(0);
}
// Newest first; keep the last 10 approved versions.
const entry = { pob: version, tag, manifestSha256, approvedAt: new Date().toISOString() };
list.engines = [entry, ...list.engines.filter((e) => e.pob !== version)].slice(0, 10);
list.updatedAt = entry.approvedAt;
// A preview built on an older release is done: this release replaces it (apps already ignore it).
const older = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  return false;
};
if (list.preview && older(list.preview.base, version)) {
  delete list.preview;
  rmSync(join(dirname(listPath), gameId === "poe2" ? "engine-preview-poe2.xml" : "engine-preview.xml"), { force: true });
}
writeFileSync(listPath, `${JSON.stringify(list, null, 2)}\n`);
console.log("changed=true");
console.log(`version=${version}`);
