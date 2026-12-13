import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compareVersions, mergeLists, pickPreview, validList, verifySignedList, type EngineList } from "./engineList.js";
import { EngineManager } from "./engineManager.js";
import { ensureTrees, installEngine, previewDirName, latestTrees, matchesSha1, needed, parseManifest, sourceUrl, treesInBuild, treeVersionsFrom } from "./managed.js";
import { luaLiteral } from "./luaHost.js";

const sha1 = (s: string | Buffer) => createHash("sha1").update(s).digest("hex");
const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

test("PoB manifest: names, Windows files only, nothing outside the folder", () => {
  const m = parseManifest(`<PoBVersion><Version number="2.69.0" />
    <File name="Launch.lua" part="program" sha1="${"a".repeat(40)}" />
    <File name="Path{space}of{space}Building.exe" part="runtime" runtime="win32" sha1="${"b".repeat(40)}" />
    <File name="lib.so" part="runtime" runtime="linux" sha1="${"c".repeat(40)}" />
    <File name="../evil.lua" part="program" sha1="${"d".repeat(40)}" />
    <File name="C:/evil.lua" part="program" sha1="${"e".repeat(40)}" />
    <File name="ok.lua" part="program" sha1="not-a-hash" />
  </PoBVersion>`);
  assert.equal(m.version, "2.69.0");
  assert.deepEqual(m.files.map((f) => f.name), ["Launch.lua", "Path of Building.exe"]);
  assert.equal(sourceUrl("v2.69.0", m.files[1]!), "https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/v2.69.0/runtime/Path%20of%20Building.exe");
  assert.equal(sourceUrl("v2.69.0", m.files[0]!), "https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/v2.69.0/src/Launch.lua");
});

test("only what headless calculations need is downloaded", () => {
  const all = new Set(["3_19", "3_29", "3_30", "3_30_ruthless"]);
  const want = new Set(["3_30", "3_30_ruthless"]);
  const f = (name: string, part = "program") => needed({ name, part, sha1: "" }, want, all);
  assert.equal(f("Modules/CalcPerform.lua"), true);
  assert.equal(f("lua51.dll", "runtime"), true);
  assert.equal(f("SimpleGraphic.dll", "runtime"), false);
  assert.equal(f("Assets/icon_ring.png"), false);
  assert.equal(f("TreeData/3_30/tree.lua", "tree"), true);
  assert.equal(f("TreeData/3_29/tree.lua", "tree"), false); // fetched when a build needs it
  assert.equal(f("TreeData/3_19/Assets.lua", "tree"), true); // PoB reads it at start
  assert.equal(f("TreeData/3_30/skills-3.jpg", "tree"), false);
  assert.equal(f("Data/TimelessJewelData/LethalPride.zip"), false);
  assert.equal(f("Data/TimelessJewelData/GloriousVanity.zip.part0"), false);
  assert.equal(f("Data/TimelessJewelData/LegionTradeIds.lua"), true);
});

test("tree versions: the current one up front, a build's older ones on demand", () => {
  const list = treeVersionsFrom(`treeVersionList = { "2_6", "3_6", "3_29", "3_30_ruthless", "3_30_alternate", "3_30" }`);
  assert.deepEqual(latestTrees(list), ["3_30_ruthless", "3_30_alternate", "3_30"]);
  assert.deepEqual(treesInBuild(`<PathOfBuilding><Tree><Spec treeVersion="3_29" nodes=""/><Spec nodes=""/></Tree></PathOfBuilding>`, list), ["3_29", "3_6"]);
});

test("PoB's checksums are of CRLF text; both forms are accepted, tampering isn't", () => {
  const lf = Buffer.from("a\nb\n");
  assert.equal(matchesSha1(lf, sha1("a\r\nb\r\n")), true);
  assert.equal(matchesSha1(lf, sha1(lf)), true);
  assert.equal(matchesSha1(Buffer.from("a\nc\n"), sha1("a\r\nb\r\n")), false);
});

