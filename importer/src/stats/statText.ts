import { gameData, type GameData, type StatDef } from "./data.js";
import { rawToDisplay } from "./normalize.js";

/**
 * Item text for raw stat values, as the game writes them: { "local_physical_damage_+%": 18 } ->
 * ["18% increased Physical Damage"]. For guides that give a stat by its id only (Maxroll's rune
 * totals). A stat the data doesn't know is left out rather than shown as an id.
 */
export function statTexts(values: Record<string, number>, data: GameData = gameData()): string[] {
  const index = byFirstId(data);
  const out: string[] = [];
  const done = new Set<string>();
  for (const id of Object.keys(values)) {
    if (done.has(id)) continue;
    // The stat that covers the most of the given ids ("Adds # to #" before a lone minimum).
    const known = (d: StatDef) => d.ids.filter((x) => Object.hasOwn(values, x)).length;
    const def = (index.get(id) ?? []).slice().sort((a, b) => known(b) - known(a))[0];
    if (!def) continue;
    const text = render(def, values);
    if (!text) continue;
    out.push(text);
    for (const x of def.ids) done.add(x);
  }
  return out;
}

const indexes = new WeakMap<GameData, Map<string, StatDef[]>>();
function byFirstId(data: GameData): Map<string, StatDef[]> {
  let m = indexes.get(data);
  if (!m) {
    m = new Map();
    for (const s of data.stats) {
      const id = s.ids[0];
      if (!id) continue;
      const list = m.get(id);
      if (list) list.push(s);
      else m.set(id, [s]);
    }
    indexes.set(data, m);
  }
  return m;
}

function render(def: StatDef, values: Record<string, number>): string | undefined {
  const value = (i: number) => values[def.ids[i] ?? ""];
  const withNumbers = def.v.filter((v) => v.a.length && v.a.every((a) => value(a.i) !== undefined));
  // "#% increased" for a positive value, "#% reduced" (negated) for a negative one.
  const fits = withNumbers.filter((v) => v.a.every((a) => (a.neg ? value(a.i)! < 0 : value(a.i)! >= 0)));
  const pool = fits.length ? fits : withNumbers;
  // "# Charm Slot" and "# Charm Slots": the first is the singular.
  const variant = pool.length > 1 && value(pool[0]!.a[0]!.i) !== 1 ? pool.at(-1)! : (pool[0] ?? def.v.find((v) => !v.a.length));
  if (!variant) return undefined;
  let n = 0;
  return variant.s.replace(/#/g, (_m, at: number) => {
    const a = variant.a[n++];
    if (!a) return "#";
    const shown = Math.round(rawToDisplay(value(a.i)! * (a.neg ? -1 : 1), a.h) * 100) / 100;
    // Flat bonuses carry their sign: "+60 to maximum Life", "+1 Charm Slot".
    return `${at === 0 && shown > 0 && /^#%? (to|Charm)\b/.test(variant.s) ? "+" : ""}${shown}`;
  });
}
