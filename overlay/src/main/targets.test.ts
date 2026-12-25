import assert from "node:assert/strict";
import { test } from "node:test";
import type { SlotTarget } from "@poe-build-checker/importer";
import { applyEdits, editorSlots, sanitizeTarget } from "./targets.js";

const helm: SlotTarget = { slot: "Helmet", source: "guide", stats: [{ key: "stat_1", label: "+# to maximum Life", min: 80, priority: "must" }], niceAtLeast: 0 };
const ring: SlotTarget = { slot: "Ring 1", source: "guide", stats: [], niceAtLeast: 0 };

test("edits replace or hide guide slots", () => {
  const edited = { ...helm, stats: [] };
  const out = applyEdits({ Helmet: helm, "Ring 1": ring }, { Helmet: edited, "Ring 1": null });
  assert.deepEqual(Object.keys(out), ["Helmet"]);
  assert.equal(out.Helmet, edited);
});

test("sanitizes what the window sends and names the stats", () => {
  const t = sanitizeTarget(
    {
      stats: [
        { key: "stat_1", label: "+# to maximum Life", min: "70", priority: "must" },
        { key: "stat_1", label: "+# to maximum Life", min: 99 }, // duplicate dropped
        { key: "", label: "x" }, // no key dropped
        { key: "stat_2", label: "+#% to Chaos Resistance", priority: "nice" },
      ],
      baseTypes: ["Lion Pelt", 5, ""],
      minItemLevel: 300,
      niceAtLeast: 4,
      evil: "<script>",
    },
    "Helmet",
    "custom",
  );
  assert.deepEqual(t.stats.map((s) => [s.name, s.min, s.priority, s.unit]), [
    ["Maximum Life", 70, "must", ""],
    ["Chaos Resistance", undefined, "nice", "%"],
  ]);
  assert.deepEqual(t.baseTypes, ["Lion Pelt"]);
  assert.equal(t.minItemLevel, 100);
  assert.equal(t.niceAtLeast, 1);
  assert.equal((t as unknown as Record<string, unknown>).evil, undefined);
});

test("editor lists standard slots and each one's state", () => {
  const list = editorSlots(["Helmet", "Gloves", "Ring 1"], "guide", { Helmet: helm, "Ring 1": ring, "Jewel 26725": ring }, { "Ring 1": null }, {});
  assert.deepEqual(list.map((s) => [s.slot, s.status]), [
    ["Helmet", "guide"],
    ["Gloves", "empty"],
    ["Ring 1", "removed"],
    ["Jewel 26725", "guide"],
  ]);
  const own = editorSlots(["Helmet"], "custom", { Helmet: helm }, {}, { Helmet: { ...helm, source: "custom" } });
  assert.equal(own[0]!.status, "custom");
});

test("editor lists a third ring slot only for a build that has one", () => {
  const std = ["Ring 1", "Ring 2", "Belt"];
  const names = (...a: [Record<string, SlotTarget>, Record<string, SlotTarget>, "guide" | "custom"]) => editorSlots(std, a[2], a[0], {}, a[1]).map((s) => s.slot);
  const third = { "Ring 3": { ...ring, slot: "Ring 3" } };
  assert.deepEqual(names({}, {}, "guide"), std);
  assert.deepEqual(names(third, {}, "guide"), ["Ring 1", "Ring 2", "Ring 3", "Belt"]);
  // Your own list: from the guide or from the list itself, listed once.
  assert.deepEqual(names(third, {}, "custom"), ["Ring 1", "Ring 2", "Ring 3", "Belt"]);
  assert.deepEqual(names({}, third, "custom"), ["Ring 1", "Ring 2", "Ring 3", "Belt"]);
  assert.deepEqual(names(third, third, "custom"), ["Ring 1", "Ring 2", "Ring 3", "Belt"]);
});