test("the online list must carry a valid signature", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const list: EngineList = { schema: 1, updatedAt: "x", engines: [{ pob: "2.70.0", tag: "v2.70.0", manifestSha256: "a".repeat(64) }] };
  const payload = Buffer.from(JSON.stringify(list));
  const signed = (p: Buffer, key = privateKey) => JSON.stringify({ payload: p.toString("base64"), sig: sign(null, p, key).toString("base64") });
  assert.equal(verifySignedList(signed(payload), pem)?.engines[0]?.pob, "2.70.0");
  // Signed by someone else:
  assert.equal(verifySignedList(signed(payload, generateKeyPairSync("ed25519").privateKey), pem), undefined);
  // Payload changed after signing:
  const s = JSON.parse(signed(payload)) as { payload: string; sig: string };
  s.payload = Buffer.from(JSON.stringify({ ...list, engines: [{ ...list.engines[0], manifestSha256: "b".repeat(64) }] })).toString("base64");
  assert.equal(verifySignedList(JSON.stringify(s), pem), undefined);
  assert.equal(verifySignedList("not json", pem), undefined);
});

test("approved versions: bad entries dropped, newest first", () => {
  const a = validList({ schema: 1, engines: [{ pob: "2.9.0", tag: "v2.9.0", manifestSha256: "a".repeat(64) }, { pob: "x", tag: "v1", manifestSha256: "z" }] });
  const b = validList({ schema: 1, engines: [{ pob: "2.10.0", tag: "v2.10.0", manifestSha256: "b".repeat(64) }] });
  assert.equal(a?.engines.length, 1);
  assert.deepEqual(mergeLists(a, b).map((e) => e.pob), ["2.10.0", "2.9.0"]);
  assert.ok(compareVersions("2.10.0", "2.9.3") > 0);
  assert.equal(validList({ schema: 2, engines: [] }), undefined);
});

test("a preview entry: checked, and the newest one wins", () => {
  const p = { base: "0.25.0", commit: "c".repeat(40), manifestSha256: "d".repeat(64), approvedAt: "2026-12-13T00:00:00Z" };
  const l = validList({ schema: 1, engines: [], preview: p });
  assert.deepEqual(l?.preview, p);
  // Bad commits or hashes drop the preview, not the list.
  assert.equal(validList({ schema: 1, engines: [], preview: { ...p, commit: "dev" } })?.preview, undefined);
  assert.equal(validList({ schema: 1, engines: [], preview: { ...p, manifestSha256: "x" } })?.preview, undefined);
  const older = validList({ schema: 1, engines: [], preview: { ...p, commit: "e".repeat(40), approvedAt: "2026-12-12T00:00:00Z" } });
  assert.equal(pickPreview(older, l)?.commit, p.commit);
  assert.equal(pickPreview(undefined, undefined), undefined);
});

/** A fake raw.githubusercontent.com serving one PoB tag. */
function fakeRepo(files: Record<string, string>, tag = "v9.9.9") {
  const entries = Object.entries(files).map(([path, body]) => {
    const [part, name] = path.startsWith("runtime/") ? ["runtime", path.slice(8)] : ["program", path.slice(4)];
    return `<File name="${name}" part="${part}" sha1="${sha1(body.replace(/\n/g, "\r\n"))}" />`;
  });
  const manifest = `<PoBVersion><Version number="${tag.slice(1)}" />\n${entries.join("\n")}\n</PoBVersion>`;
  const served: Record<string, string> = { "manifest.xml": manifest, ...files };
  const hits: string[] = [];
  const fetchFn = (async (url: string) => {
    const path = decodeURIComponent(String(url).replace(`https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/${tag}/`, ""));
    hits.push(path);
    const body = served[path];
    return body === undefined ? new Response("nope", { status: 404 }) : new Response(body);
  }) as typeof fetch;
  return { manifest, served, hits, fetchFn, entry: { pob: tag.slice(1), tag, manifestSha256: sha256(manifest) } };
}

const REPO = {
  "src/GameVersions.lua": 'treeVersionList = { "3_1", "3_2" }\n',
  "src/Launch.lua": "-- launch\n",
  "src/TreeData/3_1/tree.lua": "return {}\n",
  "src/TreeData/3_2/tree.lua": "return {}\n",
  "src/Assets/x.png": "png",
  "runtime/lua51.dll": "dll",
};

