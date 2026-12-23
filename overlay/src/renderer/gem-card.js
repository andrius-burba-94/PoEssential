// A gem's hover card, laid out like the game's own gem tooltip: picture and name, tags, cost and
// times, what it does, then its stats, with a heading for each further part of the skill. The text
// is Path of Building's, at the gem's level and quality (main/gemCards.ts, bridge.gemCards).
// Gem names come from guides, so everything is inserted with textContent.

function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c !== undefined && c !== null && c !== false) e.append(c);
  return e;
}

/** Numbers stand out from the words around them, as in the game. */
const withNumbers = (text) => text.split(/([+-]?\(?\d[\d.,]*(?:[-–]\d[\d.,]*)?\)?%?)/).map((part, i) => (i % 2 ? el("strong", "", part) : part));

const propRow = ([label, value]) => (label ? el("div", "gem-prop", el("dt", "", `${label}:`), el("dd", "", value)) : el("div", "gem-prop", el("dd", "", value)));

function section(s) {
  // A part of the skill with nothing of its own to say ("Arrow" of some bow skills): no bare heading.
  if (!s.props.length && !s.desc.length && !s.stats.length) return [];
  const out = [];
  if (s.title) out.push(el("h3", "gem-part", s.title));
  if (s.props.length) out.push(el("dl", "gem-props", ...s.props.map(propRow)));
  for (const d of s.desc) out.push(el("p", "gem-desc", d));
  if (s.stats.length) out.push(el("ul", "gem-stats", ...s.stats.map((line) => el("li", "", ...withNumbers(line)))));
  return out;
}

/**
 * The card's parts. `gem` is the guide's (name, support, level, quality, enabled); `card` what Path
 * of Building says, null when it doesn't know the gem, undefined while it's being read. `error`: why
 * it couldn't be read. `picture`: the gem's picture, if there is one.
 */
export function gemCardParts(gem, card, { error, picture } = {}) {
  const kind = card?.type ?? (gem.support ? "Support" : "Skill gem");
  const head = el("header", "gem-head", picture ? el("span", "gem-pic", picture) : null, el("div", "gem-title", el("p", "gem-card-name", card?.name ?? gem.name), el("p", "gem-kind", kind)));
  const parts = [head];
  const body = el("div", "gem-body");
  if (card) {
    if (card.tags) body.append(el("p", "gem-tags", card.tags));
    for (const n of card.notes) body.append(el("p", "gem-note", n));
    for (const s of card.sections) body.append(...section(s));
    if (card.flavour.length) body.append(el("p", "gem-flavour", card.flavour.join("\n")));
  } else {
    const own = [gem.level ? ["Level", String(gem.level)] : null, gem.quality ? ["Quality", `+${gem.quality}%`] : null].filter(Boolean);
    if (own.length) body.append(el("dl", "gem-props", ...own.map(propRow)));
    body.append(
      el(
        "p",
        "gem-wait",
        card === null ? "Path of Building has no description of this gem. It may have left the game or been renamed." : error ? `The description couldn't be read: ${error}` : "Reading the description from Path of Building…",
      ),
    );
  }
  parts.push(body);
  if (!gem.enabled) parts.push(el("footer", "tip-foot", "Turned off in the guide."));
  return parts;
}
