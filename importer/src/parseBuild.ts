import { BuildImportError, type ImportWarning } from "./errors.js";
import { currentGame } from "./game.js";
import { currentUniqueName } from "./guides/data.js";
import { readNotes } from "./guides/notes.js";
import { parseItemText } from "./item.js";
import { resolveLoadouts } from "./loadouts.js";
import type {
  ParsedItem,
  ConfigValue,
  PobBuild,
  PobConfigSet,
  PobItem,
  PobItemSet,
  PobSkill,
  PobSkillSet,
  PobSlot,
  PobTreeSpec,
} from "./model.js";
import { boolAttr, child, childrenNamed, intAttr, parseXml, type XmlElement } from "./xmltree.js";

/** Parses PoB build XML (as decoded from a share code or saved by PoB) into a PobBuild. */
export function parseBuildXml(xml: string): PobBuild {
  const root = parseXml(xml);
  // PoE1's Path of Building saves <PathOfBuilding>, PoE2's saves <PathOfBuilding2>.
  const poe2 = currentGame() === "poe2";
  if (root.name === "PathOfBuilding2" && !poe2) {
    throw new BuildImportError("NOT_A_BUILD", "This is a Path of Exile 2 build. Switch PoEssential to Path of Exile 2 (tray icon > Switch to Path of Exile 2) to use it.");
  }
  if (root.name === "PathOfBuilding" && poe2) {
    throw new BuildImportError("NOT_A_BUILD", "This is a Path of Exile 1 build. Switch PoEssential to Path of Exile (tray icon > Switch to Path of Exile) to use it.");
  }
  if (root.name !== "PathOfBuilding" && root.name !== "PathOfBuilding2") {
    throw new BuildImportError("NOT_A_BUILD", `This XML isn't a Path of Building build (root element <${root.name}>).`);
  }
  const warnings: ImportWarning[] = [];

  const buildEl = child(root, "Build");
  const meta: PobBuild["meta"] = {};
  const playerStats: Record<string, number> = {};
  if (buildEl) {
    meta.level = intAttr(buildEl, "level");
    meta.className = buildEl.attrs.className;
    // PoB writes "None" for a character that hasn't picked an ascendancy.
    if (buildEl.attrs.ascendClassName && buildEl.attrs.ascendClassName !== "None") meta.ascendClassName = buildEl.attrs.ascendClassName;
    meta.bandit = buildEl.attrs.bandit;
    meta.pantheonMajorGod = buildEl.attrs.pantheonMajorGod;
    meta.pantheonMinorGod = buildEl.attrs.pantheonMinorGod;
    meta.mainSocketGroup = intAttr(buildEl, "mainSocketGroup");
    meta.targetVersion = buildEl.attrs.targetVersion;
    for (const ps of childrenNamed(buildEl, "PlayerStat")) {
      const stat = ps.attrs.stat;
      const value = Number(ps.attrs.value);
      if (stat && Number.isFinite(value)) playerStats[stat] = value;
    }
  }

  const notesEl = child(root, "Notes");
  const notes = notesEl ? notesEl.text.trim() || undefined : undefined;

  const { items, itemSets, activeItemSetId } = parseItems(child(root, "Items"), warnings);
  const { skillSets, activeSkillSetId } = parseSkills(child(root, "Skills"));
  const { treeSpecs, activeSpecIndex } = parseTree(child(root, "Tree"), warnings);
  const { configSets, activeConfigSetId } = parseConfig(child(root, "Config"));
  const guideNotesEl = child(root, "PoEssentialNotes");
  const guideAuthor = guideNotesEl?.attrs.author?.trim().slice(0, 100) || undefined;
  for (const el of guideNotesEl ? childrenNamed(guideNotesEl, "Stage").slice(0, 60) : []) {
    const said = readNotes(el.text);
    if (said) for (const n of el.attrs.trees?.match(/\d+/g) ?? []) if (treeSpecs[Number(n) - 1]) treeSpecs[Number(n) - 1]!.guideNotes = said;
  }

  const base = {
    meta,
    playerStats,
    items,
    itemSets,
    activeItemSetId,
    skillSets,
    activeSkillSetId,
    treeSpecs,
    activeSpecIndex,
    configSets,
    activeConfigSetId,
    ...(guideAuthor ? { guideAuthor } : {}),
    notes,
  };
  const resolved = resolveLoadouts(base);
  return {
    ...base,
    loadouts: resolved.loadouts,
    activeLoadoutKey: resolved.activeLoadoutKey,
    warnings: [...warnings, ...resolved.warnings],
  };
}

