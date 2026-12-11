import { BuildImportError } from "../errors.js";
import { findClass, guideData } from "./data.js";
import type { GuideBuild, GuideItem, GuideSkill, GuideVariant } from "./model.js";
import { arr, embeddedJson, isObj, text, type Obj } from "./pageData.js";

/**
 * Maxroll PoE2 guides: a build guide page (maxroll.gg/poe2/build-guides/<slug>) links its PoE2
 * planner (maxroll.gg/poe2/planner/<id>), whose page embeds the planner for its own scripts in
 * window.__remixContext. Passive ids are PoB's numeric ones; items carry mod ids and values,
 * turned into mod text with RePoE's PoE2 mod texts. Approach from guide2pob
 * (github.com/maxrenke/guide2pob, MIT).
 */

export const MAXROLL_GUIDE_URL = /^https:\/\/(?:www\.)?maxroll\.gg\/poe2\/build-guides\/[\w-]+\/?$/i;
export const MAXROLL_PLANNER_URL = /^https:\/\/(?:www\.)?maxroll\.gg\/poe2\/planner\/([\w-]+)\/?$/i;

/** The planner a guide page links to. */
export function maxrollPlannerId(guideHtml: string): string | undefined {
  return /maxroll\.gg\/poe2\/planner\/([A-Za-z0-9_-]+)/.exec(guideHtml)?.[1];
}

const SLOTS: Record<string, string> = {
  Weapon: "Weapon 1", Weapon2: "Weapon 1 Swap", Offhand: "Weapon 2", Offhand2: "Weapon 2 Swap",
  Weapon3: "Weapon 1 Set 3", Offhand3: "Weapon 2 Set 3",
  Helm: "Helmet", BodyArmour: "Body Armour", Gloves: "Gloves", Boots: "Boots", Amulet: "Amulet",
  Ring: "Ring 1", Ring2: "Ring 2", Belt: "Belt", Flask1: "Flask 1", Flask2: "Flask 2",
  Charm1: "Charm 1", Charm2: "Charm 2", Charm3: "Charm 3",
};

/** "+(10-19) to maximum Life" with values [15] -> "+15 to maximum Life". */
export function formatMod(template: string, values: number[]): string {
  let i = 0;
  return template.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (m) => {
    const v = values[i++];
    if (typeof v !== "number" || !Number.isFinite(v)) return m;
    return String(Number.isInteger(v) ? v : Math.round(v * 100) / 100);
  });
}

function modLines(section: unknown): string[] {
  const texts = guideData().modTexts;
  const out: string[] = [];
  if (!isObj(section)) return out;
  for (const [modId, stats] of Object.entries(section).slice(0, 30)) {
    const tpl = texts[modId];
    if (!tpl) continue; // unknown mod: PoB couldn't read it either
    const values = isObj(stats) ? Object.values(stats).filter((v): v is number => typeof v === "number") : [];
    // A mod can have several lines ("+# to Armour\n#% increased Armour").
    out.push(...formatMod(tpl, values).split(/\n/).map((l) => l.trim()).filter(Boolean));
  }
  return out;
}

function itemFrom(raw: Obj, slot: string): GuideItem | undefined {
  const d = guideData();
  const path = text(raw.base, 300);
  const base = path ? d.baseIds[path] : undefined;
  const rarity = String(raw.rarity ?? "rare").toLowerCase();
  const name = text(raw.name, 200);
  const mods = isObj(raw.mods) ? raw.mods : {};
  if (rarity === "unique") {
    if (!name) return undefined;
    return { slot, rarity: "UNIQUE", name, ...(base ? { base } : {}), explicits: [] };
  }
  if (!base) return undefined;
  const implicits = modLines(mods.implicit);
  const enchants = modLines(mods.enchant);
  const ilvl = typeof raw.ilvl === "number" ? Math.round(raw.ilvl) : undefined;
  const sockets = arr(raw.sockets).length;
  return {
    slot,
    rarity: rarity === "magic" ? "MAGIC" : rarity === "normal" ? "NORMAL" : "RARE",
    base,
    ...(name && rarity === "rare" ? { name } : {}),
    ...(implicits.length ? { implicits } : {}),
    ...(enchants.length ? { enchants } : {}),
    explicits: modLines(mods.explicit),
    ...(ilvl ? { itemLevel: ilvl } : {}),
    ...(sockets ? { sockets } : {}),
  };
}

