import { BuildImportError } from "../errors.js";
import { itemNote } from "./buildFile.js";
import { findClass, findGem, gemSlug, guideData, isGemSlug, nameFromSlug } from "./data.js";
import { WEAPON_SETS, type GuideBuild, type GuideItem, type GuideVariant } from "./model.js";

/**
 * Turns a guide (any source) into Path of Building (PoE2) build XML, so everything downstream
 * (loadouts, item targets, the PoB engine) treats it like any other PoB build. Each variant is
 * one tree spec, item set and skill set with the same title: PoB pairs them into a loadout.
 *
 * Uniques are written with their name and base only and marked with poessentialUnique="1":
 * the PoB bridge fills in their mods from PoB's own unique list when it loads the build.
 *
 * A variant's levelling order (Maxroll's Leveling Path) goes on its <Spec> as
 * poessentialOrder="…": Path of Building ignores the attribute, the tree view reads it.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** Guide text comes from web pages: no control characters, one line, bounded. */
const line = (s: string, max = 300) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
/**
 * A mod line for PoB. Guides that list stats without values ("# to maximum Life", a Build Planner
 * stat priority) mean "any amount": PoB reads "#" as a number it must have and stops loading the
 * whole build, so it becomes 1 (the item check then asks for the stat at any value).
 */
