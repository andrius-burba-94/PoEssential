/**
 * "How everything else looks": a few settings over the whole main filter, applied to its text when
 * our file is written. They change how a shown drop looks and sounds, never whether it shows: only
 * look lines of blocks that show are touched, and with nothing changed the text stays as it is.
 * Our own blocks (the build's items) aren't part of that text, so they keep the player's own look.
 * Pure functions: no Electron, no file system.
 */

/** Map icons: none, or one step smaller or bigger than the filter has them (the game has three sizes). */
export const ICON_CHOICES = ["off", "smaller", "same", "bigger"] as const;
/** Beams: none, only as the item drops, or as the filter has them. */
export const BEAM_CHOICES = ["off", "temp", "same"] as const;
/** Percent of what the filter has. Labels can't grow (most are at the game's largest already), and stay readable. */
export const ADJUST_LIMITS = { labelsMin: 60, soundMin: 0, step: 5 } as const;

export interface Adjust {
  icons: (typeof ICON_CHOICES)[number];
  beams: (typeof BEAM_CHOICES)[number];
  /** Label size, 60 to 100 percent. */
  labels: number;
  /** Sound volume, 0 to 100 percent. */
  sound: number;
}
export const NO_ADJUST: Adjust = { icons: "same", beams: "same", labels: 100, sound: 100 };

/** `cur` with `patch` applied; anything that isn't a choice this offers keeps what was there. */
export function mergeAdjust(cur: Adjust, patch: unknown): Adjust {
  const r = (patch && typeof patch === "object" ? patch : {}) as Record<string, unknown>;
  const percent = (v: unknown, min: number, was: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= 100 ? v : was);
  return {
    icons: ICON_CHOICES.find((c) => c === r.icons) ?? cur.icons,
    beams: BEAM_CHOICES.find((c) => c === r.beams) ?? cur.beams,
    labels: percent(r.labels, ADJUST_LIMITS.labelsMin, cur.labels),
    sound: percent(r.sound, ADJUST_LIMITS.soundMin, cur.sound),
  };
}

/** Saved settings read back: only values this offers. */
export const cleanAdjust = (raw: unknown): Adjust => mergeAdjust(NO_ADJUST, raw);

export const isAdjusted = (a: Adjust): boolean => (Object.keys(NO_ADJUST) as (keyof Adjust)[]).some((k) => a[k] !== NO_ADJUST[k]);

/** Under this a label can't be read: nothing is made smaller than it (what is smaller already stays). */
const MIN_SIZE = 18;
/** The game's label size for a drop its filter gives none. */
export const DEFAULT_SIZE = 32;
const labelSize = (size: number, a: Adjust) => Math.min(size, Math.max(MIN_SIZE, Math.round((size * a.labels) / 100)));
/** The game's volumes for a sound line that doesn't give one. */
const DEFAULT_VOLUME: Record<string, number> = { PlayAlertSound: 50, PlayAlertSoundPositional: 50, CustomAlertSound: 100, CustomAlertSoundOptional: 100 };

/** One look line with the settings applied; undefined when it goes. */
function adjustLine(line: string, a: Adjust): string | undefined {
  // Only the start is matched and the rest cut off: a pattern up to the line's end took hours on a
  // crafted line (security scan 2026-12-30).
  const m = /^(\s*)(\w+)/.exec(line);
  if (!m) return line;
  const [start, indent, key] = m as unknown as [string, string, string];
  const rest = line.slice(start.length);
  if (key === "SetFontSize" && a.labels !== 100) {
    return line.replace(/\d+/, (n) => String(labelSize(Number(n), a)));
  }
  if (key === "MinimapIcon" && a.icons !== "same") {
    if (a.icons === "off") return undefined;
    // 0 is the largest icon, 2 the smallest; -1 is the filter's own "no icon".
    return line.replace(/(\s)([0-2])(?=\s)/, (_, space: string, n: string) => space + Math.min(2, Math.max(0, Number(n) + (a.icons === "bigger" ? -1 : 1))));
  }
  if (key === "PlayEffect" && a.beams !== "same") {
    if (a.beams === "off") return undefined;
    return /^\s+(None|\w+\s+Temp)\b/.test(rest) ? line : line.replace(/^(\s*PlayEffect\s+\w+)/, "$1 Temp");
  }
  if (key in DEFAULT_VOLUME && a.sound !== 100) {
    const s = /^(\s+(?:"[^"]*"|[^\s"#]+))(?:(\s+)(\d+))?/.exec(rest);
    if (!s || /^\s+"?None"?$/i.test(s[1]!)) return line;
    // Volume 0 and not "no line": without one the game would play the item's own drop sound.
    return `${indent}${key}${s[1]}${s[2] ?? " "}${Math.round(((s[3] === undefined ? DEFAULT_VOLUME[key]! : Number(s[3])) * a.sound) / 100)}${rest.slice(s[0].length)}`;
  }
  return line;
}

/**
 * A filter's text with the settings applied to every block that shows. Some drops get no label size
 * from their filter and take the game's own: left alone they would stay big while the rest shrinks,
 * so a first block gives every drop that size, scaled, and goes on (`Continue`). Any size set
 * further down replaces it, as in the game.
 */
export function adjustFilter(text: string, a: Adjust): string {
  if (!isAdjusted(a)) return text;
  let shows = false;
  let first = a.labels !== 100;
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    // The player's own files may end lines the Windows way.
    const end = raw.endsWith("\r") ? "\r" : "";
    const line = end ? raw.slice(0, -1) : raw;
    const block = /^\s*(Show|Hide|Minimal|Import)\b/.exec(line)?.[1];
    if (block && first) {
      out.push(...["# PoEssential: label size of drops the filter gives none", "Show", "\tAreaLevel >= 0", `\tSetFontSize ${labelSize(DEFAULT_SIZE, a)}`, "\tContinue", ""].map((l) => l + end));
      first = false;
    }
    if (block) shows = block === "Show" || block === "Minimal";
    const next = shows && !block ? adjustLine(line, a) : line;
    if (next !== undefined) out.push(next + end);
  }
  return out.join("\n");
}

/** What is changed, in words, for the file's comments: "map icons one size bigger, sounds at 60%". */
export function adjustText(a: Adjust): string {
  return [
    a.icons === "off" ? "no map icons" : a.icons === "same" ? "" : `map icons one size ${a.icons}`,
    a.labels === 100 ? "" : `labels at ${a.labels}%`,
    a.beams === "off" ? "no beams" : a.beams === "temp" ? "beams only on drop" : "",
    a.sound === 100 ? "" : a.sound ? `sounds at ${a.sound}%` : "sounds muted",
  ].filter(Boolean).join(", ");
}
