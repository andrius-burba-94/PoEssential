import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ART_SOURCES, imageSize, ItemArt, PASSIVE_ART_SOURCES } from "./itemArt.js";

/** The start of a PNG or WebP that says it's this large. */
function png(width: number, height = width): Buffer {
  const b = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.alloc(24)]);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}
function webp(kind: "VP8 " | "VP8L" | "VP8X", width: number, height = width): Buffer {
  const b = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from(`WEBP${kind}`), Buffer.alloc(32)]);
  if (kind === "VP8 ") {
    b.writeUInt16LE(width, 26);
    b.writeUInt16LE(height, 28);
  } else if (kind === "VP8L") b.writeUInt32LE((((height - 1) << 14) | (width - 1)) >>> 0, 21);
  else {
    b.writeUIntLE(width - 1, 24, 3);
    b.writeUIntLE(height - 1, 27, 3);
  }
  return b;
}
const PNG = png(64);

function setup(answer: (url: string) => { status: number; body?: Buffer | ReadableStream<Uint8Array> }, opts: { enabled?: boolean; source?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "poess-art-"));
  const calls: string[] = [];
  let now = 1_000_000;
  const art = new ItemArt({
    cacheDir: dir,
    source: opts.source === false ? undefined : ART_SOURCES.poe1,
    fetch: async (url) => {
      calls.push(url);
      const a = answer(url);
      return { status: a.status, body: a.body ? new Response(Buffer.isBuffer(a.body) ? new Uint8Array(a.body) : a.body).body : null };
    },
    userAgent: "PoEssential/test",
    enabled: () => opts.enabled !== false,
    known: () => new Set(["Rings/Ring6", "Gems/Support/AddedFireDamage"]),
    now: () => now,
  });
  return { art, calls, dir, advance: (ms: number) => (now += ms) };
}

