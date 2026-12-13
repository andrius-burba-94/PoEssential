// Pins a preview engine: Path of Building's development branch at one commit, for players who
// opt in while a game update waits for PoB's next release (see PreviewEntry in
// src/main/pob/engineList.ts).
//
//   node scripts/engine-preview.mjs [<commit>|dev] [--game poe1|poe2] [--base <tag>]
//   node scripts/engine-preview.mjs --clear [--game poe1|poe2]
//
// PoB's manifest.xml on its development branch still lists the last release's SHA-1s, so the
// app can't check those files against it. This makes a manifest for the commit instead, in PoB's
// own format: the release's files that didn't change keep its SHA-1s (git says which), and every
// file that changed or is new is downloaded and hashed here. The commit must descend from the
// latest release (--base to pick another) and be on the development branch.
//
// Writes pob/engine-preview[-poe2].xml and the list's "preview" entry (base, commit, the
// manifest's SHA-256). Then run the engine check on it before merging:
//   npx electron . --game poe2 --engine-check <commit> --preview pob/engine-preview-poe2.xml
// publish-engine-list.yml uploads the manifest next to the signed list once merged.
// --clear removes the preview (and its manifest).
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, v && !v.startsWith("--") ? 2 : 1);
  return v && !v.startsWith("--") ? v : true;
};
const gameId = flag("--game") ?? "poe2";
if (gameId !== "poe1" && gameId !== "poe2") throw new Error(`--game must be poe1 or poe2, not ${gameId}`);
const baseTagArg = flag("--base");
const clear = flag("--clear") === true;
const REPO = gameId === "poe2" ? "PathOfBuildingCommunity/PathOfBuilding-PoE2" : "PathOfBuildingCommunity/PathOfBuilding";
const DEV_BRANCH = "dev";
const here = dirname(fileURLToPath(import.meta.url));
const listPath = join(here, "..", "pob", gameId === "poe2" ? "engines-poe2.json" : "engines.json");
const manifestPath = join(here, "..", "pob", gameId === "poe2" ? "engine-preview-poe2.xml" : "engine-preview.xml");

const list = JSON.parse(readFileSync(listPath, "utf8"));
const saveList = () => writeFileSync(listPath, `${JSON.stringify(list, null, 2)}\n`);

if (clear) {
  delete list.preview;
  list.updatedAt = new Date().toISOString();
  saveList();
  rmSync(manifestPath, { force: true });
  console.log(`Preview removed from ${listPath}.`);
  process.exit(0);
}

const headers = { Accept: "application/vnd.github+json", "User-Agent": "PoEssential engine-preview", ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) };
async function api(path) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/${path}`, { headers });
  if (!res.ok) throw new Error(`GitHub API ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}
async function raw(ref, path) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${ref}/${path.split("/").map(encodeURIComponent).join("/")}`);
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (attempt >= 2) throw new Error(`${path} at ${ref}: ${res.status}`);
  }
}
const sha1 = (b) => createHash("sha1").update(b).digest("hex");
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

// 1. The commit, the release it builds on, and that both line up.
let commit = args[0] ?? DEV_BRANCH;
if (!/^[0-9a-f]{40}$/.test(commit)) commit = (await api(`commits/${encodeURIComponent(commit)}`)).sha;
const baseTag = baseTagArg ?? (await api("releases/latest")).tag_name;
if (!/^v\d{1,4}(\.\d{1,4}){1,3}$/.test(baseTag ?? "")) throw new Error(`Not a PoB release tag: ${baseTag}`);
const base = baseTag.slice(1);
const fromBase = await api(`compare/${baseTag}...${commit}`);
if (fromBase.status !== "ahead") throw new Error(`${commit} isn't ahead of ${baseTag} (${fromBase.status}): nothing to preview.`);
const onDev = await api(`compare/${commit}...${DEV_BRANCH}`);
if (onDev.status !== "behind" && onDev.status !== "identical") throw new Error(`${commit} isn't on PoB's ${DEV_BRANCH} branch (${onDev.status}).`);
console.error(`PoB ${base} + ${fromBase.ahead_by} commits: ${commit}`);

