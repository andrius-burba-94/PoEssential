import { named, type SlotTarget, type StatRequirement } from "@poe-build-checker/importer";

/**
 * Item targets the player edits in the slot editor: either edits over a guide's gear (kept per
 * guide + loadout, so a re-import keeps them) or the player's own list. Pure and tested.
 */
export type SlotStatus = "guide" | "edited" | "removed" | "custom" | "empty";

export interface EditorSlot {
  slot: string;
  status: SlotStatus;
  /** What items are checked against for this slot now (absent when empty or removed). */
  target?: SlotTarget;
  /** The guide's own target, for "Reset to guide". */
  guideTarget?: SlotTarget;
}

/** The guide's targets with the player's edits applied (null in edits hides a slot). */
export function applyEdits(guide: Record<string, SlotTarget>, edits: Record<string, SlotTarget | null> = {}): Record<string, SlotTarget> {
  const out: Record<string, SlotTarget> = { ...guide };
  for (const [slot, t] of Object.entries(edits)) {
    if (t === null) delete out[slot];
    else out[slot] = t;
  }
  return out;
}

const num = (v: unknown, lo = -1e6, hi = 1e6): number | undefined => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : undefined;
};
const str = (v: unknown, max = 120): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/**
 * Turns what the settings window sent into a clean target (the window is trusted, but the data
 * ends up in settings.json and in every check, so it is validated anyway).
 */
export function sanitizeTarget(raw: unknown, slot: string, source: "guide" | "custom", guideItem?: SlotTarget["guideItem"]): SlotTarget {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const stats: StatRequirement[] = [];
  for (const s of Array.isArray(r.stats) ? r.stats.slice(0, 40) : []) {
    const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    const key = str(o.key, 200);
    const label = str(o.label, 200);
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    const min = num(o.min);
    const max = num(o.max);
    const guideValue = num(o.guideValue);
    const range = o.range && typeof o.range === "object" ? (o.range as { min?: unknown; max?: unknown }) : undefined;
    const rmin = num(range?.min);
    const rmax = num(range?.max);
    stats.push(
      named({
        key,
        label,
        priority: o.priority === "nice" ? ("nice" as const) : ("must" as const),
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(guideValue !== undefined ? { guideValue } : {}),
        ...(rmin !== undefined && rmax !== undefined ? { range: { min: rmin, max: rmax } } : {}),
      }),
    );
  }
  const baseTypes = Array.isArray(r.baseTypes) ? r.baseTypes.map((b) => str(b)).filter((b): b is string => !!b).slice(0, 10) : [];
  const unique = str(r.unique);
  const minItemLevel = num(r.minItemLevel, 1, 100);
  const nice = stats.filter((s) => s.priority === "nice").length;
  const niceAtLeast = Math.min(nice, Math.max(0, Math.round(num(r.niceAtLeast) ?? 0)));
  return {
    slot,
    source,
    stats,
    niceAtLeast,
    ...(baseTypes.length ? { baseTypes } : {}),
    ...(unique ? { unique } : {}),
    ...(minItemLevel !== undefined ? { minItemLevel: Math.round(minItemLevel) } : {}),
    ...(guideItem ? { guideItem } : {}),
  };
}

/**
 * The editor's slot list: the standard slots, then any other slot the guide fills. A guide's third
 * ring (the Ritualist's Unfurled Finger) comes after the second, in your own list too.
 */
export function editorSlots(
  standard: string[],
  mode: "guide" | "custom",
  guide: Record<string, SlotTarget>,
  edits: Record<string, SlotTarget | null>,
  custom: Record<string, SlotTarget>,
): EditorSlot[] {
  const names = [...standard];
  if (guide["Ring 3"] || (mode === "custom" && custom["Ring 3"])) names.splice(names.indexOf("Ring 2") + 1 || names.length, 0, "Ring 3");
  for (const s of Object.keys(mode === "guide" ? guide : custom)) if (!names.includes(s)) names.push(s);
  return names.map((slot) => {
    const g = guide[slot];
    if (mode === "custom") {
      const c = custom[slot];
      return { slot, status: c ? "custom" : "empty", ...(c ? { target: c } : {}), ...(g ? { guideTarget: g } : {}) };
    }
    const e = edits[slot];
    if (e === null) return { slot, status: "removed", ...(g ? { guideTarget: g } : {}) };
    if (e) return { slot, status: "edited", target: e, ...(g ? { guideTarget: g } : {}) };
    if (g) return { slot, status: "guide", target: g, guideTarget: g };
    return { slot, status: "empty" };
  });
}
