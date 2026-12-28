import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readPobUnique, readRenamedUniques } from "../scripts/pobUniques.js";
import type { GuideData } from "../src/guides/data.js";

const BASES = new Set(["Rawhide Belt", "Linen Belt", "Furtive Wraps", "Spiral Wraps", "Sigil Crest Shield", "Dualstring Bow"]);
const read = (...lines: string[]) => readPobUnique(lines.join("\r\n"), (n) => BASES.has(n));

describe("Path of Building's unique list", () => {
  it("takes the newest version's base and mods", () => {
    expect(
      read("Midnight Braid", "{version:1}Rawhide Belt", "{version:2}Linen Belt", "Version: Pre 1.0.0", "Version: Current", "Implicits: 2",
        "{version:1}{tags:charm}Has (1-3) Charm Slot", "{version:2}{tags:charm}Has (1-2) Charm Slot", "{version:1,2}+(40-60) to maximum Life"),
    ).toEqual({ name: "Midnight Braid", base: "Linen Belt", implicit: ["Has (1-2) Charm Slot"], explicit: ["+(40-60) to maximum Life"] });
  });

  it("follows Selected Version when the newest one isn't last", () => {
    expect(read("Death's Harp", "Dualstring Bow", "Version: Pre 1.0.0", "Version: Current", "Version: Pre 0.4.0", "Selected Version: 2",
      "{version:1}Old", "{version:2}New", "{version:3}Older")?.explicit).toEqual(["New"]);
  });

  it("finds the base after the header, and doesn't take a tagged mod for one", () => {
    expect(read("Oaksworn", "Version: Pre 0.2.0", "Version: Current", "Sigil Crest Shield", "Implicits: 1", "Grants Skill: Raise Shield", "{version:1}+50 to Spirit", "{version:2}+5 to Spirit"))
      .toEqual({ name: "Oaksworn", base: "Sigil Crest Shield", implicit: [], explicit: ["+5 to Spirit"] });
    expect(read("Hand of Wisdom and Action", "Variant: Pre 0.2.0", "Variant: Current", "{variant:1}Furtive Wraps", "{variant:2}Spiral Wraps", "{variant:1}Cannot be Shocked", "{variant:2}Cannot be Chilled"))
      .toEqual({ name: "Hand of Wisdom and Action", base: "Spiral Wraps", implicit: [], explicit: ["Cannot be Chilled"] });
  });

  it("reads the uniques the game renamed", () => {
    expect(readRenamedUniques('x\ndata.renamedUniques = {\n\t["Infernoclasp"] = "Molten Tenet",\n\t["Kingsguard"] = "The Biting Gale",\n}\n')).toEqual({ Infernoclasp: "Molten Tenet", Kingsguard: "The Biting Gale" });
  });
});

describe("guide-data.json uniques", () => {
  const text = readFileSync(new URL("../data/generated-poe2/guide-data.json", import.meta.url), "utf8");
  const data = JSON.parse(text) as GuideData;

  it("has no version tags left, and a plain base for every unique", () => {
    expect(text).not.toContain("{version");
    expect(Object.entries(data.uniqueBases).filter(([, base]) => /[{}:]/.test(base))).toEqual([]);
  });

  it("has the uniques of the newest approved Path of Building", () => {
    const bases = { Ashcaller: "Searing Wand", "Solerai's Radiance": "Plate Belt", Duskblight: "Bold Sabatons", "The Flame of Hope": "Tribal Bow", "Pale Sovereign's Demand": "Diamond" };
    for (const [name, base] of Object.entries(bases)) {
      expect(data.uniqueBases[name]).toBe(base);
      expect(data.uniqueMods![name]![1].length).toBeGreaterThan(0);
    }
    expect(data.uniqueMods!["Carnage Heart"]![1]).toContain("Leech 25% of Physical Attack Damage as Life");
    expect(data.uniqueMods!["Carnage Heart"]![1].join()).not.toContain("increased amount of Life Leeched");
  });

  it("still knows renamed uniques by their old names", () => {
    const renamed = { Infernoclasp: "Molten Tenet", Kingsguard: "The Biting Gale", "The Dancing Mirage": "Vow of Naoma", "Aerisvane's Wings": "Pledge of Absolution", "Horns of Bynden": "Horns of Brynden" };
    for (const [old, now] of Object.entries(renamed)) {
      expect(data.uniqueBases[old]).toBe(data.uniqueBases[now]);
      expect(data.uniqueMods![old]).toEqual(data.uniqueMods![now]);
    }
  });
});
