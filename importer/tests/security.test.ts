import { deflate } from "pako";
import { describe, expect, it, vi } from "vitest";
import { decodeBuildCode, encodeBuildCode, importBuild, parseItemText } from "../src/index.js";
import { parseXml } from "../src/xmltree.js";

/** Runs fn and returns how long it took (ms). */
const timed = (fn: () => void) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

describe("hostile item text stays fast (security audit 2026-12-05, ReDoS)", () => {
  const spaces = " ".repeat(20_000);

  it("advanced-copy header with a long run of spaces", () => {
    // Was cubic: ~30 s at 5,000 spaces.
    const text = `Rarity: Rare\nX\nY\n--------\nItem Level: 80\n--------\n{ Prefix Modifier "A" —${spaces}a${spaces}\n+10 to maximum Life`;
    expect(timed(() => parseItemText(text))).toBeLessThan(500);
  });

  it("header ending in spaces without a closing brace", () => {
    const text = `Rarity: Rare\nX\nY\n--------\nItem Level: 80\n--------\n{ ${"a ".repeat(400)}${spaces}x`;
    expect(timed(() => parseItemText(text))).toBeLessThan(500);
  });

  it("mod line full of opening braces", () => {
    const text = `Rarity: Rare\nX\nY\nImplicits: 0\n${"{".repeat(30_000)}+10 to maximum Life`;
    expect(timed(() => parseItemText(text))).toBeLessThan(500);
  });

  it("still reads normal advanced-copy headers and brace markers", () => {
    const item = parseItemText(
      [
        "Item Class: Rings",
        "Rarity: Rare",
        "Foe Loop",
        "Ruby Ring",
        "--------",
        "Item Level: 84",
        "--------",
        '{ Prefix Modifier "Hale" (Tier: 2) — Life }',
        "+70(70-79) to maximum Life",
      ].join("\n"),
    );
    expect(item.mods[0]).toMatchObject({ affix: "prefix", affixName: "Hale", tier: 2, tags: ["life"] });
    const pob = parseItemText("Rarity: RARE\nA\nRuby Ring\nImplicits: 1\n{tags:resistance}{range:0.5}+30% to Fire Resistance\n{crafted}{variant:1,2}+10 to Strength");
    expect(pob.mods[0]).toMatchObject({ section: "implicit", range: 0.5, tags: ["resistance"], text: "+30% to Fire Resistance" });
    expect(pob.mods[1]).toMatchObject({ crafted: true, variants: [1, 2], text: "+10 to Strength" });
  });

  it("refuses item text far larger than an item", () => {
    expect(() => parseItemText(`Rarity: Rare\nX\nY\n${"a".repeat(70_000)}`)).toThrow(/too long/);
  });
});

describe("size limits for untrusted builds", () => {
  it("a small code that inflates past the limit is refused early", () => {
    // ~9 MB of the same character compresses to a few KB.
    const bomb = encodeBuildCode(`<PathOfBuilding>${"a".repeat(9 * 1024 * 1024)}</PathOfBuilding>`);
    expect(bomb.length).toBeLessThan(100_000);
    expect(() => decodeBuildCode(bomb)).toThrow(/too large/);
  });

  it("raw deflate is capped too", () => {
    const raw = deflate(new TextEncoder().encode("a".repeat(9 * 1024 * 1024)), { raw: true });
    const code = Buffer.from(raw).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
    expect(() => decodeBuildCode(code)).toThrow(/too large/);
  });

  it("over-long pasted input and XML are refused", async () => {
    await expect(importBuild("a".repeat(9 * 1024 * 1024))).rejects.toThrow(/too long/);
    expect(() => parseXml(`<a>${"b".repeat(9 * 1024 * 1024)}</a>`)).toThrow(/too large/);
  });

  it("a download larger than the limit is refused", async () => {
    const huge = new Response("x".repeat(5 * 1024 * 1024));
    await expect(importBuild("https://pobb.in/big", { fetch: vi.fn(async () => huge) })).rejects.toMatchObject({
      code: "DOWNLOAD_FAILED",
      message: expect.stringContaining("far more data"),
    });
  });
});