const modLine = (s: string) => fillPlaceholders(line(s));
const fillPlaceholders = (s: string) => s.replace(/^#(%?) to /, "+#$1 to ").replace(/#/g, "1");

/** PoB item text for a guide item. */
export function itemText(item: GuideItem): string {
  const d = guideData();
  const unique = item.rarity === "UNIQUE";
  const base = line(item.base ?? (unique && item.name ? d.uniqueBases[item.name] : undefined) ?? item.name ?? "Item");
  const name = line(item.name ?? base);
  const lines = [`Rarity: ${item.rarity}`, name];
  if (item.rarity !== "NORMAL" && item.rarity !== "MAGIC") lines.push(base);
  else lines[1] = base;
  lines.push(`Item Level: ${item.itemLevel ?? 82}`);
  if (item.sockets) lines.push(`Sockets: ${Array.from({ length: Math.min(item.sockets, 6) }, () => "S").join(" ")}`);
  if (unique) {
    // Mods come from PoB's unique list (see the bridge); none here.
    lines.push("Implicits: 0");
    return lines.join("\n");
  }
  const enchants = (item.enchants ?? []).map((e) => `{enchant}${modLine(e)}`);
  // Guides usually list explicit mods only: the base's own implicits come from game data.
  const implicits = (item.implicits ?? d.implicits[base] ?? []).map((m) => modLine(m));
  lines.push(`Implicits: ${enchants.length + implicits.length}`, ...enchants, ...implicits, ...item.explicits.map((m) => modLine(m)));
  return lines.join("\n");
}

function classInfo(g: GuideBuild) {
  const c = findClass(g.ascendancy, g.className);
  if (!c) throw new BuildImportError("NOT_A_BUILD", `This guide's class (${g.ascendancy ?? g.className ?? "none"}) isn't one PoEssential knows. The game data may be out of date.`);
  return c;
}

type Attr = "str" | "dex" | "int";

/**
 * Each variant's attribute passives (allocated ones only), each set to Str, Dex or Int. Guides
 * often pick for some variants or passives only (a guide author sets the endgame tree, not every
 * levelling step), so a passive the variant leaves open takes its pick from the nearest variant
 * that has one (a later one on a tie). One no variant picks goes to the class's main attribute.
 */
export function resolveAttributes(variants: { nodes: number[]; attributes?: GuideVariant["attributes"] }[], attributeNodes: Set<number>, main: Attr): Record<Attr, number[]>[] {
  const picks = variants.map((v) => {
    const m = new Map<number, Attr>();
    for (const k of ["str", "dex", "int"] as const) for (const n of v.attributes?.[k] ?? []) m.set(n, k);
    return m;
  });
  return variants.map((v, i) => {
    const out: Record<Attr, number[]> = { str: [], dex: [], int: [] };
    for (const n of v.nodes) {
      if (!attributeNodes.has(n) && !picks[i]!.has(n)) continue;
      let k = picks[i]!.get(n);
      for (let d = 1; !k && d < variants.length; d++) k = picks[i + d]?.get(n) ?? picks[i - d]?.get(n);
      out[k ?? main].push(n);
    }
    return out;
  });
}

/** PoB (PoE2) build XML for a guide; variants stay in the guide's order. */
export function guideToPobXml(g: GuideBuild): string {
  if (!g.variants.length) throw new BuildImportError("NOT_A_BUILD", "That guide has no gear, skills or passives PoEssential can use.");
  const d = guideData();
  const cls = classInfo(g);
  const jewelSlots = new Set(d.jewelSlots);
  const nodesOf = (v: GuideVariant) => [...new Set([...v.passives, ...WEAPON_SETS.flatMap((n) => v[`weaponSet${n}`] ?? [])])];
  const attributes = resolveAttributes(
    g.variants.map((v) => ({ nodes: nodesOf(v), attributes: v.attributes })),
    new Set(d.attributeNodes),
    d.mainAttribute[cls.className] ?? "str",
  );
  const items: string[] = [];
  const specs: string[] = [];
  const itemSets: string[] = [];
  const skillSets: string[] = [];
  let itemId = 0;
  // Titles must be unique: PoB pairs sets by title.
  const seen = new Map<string, number>();
  const titleOf = (v: GuideVariant) => {
    const base = line(v.title, 80) || "Default";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  };

  g.variants.forEach((v, i) => {
    const title = titleOf(v);
    // Items.
    const slots: string[] = [];
    for (const it of v.items) {
      itemId++;
      const mark = it.rarity === "UNIQUE" ? ' poessentialUnique="1"' : "";
      items.push(`<Item id="${itemId}"${mark}>\n${esc(itemText(it))}\n</Item>`);
      slots.push(`<Slot name="${esc(it.slot)}" itemId="${itemId}"/>`);
    }
    // Jewels in tree sockets; allocated sockets without one still need an entry (PoB2 requires it).
    const sockets: string[] = [];
    const filled = new Set<number>();
    for (const j of v.jewels ?? []) {
      itemId++;
      items.push(`<Item id="${itemId}">\n${esc(itemText(j.item))}\n</Item>`);
      sockets.push(`<Socket nodeId="${j.node}" itemId="${itemId}"/>`);
      filled.add(j.node);
    }
    const nodes = nodesOf(v);
    for (const n of nodes) if (jewelSlots.has(n) && !filled.has(n)) sockets.push(`<Socket nodeId="${n}" itemId="0"/>`);
    itemSets.push(`<ItemSet id="${i + 1}" title="${esc(title)}" useSecondWeaponSet="false">\n${slots.join("\n")}\n</ItemSet>`);

    // <WeaponSet1/2/3 nodes="…">: PoB allocates those passives to that weapon set only.
    const weaponSets = WEAPON_SETS.map((n) => ({ n, list: v[`weaponSet${n}`] }))
      .filter((w) => w.list?.length)
      .map((w) => `<WeaponSet${w.n} nodes="${w.list!.join(",")}"/>`);
    const a = attributes[i]!;
    const taken = new Set(nodes);
    const order = [...new Set(v.levelingOrder ?? [])].filter((n) => taken.has(n));
    const orderAttr = order.length > 1 ? ` poessentialOrder="${order.join(",")}"` : "";
    specs.push(
      `<Spec title="${esc(title)}" treeVersion="${d.treeVersion}" classInternalId="${cls.integerId}" ascendancyInternalId="${esc(cls.ascendancy?.internalId ?? "")}" secondaryAscendClassId="0" nodes="${nodes.join(",")}"${orderAttr} masteryEffects="">\n` +
        `${weaponSets.join("\n")}\n<Sockets>${sockets.join("")}</Sockets>\n` +
        `<Overrides><AttributeOverride strNodes="${a.str.join(",")}" dexNodes="${a.dex.join(",")}" intNodes="${a.int.join(",")}"/></Overrides>\n</Spec>`,
    );

    // Skills.
    const skills = v.skills
      .filter((s) => s.gems.length)
      .map((s) => {
        const gems = s.gems.map((gem) => {
          const known = findGem(gem.ref);
          const attrs = known
            ? `gemId="${esc(known.gameId)}" skillId="${esc(known.skillId)}" nameSpec="${esc(known.name)}"`
            : // Not in PoB's gem list yet (a gem newer than the approved PoB): its name, readable.
              `nameSpec="${esc(line(gem.name ?? nameFromSlug(gem.ref), 100))}"`;
          return `<Gem ${attrs} level="${gem.level ?? 20}" quality="${gem.quality ?? 0}" enabled="true"/>`;
        });
        const first = s.gems[0]!;
        const label = s.label ?? findGem(first.ref)?.name ?? first.name ?? nameFromSlug(first.ref);
        return `<Skill enabled="${s.enabled === false ? "false" : "true"}" label="${esc(line(label, 100))}" mainActiveSkill="1" mainActiveSkillCalcs="1">\n${gems.join("\n")}\n</Skill>`;
      });
    skillSets.push(`<SkillSet id="${i + 1}" title="${esc(title)}">\n${skills.join("\n")}\n</SkillSet>`);
  });

  const level = Math.max(1, Math.min(100, Math.round(g.variants.at(-1)?.level ?? 90)));
  const notes = [g.name, g.author ? `by ${g.author}` : "", g.link ?? "", `Imported by PoEssential from ${g.source}.`, g.notes ?? ""].filter(Boolean).join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<PathOfBuilding2>",
    `<Build level="${level}" targetVersion="0_1" className="${esc(cls.className)}" ascendClassName="${esc(cls.ascendancy?.name ?? "None")}" mainSocketGroup="1" viewMode="ITEMS">`,
    "</Build>",
    `<Skills activeSkillSet="1" sortGemsByDPS="true" defaultGemLevel="normalMaximum" defaultGemQuality="0">\n${skillSets.join("\n")}\n</Skills>`,
    `<Tree activeSpec="1">\n${specs.join("\n")}\n</Tree>`,
    `<Items activeItemSet="1">\n${items.join("\n")}\n${itemSets.join("\n")}\n</Items>`,
    `<Notes>${esc(notes.slice(0, 20_000))}</Notes>`,
    "<Config/>",
    "</PathOfBuilding2>",
  ].join("\n");
}

