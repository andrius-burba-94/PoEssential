import assert from "node:assert/strict";
import { test } from "node:test";

// The tree view's own path preview (src/renderer/tree.js, plain JS): loaded at run time.
type Graph = { byId: Map<number, { t: string }>; adj: Map<number, number[]> };
type PathTo = (graph: Graph, alloc: Set<number>, id: number, sets?: Map<number, number>, set?: number) => number[] | undefined;
type Step = { ids: number[]; end: number; total: number; asc: boolean };
type PathSteps = (order: number[], byId: Map<number, { t: string; a?: 1 }>) => { ids: number[]; steps: Step[]; stepOf: Map<number, number>; rank: Map<number, number> };
const treeModule = "../../src/renderer/tree.js";
const { pathTo, pathSteps } = (await import(treeModule)) as { pathTo: PathTo; pathSteps: PathSteps };

/** A small tree: start 1 - 2 - 3 (set I) - 4, and 2 - 5 (set II) - 6, and 2 - 7 (keystone) - 8. */
function graph(): Graph {
  const types: Record<number, string> = { 1: "C", 2: "n", 3: "n", 4: "n", 5: "n", 6: "n", 7: "K", 8: "n" };
  const links: [number, number][] = [[1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [2, 7], [7, 8]];
  const byId = new Map(Object.entries(types).map(([id, t]) => [Number(id), { t }]));
  const adj = new Map([...byId.keys()].map((id) => [id, [] as number[]]));
  for (const [a, b] of links) (adj.get(a)!.push(b), adj.get(b)!.push(a));
  return { byId, adj };
}

test("weapon set paths follow PoB: never through the other set, nor a keystone", () => {
  const g = graph();
  const alloc = new Set([1, 2, 3, 5]);
  const sets = new Map([[3, 1], [5, 2]]);
  // From set I's passive 3 to 4, in set I.
  assert.deepEqual(pathTo(g, alloc, 4, sets, 1), [4]);
  // Set II can't start from set I's passive: no way to 4 (3 is allocated in the other set).
  assert.equal(pathTo(g, alloc, 4, sets, 2), undefined);
  // Set II from its own passive 5 to 6.
  assert.deepEqual(pathTo(g, alloc, 6, sets, 2), [6]);
  // A weapon set can't go through an unallocated keystone; normal points can.
  assert.equal(pathTo(g, alloc, 8, sets, 1), undefined);
  assert.deepEqual(pathTo(g, alloc, 8, sets, 0), [8, 7]);
  // Without weapon sets (PoE1), every allocated passive is a start, as before.
  assert.deepEqual(pathTo(g, alloc, 4), [4]);
  assert.deepEqual(pathTo(g, alloc, 6), [6]);
});

test("a leveling path is cut into steps at notables, keystones, jewel sockets and the ascendancy", () => {
  // 1 class start, 2-3 small, 4 notable, 5 small, 6 keystone, 7 ascendancy small, 8 ascendancy notable, 9 jewel socket, 10-11 small.
  const types: Record<number, [string, 1?]> = { 1: ["C"], 2: ["n"], 3: ["n"], 4: ["N"], 5: ["n"], 6: ["K"], 7: ["n", 1], 8: ["N", 1], 9: ["J"], 10: ["n"], 11: ["n"], 12: ["M"] };
  const byId = new Map(Object.entries(types).map(([id, [t, a]]) => [Number(id), a ? { t, a } : { t }]));
  // The class start, a mastery and a passive the tree doesn't have are left out; a repeat counts once.
  const p = pathSteps([1, 2, 3, 4, 3, 5, 6, 7, 8, 12, 99, 9, 10, 11], byId);
  assert.deepEqual(p.ids, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(
    p.steps.map((s) => [s.ids, s.end, s.total, s.asc]),
    [
      [[2, 3, 4], 4, 3, false],
      [[5, 6], 6, 5, false],
      [[7, 8], 8, 7, true],
      [[9], 9, 8, false],
      [[10, 11], 11, 10, false],
    ],
  );
  assert.equal(p.rank.get(5), 4);
  assert.equal(p.stepOf.get(8), 2);
  // Moving from the main tree to the ascendancy ends a step too.
  assert.deepEqual(pathSteps([2, 7, 8], byId).steps.map((s) => s.ids), [[2], [7, 8]]);
});
