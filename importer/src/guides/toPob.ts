import { BuildImportError } from "../errors.js";
import { MAX_ITEM_TEXT } from "../item.js";
import { MAX_XML_CHARS } from "../xmltree.js";
import { itemNote } from "./buildFile.js";
import { findClass, findGem, gemSlug, guideData, isGemSlug, listedOptions, nameFromSlug, optionsOf } from "./data.js";
import { runeEffects } from "./runes.js";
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
 * poessentialOrder="…": Path of Building ignores the attribute, the tree view reads it. The same
 * goes for poessentialLevels="6-14" (a stage's character levels) and, on an <Item>,
 * poessentialNice="2,4": the explicit mods, by position, that its author doesn't rank as needed.
 * The author's notes on each stage go in a section of their own, <PoEssentialNotes>.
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
const modLine = (s: string) => line(s).replace(/^#(%?) to /, "+#$1 to ").replace(/#/g, "1");

/** A guide item's explicit mods in the order its text lists them. */
const explicitMods = (item: GuideItem) => [...(item.fractured ?? []), ...item.explicits, ...(item.crafted ?? []), ...(item.desecrated ?? [])];

/** Which of them are only nice to have, as positions from 1. */
function nicePositions(item: GuideItem): string {
  const nice = new Set(item.nice ?? []);
  return explicitMods(item).flatMap((m, i) => (nice.has(m) ? [i + 1] : [])).join(",");
}

/** PoB item text for a guide item. */
export function itemText(item: GuideItem): string {
  const d = guideData();
  const unique = item.rarity === "UNIQUE";
  const base = line(item.base ?? (unique && item.name && Object.hasOwn(d.uniqueBases, item.name) ? d.uniqueBases[item.name] : undefined) ?? item.name ?? "Item");
  const name = line(item.name ?? base);
  const lines = [`Rarity: ${item.rarity}`, name];
  if (item.rarity !== "NORMAL" && item.rarity !== "MAGIC") lines.push(base);
  else lines[1] = base;
  // Only what the guide says: the hover card shows it, so a made-up level would mislead.
  if (item.itemLevel) lines.push(`Item Level: ${item.itemLevel}`);
  if (item.quality) lines.push(`Quality: ${item.quality}`);
  // Path of Building applies a radius jewel's mods only when it knows the radius. Time-Lost jewels
  // start small; "Upgrades Radius to Medium" is a mod of its own.
  if (/^Time-Lost /.test(base)) lines.push("Radius: Small");
  if (item.sockets) lines.push(`Sockets: ${Array.from({ length: Math.min(item.sockets, 6) }, () => "S").join(" ")}`);
  for (const r of (item.runes ?? []).slice(0, 6)) lines.push(`Rune: ${line(r, 100)}`);
  // As Path of Building writes them: runes, then enchants, then the implicits, all counted as implicits.
  const enchants = [...(item.runeMods ?? runeEffects((item.runes ?? []).slice(0, 6), base)).map((m) => `{enchant}{rune}${modLine(m)}`), ...(item.enchants ?? []).map((e) => `{enchant}${modLine(e)}`)];
  const corrupted = item.corrupted ? ["Corrupted"] : [];
  if (unique) {
    // Mods come from PoB's unique list (see the bridge); only one it doesn't have brings its own.
    const own = (item.implicits ?? []).map((m) => modLine(m));
    lines.push(`Implicits: ${enchants.length + own.length}`, ...enchants, ...own, ...item.explicits.map((m) => modLine(m)), ...corrupted);
    return lines.join("\n");
  }
  // Guides usually list explicit mods only: the base's own implicits come from game data.
  const implicits = (item.implicits ?? (Object.hasOwn(d.implicits, base) ? d.implicits[base] : undefined) ?? []).map((m) => modLine(m));
  lines.push(
    `Implicits: ${enchants.length + implicits.length}`,
    ...enchants,
    ...implicits,
    ...(item.fractured ?? []).map((m) => `{fractured}${modLine(m)}`),
    ...item.explicits.map((m) => modLine(m)),
    ...(item.crafted ?? []).map((m) => `{crafted}${modLine(m)}`),
    ...(item.desecrated ?? []).map((m) => `{desecrated}${modLine(m)}`),
    ...corrupted,
  );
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

/** The options picked on passives that offer several (node -> effect id), as PoB saves them. */
const variantOverrides = (options: Iterable<[number | string, number]>) => [...options].map(([node, option]) => `<VariantOverride nodeId="${node}" effectId="${option}"/>`).join("");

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
    const addItem = (it: GuideItem) => {
      itemId++;
      const nice = nicePositions(it);
      const mark = it.rarity === "UNIQUE" ? ' poessentialUnique="1"' : nice ? ` poessentialNice="${nice}"` : "";
      items.push(`<Item id="${itemId}"${mark}>\n${esc(itemText(it))}\n</Item>`);
    };
    for (const it of v.items) {
      addItem(it);
      slots.push(`<Slot name="${esc(it.slot)}" itemId="${itemId}"/>`);
    }
    // Jewels in tree sockets; allocated sockets without one still need an entry (PoB2 requires it).
    const sockets: string[] = [];
    const filled = new Set<number>();
    for (const j of v.jewels ?? []) {
      addItem(j.item);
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
    const options = Object.entries(v.options ?? {}).filter(([n]) => taken.has(Number(n)));
    const levels = v.levelRange ? ` poessentialLevels="${v.levelRange.min}-${v.levelRange.max ?? ""}"` : "";
    specs.push(
      `<Spec title="${esc(title)}" treeVersion="${d.treeVersion}" classInternalId="${cls.integerId}" ascendancyInternalId="${esc(cls.ascendancy?.internalId ?? "")}" secondaryAscendClassId="0" nodes="${nodes.join(",")}"${orderAttr}${levels} masteryEffects="">\n` +
        `${weaponSets.join("\n")}\n<Sockets>${sockets.join("")}</Sockets>\n` +
        `<Overrides>${variantOverrides(options)}<AttributeOverride strNodes="${a.str.join(",")}" dexNodes="${a.dex.join(",")}" intNodes="${a.int.join(",")}"/></Overrides>\n</Spec>`,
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
        const sets = s.weaponSet ? WEAPON_SETS.map((n) => ` set${n}="${n === s.weaponSet}"`).join("") : "";
        return `<Skill enabled="${s.enabled === false ? "false" : "true"}"${sets} label="${esc(line(label, 100))}" mainActiveSkill="1" mainActiveSkillCalcs="1">\n${gems.join("\n")}\n</Skill>`;
      });
    skillSets.push(`<SkillSet id="${i + 1}" title="${esc(title)}">\n${skills.join("\n")}\n</SkillSet>`);
  });

  // The author's notes, each once with the trees (stages) it's about: a Maxroll profile's notes go
  // for all its stages. Path of Building skips sections it doesn't know.
  const noted = new Map<string, number[]>();
  g.variants.forEach((v, i) => {
    if (!v.notes?.length) return;
    const json = JSON.stringify(v.notes);
    noted.set(json, [...(noted.get(json) ?? []), i + 1]);
  });
  const guideNotes = [...noted].map(([json, trees]) => `<Stage trees="${trees.join(",")}">${esc(json)}</Stage>`);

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
    ...(guideNotes.length ? [`<PoEssentialNotes${g.author ? ` author="${esc(line(g.author, 100))}"` : ""}>\n${guideNotes.join("\n")}\n</PoEssentialNotes>`] : []),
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
/** The text of the build's <Notes> element (PoEssential writes one, near the end), or "". */
function notesOf(xml: string): string {
  const start = xml.lastIndexOf("<Notes>");
  const end = start < 0 ? -1 : xml.indexOf("</Notes>", start);
  return end < 0 ? "" : xml.slice(start + "<Notes>".length, end);
}

/**
 * Before 0.9.48 the option picked on a passive that offers several (Deadeye's Far Shot or Point
 * Blank) was lost, so Path of Building calculated with no pick. Mobalytics' went in as one more
 * passive, which Path of Building doesn't know; Maxroll's as an attribute, by its position (only
 * the first three have one: a later option needs the guide downloaded again).
 */
function repairOptions(xml: string): string {
  const list = (s: string) => s.split(",").filter(Boolean).map(Number);
  return xml
    .split("<Spec ")
    .map((part, i) => {
      const end = i ? part.indexOf("</Spec>") : -1;
      const spec = part.slice(0, Math.max(end, 0));
      if (!spec || spec.includes("<VariantOverride ")) return part;
      const nodes = list(/ nodes="([\d,]*)"/.exec(spec)?.[1] ?? "");
      const picked = listedOptions(nodes);
      const listed = new Set(picked.values());
      const attributes = /<AttributeOverride strNodes="([\d,]*)" dexNodes="([\d,]*)" intNodes="([\d,]*)"\/>/.exec(spec);
      const lists = (attributes?.slice(1) ?? []).map((s, at) =>
        list(s).filter((n) => {
          const option = optionsOf(n)[at];
          if (option !== undefined && !picked.has(n)) picked.set(n, option);
          return !optionsOf(n).length;
        }),
      );
      if (!attributes || !picked.size) return part;
      const [str, dex, int] = lists;
      const fixed = spec
        .replace(/ nodes="[\d,]*"/, () => ` nodes="${nodes.filter((n) => !listed.has(n)).join(",")}"`)
        .replace(attributes[0], () => `${variantOverrides(picked)}<AttributeOverride strNodes="${str}" dexNodes="${dex}" intNodes="${int}"/>`);
      return fixed + part.slice(end);
    })
    .join("<Spec ");
}

export function repairGuideXml(saved: string): string {
  const fixed = repaired(saved);
  // Too long to load again: then it's no guide PoEssential wrote, and it stays as it was.
  return fixed.length > MAX_XML_CHARS ? saved : fixed;
}

function repaired(saved: string): string {
  // Only PoEssential's own guide XML: its root right after the prolog, the marker in its Notes.
  const notes = notesOf(saved);
  if (!/^<\?xml[^>]*\?>\s*<PathOfBuilding2>/.test(saved) || !notes.includes("Imported by PoEssential from")) return saved;
  const xml = repairOptions(saved);
  const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];
  // Skill labels kept the page's own names ("Ruzhan's Trap"), which a slug alone can't spell. An
  // import cuts them to 100 characters; a longer one isn't PoEssential's, and would go into every gem.
  const named = new Map<string, string>();
  for (const m of xml.matchAll(/<Skill [^<>]*?label="([^"]*)"/g)) if (m[1] && m[1].length <= 200 && !isGemSlug(m[1])) named.set(gemSlug(m[1]), m[1]);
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
    // Replaced by a function here and below: "$'" in a name would copy the rest of the tag.
    return `<Gem ${attrs.replace(`nameSpec="${nameSpec}"`, () => named)}/>`;
  });
  const skills = gems.replace(/<Skill ([^<>]*)>/g, (whole, attrs: string) => {
    const label = attr(attrs, "label");
    if (!label || !isGemSlug(label)) return whole;
    return `<Skill ${attrs.replace(`label="${label}"`, () => `label="${findGem(label) ? esc(findGem(label)!.name) : nameOf(label)}"`)}>`;
  });
  const itemsOnly = (edit: (body: string) => string) => (s: string) => s.replace(/(<Item id="\d+"[^<>]*>)([^<]*)<\/Item>/g, (_m, head: string, body: string) => `${head}${edit(body)}</Item>`);
  // Before 0.9.27 Maxroll's "(30-20)% reduced" went in as "-30% reduced", which means the opposite.
  if (notes.includes("Imported by PoEssential from Maxroll")) return itemsOnly((b) => b.replace(/^-(\d+(?:\.\d+)?% (?:reduced|less) )/gm, "$1"))(skills);
  // Before 0.9.27 every item of a Mobalytics guide or Build Planner file got a made-up level 82.
  // Mobalytics' own levels are read since 0.9.39: a guide with 82 on some items only has real ones.
  const planner = notes.includes("Imported by PoEssential from Build Planner file");
  const count = (re: RegExp) => skills.match(re)?.length ?? 0;
  const madeUp = planner || count(/^Item Level: 82$/gm) === count(/<Item id="/g);
  const levels = madeUp ? itemsOnly((b) => b.replace(/^Item Level: 82\n/m, ""))(skills) : skills;
  if (!planner) return levels;
  // Before 0.9.5 Build Planner notes went into items as written (markup, headings, "(Dex/Int
  // Base)", stats without values), which stops PoB loading the build: make such items again.
  // Item bodies are XML-escaped, so a body never holds "<": [^<]* keeps this linear (a lazy
  // [\s\S]*? was quadratic on many unclosed <Item> tags, security audit 2026-12-19).
  return levels.replace(/<Item id="(\d+)">\n([^<]*)\n<\/Item>/g, (whole, id: string, body: string) => {
    if (body.length > MAX_ITEM_TEXT) return whole;
    const lines = unesc(body).split("\n");
    // Rarity, name, [base], Implicits: n, the implicits, then the note's mods.
    const at = lines.findIndex((l) => l.startsWith("Implicits: "));
    const mods = lines.slice(at + 1 + Number(lines[at]?.slice("Implicits: ".length)));
    if (at < 2 || !lines.slice(1).some((l) => /[<>{}#]/.test(l))) return whole;
    const note = itemNote([lines[at - 1]!, ...mods].join("\n"));
    if (!note) return whole;
    return `<Item id="${id}">\n${esc(itemText({ slot: "", rarity: note.explicits.length ? "RARE" : "NORMAL", base: note.base, explicits: note.explicits }))}\n</Item>`;
  });
}