function cleanItemText(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join("\n");
}

function parseSlot(el: XmlElement): PobSlot | null {
  const name = el.attrs.name;
  const itemId = intAttr(el, "itemId") ?? 0;
  if (!name || itemId <= 0) return null;
  const slot: PobSlot = { name, itemId };
  if (el.attrs.active !== undefined) slot.active = el.attrs.active === "true";
  if (el.attrs.itemPbURL) slot.itemPbURL = el.attrs.itemPbURL;
  return slot;
}

/** PoB-PoE2 0.25+ writes weaponSet="1|2|3" (PoE2 1.0's third set); older PoB useSecondWeaponSet="true". */
function weaponSetAttrs(el: XmlElement): Pick<PobItemSet, "weaponSet" | "useSecondWeaponSet"> {
  const n = intAttr(el, "weaponSet");
  const weaponSet = n === 1 || n === 2 || n === 3 ? n : boolAttr(el, "useSecondWeaponSet", false) ? 2 : 1;
  return { weaponSet, useSecondWeaponSet: weaponSet === 2 };
}

/** The explicit mods a guide's author doesn't rank as needed (poessentialNice: positions from 1). */
function markNice(item: ParsedItem, raw: string | undefined): void {
  if (!raw) return;
  const at = new Set((raw.match(/\d+/g) ?? []).slice(0, 40).map(Number));
  item.mods.filter((m) => m.section === "explicit").forEach((m, i) => {
    if (at.has(i + 1)) m.nice = true;
  });
}

function parseItems(itemsEl: XmlElement | undefined, warnings: ImportWarning[]) {
  const items: Record<number, PobItem> = {};
  const itemSets: PobItemSet[] = [];
  if (!itemsEl) {
    itemSets.push({ id: 1, title: "Default", weaponSet: 1, useSecondWeaponSet: false, slots: {} });
    return { items, itemSets, activeItemSetId: 1 };
  }

  for (const el of childrenNamed(itemsEl, "Item")) {
    const id = intAttr(el, "id");
    if (id === undefined) continue;
    const raw = cleanItemText(el.text);
    const item: PobItem = {
      id,
      raw,
      modRanges: childrenNamed(el, "ModRange")
        .map((m) => ({ id: intAttr(m, "id") ?? 0, range: Number(m.attrs.range) }))
        .filter((m) => m.id > 0 && Number.isFinite(m.range)),
      parsed: null,
    };
    const variant = intAttr(el, "variant");
    if (variant !== undefined) item.variant = variant;
    const variantAlt = intAttr(el, "variantAlt");
    if (variantAlt !== undefined) item.variantAlt = variantAlt;
    try {
      item.parsed = parseItemText(raw);
      if (item.variant !== undefined) item.parsed.selectedVariant = item.variant;
      if (item.parsed.rarity === "UNIQUE") item.parsed.name = currentUniqueName(item.parsed.name);
      markNice(item.parsed, el.attrs.poessentialNice);
    } catch (err) {
      item.parseError = err instanceof Error ? err.message : String(err);
      warnings.push({ code: "ITEM_PARSE_FAILED", message: "One of the guide's items couldn't be read, so it isn't checked.", detail: `Item ${id}: ${item.parseError}` });
    }
    items[id] = item;
  }

  const setEls = childrenNamed(itemsEl, "ItemSet");
  if (setEls.length > 0) {
    for (const el of setEls) {
      const id = intAttr(el, "id") ?? itemSets.length + 1;
      const slots: Record<string, PobSlot> = {};
      for (const s of childrenNamed(el, "Slot")) {
        const slot = parseSlot(s);
        if (slot) slots[slot.name] = slot;
      }
      itemSets.push({
        id,
        title: el.attrs.title || "Default",
        ...weaponSetAttrs(el),
        slots,
      });
    }
  } else {
    // Legacy builds: <Slot> elements directly under <Items>, one implicit set.
    const slots: Record<string, PobSlot> = {};
    for (const s of childrenNamed(itemsEl, "Slot")) {
      const slot = parseSlot(s);
      if (slot) slots[slot.name] = slot;
    }
    itemSets.push({
      id: 1,
      title: "Default",
      ...weaponSetAttrs(itemsEl),
      slots,
    });
  }

  for (const set of itemSets) {
    for (const slot of Object.values(set.slots)) {
      if (!items[slot.itemId]) {
        warnings.push({
          code: "ITEM_MISSING",
          message: `The "${set.title}" gear has nothing in ${slot.name}: the guide points to an item it doesn't include.`,
          detail: `Item set "${set.title}" puts item ${slot.itemId} in ${slot.name}, but that item isn't in the build.`,
        });
      }
    }
  }

  const wanted = intAttr(itemsEl, "activeItemSet");
  const activeItemSetId = itemSets.some((s) => s.id === wanted) ? wanted! : itemSets[0]!.id;
  return { items, itemSets, activeItemSetId };
}

