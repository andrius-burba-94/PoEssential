import assert from "node:assert/strict";
import { test } from "node:test";

// The tree view's own path preview (src/renderer/tree.js, plain JS): loaded at run time.
type Graph = { byId: Map<number, { t: string }>; adj: Map<number, number[]> };
type PathTo = (graph: Graph, alloc: Set<number>, id: number, sets?: Map<number, number>, set?: number) => number[] | undefined;
const treeModule = "../../src/renderer/tree.js";
const { pathTo } = (await import(treeModule)) as { pathTo: PathTo };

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
