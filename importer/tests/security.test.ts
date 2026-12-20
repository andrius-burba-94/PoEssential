import { deflate } from "pako";
import { describe, expect, it, vi } from "vitest";
import {
  decodeBuildCode,
  encodeBuildCode,
  gemArtPath,
  importBuild,
  itemArtPath,
  parseItemText,
  repairGuideXml,
} from "../src/index.js";
import { itemNote } from "../src/guides/buildFile.js";
import { parseXml } from "../src/xmltree.js";

/** Runs fn and returns how long it took (ms). */
const timed = (fn: () => void) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};

describe("hostile guide XML stays fast (security audit 2026-12-19, ReDoS)", () => {
  it("many unclosed <Item> tags in a PoEssential guide (repaired at every start)", () => {
    // Was quadratic: 274 KB took 1.4 s, the 8 MB XML cap about 20 minutes.
    const filler = '<Item id="1">\n'.repeat(200_000);
    const xml = `<?xml version="1.0"?>\n<PathOfBuilding2>\n<Items>${filler}</Items>\n<Notes>Imported by PoEssential from Build Planner file.</Notes>\n</PathOfBuilding2>`;
    expect(timed(() => repairGuideXml(xml))).toBeLessThan(500);
  });

  it("Build Planner notes nested thousands deep", () => {
    // Each pass peels one layer: "<b><b><b>{{{" took a pass per layer over the whole line.
    const note = `Iron Hat\n${"<".repeat(4000)}${"b>{".repeat(4000)}+10 to maximum Life`;
    let out: ReturnType<typeof itemNote>;
    expect(timed(() => (out = itemNote(note)))).toBeLessThan(500);
    expect(out!.explicits.join("")).not.toMatch(/[<>{}]/);
  });

  it("the marker outside the Notes doesn't start a repair", () => {
    const xml = `<?xml version="1.0"?>\n<PathOfBuilding2>\n<!-- Imported by PoEssential from Build Planner file -->\n<Notes></Notes>\n</PathOfBuilding2>`;
    expect(repairGuideXml(xml)).toBe(xml);
  });
});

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

describe("guide names that are built-in property names (security review 2026-12-20)", () => {
  const builtIns = ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"];

  it("find no picture instead of a built-in function", () => {
    for (const name of builtIns) {
      expect(itemArtPath({ name, rarity: "UNIQUE" })).toBeUndefined();
      expect(itemArtPath({ name, baseType: name, rarity: "MAGIC" })).toBeUndefined();
      expect(gemArtPath(name)).toBeUndefined();
    }
    // The app sends these to its windows: a function there can't be cloned.
    expect(() => structuredClone(builtIns.map((name) => itemArtPath({ name, rarity: "UNIQUE" })))).not.toThrow();
  });

  it("real names still find their pictures", () => {
    expect(itemArtPath({ name: "Abberath's Hooves", rarity: "UNIQUE" })).toBe("Armours/Boots/AbberathsHooves");
    expect(itemArtPath({ name: "Fancy Belt", baseType: "Leather Belt", rarity: "RARE" })).toBe("Belts/Belt3");
    expect(gemArtPath("Fireball")).toBe("Gems/Fireball");
  });
});
