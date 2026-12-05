/**
 * Writes examples/demo-loadouts.xml and examples/demo-loadouts.code.txt: a small made-up
 * build with four {id}-tagged loadouts and a shared config, for trying the CLI.
 *   npx tsx scripts/make-demo.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeBuildCode } from "../src/codec.js";
import { GOLDRIM, LEGION_SWORD, RARE_RING, makeBuildXml } from "../tests/helpers/makeBuild.js";

const xml = makeBuildXml({
  playerStats: { FullDPS: 1420000, TotalDPS: 212000, TotalDot: 1210000, Life: 5120, TotalEHP: 38200, FireResist: 76, ColdResist: 75, LightningResist: 75, ChaosResist: -8 },
  items: {
    1: GOLDRIM,
    2: LEGION_SWORD,
    3: RARE_RING,
    4: "Rarity: RARE\nDoom Visor\nLion Pelt\nItem Level: 85\nImplicits: 0\n+94 to maximum Life\n68% increased Evasion Rating\n+41% to Cold Resistance\n+45% to Lightning Resistance\n+29% to Fire Resistance",
    5: "Rarity: NORMAL\nRusted Sword\nImplicits: 1\n40% increased Global Accuracy Rating",
  },
  specs: ["Leveling Lv 1-40 {1}", "Acts 6-10 Lv 40-70 {2}", "Endgame Lv 70+ {3}", "Endgame budget {4}"],
  itemSets: [
    { title: "Leveling {1}", slots: { "Weapon 1": 5, Helmet: 1 } },
    { title: "Acts {2}", slots: { "Weapon 1": 2, Helmet: 1 } },
    { title: "Endgame {3}", slots: { "Weapon 1": 2, Helmet: 4, "Ring 1": 3 } },
    { title: "Budget {4}", slots: { "Weapon 1": 2, Helmet: 1, "Ring 1": 3 } },
  ],
  skillSets: [
    { title: "Leveling {1}", skills: [{ slot: "Weapon 1", gems: ["Viper Strike", "Added Chaos Damage"] }] },
    { title: "Main {2,3,4}", skills: [{ slot: "Weapon 1", gems: ["Viper Strike", "Added Chaos Damage", "Void Manipulation"] }] },
  ],
  configSets: [
    { title: "Leveling {1}", inputs: { enemyIsBoss: "None" } },
    { title: "Mapping {2,3,4}", inputs: { enemyIsBoss: "Pinnacle", multiplierPoisonOnEnemy: 25 } },
  ],
  active: { spec: 3, itemSet: 3, skillSet: 2, configSet: 2 },
});

const out = join(import.meta.dirname, "..", "examples");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "demo-loadouts.xml"), xml);
writeFileSync(join(out, "demo-loadouts.code.txt"), encodeBuildCode(xml) + "\n");
console.log(`Wrote ${join(out, "demo-loadouts.xml")} and demo-loadouts.code.txt`);
