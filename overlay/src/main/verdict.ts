import type { Impact } from "./pob/impact.js";

/**
 * One answer to "keep or skip?", combining the guide match and what PoB says the item does to
 * the player's character (PRODUCT.md: verdict first, detail second; say why). Pure and tested.
 */
export type Action = "keep" | "craft" | "maybe" | "skip" | "pending";

export interface Verdict {
  action: Action;
  title: string;
  reason: string;
  tone: "ok" | "warn" | "bad" | "dim";
}

/** The parts of a guide CheckResult the verdict needs (kept minimal so it's easy to test). */
export interface GuideFacts {
  level: "strong" | "usable" | "weak" | "unique" | "other-item";
  matched: number;
  total: number;
  uniqueMatch?: boolean;
  /** Missing guide stats the bench can add (requirement labels). */
  craftable: string[];
  rollQuality?: number;
  /** The player's own list rather than a guide (changes the wording only). */
  custom?: boolean;
}

/** "+# to Intelligence" -> "Intelligence", "#% increased Attack Speed" -> "Attack Speed". */
export function statName(label: string): string {
  return label
    .replace(/[+#%]/g, "")
    .replace(/^\s*(to maximum|to|increased|reduced|adds\s+to)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const fmt = (p: number) => `${Math.abs(p) >= 10 ? Math.abs(p).toFixed(0) : Math.abs(p).toFixed(1)}%`;

/**
 * A resistance this many points or more under where it was is a real problem; less than that is
 * a gap the player can close with a craft or another piece, so it holds the call at Maybe.
 */
export const SMALL_RES_DROP = 10;

const smallResDrop = (w: Impact["warnings"][number]) => !!w.res && w.res.before - w.res.after < SMALL_RES_DROP;

function pobRead(impact?: Impact) {
  if (!impact) return undefined;
  const dps = impact.metrics.dpsPct ?? 0;
  const ehp = impact.metrics.ehpPct ?? 0;
  const bad = impact.warnings.find((w) => w.bad && !smallResDrop(w));
  const caveats = bad ? [] : impact.warnings.filter((w) => w.bad && smallResDrop(w));
  const caveat = caveats.length > 0;
  // What the numbers alone say, before any small res gap.
  const upgrade = !bad && ((dps >= 3 && ehp > -3) || (Math.abs(dps) < 3 && ehp >= 3));
  const good = upgrade && !caveat;
  const worse = !!bad || dps <= -10 || ehp <= -10;
  let reason: string | undefined;
  if (bad) reason = shortWarning(bad);
  else if (dps <= -3) reason = `costs ${fmt(dps)} ${impact.metrics.dpsLabel}`;
  else if (dps >= 3) reason = `+${fmt(dps)} ${impact.metrics.dpsLabel}`;
  else if (ehp <= -3) reason = `costs ${fmt(ehp)} EHP`;
  else if (ehp >= 3) reason = `+${fmt(ehp)} EHP`;
  if (caveat) {
    const res = caveats.map((w) => `${w.res!.name.toLowerCase()} res drops to ${Math.round(w.res!.after)}%`).join(", ");
    reason = reason ? `${reason}, but ${res}` : res;
  }
  return { good, upgrade, caveat, worse, reason: reason ?? "about the same for you" };
}

function shortWarning({ text, res: drop }: Impact["warnings"][number]): string {
  if (drop) return `${drop.name.toLowerCase()} res drops to ${Math.round(drop.after)}%`;
  if (/drops to 0/.test(text)) return "your skill can't use it";
  const res = /^(\w+) resistance drops below the cap/.exec(text);
  if (res) return `${res[1]!.toLowerCase()} res below cap`;
  if (/^Corrupted: its sockets/.test(text)) return "corrupted, too few links";
  if (/can't have sockets|can have at most/.test(text)) return "can't hold your gem links";
  if (/^Not enough (\w+)/.test(text)) return `not enough ${/^Not enough (\w+)/.exec(text)![1]!}`;
  if (/Suppression/.test(text)) return "suppression below 100%";
  if (/Not enough Spirit/.test(text)) return "not enough Spirit";
  return "check the warnings";
}

/** `pair`: a ring's slots (left, right, then the third if the build has one), or a weapon's hands, main then off (`impact` is the best one). */
export function decideVerdict(guide: GuideFacts | undefined, impact: Impact | undefined, pobPending: boolean, pair?: Impact[]): Verdict {
  const decided = decide(guide, impact, pobPending);
  const hands = decided.action === "skip" ? handReasons(pair) : undefined;
  const v = hands ? { ...decided, reason: hands } : decided;
  // A fixable shortfall (more links) doesn't change the call, but the player should know.
  const fix = impact?.warnings.find((w) => w.fix);
  const n = fix ? /Needs (\d+) linked/.exec(fix.text)?.[1] : undefined;
  if (n && v.action !== "skip" && v.action !== "pending") return { ...v, reason: `${v.reason} · needs a ${n}-link` };
  return v;
}

/**
 * Why a ring or weapon is skipped, hand by hand, when every hand is worse off: one reason alone would read as
 * the whole item's while another hand's column shows something else.
 */
function handReasons(pair: Impact[] | undefined): string | undefined {
  if (!pair?.length) return undefined;
  const names = /^Weapon/.test(pair[0]!.slot) ? ["Main hand", "Off hand"] : ["Left", "Right", "Third"];
  const byReason = new Map<string, string[]>();
  for (const [i, impact] of pair.entries()) {
    const read = pobRead(impact)!;
    if (!read.worse) return undefined;
    byReason.set(read.reason, [...(byReason.get(read.reason) ?? []), names[i]!]);
  }
  if (byReason.size === 1) return `${pair.length > 2 ? "Any ring slot" : "Either hand"}: ${[...byReason.keys()][0]}`;
  // "Left and third: costs 4% DPS · Right: costs 10% DPS"
  return [...byReason].map(([reason, [first, ...rest]]) => `${[first, ...rest.map((n) => n.toLowerCase())].join(" and ")}: ${reason}`).join(" · ");
}

/** Guide wording vs. the player's own list. */
function wording(custom: boolean) {
  return custom
    ? { unique: "Your unique", notItem: "Not the unique you want", matches: "Matches your targets", target: "your targets", stats: "of your stats", match: "match", none: "None of your stats" }
    : { unique: "Guide unique", notItem: "Not the guide's item", matches: "Matches the guide", target: "the guide", stats: "guide stats", match: "guide match", none: "None of the guide's stats" };
}

function decide(guide: GuideFacts | undefined, impact: Impact | undefined, pobPending: boolean): Verdict {
  const pob = pobRead(impact);
  const keep = (reason: string): Verdict => ({ action: "keep", title: "Keep", reason, tone: "ok" });
  const craft = (reason: string): Verdict => ({ action: "craft", title: "Craft", reason, tone: "warn" });
  const maybe = (reason: string): Verdict => ({ action: "maybe", title: "Maybe", reason, tone: "warn" });
  const skip = (reason: string): Verdict => ({ action: "skip", title: "Skip", reason, tone: "bad" });
  const and = (a: string, b?: string) => (b ? `${a} · ${b}` : a);

  if (!guide) {
    if (!pob) return pobPending ? { action: "pending", title: "Checking", reason: "Asking Path of Building…", tone: "dim" } : maybe("No guide or character to compare with");
    if (pob.good) return keep(and("Upgrade for your character", pob.reason));
    if (pob.worse) return skip(and("Worse for your character", pob.reason));
    if (pob.upgrade) return maybe(and("Upgrade for your character", pob.reason));
    return maybe(and(pob.caveat ? "About the same for you" : "Sidegrade", pob.reason));
  }

  const w = wording(!!guide.custom);
  // A small res gap is named in the reason and holds a Keep at Maybe.
  const caveat = pob?.caveat ? pob.reason : undefined;
  if (guide.level === "unique") {
    const roll = guide.rollQuality !== undefined ? `rolls ${Math.round(guide.rollQuality * 100)}%` : undefined;
    if (pob?.worse) return maybe(and(w.unique, pob.reason));
    return caveat ? maybe(and(w.unique, caveat)) : keep(and(w.unique, roll));
  }
  if (guide.level === "other-item") {
    if (pob?.good) return keep(and(w.notItem + ", but better for you", pob.reason));
    return pob?.upgrade ? maybe(and(w.notItem + ", but better for you", pob.reason)) : skip(w.notItem);
  }
  if (guide.level === "strong") {
    if (pob?.worse) return maybe(and(w.matches, `but ${pob.reason}`));
    if (caveat) return maybe(and(w.matches, caveat));
    return keep(and(w.matches, pob?.good ? pob.reason : undefined));
  }
  if (guide.level === "usable") {
    const stats = `${guide.matched} of ${guide.total} ${w.stats}`;
    const firstCraft = guide.craftable[0];
    if (firstCraft) {
      const text = `Craft ${statName(firstCraft)} to match ${w.target}`;
      return pob?.worse ? maybe(and(text, `but ${pob.reason}`)) : craft(and(text, caveat));
    }
    if (pob?.good) return keep(and(stats, pob.reason));
    if (pob?.worse) return skip(and(stats, pob.reason));
    return maybe(and(stats, caveat));
  }
  // weak
  if (pob?.good) return keep(and(`Weak ${w.match}, but better for you`, pob.reason));
  if (pob?.upgrade) return maybe(and(`Weak ${w.match}, but better for you`, pob.reason));
  return skip(and(guide.matched === 0 ? w.none : `Only ${guide.matched} of ${guide.total} ${w.stats}`, pob?.worse ? pob.reason : undefined));
}