/**
 * Guides are converted once, when imported, and saved as PoB XML. Before 0.6.2 Mobalytics' new gem
 * slugs ("brutality-ii") went into that XML as the gem's name, with no gem id, so Path of Building
 * didn't know the gem and the app showed the slug. Gems our data didn't know yet when the guide
 * was imported ("Sword Slash" before PoB-PoE2 0.26, "Living Lightning", now "Living Lightning I")
 * went in by name alone too. This rewrites those gems (and slug skill labels) the way an import
 * does now; anything else is returned unchanged. Only PoEssential's own guide XML is touched: Path
 * of Building writes a gemId on every gem it knows.
 */
export function repairGuideXml(xml: string): string {
  if (!xml.startsWith('<?xml') || !xml.includes("<PathOfBuilding2>") || !xml.includes("Imported by PoEssential from")) return xml;
  const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];
  // Skill labels kept the page's own names ("Ruzhan's Trap"), which a slug alone can't spell.
  const named = new Map<string, string>();
  for (const m of xml.matchAll(/<Skill [^<>]*?label="([^"]*)"/g)) if (m[1] && !isGemSlug(m[1])) named.set(gemSlug(m[1]), m[1]);
  const nameOf = (slug: string) => named.get(slug) ?? nameFromSlug(slug);
  const gems = xml.replace(/<Gem ([^<>]*)\/>/g, (whole, attrs: string) => {
    const nameSpec = attr(attrs, "nameSpec");
    if (attr(attrs, "gemId") !== undefined || !nameSpec) return whole;
    const slug = isGemSlug(nameSpec);
    const known = findGem(slug ? nameSpec : unesc(nameSpec));
    if (!known && !slug) return whole;
    const named = known
      ? `gemId="${esc(known.gameId)}" skillId="${esc(known.skillId)}" nameSpec="${esc(known.name)}"`
      : `nameSpec="${nameOf(nameSpec)}"`;
    return `<Gem ${attrs.replace(`nameSpec="${nameSpec}"`, named)}/>`;
  });
  const skills = gems.replace(/<Skill ([^<>]*)>/g, (whole, attrs: string) => {
    const label = attr(attrs, "label");
    if (!label || !isGemSlug(label)) return whole;
    return `<Skill ${attrs.replace(`label="${label}"`, `label="${findGem(label) ? esc(findGem(label)!.name) : nameOf(label)}"`)}>`;
  });
  return skills.replace(/<Item id="(\d+)">\n([\s\S]*?)\n<\/Item>/g, (whole, id: string, body: string) => {
    const fixed = repairItemText(unesc(body));
    return fixed === undefined ? whole : `<Item id="${id}">\n${esc(fixed)}\n</Item>`;
  });
}

/**
 * Before 0.9.4 Build Planner notes went into items as written: the game's markup
 * ("<b>{<m>{Stat Priority}}"), headings, "(Dex/Int Base)" in the base name and stats without
 * values ("# to maximum Life"), which stop Path of Building loading the build at all. Such an
 * item is made again from its note, the way an import does now; one with only "#" in its mods
 * gets 1 there (see modLine). Anything else: undefined (unchanged).
 */
function repairItemText(text: string): string | undefined {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^Implicits: \d+$/.test(l));
  if (at < 0 || !/^Rarity: (RARE|NORMAL|MAGIC)$/.test(lines[0] ?? "")) return undefined;
  const head = lines.slice(1, at).filter((l) => !/^(Item Level|Sockets|Quality|LevelReq):/.test(l));
  const mods = lines.slice(at + 1);
  if (head.some((l) => /[<>{}]/.test(l)) || mods.some((l) => /[<>{}]/.test(l))) {
    const implicitCount = Number(lines[at]!.slice("Implicits: ".length));
    // Numbers were taken off every line but the first then: keep every line that isn't a heading.
    const note = itemNote([head.at(-1) ?? "", ...mods.slice(implicitCount)].join("\n"), { numberedOnly: false });
    if (!note) return undefined;
    return itemText({ slot: "", rarity: note.explicits.length ? "RARE" : "NORMAL", base: note.base, explicits: note.explicits });
  }
  if (!mods.some((l) => l.includes("#"))) return undefined;
  return [...lines.slice(0, at + 1), ...mods.map(fillPlaceholders)].join("\n");
}