/** The planner from a planner page (old layout: data.planner; 2026+: data.profiles[activeProfile]). */
function plannerFrom(html: string): { name?: string; planner: Obj; items: Obj } {
  const ctx = embeddedJson(html, "window.__remixContext");
  const loader = isObj(ctx) && isObj(ctx.state) && isObj((ctx.state as Obj).loaderData) ? ((ctx.state as Obj).loaderData as Obj) : undefined;
  const entry = loader?.["poe2-planner-by-id"];
  const profile = isObj(entry) && isObj(entry.profile) ? (entry.profile as Obj) : undefined;
  const raw = profile ? text(profile.data, 8 * 1024 * 1024) : undefined;
  if (!raw) throw new BuildImportError("NOT_A_BUILD", "That Maxroll page has no planner PoEssential can read (Maxroll may have changed its pages).");
  let outer: unknown;
  try {
    outer = JSON.parse(raw);
  } catch (cause) {
    throw new BuildImportError("NOT_A_BUILD", "Maxroll's planner data couldn't be read.", { cause });
  }
  if (!isObj(outer)) throw new BuildImportError("NOT_A_BUILD", "Maxroll's planner data couldn't be read.");
  let planner = isObj(outer.planner) ? outer.planner : undefined;
  if (!planner) {
    const profiles = arr(outer.profiles).filter(isObj);
    const idx = typeof outer.activeProfile === "number" ? outer.activeProfile : 0;
    planner = profiles[idx] ?? profiles[0];
  }
  if (!planner) throw new BuildImportError("NOT_A_BUILD", "That Maxroll planner is empty.");
  return { ...(text(profile!.name, 200) ? { name: text(profile!.name, 200)! } : {}), planner, items: isObj(outer.items) ? outer.items : {} };
}

const nodeList = (history: unknown) => {
  const set1: number[] = [];
  const set2: number[] = [];
  for (const e of arr(history).slice(0, 1000)) {
    const id = isObj(e) ? Number(e.id) : Number(e);
    if (!Number.isInteger(id) || id <= 0) continue;
    if (isObj(e) && e.set === 2) set2.push(id);
    else if (isObj(e) && e.set === 1) set1.push(id);
    else set1.push(id);
  }
  return { set1, set2 };
};

export function maxrollFromPlannerHtml(html: string, url: string): GuideBuild {
  const { name, planner, items } = plannerFrom(html);
  const pv = arr(isObj(planner.passives) ? planner.passives.variants : undefined).filter(isObj);
  const ev = arr(isObj(planner.equipment) ? planner.equipment.variants : undefined).filter(isObj);
  const sv = arr(isObj(planner.skills) ? planner.skills.steps : undefined).filter(isObj);
  const count = Math.max(pv.length, ev.length, sv.length);
  const variants: GuideVariant[] = [];
  for (let i = 0; i < count; i++) {
    const p = pv[i] ?? pv.at(-1) ?? {};
    const e = ev[i] ?? ev.at(-1) ?? {};
    const s = sv[i] ?? sv.at(-1) ?? {};
    const { set1, set2 } = nodeList(p.history);
    const passives = [...new Set([...set1, ...set2])];
    const weaponSet2 = set2.filter((n) => !set1.includes(n));

    const gear: GuideItem[] = [];
    const slots = isObj(e.items) ? e.items : {};
    for (const [key, slot] of Object.entries(SLOTS)) {
      const id = slots[key];
      const raw = id !== undefined ? items[String(id)] : undefined;
      if (!isObj(raw)) continue;
      const it = itemFrom(raw, slot);
      if (it) gear.push(it);
    }
    const jewels: GuideVariant["jewels"] = [];
    if (isObj(p.jewels)) {
      for (const [node, id] of Object.entries(p.jewels)) {
        const raw = items[String(id)];
        const it = isObj(raw) ? itemFrom(raw, "Jewel") : undefined;
        if (it && Number.isInteger(Number(node))) jewels.push({ node: Number(node), item: it });
      }
    }
    const skills: GuideSkill[] = arr(s.skills)
      .filter(isObj)
      .map((g) => ({
        gems: arr(g.gems)
          .filter(isObj)
          .map((gem) => ({
            ref: text(gem.id, 200) ?? "",
            ...(typeof gem.level === "number" ? { level: gem.level } : {}),
            ...(typeof gem.quality === "number" ? { quality: gem.quality } : {}),
          }))
          .filter((gem) => gem.ref),
      }))
      .filter((g) => g.gems.length);
    const title = text(p.name, 80) ?? text(e.name, 80) ?? text(s.name, 80) ?? `Variant ${i + 1}`;
    variants.push({ title, passives, ...(weaponSet2.length ? { weaponSet2 } : {}), items: gear, skills, ...(jewels.length ? { jewels } : {}) });
  }
  const usable = variants.filter((v) => v.items.length || v.passives.length || v.skills.length);
  if (!usable.length) throw new BuildImportError("NOT_A_BUILD", "That Maxroll planner has no gear, skills or passives PoEssential can read.");
  const asc = text(planner.ascendancy, 60);
  const cls = text(planner.class, 60);
  return {
    name: name ?? "Maxroll build",
    link: url,
    source: "Maxroll",
    ...(asc && findClass(asc) ? { ascendancy: asc } : {}),
    ...(cls ? { className: cls } : {}),
    variants: usable,
  };
}
