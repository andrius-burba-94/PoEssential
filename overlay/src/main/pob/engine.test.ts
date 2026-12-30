import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { approvedIn, compareVersions, newestList, olderList, validList, verifySignedList, type EngineList } from "./engineList.js";
import { ensureTrees, installEngine, latestTrees, matchesSha1, needed, parseManifest, sourceUrl, treesInBuild, treeVersionsFrom } from "./managed.js";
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
  const f = (name: string, part = "program") => needed({ name, part, sha1: "" }, want, all, "win32");
  const linux = (name: string, part = "program") => needed({ name, part, sha1: "" }, want, all, "linux");
  assert.equal(f("Modules/CalcPerform.lua"), true);
  assert.equal(f("lua51.dll", "runtime"), true);
  // Linux brings its own LuaJIT and lua-utf8: no Windows library is downloaded there.
  assert.equal(linux("lua51.dll", "runtime"), false);
  assert.equal(linux("lua-utf8.dll", "runtime"), false);
  assert.equal(linux("msvcp140.dll", "runtime"), false);
  assert.equal(linux("Modules/CalcPerform.lua"), true);
  assert.equal(linux("lua/dkjson.lua", "runtime"), true);
  assert.equal(f("SimpleGraphic.dll", "runtime"), false);
  assert.equal(f("Assets/icon_ring.png"), false);
  assert.equal(f("TreeData/3_30/tree.lua", "tree"), true);
  assert.equal(f("TreeData/3_29/tree.lua", "tree"), false); // fetched when a build needs it
  assert.equal(f("TreeData/3_19/Assets.lua", "tree"), true); // PoB reads it at start
  assert.equal(f("TreeData/3_30/skills-3.jpg", "tree"), false);
  // The PoE2 edition's pictures: textures, in the tree folders and among the skills.
  assert.equal(f("TreeData/3_30/skills_128_128_BC1.dds.zst", "tree"), false);
  assert.equal(f("Data/Skills/gem-icons_108_108_RGBA.dds.zst"), false);
  assert.equal(f("zstd.dll", "runtime"), true);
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
  const list: EngineList = { schema: 1, game: "poe1", updatedAt: "x", engines: [{ pob: "2.70.0", tag: "v2.70.0", manifestSha256: "a".repeat(64) }] };
  const payload = Buffer.from(JSON.stringify(list));
  const signed = (p: Buffer, key = privateKey) => JSON.stringify({ payload: p.toString("base64"), sig: sign(null, p, key).toString("base64") });
  assert.equal(verifySignedList(signed(payload), "poe1", pem)?.engines[0]?.pob, "2.70.0");
  // The other game's list, and one that doesn't say its game, signed with the right key:
  assert.equal(verifySignedList(signed(payload), "poe2", pem), undefined);
  assert.equal(verifySignedList(signed(Buffer.from(JSON.stringify({ ...list, game: undefined }))), "poe1", pem), undefined);
  // Signed by someone else:
  assert.equal(verifySignedList(signed(payload, generateKeyPairSync("ed25519").privateKey), "poe1", pem), undefined);
  // Payload changed after signing:
  const s = JSON.parse(signed(payload)) as { payload: string; sig: string };
  s.payload = Buffer.from(JSON.stringify({ ...list, engines: [{ ...list.engines[0], manifestSha256: "b".repeat(64) }] })).toString("base64");
  assert.equal(verifySignedList(JSON.stringify(s), "poe1", pem), undefined);
  assert.equal(verifySignedList("not json", "poe1", pem), undefined);
});

test("approved versions: bad entries dropped, newest first", () => {
  const entry = (pob: string, more = {}) => ({ pob, tag: `v${pob}`, manifestSha256: "a".repeat(64), ...more });
  const a = validList({ schema: 1, game: "poe1", engines: [entry("2.9.0", { commit: "c".repeat(40) }), entry("2.10.0", { commit: "main" }), { pob: "x", tag: "v1", manifestSha256: "z" }] }, "poe1");
  assert.deepEqual(approvedIn(a).map((e) => [e.pob, e.commit]), [["2.10.0", undefined], ["2.9.0", "c".repeat(40)]]);
  assert.deepEqual(approvedIn(undefined), []);
  assert.ok(compareVersions("2.10.0", "2.9.3") > 0);
  assert.equal(validList({ schema: 2, game: "poe1", engines: [] }, "poe1"), undefined);
});

test("approved versions: the list that changed last counts, so a version it leaves out is no longer approved", () => {
  const list = (updatedAt: string, ...versions: string[]) =>
    validList({ schema: 1, game: "poe1", updatedAt, engines: versions.map((pob) => ({ pob, tag: `v${pob}`, manifestSha256: "a".repeat(64) })) }, "poe1")!;
  const old = list("2026-12-01T00:00:00.000Z", "2.70.0", "2.69.0");
  const now = list("2026-12-02T00:00:00.000Z", "2.69.0");
  for (const both of [[old, now], [now, old]]) assert.deepEqual(approvedIn(newestList(...both)).map((e) => e.pob), ["2.69.0"]);
  assert.equal(newestList(undefined, old), old);
  assert.equal(olderList(old, now), true);
  assert.equal(olderList(now, now), false);
  assert.equal(olderList(list(""), old), true); // no date: never replaces one with a date
});

