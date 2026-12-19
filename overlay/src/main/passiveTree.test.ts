import assert from "node:assert/strict";
import { test } from "node:test";
import type { Loadout, PobBuild } from "@poe-build-checker/importer";
import { levelingOrder } from "./passiveTree.js";

test("the tree view gets the picked loadout's leveling order, when its tree has one", () => {
  const spec = (index: number, levelingOrder?: number[]) => ({ index, title: `Tree ${index}`, nodes: [1, 2, 3], masteryEffects: [], jewels: {}, ...(levelingOrder ? { levelingOrder } : {}) });
  const build = { treeSpecs: [spec(1, [3, 1, 2]), spec(2)] } as unknown as PobBuild;
  const loadout = (treeSpecIndex: number) => ({ treeSpecIndex }) as Loadout;
  assert.deepEqual(levelingOrder({ build, loadout: loadout(1) }), [3, 1, 2]);
  assert.equal(levelingOrder({ build, loadout: loadout(2) }), undefined);
  // A character (no parsed build) has none.
  assert.equal(levelingOrder({}), undefined);
});