/** PoE2: the one weapon set a skill is used with ("set1" to "set3"); nothing when it works with several. */
function onlyWeaponSet(el: XmlElement): Pick<PobSkill, "weaponSet"> {
  if (el.attrs.set1 === undefined) return {};
  const on = ([1, 2, 3] as const).filter((n) => boolAttr(el, `set${n}`, false));
  return on.length === 1 ? { weaponSet: on[0]! } : {};
}

function parseSkill(el: XmlElement): PobSkill {
  return {
    slot: el.attrs.slot || undefined,
    label: el.attrs.label || undefined,
    enabled: boolAttr(el, "enabled", true),
    includeInFullDPS: boolAttr(el, "includeInFullDPS", false),
    mainActiveSkill: intAttr(el, "mainActiveSkill"),
    ...onlyWeaponSet(el),
    source: el.attrs.source || undefined,
    gems: childrenNamed(el, "Gem").map((g) => ({
      nameSpec: g.attrs.nameSpec ?? "",
      skillId: g.attrs.skillId || undefined,
      gemId: g.attrs.gemId || undefined,
      level: intAttr(g, "level"),
      quality: intAttr(g, "quality"),
      enabled: boolAttr(g, "enabled", true),
    })),
  };
}

function parseSkills(skillsEl: XmlElement | undefined) {
  const skillSets: PobSkillSet[] = [];
  if (skillsEl) {
    const setEls = childrenNamed(skillsEl, "SkillSet");
    if (setEls.length > 0) {
      for (const el of setEls) {
        skillSets.push({
          id: intAttr(el, "id") ?? skillSets.length + 1,
          title: el.attrs.title || "Default",
          skills: childrenNamed(el, "Skill").map(parseSkill),
        });
      }
    } else {
      skillSets.push({ id: 1, title: "Default", skills: childrenNamed(skillsEl, "Skill").map(parseSkill) });
    }
  }
  if (skillSets.length === 0) skillSets.push({ id: 1, title: "Default", skills: [] });
  const wanted = skillsEl ? intAttr(skillsEl, "activeSkillSet") : undefined;
  const activeSkillSetId = skillSets.some((s) => s.id === wanted) ? wanted! : skillSets[0]!.id;
  return { skillSets, activeSkillSetId };
}

/** A guide's levelling order (poessentialOrder): the spec's own passives only, each once. */
function levelingOrder(raw: string | undefined, nodes: number[]): number[] | undefined {
  if (!raw) return undefined;
  const taken = new Set(nodes);
  const order = [...new Set((raw.match(/\d+/g) ?? []).slice(0, 2000).map(Number))].filter((n) => taken.has(n));
  return order.length > 1 ? order : undefined;
}