test("the lists shipped with the app name their game and pin every version to a commit", () => {
  for (const [file, game] of [["engines.json", "poe1"], ["engines-poe2.json", "poe2"]] as const) {
    const list = validList(JSON.parse(readFileSync(new URL(`../../../pob/${file}`, import.meta.url), "utf8")), game);
    assert.ok(list && Date.parse(list.updatedAt) > 0);
    assert.ok(list.engines.length > 0 && list.engines.every((e) => e.commit), file);
  }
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
  // Windows runs PoB's own lua51.dll; Linux brings its own LuaJIT and skips it.
  assert.equal(existsSync(join(dir, "lua51.dll")), process.platform === "win32");
  assert.ok(existsSync(join(dir, "TreeData", "3_2", "tree.lua")));
  assert.ok(!existsSync(join(dir, "TreeData", "3_1", "tree.lua")), "older tree waits until a build needs it");
  assert.ok(!existsSync(join(dir, "Assets", "x.png")));
  assert.ok(existsSync(join(dir, "manifest.xml")));
  // A build on the older tree fetches it.
  assert.deepEqual(await ensureTrees(dir, `<PathOfBuilding><Spec treeVersion="3_1"/></PathOfBuilding>`, repo.fetchFn), ["3_1"]);
  assert.ok(existsSync(join(dir, "TreeData", "3_1", "tree.lua")));
});

test("downloads the approved commit, not whatever the tag points to by now", async () => {
  const commit = "c".repeat(40);
  const repo = fakeRepo(REPO);
  const asked: string[] = [];
  const fetchFn = (async (url: string) => {
    asked.push(String(url));
    return repo.fetchFn(String(url).replace(`/${commit}/`, "/v9.9.9/"));
  }) as typeof fetch;
  const enginesDir = mkdtempSync(join(tmpdir(), "eng-"));
  const dir = await installEngine({ entry: { ...repo.entry, commit }, enginesDir, fetch: fetchFn });
  await ensureTrees(dir, `<PathOfBuilding><Spec treeVersion="3_1"/></PathOfBuilding>`, fetchFn);
  assert.ok(asked.length > 3 && asked.every((u) => u.includes(`/${commit}/`)), asked.find((u) => !u.includes(commit)));
});

test("refuses a manifest that isn't the approved one, or a file that doesn't match it", async () => {
  const repo = fakeRepo(REPO);
  const enginesDir = mkdtempSync(join(tmpdir(), "eng-"));
  await assert.rejects(installEngine({ entry: { ...repo.entry, manifestSha256: "0".repeat(64) }, enginesDir, fetch: repo.fetchFn }), /doesn't match the approved one/);
  repo.served["src/Launch.lua"] = "os.execute('evil')\n";
  await assert.rejects(installEngine({ entry: repo.entry, enginesDir, fetch: repo.fetchFn }), /Checksum mismatch for Launch\.lua/);
  assert.ok(!existsSync(join(enginesDir, "9.9.9")), "nothing half-installed is left as a usable engine");
});

/** Answers the first `times` requests for a path with this status. */
function failing(repo: ReturnType<typeof fakeRepo>, path: string, status: number, times: number, headers: Record<string, string> = {}) {
  let left = times;
  return (async (url: string, init?: RequestInit) => {
    const res = await repo.fetchFn(url, init);
    return String(url).endsWith(`/${path}`) && left-- > 0 ? new Response("busy", { status, headers }) : res;
  }) as typeof fetch;
}

test("a busy GitHub (429) is retried after a pause: the manifest and PoB's files", async () => {
  for (const path of ["manifest.xml", "src/Launch.lua"]) {
    const repo = fakeRepo(REPO);
    const waits: number[] = [];
    const wait = async (ms: number) => void waits.push(ms);
    const dir = await installEngine({ entry: repo.entry, enginesDir: mkdtempSync(join(tmpdir(), "eng-")), fetch: failing(repo, path, 429, 2, { "retry-after": "7" }), wait });
    assert.equal(readFileSync(join(dir, "Launch.lua"), "utf8"), "-- launch\n");
    assert.equal(repo.hits.filter((h) => h === path).length, 3);
    assert.ok(waits.some((ms) => ms > 6_000 && ms <= 7_000), `waits as long as GitHub asks: ${waits}`);
  }
});

test("retries wait longer each time and end; a missing file isn't retried", async () => {
  const busy = fakeRepo(REPO);
  const waits: number[] = [];
  const wait = async (ms: number) => void waits.push(ms);
  const enginesDir = mkdtempSync(join(tmpdir(), "eng-"));
  await assert.rejects(installEngine({ entry: busy.entry, enginesDir, fetch: failing(busy, "manifest.xml", 429, Infinity), wait }), /^Error: 429 /);
  assert.deepEqual(waits.map((ms) => Math.round(ms / 1000)), [2, 4, 8, 16, 32]);

  const missing = fakeRepo(REPO);
  await assert.rejects(installEngine({ entry: missing.entry, enginesDir, fetch: failing(missing, "src/GameVersions.lua", 404, Infinity), wait }), /^Error: 404 /);
  assert.equal(missing.hits.filter((h) => h === "src/GameVersions.lua").length, 1);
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
  assert.equal(luaLiteral("plain"), "[[\nplain]]");
  assert.equal(luaLiteral("a]]b]==]c]="), "[===[\na]]b]==]c]=]===]");
  // Text that uses thousands of bracket levels: one search of it per level took minutes.
  const levels = Array.from({ length: 3500 }, (_, i) => `]${"=".repeat(i)}`).join("");
  const t = performance.now();
  assert.ok(luaLiteral(`${levels}]`).startsWith(`[${"=".repeat(3500)}[`));
  assert.ok(performance.now() - t < 2000);
});
