import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkItem, decodeBuildCode, encodeBuildCode, equippedItems, parseBuildXml, targetFromGuideItem } from "../src/index.js";

/**
 * Real builds from Path of Building's own test suite
 * (PathOfBuildingCommunity/PathOfBuilding, spec/TestBuilds/3.13, MIT licence).
 */
const dir = join(import.meta.dirname, "fixtures", "pob-testbuilds");
const files = readdirSync(dir).filter((f) => f.endsWith(".xml"));

describe("PoB test builds", () => {
  it("has fixtures", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it.each(files)("%s parses fully", (file) => {
    const xml = readFileSync(join(dir, file), "utf8");
    const build = parseBuildXml(xml);

    expect(build.meta.className).toBeTruthy();
    expect(build.loadouts.length).toBeGreaterThan(0);
    expect(build.activeLoadoutKey).toBeTruthy();
    const keys = build.loadouts.map((l) => l.key);
    expect(new Set(keys).size).toBe(keys.length);

    const items = Object.values(build.items);
    expect(items.length).toBeGreaterThan(0);
    const unreadable = items.filter((i) => !i.parsed);
    expect(unreadable.map((i) => `${i.id}: ${i.parseError}`)).toEqual([]);
    for (const item of items) {
      expect(item.parsed!.name.length).toBeGreaterThan(0);
      expect(item.parsed!.mods.every((m) => !/[{}]/.test(m.text))).toBe(true);
    }

    for (const loadout of build.loadouts) {
      for (const { item } of equippedItems(build, loadout)) expect(item.parsed).toBeTruthy();
    }
    expect(build.warnings.filter((w) => w.code === "ITEM_PARSE_FAILED")).toEqual([]);

    // Every guide item checked against its own slot is a strong match (or the guide unique).
    for (const loadout of build.loadouts) {
      for (const { slot, item } of equippedItems(build, loadout)) {
        const target = targetFromGuideItem(slot, item.parsed!);
        const r = checkItem(item.parsed!, target);
        expect([slot, item.parsed!.name, r.verdict.level]).toEqual([slot, item.parsed!.name, item.parsed!.rarity === "UNIQUE" ? "unique" : r.rows.length ? "strong" : "weak"]);
      }
    }

    // Round trip through a share code gives the same build.
    const again = parseBuildXml(decodeBuildCode(encodeBuildCode(xml)));
    expect(again.loadouts).toEqual(build.loadouts);
    expect(Object.keys(again.items)).toEqual(Object.keys(build.items));
  });
});