test("item pictures: only known paths on the poess-art scheme, never anything else", () => {
  const { art, dir } = setup(() => ({ status: 200, body: PNG }));
  try {
    assert.equal(art.pathOf("poess-art://item/Rings/Ring6"), "Rings/Ring6");
    assert.equal(art.pathOf("poess-art://item/Gems/Support/AddedFireDamage"), "Gems/Support/AddedFireDamage");
    for (const bad of [
      "poess-art://item/Rings/Unknown",
      "poess-art://item/../../secret",
      "poess-art://item/Rings/Ring6?x=1",
      "poess-art://other/Rings/Ring6",
      "https://web.poecdn.com/image/Art/2DItems/Rings/Ring6.png",
      "poess-art://item/%2e%2e/%2e%2e/secret",
      "not a url",
    ])
      assert.equal(art.pathOf(bad), undefined, bad);
    // Dot segments are collapsed by URL parsing first, so they can only ever land on a known picture.
    assert.equal(art.pathOf("poess-art://item/%2e%2e/Rings/Ring6"), "Rings/Ring6");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: downloaded once from the image server, then served from disk", async () => {
  const { art, calls, dir } = setup(() => ({ status: 200, body: PNG }));
  try {
    const a = await art.handle("poess-art://item/Rings/Ring6");
    assert.equal(a.status, 200);
    assert.deepEqual(calls, ["https://web.poecdn.com/image/Art/2DItems/Rings/Ring6.png"]);
    const b = await art.handle("poess-art://item/Rings/Ring6");
    assert.equal(b.status, 200);
    assert.equal(calls.length, 1, "second time comes from the cache");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: a 404 isn't asked for again for a week; non-PNG answers are refused", async () => {
  const { art, calls, dir, advance } = setup((url) => (url.includes("Ring6") ? { status: 404 } : { status: 200, body: Buffer.from("<html>not an image</html>") }));
  try {
    assert.equal((await art.handle("poess-art://item/Rings/Ring6")).status, 404);
    assert.equal((await art.handle("poess-art://item/Rings/Ring6")).status, 404);
    assert.equal(calls.filter((c) => c.includes("Ring6")).length, 1);
    advance(8 * 24 * 3600 * 1000);
    await art.handle("poess-art://item/Rings/Ring6");
    assert.equal(calls.filter((c) => c.includes("Ring6")).length, 2, "asked again after a week");
    assert.equal((await art.handle("poess-art://item/Gems/Support/AddedFireDamage")).status, 404, "HTML isn't a picture");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: off, or no source for the game, means no network at all", async () => {
  for (const opts of [{ enabled: false }, { source: false }]) {
    const { art, calls, dir } = setup(() => ({ status: 200, body: PNG }), opts);
    try {
      assert.equal((await art.handle("poess-art://item/Rings/Ring6")).status, 404);
      assert.equal(calls.length, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("item pictures: PoE2's come from poe2db as WebP and are served as WebP", async () => {
  const WEBP = webp("VP8 ", 64);
  const dir = mkdtempSync(join(tmpdir(), "poess-art-"));
  const calls: string[] = [];
  const art = new ItemArt({
    cacheDir: dir,
    source: ART_SOURCES.poe2,
    fetch: async (url) => {
      calls.push(url);
      return new Response(new Uint8Array(WEBP));
    },
    userAgent: "PoEssential/test",
    enabled: () => true,
    known: () => new Set(["Quivers/Basetypes/QuiverVolant"]),
  });
  try {
    const a = await art.handle("poess-art://item/Quivers/Basetypes/QuiverVolant");
    assert.equal(a.status, 200);
    assert.equal(a.type, "image/webp");
    assert.deepEqual(calls, ["https://cdn.poe2db.tw/image/Art/2DItems/Quivers/Basetypes/QuiverVolant.webp"]);
    assert.equal((await art.handle("poess-art://item/Quivers/Basetypes/QuiverVolant")).type, "image/webp", "from the cache too");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: a gem's skill icon keeps its full art path", () => {
  assert.equal(ART_SOURCES.poe2!("Art/2DArt/SkillIcons/VesselofWrath"), "https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/VesselofWrath.webp");
  assert.equal(ART_SOURCES.poe2!("Gems/New/BallLightningSkillGem"), "https://cdn.poe2db.tw/image/Art/2DItems/Gems/New/BallLightningSkillGem.webp");
  assert.equal(ART_SOURCES.poe1!("Rings/Ring6"), "https://web.poecdn.com/image/Art/2DItems/Rings/Ring6.png");
});

test("passive icons: their own host, only paths from a loaded tree (the set grows as trees load), from poedb's sites", async () => {
  const WEBP = webp("VP8 ", 64);
  const dir = mkdtempSync(join(tmpdir(), "poess-art-"));
  const calls: string[] = [];
  const loaded = new Set<string>();
  const art = new ItemArt({
    cacheDir: dir,
    source: PASSIVE_ART_SOURCES.poe1,
    fetch: async (url) => {
      calls.push(url);
      return new Response(new Uint8Array(WEBP));
    },
    userAgent: "PoEssential/test",
    enabled: () => true,
    known: () => loaded,
    host: "passive",
  });
  try {
    const url = "poess-art://passive/Art/2DArt/SkillIcons/passives/life1";
    assert.equal(art.pathOf(url), undefined, "no tree loaded yet");
    loaded.add("Art/2DArt/SkillIcons/passives/life1");
    assert.equal(art.pathOf(url), "Art/2DArt/SkillIcons/passives/life1");
    assert.equal(art.pathOf("poess-art://item/Art/2DArt/SkillIcons/passives/life1"), undefined, "not on the item host");
    const a = await art.handle(url);
    assert.equal(a.status, 200);
    assert.deepEqual(calls, ["https://cdn.poedb.tw/image/Art/2DArt/SkillIcons/passives/life1.webp"]);
    assert.equal(PASSIVE_ART_SOURCES.poe2("Art/2DArt/SkillIcons/passives/life1"), "https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/life1.webp");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: one that says it's thousands of pixels wide isn't kept, and one saved before goes", async () => {
  for (const [w, h] of [[212, 420], [2048, 1]] as const) {
    for (const body of [png(w, h), webp("VP8 ", w, h), webp("VP8L", w, h), webp("VP8X", w, h)]) assert.deepEqual(imageSize(body), { width: w, height: h });
  }
  assert.equal(imageSize(Buffer.from("not a picture, whatever its length is")), undefined);
  for (const bomb of [png(23_000), webp("VP8L", 16_000), webp("VP8X", 100_000), png(0), PNG.subarray(0, 20)]) {
    const { art, dir } = setup(() => ({ status: 200, body: bomb }));
    try {
      assert.equal((await art.handle("poess-art://item/Rings/Ring6")).status, 404);
      assert.deepEqual(readdirSync(dir), []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const { art, calls, dir } = setup(() => ({ status: 200, body: PNG }));
  try {
    await art.handle("poess-art://item/Rings/Ring6");
    writeFileSync(join(dir, readdirSync(dir)[0]!), png(23_000));
    assert.deepEqual((await art.handle("poess-art://item/Rings/Ring6")).body, PNG);
    assert.equal(calls.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: turned off while downloads wait for their turn, none of those is asked for", async () => {
  const opts = { enabled: true };
  const { art, calls, dir } = setup(() => ({ status: 200, body: PNG }), opts);
  try {
    const known = Array.from({ length: 10 }, (_, i) => `Rings/R${i}`);
    (art as unknown as { known: Set<string> }).known = new Set(known);
    const all = known.map((p) => art.handle(`poess-art://item/${p}`));
    opts.enabled = false;
    await Promise.all(all);
    assert.ok(calls.length <= 2, `${calls.length} asked for`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("item pictures: one over 2 MB is given up on, without reading the rest", async () => {
  let pieces = 0;
  const piece = new Uint8Array(256 * 1024);
  piece.set(PNG);
  const endless = new ReadableStream<Uint8Array>({ pull: (c) => (++pieces > 60 ? c.close() : c.enqueue(piece)) });
  const { art, dir } = setup(() => ({ status: 200, body: endless }));
  try {
    assert.equal((await art.handle("poess-art://item/Rings/Ring6")).status, 404);
    assert.ok(pieces < 15, `${pieces} pieces of 256 KB read`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
