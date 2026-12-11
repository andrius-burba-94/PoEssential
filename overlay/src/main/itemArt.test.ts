import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ART_SOURCES, ItemArt } from "./itemArt.js";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

function setup(answer: (url: string) => { status: number; body?: Buffer }, opts: { enabled?: boolean; source?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "poess-art-"));
  const calls: string[] = [];
  let now = 1_000_000;
  const art = new ItemArt({
    cacheDir: dir,
    source: opts.source === false ? undefined : ART_SOURCES.poe1,
    fetch: async (url) => {
      calls.push(url);
      const a = answer(url);
      return { status: a.status, arrayBuffer: async () => (a.body ?? Buffer.alloc(0)).buffer.slice(a.body?.byteOffset ?? 0, (a.body?.byteOffset ?? 0) + (a.body?.length ?? 0)) as ArrayBuffer };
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