function parseTree(treeEl: XmlElement | undefined, warnings: ImportWarning[]) {
  const treeSpecs: PobTreeSpec[] = [];
  for (const [i, el] of (treeEl ? childrenNamed(treeEl, "Spec") : []).entries()) {
    const jewels: Record<number, number> = {};
    const socketsEl = child(el, "Sockets");
    for (const s of socketsEl ? childrenNamed(socketsEl, "Socket") : []) {
      const nodeId = intAttr(s, "nodeId");
      const itemId = intAttr(s, "itemId");
      // PoB skips sockets saved with itemId 0.
      if (nodeId !== undefined && itemId !== undefined && itemId > 0) jewels[nodeId] = itemId;
    }
    const spec: PobTreeSpec = {
      index: i + 1,
      title: el.attrs.title || "Default",
      treeVersion: el.attrs.treeVersion,
      classId: intAttr(el, "classId"),
      ascendClassId: intAttr(el, "ascendClassId"),
      classInternalId: intAttr(el, "classInternalId"),
      ascendancyInternalId: el.attrs.ascendancyInternalId,
      secondaryAscendClassId: intAttr(el, "secondaryAscendClassId"),
      nodes: (el.attrs.nodes?.match(/\d+/g) ?? []).map(Number),
      masteryEffects: [...(el.attrs.masteryEffects ?? "").matchAll(/\{(\d+),(\d+)\}/g)].map(
        (m) => [Number(m[1]), Number(m[2])] as [number, number],
      ),
      jewels,
      url: child(el, "URL")?.text.trim() || undefined,
    };
    const order = levelingOrder(el.attrs.poessentialOrder, spec.nodes);
    if (order) spec.levelingOrder = order;
    const levels = /^(\d{1,3})-(\d{0,3})$/.exec(el.attrs.poessentialLevels ?? "");
    if (levels) spec.levelRange = { min: Number(levels[1]), ...(levels[2] ? { max: Number(levels[2]) } : {}) };
    // PoB reads the class either way: classId/ascendClassId, or PoE2's classInternalId/ascendancyInternalId.
    const hasClass = spec.classId !== undefined || spec.classInternalId !== undefined;
    const hasAscendancy = spec.ascendClassId !== undefined || spec.ascendancyInternalId !== undefined;
    if (spec.nodes.length > 0 && (!hasClass || !hasAscendancy)) {
      warnings.push({
        code: "SPEC_MISSING_CLASS",
        message: `The "${spec.title}" passive tree doesn't say which class it's for, so Path of Building may not load it.`,
        detail: `Passive tree "${spec.title}" has nodes but no classId/ascendClassId (or classInternalId/ascendancyInternalId).`,
      });
    }
    treeSpecs.push(spec);
  }
  if (treeSpecs.length === 0) {
    treeSpecs.push({ index: 1, title: "Default", nodes: [], masteryEffects: [], jewels: {} });
  }
  const wanted = treeEl ? intAttr(treeEl, "activeSpec") : undefined;
  const activeSpecIndex = wanted && wanted >= 1 && wanted <= treeSpecs.length ? wanted : 1;
  return { treeSpecs, activeSpecIndex };
}

function readInputs(el: XmlElement, name: string): Record<string, ConfigValue> {
  const out: Record<string, ConfigValue> = {};
  for (const input of childrenNamed(el, name)) {
    const key = input.attrs.name;
    if (!key) continue;
    if (input.attrs.number !== undefined) out[key] = Number(input.attrs.number);
    else if (input.attrs.boolean !== undefined) out[key] = input.attrs.boolean === "true";
    else if (input.attrs.string !== undefined) out[key] = input.attrs.string;
  }
  return out;
}

function parseConfig(configEl: XmlElement | undefined) {
  const configSets: PobConfigSet[] = [];
  if (configEl) {
    const setEls = childrenNamed(configEl, "ConfigSet");
    if (setEls.length > 0) {
      for (const el of setEls) {
        configSets.push({
          id: intAttr(el, "id") ?? configSets.length + 1,
          title: el.attrs.title || "Default",
          inputs: readInputs(el, "Input"),
          placeholders: readInputs(el, "Placeholder"),
        });
      }
    } else {
      configSets.push({
        id: 1,
        title: "Default",
        inputs: readInputs(configEl, "Input"),
        placeholders: readInputs(configEl, "Placeholder"),
      });
    }
  }
  if (configSets.length === 0) configSets.push({ id: 1, title: "Default", inputs: {}, placeholders: {} });
  const wanted = configEl ? intAttr(configEl, "activeConfigSet") : undefined;
  const activeConfigSetId = configSets.some((s) => s.id === wanted) ? wanted! : configSets[0]!.id;
  return { configSets, activeConfigSetId };
}