// 2. The release's manifest, and both trees (path -> git blob id).
const baseManifest = (await raw(baseTag, "manifest.xml")).toString("utf8");
const tree = async (ref) => {
  const t = await api(`git/trees/${ref}?recursive=1`);
  if (t.truncated) throw new Error(`GitHub truncated the file list of ${ref}.`);
  return new Map(t.tree.filter((e) => e.type === "blob").map((e) => [e.path, e.sha]));
};
const [baseTree, headTree] = await Promise.all([tree(baseTag), tree(commit)]);

const attrsOf = (s) => Object.fromEntries([...s.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const baseFiles = [...baseManifest.matchAll(/<File\b([^>]*)\/>/g)].map((m) => attrsOf(m[1]));
const sources = [...baseManifest.matchAll(/<Source\b[^>]*\/>/g)].map((m) => m[0]);
const prefix = (part) => (part === "runtime" ? "runtime/" : part === "program" || part === "tree" ? "src/" : "");
const repoPath = (f) => `${prefix(f.part)}${f.name.replace(/\{space\}/g, " ")}`;

// 3. Files: the release's runtime/default ones that still exist, and everything under src/ in the
// folders and files the release ships (TreeData is the "tree" part; Export etc. are left out).
const shipped = new Set(baseFiles.filter((f) => f.part === "program" || f.part === "tree").map((f) => f.name.replace(/\{space\}/g, " ").split("/")[0]));
const baseByPath = new Map(baseFiles.map((f) => [repoPath(f), f]));
const out = [];
for (const f of baseFiles) {
  if (f.part !== "program" && f.part !== "tree" && headTree.has(repoPath(f))) out.push({ ...f, path: repoPath(f) });
}
for (const path of headTree.keys()) {
  if (!path.startsWith("src/")) continue;
  const name = path.slice(4);
  if (!shipped.has(name.split("/")[0])) continue;
  out.push({ name: name.replace(/ /g, "{space}"), part: name.startsWith("TreeData/") ? "tree" : "program", path });
}

// 4. SHA-1s: kept where the file is unchanged since the release, else downloaded and hashed.
const todo = out.filter((f) => {
  const was = baseByPath.get(f.path);
  if (was && baseTree.get(f.path) === headTree.get(f.path)) {
    f.sha1 = was.sha1;
    return false;
  }
  return true;
});
console.error(`${out.length} files, ${todo.length} changed or new since ${baseTag}: downloading those…`);
let next = 0;
await Promise.all(
  Array.from({ length: 12 }, async () => {
    while (next < todo.length) {
      const f = todo[next++];
      f.sha1 = sha1(await raw(commit, f.path));
    }
  }),
);

// 5. The manifest, in PoB's format (sorted like PoB's: by part, then name).
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const order = ["default", "runtime", "program", "tree"];
out.sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
const xml = [
  "<?xml version='1.0' encoding='UTF-8'?>",
  "<PoBVersion>",
  `\t<Version number="${base}" />`,
  ...sources.map((s) => `\t${s}`),
  ...out.map((f) => `\t<File name="${esc(f.name)}" part="${f.part}"${f.runtime ? ` runtime="${esc(f.runtime)}"` : ""} sha1="${f.sha1}" />`),
  "</PoBVersion>",
  "",
].join("\n");
const bytes = Buffer.from(xml, "utf8");
writeFileSync(manifestPath, bytes);

const approvedAt = new Date().toISOString();
list.preview = { base, commit, manifestSha256: sha256(bytes), approvedAt };
list.updatedAt = approvedAt;
saveList();
console.log(JSON.stringify(list.preview, null, 2));
console.error(`Wrote ${manifestPath} and ${listPath}. Next: the engine check (see the top of this script).`);
