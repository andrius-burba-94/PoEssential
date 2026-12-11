/** Builds small PoB XML documents for tests. Ids are 1-based in the order given. */

export interface ItemSetSpec {
  title?: string;
  slots?: Record<string, number>;
  useSecondWeaponSet?: boolean;
  /** Writes weaponSet="N" (PoB-PoE2 0.25+) instead of useSecondWeaponSet. */
  weaponSet?: number;
}

export interface MakeBuildOptions {
  specs?: (string | { title?: string; jewels?: Record<number, number>; nodes?: number[]; mastery?: [number, number][] })[];
  itemSets?: (string | ItemSetSpec)[];
  skillSets?: (string | { title?: string; skills: { slot?: string; gems: string[] }[] })[];
  configSets?: (string | { title?: string; inputs: Record<string, number | string | boolean> })[];
  items?: Record<number, string | { raw: string; variant?: number }>;
  /** Writes <Slot> directly under <Items> and no <ItemSet>. */
  legacySlots?: Record<string, number>;
  active?: { spec?: number; itemSet?: number; skillSet?: number; configSet?: number };
  root?: string;
  playerStats?: Record<string, number>;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const titleAttr = (t?: string) => (t === undefined ? "" : ` title="${esc(t)}"`);

export function makeBuildXml(o: MakeBuildOptions = {}): string {
  const root = o.root ?? "PathOfBuilding";
  const stats = Object.entries(o.playerStats ?? {})
    .map(([k, v]) => `<PlayerStat stat="${k}" value="${v}"/>`)
    .join("");
  const out: string[] = [`<?xml version="1.0" encoding="UTF-8"?>`, `<${root}>`];
  out.push(`<Build level="90" className="Ranger" ascendClassName="Pathfinder" targetVersion="3_0" mainSocketGroup="1">${stats}</Build>`);

  // Items
  out.push(`<Items activeItemSet="${o.active?.itemSet ?? 1}">`);
  for (const [id, it] of Object.entries(o.items ?? {})) {
    const raw = typeof it === "string" ? it : it.raw;
    const variant = typeof it === "string" || it.variant === undefined ? "" : ` variant="${it.variant}"`;
    out.push(`<Item id="${id}"${variant}>\n${esc(raw)}\n</Item>`);
  }
  if (o.legacySlots) {
    for (const [name, itemId] of Object.entries(o.legacySlots)) out.push(`<Slot name="${esc(name)}" itemId="${itemId}"/>`);
  } else {
    const sets = o.itemSets ?? [{}];
    sets.forEach((s, i) => {
      const spec: ItemSetSpec = typeof s === "string" ? { title: s } : s;
      const slots = Object.entries(spec.slots ?? {})
        .map(([name, itemId]) => `<Slot name="${esc(name)}" itemId="${itemId}"/>`)
        .join("");
      out.push(`<ItemSet id="${i + 1}"${titleAttr(spec.title)} ${spec.weaponSet ? `weaponSet="${spec.weaponSet}"` : `useSecondWeaponSet="${spec.useSecondWeaponSet ? "true" : "false"}"`}>${slots}</ItemSet>`);
    });
  }
  out.push(`</Items>`);

  // Skills
  out.push(`<Skills activeSkillSet="${o.active?.skillSet ?? 1}">`);
  (o.skillSets ?? [{}]).forEach((s, i) => {
    const spec = typeof s === "string" ? { title: s, skills: [] } : { skills: [], ...s };
    const skills = (spec.skills ?? [])
      .map(
        (sk) =>
          `<Skill enabled="true"${sk.slot ? ` slot="${esc(sk.slot)}"` : ""}>${sk.gems
            .map((g) => `<Gem nameSpec="${esc(g)}" level="20" quality="20" enabled="true"/>`)
            .join("")}</Skill>`,
      )
      .join("");
    out.push(`<SkillSet id="${i + 1}"${titleAttr(spec.title)}>${skills}</SkillSet>`);
  });
  out.push(`</Skills>`);

  // Tree
  out.push(`<Tree activeSpec="${o.active?.spec ?? 1}">`);
  for (const s of o.specs ?? [{}]) {
    const spec = typeof s === "string" ? { title: s } : s;
    const nodes = (spec as { nodes?: number[] }).nodes ?? [1, 2, 3];
    const mastery = ((spec as { mastery?: [number, number][] }).mastery ?? []).map(([a, b]) => `{${a},${b}}`).join(",");
    const sockets = Object.entries((spec as { jewels?: Record<number, number> }).jewels ?? {})
      .map(([node, item]) => `<Socket nodeId="${node}" itemId="${item}"/>`)
      .join("");
    out.push(
      `<Spec${titleAttr(spec.title)} treeVersion="3_25" classId="2" ascendClassId="3" nodes="${nodes.join(",")}" masteryEffects="${mastery}"><URL>https://www.pathofexile.com/passive-skill-tree/AAAA</URL><Sockets>${sockets}</Sockets></Spec>`,
    );
  }
  out.push(`</Tree>`);

  // Config
  out.push(`<Config activeConfigSet="${o.active?.configSet ?? 1}">`);
  (o.configSets ?? [{}]).forEach((c, i) => {
    const spec = typeof c === "string" ? { title: c, inputs: {} } : { inputs: {}, ...c };
    const inputs = Object.entries(spec.inputs ?? {})
      .map(([name, v]) => `<Input name="${esc(name)}" ${typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : "string"}="${esc(String(v))}"/>`)
      .join("");
    out.push(`<ConfigSet id="${i + 1}"${titleAttr(spec.title)}>${inputs}</ConfigSet>`);
  });
  out.push(`</Config>`);

  out.push(`</${root}>`);
  return out.join("\n");
}

export const RARE_RING = `Rarity: RARE
Storm Loop
Two-Stone Ring
Unique ID: abc123
Item Level: 84
LevelReq: 64
Implicits: 1
{tags:resistance}+14% to Fire and Cold Resistances
+72 to maximum Life
{fractured}+38% to Lightning Resistance
+24% to Chaos Resistance
{crafted}+21 to Intelligence`;

export const LEGION_SWORD = `Rarity: RARE
Viper Fang
Legion Sword
Item Level: 84
Quality: 20
Sockets: G-G-R
LevelReq: 62
Implicits: 1
40% increased Global Accuracy Rating
Adds 37 to 68 Chaos Damage
142% increased Physical Damage
Adds 14 to 28 Physical Damage
18% increased Attack Speed`;

export const GOLDRIM = `Rarity: UNIQUE
Goldrim
Leather Cap
Variant: Pre 3.0.0
Variant: Current
Selected Variant: 2
Implicits: 0
+(30-50) to Evasion Rating
10% increased Rarity of Items found
{variant:1}+(20-30)% to all Elemental Resistances
{variant:2}{range:0.6}+(30-40)% to all Elemental Resistances
Reflects 4 Physical Damage to Melee Attackers`;
