import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { guideToPobXml, setGame } from "../src/index.js";
import { guideData } from "../src/guides/data.js";
import { maxrollFromPlannerHtml, nodeList } from "../src/guides/maxroll.js";
import { mobalyticsFromHtml } from "../src/guides/mobalytics.js";
import { noteBlocks } from "../src/guides/notes.js";

/**
 * Guide pages written to hang or fill up the app while it imports them (security scan 2026-12-30).
 * Anyone can publish a Maxroll planner or a Mobalytics build. "F" numbers are the scan's findings.
 */
beforeEach(() => setGame("poe2"));
afterEach(() => setGame("poe1"));

const timed = (fn: () => void) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};
/** Generous for a slow CI machine; most of these took minutes, or ended out of memory. */
const SOON = 4000;
const times = <T>(n: number, one: (i: number) => T) => Array.from({ length: n }, (_, i) => one(i));

const maxroll = (outer: object) =>
  maxrollFromPlannerHtml(`<script>window.__remixContext = ${JSON.stringify({ state: { loaderData: { "poe2-planner-by-id": { profile: { name: "G", data: JSON.stringify(outer) } } } } })};</script>`, "https://maxroll.gg/poe2/planner/x");
const mobalytics = (variants: object[]) =>
  mobalyticsFromHtml(`<script>window.__PRELOADED_STATE__ = ${JSON.stringify({ userGeneratedDocumentBySlug: { data: { data: { name: "G", buildVariants: { values: variants } } } } })};</script>`, "https://mobalytics.gg/poe-2/builds/x");
const someMod = () => Object.entries(guideData().modTexts).find(([, t]) => /^\+\(\d+-\d+\) to maximum Life$/.test(t))![0];
const ringBase = () => Object.entries(guideData().baseIds).find(([, n]) => n === "Ruby Ring")![0];
const ruby = () => Object.entries(guideData().baseIds).find(([, n]) => n === "Ruby")![0];

describe("Maxroll planners", () => {
  it("F29: a note cut into very many pieces, the same for every stage", () => {
    const children = times(60_000, () => ({ type: "text", text: "a b" }));
    const note = { root: { children: [{ type: "paragraph", children }] } };
    expect(timed(() => noteBlocks(note))).toBeLessThan(SOON);
    const planner = { class: "IntFour", widgetNotes: { skills: note }, skills: { steps: times(30, () => ({ skills: [{ gems: [{ id: "x" }] }] })) } };
    expect(timed(() => maxroll({ planner }))).toBeLessThan(SOON);
    expect(noteBlocks({ root: { children: [{ type: "paragraph", children: [{ type: "text", text: "Use " }, { type: "text", text: " it  " }, { type: "embed", text: "Ice Shot" }, { type: "text", text: " now " }] }] } })).toEqual([{ kind: "p", text: ["Use it ", { name: "Ice Shot" }, " now"] }]);
  });

  it("F38: thousands of jewel sockets with the same jewel, for thirty stages", () => {
    const item = { base: ruby(), rarity: "rare", mods: { explicit: { [someMod()]: { a: 10 } } } };
    const planner = { class: "IntFour", passives: { variants: [{ history: [1], jewels: Object.fromEntries(times(10_000, (i) => [i + 1, "1"])) }] }, equipment: { variants: times(30, () => ({})) } };
    let g!: ReturnType<typeof maxroll>;
    expect(timed(() => (g = maxroll({ planner, items: { 1: item } })))).toBeLessThan(SOON);
    expect(g.variants).toHaveLength(30);
    expect(g.variants[0]!.jewels!.length).toBeLessThanOrEqual(60);
    expect(guideToPobXml(g).length).toBeLessThan(2_000_000);
  });

  it("F53: a passive history with a million passives, used by thirty stages", () => {
    const history = times(1000, (s) => ({ add: times(1000, (i) => s * 1000 + i + 1) }));
    let g!: ReturnType<typeof maxroll>;
    expect(timed(() => (g = maxroll({ planner: { class: "IntFour", passives: { variants: [{ history }] }, skills: { steps: times(30, () => ({})) } } })))).toBeLessThan(SOON);
    expect(g.variants[0]!.passives.length).toBeLessThanOrEqual(2000);
    expect([...nodeList([1, 2, { remove: [1], add: [3] }]).keys()]).toEqual([2, 3]);
  });

  it("F56: a skill step with very many skills and gems", () => {
    const planner = { class: "IntFour", skills: { steps: [{ skills: times(20_000, () => ({ gems: times(20, (i) => ({ id: `made-up-${i}` })) })) }] }, equipment: { variants: times(30, () => ({})) } };
    let g!: ReturnType<typeof maxroll>;
    expect(timed(() => guideToPobXml((g = maxroll({ planner }))))).toBeLessThan(SOON);
    expect(g.variants[0]!.skills.length).toBeLessThanOrEqual(60);
    expect(g.variants[0]!.skills[0]!.gems.length).toBeLessThanOrEqual(12);
  });

  it("F57: an item whose mod has hundreds of thousands of stats, in every slot of every stage", () => {
    const stats = Object.fromEntries(times(300_000, (i) => [`s${i}`, 10]));
    const slots = Object.fromEntries(["Weapon", "Weapon2", "Offhand", "Helm", "BodyArmour", "Gloves", "Boots", "Amulet", "Ring", "Ring2", "Belt"].map((s) => [s, "1"]));
    const profile = { class: "IntFour", equipment: { variants: [{ items: slots, priority: { Ring: { required: [{ id: "s1" }] } } }] }, skills: { steps: times(30, () => ({})) } };
    let g!: ReturnType<typeof maxroll>;
    expect(timed(() => (g = maxroll({ profiles: times(20, () => profile), items: { 1: { base: ringBase(), rarity: "rare", mods: { explicit: { [someMod()]: stats } } } } })))).toBeLessThan(SOON);
    expect(g.variants).toHaveLength(60);
    expect(g.variants[0]!.items[0]!.explicits).toEqual([expect.stringMatching(/^\+\d+ to maximum Life$/)]);
  });
});

describe("Mobalytics builds", () => {
  it("F52: very many skills and supports", () => {
    const gems = times(30_000, () => ({ activeSkill: { gemSlug: "a" }, subSkills: times(20, () => ({ gemSlug: "b" })) }));
    let res!: ReturnType<typeof mobalytics>;
    expect(timed(() => (res = mobalytics([{ id: "1", title: "A", skillGems: { gems } }])))).toBeLessThan(SOON);
    const [v] = (res as Extract<typeof res, { kind: "guide" }>).guide.variants;
    expect(v!.skills.length).toBeLessThanOrEqual(60);
    expect(v!.skills[0]!.gems.length).toBeLessThanOrEqual(13);
  });

  it("F54: very many unique jewels without a name", () => {
    const jewels = times(200_000, () => ({ isUnique: true, jewelSlug: "against-the-darkness", nodeSlug: "node-1" }));
    let res!: ReturnType<typeof mobalytics>;
    expect(timed(() => (res = mobalytics([{ id: "1", title: "A", passiveTree: { mainTree: { selectedSlugs: ["node-1"] }, jewels } }])))).toBeLessThan(SOON);
    const [v] = (res as Extract<typeof res, { kind: "guide" }>).guide.variants;
    expect(v!.jewels!.length).toBeLessThanOrEqual(60);
    expect(v!.jewels![0]!.item.name).toBe("Against the Darkness");
  });
});
