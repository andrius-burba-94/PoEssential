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

function pobRead(impact?: Impact) {
  if (!impact) return undefined;
  const dps = impact.metrics.dpsPct ?? 0;
  const ehp = impact.metrics.ehpPct ?? 0;
  const bad = impact.warnings.find((w) => w.bad);
  const good = !bad && ((dps >= 3 && ehp > -3) || (Math.abs(dps) < 3 && ehp >= 3));
  const worse = !!bad || dps <= -10 || ehp <= -10;
  let reason: string;
  if (bad) reason = shortWarning(bad.text);
  else if (dps <= -3) reason = `costs ${fmt(dps)} ${impact.metrics.dpsLabel}`;
  else if (dps >= 3) reason = `+${fmt(dps)} ${impact.metrics.dpsLabel}`;
  else if (ehp <= -3) reason = `costs ${fmt(ehp)} EHP`;
  else if (ehp >= 3) reason = `+${fmt(ehp)} EHP`;
  else reason = "about the same for you";
  return { good, worse, reason };
}

function shortWarning(text: string): string {
  if (/drops to 0/.test(text)) return "your skill can't use it";
  const res = /^(\w+) resistance drops below the cap/.exec(text);
  if (res) return `${res[1]!.toLowerCase()} res below cap`;
  if (/linked sockets|No sockets|sockets\./.test(text)) return "not enough sockets for your gems";
  if (/^Not enough (\w+)/.test(text)) return `not enough ${/^Not enough (\w+)/.exec(text)![1]!.toLowerCase()}`;
  if (/Suppression/.test(text)) return "suppression below 100%";
  return "check the warnings";
}

export function decideVerdict(guide: GuideFacts | undefined, impact: Impact | undefined, pobPending: boolean): Verdict {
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
    return maybe(and("Sidegrade", pob.reason));
  }

  if (guide.level === "unique") {
    const roll = guide.rollQuality !== undefined ? `rolls ${Math.round(guide.rollQuality * 100)}%` : undefined;
    return pob?.worse ? maybe(and("Guide unique", pob.reason)) : keep(and("Guide unique", roll));
  }
  if (guide.level === "other-item") {
    return pob?.good ? keep(and("Not the guide's item, but better for you", pob.reason)) : skip("Not the guide's item");
  }
  if (guide.level === "strong") {
    if (pob?.worse) return maybe(and("Matches the guide", `but ${pob.reason}`));
    return keep(and("Matches the guide", pob?.good ? pob.reason : undefined));
  }
  if (guide.level === "usable") {
    const firstCraft = guide.craftable[0];
    if (firstCraft) {
      const text = `Craft ${statName(firstCraft)} to match the guide`;
      return pob?.worse ? maybe(and(text, `but ${pob.reason}`)) : craft(text);
    }
    if (pob?.good) return keep(and(`${guide.matched} of ${guide.total} guide stats`, pob.reason));
    if (pob?.worse) return skip(and(`${guide.matched} of ${guide.total} guide stats`, pob.reason));
    return maybe(`${guide.matched} of ${guide.total} guide stats`);
  }
  // weak
  if (pob?.good) return keep(and("Weak guide match, but better for you", pob.reason));
  return skip(and(guide.matched === 0 ? "None of the guide's stats" : `Only ${guide.matched} of ${guide.total} guide stats`, pob?.worse ? pob.reason : undefined));
}