test("installs a pinned PoB version, verifying every file", async () => {
  const repo = fakeRepo(REPO);
  const dir = await installEngine({ entry: repo.entry, enginesDir: mkdtempSync(join(tmpdir(), "eng-")), fetch: repo.fetchFn });
  assert.equal(readFileSync(join(dir, "Launch.lua"), "utf8"), "-- launch\n");
  assert.ok(existsSync(join(dir, "lua51.dll")));
  assert.ok(existsSync(join(dir, "TreeData", "3_2", "tree.lua")));
  assert.ok(!existsSync(join(dir, "TreeData", "3_1", "tree.lua")), "older tree waits until a build needs it");
  assert.ok(!existsSync(join(dir, "Assets", "x.png")));
  assert.ok(existsSync(join(dir, "manifest.xml")));
  // A build on the older tree fetches it.
  assert.deepEqual(await ensureTrees(dir, `<PathOfBuilding><Spec treeVersion="3_1"/></PathOfBuilding>`, repo.fetchFn), ["3_1"]);
  assert.ok(existsSync(join(dir, "TreeData", "3_1", "tree.lua")));
});

test("refuses a manifest that isn't the approved one, or a file that doesn't match it", async () => {
  const repo = fakeRepo(REPO);
  const enginesDir = mkdtempSync(join(tmpdir(), "eng-"));
  await assert.rejects(installEngine({ entry: { ...repo.entry, manifestSha256: "0".repeat(64) }, enginesDir, fetch: repo.fetchFn }), /doesn't match the approved one/);
  repo.served["src/Launch.lua"] = "os.execute('evil')\n";
  await assert.rejects(installEngine({ entry: repo.entry, enginesDir, fetch: repo.fetchFn }), /Checksum mismatch for Launch\.lua/);
  assert.ok(!existsSync(join(enginesDir, "9.9.9")), "nothing half-installed is left as a usable engine");
});

test("an update copies unchanged files from the previous version", async () => {
  const enginesDir = mkdtempSync(join(tmpdir(), "eng-"));
  const v1 = fakeRepo(REPO, "v1.0.0");
  const prev = await installEngine({ entry: v1.entry, enginesDir, fetch: v1.fetchFn });
  const v2 = fakeRepo({ ...REPO, "src/Launch.lua": "-- launch v2\n" }, "v2.0.0");
  await installEngine({ entry: v2.entry, enginesDir, previousDir: prev, fetch: v2.fetchFn });
  assert.deepEqual(v2.hits.sort(), ["Launch.lua", "manifest.xml"].map((p) => (p === "manifest.xml" ? p : `src/${p}`)).sort());
});

test("luaLiteral still round-trips (bridge arguments)", () => {
  assert.equal(luaLiteral("x]"), "[=[\nx]]=]");
});

const COMMIT = "f".repeat(40);

/** PoB's development branch at COMMIT (files at raw/<commit>/…) with a manifest made for it (version = base). */
function fakePreview(files: Record<string, string>, base = "1.0.0") {
  const entries = Object.entries(files).map(([path, body]) => {
    const [part, name] = path.startsWith("runtime/") ? ["runtime", path.slice(8)] : ["program", path.slice(4)];
    return `<File name="${name}" part="${part}" sha1="${sha1(body)}" />`;
  });
  const manifest = Buffer.from(`<PoBVersion><Version number="${base}" />\n${entries.join("\n")}\n</PoBVersion>`);
  return { manifest, files, preview: { base, commit: COMMIT, manifestSha256: sha256(manifest), approvedAt: "2026-12-13T00:00:00Z" } };
}

/** One fetch for several fake tags/commits, plus a GitHub API that knows no releases. */
function fakeGitHub(repos: { ref: string; served: Record<string, string | Buffer> }[]) {
  const hits: string[] = [];
  const fetchFn = (async (url: string) => {
    const u = decodeURIComponent(String(url));
    hits.push(u);
    for (const r of repos) {
      const prefix = `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/${r.ref}/`;
      if (u.startsWith(prefix)) {
        const body = r.served[u.slice(prefix.length)];
        return body === undefined ? new Response("nope", { status: 404 }) : new Response(body);
      }
    }
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  return { fetchFn, hits };
}

test("installs a preview: files from the commit, checked against the manifest made for it", async () => {
  const p = fakePreview({ ...REPO, "src/Launch.lua": "-- launch (dev)\n" });
  const gh = fakeGitHub([{ ref: COMMIT, served: p.files }]);
  const enginesDir = mkdtempSync(join(tmpdir(), "eng-"));
  const entry = { pob: p.preview.base, tag: COMMIT, manifestSha256: p.preview.manifestSha256 };
  const dir = await installEngine({ entry, enginesDir, fetch: gh.fetchFn, preview: { commit: COMMIT, manifest: async () => p.manifest } });
  assert.equal(dir, join(enginesDir, previewDirName(COMMIT)));
  assert.equal(readFileSync(join(dir, "Launch.lua"), "utf8"), "-- launch (dev)\n");
  assert.equal(JSON.parse(readFileSync(join(dir, "engine.json"), "utf8")).preview, COMMIT);
  // Not the pinned manifest: refused.
  await assert.rejects(
    installEngine({ entry, enginesDir: mkdtempSync(join(tmpdir(), "eng-")), fetch: gh.fetchFn, preview: { commit: COMMIT, manifest: async () => Buffer.from("<PoBVersion/>") } }),
    /doesn't match the approved one/,
  );
});

test("the preview runs only when wanted, and only until a newer release is approved", async () => {
  const release = fakeRepo(REPO, "v1.0.0");
  const p = fakePreview({ ...REPO, "src/Launch.lua": "-- launch (dev)\n" }, "1.0.0");
  const gh = fakeGitHub([
    { ref: "v1.0.0", served: release.served },
    { ref: COMMIT, served: p.files },
  ]);
  const enginesDir = mkdtempSync(join(tmpdir(), "eng-"));
  const listPath = join(enginesDir, "..", `list-${Date.now()}-${Math.random()}.json`);
  const writeList = (engines: unknown[]) => writeFileSync(listPath, JSON.stringify({ schema: 1, updatedAt: "", engines, preview: p.preview }));
  writeList([release.entry]);
  const previewManifest = join(enginesDir, "..", `preview-${Date.now()}-${Math.random()}.xml`);
  writeFileSync(previewManifest, p.manifest);
  let wanted = false;
  const switched: string[] = [];
  const make = () =>
    new EngineManager({
      enginesDir,
      builtinListPath: listPath,
      builtinPreviewPath: previewManifest,
      fetch: gh.fetchFn,
      previewWanted: () => wanted,
      log: () => undefined,
      onChange: () => undefined,
      onSwitch: (_dir, version) => switched.push(version),
      smokeTest: async () => undefined,
    });
  const m = make();
  await m.check();
  assert.deepEqual(m.current(), { dir: join(enginesDir, "1.0.0"), version: "1.0.0", preview: false });
  assert.deepEqual(m.state().preview, { base: "1.0.0", commit: COMMIT, approvedAt: p.preview.approvedAt, on: false, inUse: false });

  wanted = true;
  await m.reconsider();
  assert.equal(m.current()?.preview, true);
  assert.equal(m.current()?.version, `1.0.0 preview (${COMMIT.slice(0, 7)})`);
  assert.equal(readFileSync(join(m.current()!.dir, "Launch.lua"), "utf8"), "-- launch (dev)\n");
  // On the next start, the installed preview is used straight away.
  assert.equal(make().current()?.preview, true);

  // Turned off: back to the release, which is still there (nothing downloaded).
  wanted = false;
  const before = gh.hits.length;
  await m.reconsider();
  assert.deepEqual(m.current(), { dir: join(enginesDir, "1.0.0"), version: "1.0.0", preview: false });
  assert.equal(gh.hits.filter((u) => u.includes("raw.githubusercontent")).length, gh.hits.slice(0, before).filter((u) => u.includes("raw.githubusercontent")).length);

  // A newer release replaces the preview even when it's wanted.
  wanted = true;
  const newer = fakeRepo(REPO, "v1.1.0");
  const gh2 = fakeGitHub([{ ref: "v1.1.0", served: newer.served }]);
  writeList([newer.entry, release.entry]);
  const m2 = new EngineManager({ enginesDir, builtinListPath: listPath, builtinPreviewPath: previewManifest, fetch: gh2.fetchFn, previewWanted: () => wanted, log: () => undefined, onChange: () => undefined, onSwitch: () => undefined, smokeTest: async () => undefined });
  await m2.check();
  assert.equal(m2.current()?.version, "1.1.0");
  assert.equal(m2.state().preview, undefined);
  assert.deepEqual(switched, ["1.0.0", `1.0.0 preview (${COMMIT.slice(0, 7)})`, "1.0.0"]);
});
