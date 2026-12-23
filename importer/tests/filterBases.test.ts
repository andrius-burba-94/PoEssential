import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { filterBaseList, setGame } from "../src/index.js";

/** The bundled NeverSink filters' BaseType names: exact ones (`==`), and parts of names. */
function bundledNames(folder: string): { exact: Set<string>; parts: Set<string> } {
  const dir = new URL(`../../overlay/resources/${folder}/`, import.meta.url);
  const exact = new Set<string>();
  const parts = new Set<string>();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".filter")))
    for (const line of readFileSync(new URL(f, dir), "utf8").split(/\r?\n/)) {
      const m = /^#?\s*BaseType\s*(==)?(.*)$/.exec(line);
      if (m) for (const q of m[2]!.matchAll(/"([^"]+)"/g)) (m[1] ? exact : parts).add(q[1]!);
    }
  return { exact, parts };
}

afterEach(() => setGame("poe1"));

describe.each([
  ["poe1", "filters"],
  ["poe2", "filters-poe2"],
] as const)("filter base names, %s", (game, folder) => {
  it("only holds whole item names: one name the game doesn't know makes it refuse the filter", () => {
    setGame(game);
    const all = [...filterBaseList()!.all];
    expect(all.filter((n) => n !== n.trim() || /^\d+$/.test(n) || /["\r\n]/.test(n))).toEqual([]);
    expect(all.filter((n) => ["Greater", "Lesser", "Rune", "Omen", "Essence", "Soul Core", "AbyssalPlain"].includes(n))).toEqual([]);
  });

  it("has every exact name NeverSink's filters use", () => {
    setGame(game);
    const { all } = filterBaseList()!;
    const { exact } = bundledNames(folder);
    expect(exact.size).toBeGreaterThan(1000);
    expect([...exact].filter((n) => !all.has(n))).toEqual([]);
  });
});
