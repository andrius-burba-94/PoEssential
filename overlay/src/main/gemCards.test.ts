import assert from "node:assert/strict";
import { test } from "node:test";
import { GemCards, gemKey, gemView, type KeyedGem } from "./gemCards.js";
import { skillGroups } from "./guide.js";
import type { GemAsk, GemCard } from "./pob/engine.js";
import type { Loadout, PobBuild } from "@poe-build-checker/importer";

const gem = (name: string, more: Partial<GemAsk> = {}): KeyedGem => {
  const g = { name, ...more };
  return { ...g, key: gemKey(g) };
};
const card = (name: string): GemCard => ({ name, support: false, sections: [], notes: [], flavour: [] });

test("gem cards: each gem is asked for once, also when two calls come at the same time", async () => {
  const asked: string[][] = [];
  const shown = [gem("Flame Wall", { level: 20 }), gem("Fork"), gem("Fork")];
  const cards = new GemCards(() => shown, async (gems) => (asked.push(gems.map((g) => g.name)), gems.map((g) => card(g.name))), () => "pob");
  const [a, b] = await Promise.all([cards.cards(), cards.cards()]);
  assert.deepEqual(asked, [["Flame Wall", "Fork"]]);
  assert.deepEqual(a, b);
  assert.equal(a.cards[shown[0]!.key]?.name, "Flame Wall");
  // The key is for the app; Path of Building only gets the gem.
  const got: GemAsk[] = [];
  await new GemCards(() => shown, async (gems) => (got.push(...gems), gems.map(() => undefined)), () => "pob").cards();
  assert.deepEqual(got[0], { name: "Flame Wall", level: 20 });
});

test("gem cards: another level is another card, and a gem PoB doesn't know isn't asked for again", async () => {
  let shown = [gem("Fork", { level: 1 }), gem("Blood Magic")];
  const asked: string[] = [];
  const cards = new GemCards(() => shown, async (gems) => gems.map((g) => (asked.push(`${g.name} ${g.level ?? "-"}`), g.name === "Fork" ? card("Fork") : undefined)), () => "pob");
  const first = await cards.cards();
  assert.equal(first.cards[shown[1]!.key], null);
  shown = [gem("Fork", { level: 20 }), gem("Blood Magic")];
  await cards.cards();
  assert.deepEqual(asked, ["Fork 1", "Blood Magic -", "Fork 20"]);
});

test("gem cards: a failed read says why and is tried again; another Path of Building is asked afresh", async () => {
  let fail = true;
  let dir = "0.26";
  let asks = 0;
  const shown = [gem("Fork")];
  const cards = new GemCards(
    () => shown,
    async (gems) => {
      asks++;
      if (fail) throw new Error("Path of Building isn't set up yet.");
      return gems.map((g) => card(g.name));
    },
    () => dir,
  );
  assert.deepEqual(await cards.cards(), { cards: {}, error: "Path of Building isn't set up yet." });
  fail = false;
  assert.equal((await cards.cards()).cards[shown[0]!.key]?.name, "Fork");
  await cards.cards();
  assert.equal(asks, 2);
  dir = "0.27";
  await cards.cards();
  assert.equal(asks, 3);
});

test("a gem read from a build: the skill it grants names it, and the same gem on Home has the same key", () => {
  const read = gemView({ name: "Ice Shot", nameSpec: "Ice Shot", effectId: "IceShotPlayer", gemId: "g", level: 20, quality: 0, enabled: true, support: false });
  assert.deepEqual(read, { name: "Ice Shot", skillId: "IceShotPlayer", gemId: "g", level: 20, key: "IceShotPlayer|Ice Shot|20|", support: false, enabled: true });
  assert.equal(read.key, gemKey({ name: "Ice Shot", skillId: "IceShotPlayer", level: 20 }));
});

test("the guide's gems say which gem they are: a transfigured gem isn't its base gem", () => {
  const build = {
    skillSets: [
      {
        id: 1,
        title: "",
        skills: [
          {
            enabled: true,
            gems: [
              { nameSpec: "Fireball", skillId: "Fireball", gemId: "Metadata/Items/Gems/SkillGemFireball", level: 20, quality: 20, enabled: true },
              { nameSpec: "Fireball of Radiation", skillId: "FireballAltX", gemId: "Metadata/Items/Gems/SkillGemFireball", level: 20, quality: 20, enabled: true },
            ],
          },
        ],
      },
    ],
  } as unknown as PobBuild;
  const [a, b] = skillGroups(build, { skillSetId: 1 } as Loadout)[0]!.gems;
  assert.equal(a!.skillId, "Fireball");
  assert.equal(b!.skillId, "FireballAltX");
  assert.notEqual(a!.key, b!.key);
});
