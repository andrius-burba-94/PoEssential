// The price check pop-up: what an item sells for. It draws a PriceView (main/price/service.ts), a
// whole new one with every change, and says back only what the player did, in row numbers and places
// in lists. The page is patched in place, so a button keeps its hover and its press while answers
// come in. In game the page gets no keys: typing is caught in the main process and drawn from the view.
// Item, league and currency names are data, so everything is inserted as text.
import { rarityClass } from "./format.js";
import { svg } from "./icons.js";

const bridge = () => window.poeOverlay?.price;

// ---- A small patcher: h() describes an element, patch() makes the page match it
const SVG = "http://www.w3.org/2000/svg";
/** `props`: attributes, plus `key` (another key is another element) and `checked`. */
const h = (tag, cls, props, ...kids) => ({ tag, cls, props: props ?? {}, kids: kids.flat().filter((k) => k !== null && k !== undefined && k !== false && k !== "") });
const icon = (name, cls = "icon") => ({ tag: "icon", cls, props: { key: name }, kids: [], name });

function create(v, ns) {
  if (typeof v !== "object") return document.createTextNode(String(v));
  if (v.tag === "icon") return Object.assign(svg(v.name, v.cls), { _v: v });
  const space = v.tag === "svg" ? SVG : ns;
  const node = space ? document.createElementNS(space, v.tag) : document.createElement(v.tag);
  node._v = { props: {} };
  update(node, v, space);
  return node;
}
function update(node, v, ns) {
  const old = node._v;
  node._v = v;
  if (old.cls !== v.cls) node.setAttribute("class", v.cls ?? "");
  if (v.tag === "icon") return;
  for (const k of Object.keys(old.props)) if (!(k in v.props)) node.removeAttribute(k);
  for (const [k, value] of Object.entries(v.props)) {
    if (k === "checked") node.checked = value;
    else if (k === "key") continue;
    else if (value === false || value === undefined || value === null) node.removeAttribute(k);
    else if (old.props[k] !== value) node.setAttribute(k, value === true ? "" : value);
  }
  patch(node, v.kids, ns);
}
function patch(parent, kids, ns) {
  kids.forEach((v, i) => {
    const node = parent.childNodes[i];
    if (!node) parent.append(create(v, ns));
    else if (typeof v !== "object") {
      if (node.nodeType !== 3) node.replaceWith(create(v, ns));
      else if (node.data !== String(v)) node.data = String(v);
    } else if (node._v && node._v.tag === v.tag && node._v.props.key === v.props.key) update(node, v, v.tag === "svg" ? SVG : ns);
    else node.replaceWith(create(v, ns));
  });
  while (parent.childNodes.length > kids.length) parent.lastChild.remove();
}

// ---- Numbers, times and names
const DAY = 24 * 3600;
/** 0.99, 16.8, 346, 1,240; a very small number keeps three digits (0.0595). */
function num(n) {
  const a = Math.abs(n);
  if (a > 0 && a < 0.1) return n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
  return n.toLocaleString("en-US", { maximumFractionDigits: a >= 100 ? 0 : a >= 10 ? 1 : 2 });
}
/** A seller's price, as listed. */
const listed = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const minimum = (n) => String(Math.round(n * 100) / 100);
const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const clock = (sec) => new Date(sec * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** "14:00 to 15:00", with the day when it isn't today. The player's own time. */
function hourSpan(sec) {
  const dayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayOf(new Date()) - dayOf(new Date(sec * 1000))) / (DAY * 1000));
  const day = days <= 0 ? "" : days === 1 ? "yesterday, " : `${new Date(sec * 1000).toLocaleDateString("en-GB", { weekday: "long" })}, `;
  return `${day}${clock(sec)} to ${clock(sec + 3600)}`;
}
function ago(ms) {
  const min = Math.floor((Date.now() - ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${plural(min, "minute")} ago`;
  const hours = Math.floor(min / 60);
  return hours < 24 ? `${plural(hours, "hour")} ago` : `${plural(Math.floor(hours / 24), "day")} ago`;
}
/** "45 seconds"; longer ones "4 min 12 s", "3 h 5 min". */
function left(until) {
  const s = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  if (s < 60) return plural(s, "second");
  const [big, small, a, b] = s < 3600 ? [Math.floor(s / 60), s % 60, "min", "s"] : [Math.floor(s / 3600), Math.floor((s % 3600) / 60), "h", "min"];
  return `${big} ${a}${small ? ` ${small} ${b}` : ""}`;
}
/** "exalted", "greater-exalted-orb" -> "greater exalted". */
const currencyName = (id) => id.replace(/-orb$/, "").replace(/-/g, " ");
const currencyClass = (id) => (["exalted", "chaos", "divine"].includes(id) ? id : "other");

// ---- Currency pictures: only shown once they're known to load (they don't when pictures are off)
const ORBS = { exalted: "CurrencyAddModToRare", chaos: "CurrencyRerollRare", divine: "CurrencyModValues" };
const orbUrl = (id) => `poess-art://item/Currency/${ORBS[id]}`;
const orbs = new Set();
function loadOrbs() {
  for (const id of Object.keys(ORBS)) {
    const probe = new Image();
    const known = (ok) => {
      if (orbs.has(id) === ok) return;
      if (ok) orbs.add(id);
      else orbs.delete(id);
      redraw();
    };
    probe.addEventListener("load", () => known(true));
    probe.addEventListener("error", () => known(false));
    probe.src = orbUrl(id);
  }
}
const orb = (id) => orbs.has(id) && h("img", "orb", { key: id, src: orbUrl(id), alt: "", draggable: "false" });
/** A price in its currency's colour: picture, amount and name. */
const price = (amount, currency) => h("span", `amount-in ${currencyClass(currency)}`, null, orb(currency), h("span", "amount", null, amount), h("span", "cur-name", { title: currencyName(currency) }, currencyName(currency)));

/** How wide a text is, by default in the strip's font: to see which names fit. */
const ruler = document.createElement("canvas").getContext("2d");
function widthOf(text, font = '15px "Alegreya Sans", "Segoe UI", sans-serif') {
  ruler.font = font;
  return ruler.measureText(text).width;
}

// ---- What the page itself remembers of the open item
let payload = null;
let root = null;
let onHeight = null;
/** menu: the open one. down: the currency menu has no room above. noHigh: nothing was ticked to begin with. */
let ui = {};
let sentHeight = 0;
/** Which names fit, and the height, depend on the fonts: the first item ever waits for them, a moment at most. */
let fontsReady = false;
void Promise.race([
  Promise.all(['400 15px "Alegreya Sans"', '500 15px "Alegreya Sans"', '700 15px "Alegreya Sans"', '500 15px "Alegreya Sans SC"', '700 15px "Alegreya Sans SC"'].map((f) => document.fonts.load(f))).catch(() => {}),
  new Promise((r) => setTimeout(r, 200)),
]).then(() => {
  fontsReady = true;
  redraw(true);
});

// ---- Head: the item and the league
/** A quiet button with a chevron that opens our own menu. */
function picker({ name, label, cls, title, options, disabled, down }) {
  const open = ui.menu === name;
  return h("span", "pick-wrap", { key: name },
    h("button", `pick ${cls}`, { type: "button", "data-act": "menu", "data-menu": name, title, "aria-haspopup": "menu", "aria-expanded": String(open), disabled }, label, icon("chevron")),
    open && h("div", `pick-menu${down ? "" : " upward"}`, { role: "menu" }, options.map((o, i) =>
      h("button", "pick-opt", { type: "button", role: "menuitemradio", "aria-checked": String(o.chosen), "data-act": name, "data-index": i }, o.chosen ? icon("check", "icon mark") : h("span", "mark"), o.label))));
}
const leagueText = (v) => v.league ?? (v.leaguesLoading ? "Loading leagues" : "Pick a league");
function leaguePicker(v) {
  const same = (name) => v.league !== null && name.toLowerCase() === v.league.toLowerCase();
  return picker({
    name: "league",
    cls: `where${v.league === null && !v.leaguesLoading ? " ask" : ""}`,
    title: v.league === null ? "Pick the league to price in" : `League: ${v.league}. Click to change it.`,
    label: h("span", "pick-text", null, leagueText(v)),
    options: v.leagues.map((l) => ({ chosen: same(l.name), label: [h("span", "opt-name", null, l.name), l.current && h("span", "aside", null, "current league")] })),
    disabled: !v.leagues.length,
    down: true,
  });
}
function head(v) {
  const it = v.item;
  const parts = v.kind === "exchange"
    ? ["Sold on the Currency Exchange"]
    : [it.baseType !== it.name && it.baseType, it.itemLevel !== undefined && `Item level ${it.itemLevel}`, v.reason === "unidentified" && h("span", "warn", null, "Unidentified"), it.corrupted && h("span", "bad", null, "Corrupted"), it.mirrored && h("span", "bad", null, "Mirrored")].filter(Boolean);
  // A long name gets the whole line, and the league moves down beside the facts.
  const long = widthOf(it.name, '700 20px "Alegreya Sans SC"') * 1.02 + widthOf(leagueText(v), '500 14px "Alegreya Sans SC"') > 377;
  return h("header", `head${long ? " long" : ""}`, { key: "head" },
    h("div", "head-line", null, icon("diamond", "icon sm chrome"), h("span", `item-name ${rarityClass(it.rarity)}`, { title: it.name }, it.name), !long && leaguePicker(v)),
    h("div", "head-facts", null, h("p", "facts", null, parts.flatMap((p, i) => (i ? [h("span", "sep", null, "·"), p] : [p]))), long && leaguePicker(v)));
}

/** What one divine buys, on every item: "1 divine = 346 exalted or 20.6 chaos", and the hour it's from. */
function divineLine(v, tight) {
  if (v.league === null) return null;
  const d = v.divine;
  const others = d ? ["exalted", "chaos"].filter((c) => d.buys[c]).sort((a, b) => (b === v.unit) - (a === v.unit)) : [];
  return h("p", `divine-rate${tight ? " tight" : ""}`, { key: "divine", title: d ? `Average rate on the Currency Exchange, ${hourSpan(d.hour)}` : undefined },
    d ? [price("1", "divine"), h("span", "", null, "="), ...others.flatMap((c, i) => [i > 0 && h("span", "", null, "or"), price(num(d.buys[c]), c)]), h("span", "rate-hour", null, hourSpan(d.hour))]
    : v.divineLoading ? "Loading the divine rate." : "There is no divine rate right now.");
}

const button = (act, label, name, cls = "", props) => h("button", `btn ${cls}`, { key: act, type: "button", "data-act": act, ...props }, icon(name), label);
const trade = (v) => button("trade", "Trade", "window", "", { disabled: v.league === null, title: "Open this search on the trade site, in your browser" });
/** What there is to say instead of a price: the main sentence, then what to do. */
const message = (name, cls, first, ...more) => h("div", "say", { key: "say" }, icon(name, `icon ${cls}`), h("div", "", null, h("p", "say-first", null, first), more.filter(Boolean).map((m) => h("p", "", null, m))));
const pickLeague = (v) => (v.leaguesLoading ? message("pending", "spin", "Loading the leagues.", "This only takes a moment.") : v.leaguesFailed ? message("warn", "warn", "Couldn't load the leagues.", "Check your internet, then press the key again.") : message("info", "note", "Pick your league at the top first.", "Prices are different in every league."));

// ---- The strip: the stats to search by
const HALF = 178; // room for words beside the tick, in half a row
const STEPPER = 92;
/** The key that searches. On Linux the number pad's own Enter isn't caught. */
const ENTER = navigator.platform.startsWith("Linux") ? "main Enter" : "Enter";
const TAGS = { rune: "rune", enchant: "enchant", implicit: "implicit", fractured: "fractured", crafted: "crafted", desecrated: "desecrated" };

/** The stat's name in the longest form that fits half a row ("Increased Cast Speed", else "Cast Speed"), or whole over a full row. */
function fitName(row) {
  const name = row.name.replace(/#%?\s?/g, "").trim();
  const tag = row.searchable ? row.from.map((f) => TAGS[f] ?? f).join(", ") : "can't be searched";
  const room = HALF - (row.searchable && row.min !== null ? STEPPER : 0) - (tag ? widthOf(tag) + 20 : 0);
  const res = name.replace(/ Resistances?\b/i, " res");
  const bare = res.replace(/^Increased (.)/, (_, c) => c.toUpperCase());
  const short = [name, res, bare, bare.replace(/ of Items found$/i, " of items")].find((s) => widthOf(s) <= room);
  return { name, tag, text: short ?? name, wide: short === undefined };
}
/** Every row's name and width. `list`: one to a row, with its tier. Else one left over without a neighbour gets a full row, and its full name. */
function fitNames(rows, list) {
  const fits = rows.map(fitName);
  if (list) return { fits: fits.map((f) => ({ ...f, wide: true, text: f.name })), tight: fits.length > 7, tiers: rows.some((r) => r.tiers) };
  const half = fits.filter((f) => !f.wide);
  if (half.length % 2) Object.assign(half.at(-1), { wide: true, text: half.at(-1).name });
  return { fits, tight: fits.length - Math.floor(half.length / 2) > 7 };
}
function stepper(s, row, i) {
  const typing = s.typing?.row === i ? s.typing : null;
  const step = (dir, name) => {
    const next = Math.round((row.min + dir * row.step) * 100) / 100;
    const to = next > 0 ? next : row.min > 1 ? 1 : null;
    return h("button", "step-btn", { type: "button", "data-act": "min", "data-row": i, "data-value": to, disabled: to === null, title: dir < 0 ? "Lower the minimum" : "Raise the minimum" }, icon(name, "icon sm"));
  };
  // Not searched by: the item's own number. Ticked: the minimum.
  const text = typing ? typing.text : minimum(row.on ? row.min : row.value ?? row.min);
  const shown = [row.average && h("span", "avg", null, "avg"), h("span", `digits${typing?.fresh ? " selected" : ""}`, null, text), typing && !typing.fresh && h("span", "caret"), row.unit];
  return h("span", "stepper", null,
    step(-1, "minus"),
    s.canType ? h("button", `field${typing ? " active" : ""}`, { key: "field", type: "button", "data-act": "type", "data-row": i, title: row.average ? "Click to type a minimum for the average" : "Click to type a minimum" }, shown) : h("span", "field plain", { key: "plain" }, shown),
    step(1, "plus"));
}
/** "T3 31–35%": its tier and what that can roll. Two of the same stat added up: "T1 + T2". */
const tierCell = ({ tiers, range, unit }) => h("span", "tier", { key: "tier" }, tiers && h("strong", "", null, tiers.map((t) => `T${t}`).join(" + ")), range && h("span", "", null, `${minimum(range.min)}–${minimum(range.max)}${unit}`));
function tierWords({ tiers, range, unit }) {
  if (!tiers) return "";
  if (tiers.length > 1) return ` Added up from tiers ${tiers.slice(0, -1).join(", ")} and ${tiers.at(-1)}.`;
  return ` Tier ${tiers[0]}${range ? `, which rolls ${minimum(range.min)} to ${minimum(range.max)}${unit}` : ""}. Tier 1 is the best.`;
}
function statCell(s, row, i, fit, tiers) {
  const has = row.value === null ? "" : row.average ? ` The trade site compares the average of the two numbers, here ${minimum(row.value)}.` : ` This item has ${minimum(row.value)}${row.unit}.`;
  const title = `${fit.name}.${row.reduced && row.min !== null ? " Searched as at least this much reduced." : ""}${has}${tierWords(row)}`;
  const words = h("span", "tick-words", null, fit.text, fit.tag && h("span", "badge", null, fit.tag));
  const cls = `cell${fit.wide ? " whole" : ""}${row.on && row.searchable ? " on" : ""}`;
  if (!row.searchable) return h("div", `${cls} off`, { title: `${title} The trade site can't search it.` }, h("span", "tick", null, h("span", "no-tick", null, icon("cross", "icon sm")), words));
  return h("div", cls, { title },
    h("label", "tick", null, h("input", "", { type: "checkbox", checked: row.on, "data-act": "tick", "data-row": i }), words),
    tiers && tierCell(row),
    row.min !== null && stepper(s, row, i));
}
function currencyPicker(s) {
  const label = (c) => (c === "any" ? ["any currency"] : [orb(c), h("span", "", null, currencyName(c))]);
  return picker({ name: "currency", cls: "small", title: "Which prices the search finds", label: label(s.currency), options: s.currencies.map((c) => ({ chosen: c === s.currency, label: label(c) })), down: ui.down });
}
/** Where the minimums start, in the words Settings uses for it. The button has room for less. */
const marginText = (m) => (m ? `${m}% below the item` : "The item's own values");
const marginShort = (m) => (m ? `${m}% below` : "item's values");
function marginPicker(s) {
  return picker({ name: "margin", cls: "margin", title: "How far below the item's own numbers the minimums start", label: h("span", "pick-text", null, "Minimums: ", h("strong", "", null, marginShort(s.margin))), options: s.margins.map((m) => ({ chosen: m === s.margin, label: marginText(m) })), down: true });
}
const ticks = (s) => s.rows.filter((r) => r.on && r.searchable).length;

function strip(v, { fits, tight, tiers }) {
  const s = v.search;
  const gear = v.kind === "gear";
  const n = ticks(s);
  const base = s.by === "base";
  const title = base ? `${v.item.baseType ?? v.item.name}${n ? " with at least" : ""}` : gear ? `${s.onlyBase && v.item.baseType ? v.item.baseType : `Any ${v.item.type ?? "item"}`} with these stats` : n ? "With these stats" : "Any rolls";
  const again = s.answer !== null;
  return h("section", "sec", { key: "strip" },
    s.canChoose && h("div", `by-seg${tight ? " tight" : ""}`, { key: "by", role: "group", "aria-label": "Search by" },
      [["stats", "By its stats", "Find items with the stats you tick"], ["base", "As a base item", "Find this base to craft on, whatever its stats"]].map(([by, label, title]) =>
        h("button", "by-btn", { key: by, type: "button", "data-act": "by", "data-by": by, "aria-pressed": String(s.by === by), title }, label))),
    h("h2", "sec-head", null,
      h("span", "sec-title", { title }, title),
      s.typing ? h("span", "sec-meta typing-hint", { key: "hint" }, h("strong", "", null, ENTER), s.canSearch ? " to search, " : " to finish, ", h("strong", "", null, "Esc"), " to cancel") : !base && (gear || n > 0) && s.rows.some((r) => r.searchable && r.min !== null) && h("span", "sec-meta has-menu", { key: "margin" }, marginPicker(s))),
    h("div", `strip${tight ? " tight" : ""}${gear && !base ? " list" : ""}`, null, s.rows.map((r, i) => statCell(s, r, i, fits[i], tiers))),
    h("div", `strip choices${tight ? " tight" : ""}`, null,
      s.onlyBase !== null && h("div", `cell${s.onlyBase ? " on" : ""}`, { key: "base", title: `Only ${v.item.baseType ?? "this base"}` }, h("label", "tick", null, h("input", "", { type: "checkbox", checked: s.onlyBase, "data-act": "base" }), h("span", "tick-words", null, "Only this base"))),
      h("div", `cell${s.onlyBase === null ? " whole" : ""}`, { key: "currency" }, h("span", "cell-label", null, "Priced in"), currencyPicker(s))),
    h("div", "actions", null,
      s.live && button("search", again ? "Search again" : "Search", "search", again && !s.answer.stale ? "" : "primary", { disabled: !s.canSearch }),
      trade(v),
      s.answer !== null && s.state !== "searching" && problem(v) && h("p", "again", { key: "again", title: problem(v).slice(2).join(" ") }, problemLine(s))));
}

// ---- Listings, and everything that can be there instead
/** `problem` in one short line beside Trade: with listings on show, a message above them would move everything. */
const problemLine = (s) =>
  s.block ? `${s.block.why === "wait" ? "You can search" : "The site refused. Search"} again in ${left(s.block.until)}.`
  : s.state === "timeout" ? "The trade site didn't answer."
  : s.state === "offline" ? "Couldn't reach the trade site."
  : s.state === "complex" ? "Too many stats. Untick one or two."
  : "The site couldn't do this search.";
/** Why the last search has no answer, or why the next one can't be sent. */
function problem(v) {
  const s = v.search;
  // The wait can be the app's own, so it doesn't say who asked.
  if (s.block?.why === "wait") return ["warn", "warn", `Too many searches for now. You can search again in ${left(s.block.until)}.`, "Nothing is sent by itself."];
  if (s.block) return ["warn", "warn", "The trade site refused the search.", "Use Trade to open it in your browser.", `You can search here again in ${left(s.block.until)}.`];
  if (s.state === "timeout") return ["warn", "warn", "The trade site didn't answer.", "Try again, or use Trade to open it in your browser."];
  if (s.state === "offline") return ["warn", "warn", "Couldn't reach the trade site.", "Check your internet, then search again. The site may also be down."];
  if (s.state === "complex") return ["warn", "warn", "That's more stats than the trade site takes in one search.", "Untick one or two, then search again."];
  if (s.state === "failed") return ["warn", "warn", "The trade site couldn't do this search.", `${v.kind === "unique" && !ticks(s) ? "Check the league" : "Try other stats"}, or use Trade to open it in your browser.`];
  return null;
}

function noListings(v) {
  const s = v.search;
  const n = s.answer.stats;
  if (s.by === "base" && !s.answer.stale) return message("info", "note", "No listings for this base right now.", n ? "Untick a line, or lower its minimum." : "Use Trade to look again later.");
  const what = n === 0 ? "No listings for this item right now." : n === 1 ? "No listings match this stat." : `No listings match ${n === 2 ? "both" : `all ${n}`} stats.`;
  const how = n === 0 ? "" : n === 1 ? "Lower its minimum or search by another." : "Untick one or lower a minimum.";
  const also = [s.answer.currency !== "any" && "allow any currency", !s.answer.stale && n > 0 && s.margin === 0 && "start 10% below the item", !s.answer.stale && s.onlyBase && "untick Only this base"].filter(Boolean).join(", or ");
  return message("info", "note", [what, how].filter(Boolean).join(" "), also && `You can also ${also}.`);
}

function ratesLine(v) {
  const { answer, rates } = v.search;
  const others = [...new Set(answer.listings.map((l) => l.currency))].filter((c) => c !== v.unit);
  if (!others.length) return null;
  const rated = others.filter((c) => rates && Object.hasOwn(rates.rates, c));
  const none = others.filter((c) => !rated.includes(c)).map(currencyName);
  if (!rated.length) return v.search.ratesLoading ? "Loading the exchange rates." : `There is no exchange rate${rates ? ` for ${others.map(currencyName).join(" or ")}` : " right now"}, so prices are only shown as listed.`;
  // Those in the line at the top aren't said twice.
  const parts = rated.filter((c) => !v.divine || (c !== "divine" && !v.divine.buys[c])).map((c) => `1 ${currencyName(c)} is ${num(rates.rates[c])} ${currencyName(v.unit)}`);
  return [
    parts.length > 0 && `${parts.join(" and ")} (${hourSpan(rates.hour)}).`,
    none.length > 0 && `There is no exchange rate for ${none.length > 1 ? `${none.slice(0, -1).join(", ")} and ${none.at(-1)}` : none[0]}.`,
  ].filter(Boolean).join(" ");
}

function listings(v, tight) {
  const s = v.search;
  const a = s.answer;
  const busy = s.state === "searching";
  const found = a.listings;
  // The column is for comparing: only when a listing is in another currency and there is a rate for one.
  const mixed = found.some((l) => l.currency !== v.unit);
  const convert = mixed && (found.some((l) => l.currency !== v.unit && l.value !== null) || (s.ratesLoading && !s.rates));
  const pictures = found.some((l) => orbs.has(l.currency));
  const longest = Math.max(0, ...found.map((l) => listed(l.amount).length));
  const row = (l) => {
    const own = l.currency === v.unit;
    const age = (Date.now() - l.listedAt) / 1000;
    const how = age < 3600 ? "fresh" : age > 3 * DAY ? "old" : "";
    const value = l.value === null ? (s.ratesLoading ? "" : "–") : own ? listed(l.value) : l.value >= 10 ? Math.round(l.value).toLocaleString("en-US") : num(l.value);
    return h("tr", "", null,
      h("td", "c-ask", null, price(listed(l.amount), l.currency)),
      convert && h("td", `c-value${own || l.value === null ? "" : " converted"}`, { key: "value" }, !own && l.value !== null && h("span", "about", null, "≈"), value),
      h("td", `c-age ${how}`, { key: "age", title: how === "fresh" ? "Listed less than an hour ago" : how === "old" ? "Listed more than 3 days ago" : undefined }, how && h("span", "pip"), ago(l.listedAt)));
  };
  const note = busy
    ? h("span", "sec-meta", { key: "busy" }, icon("pending", "icon spin"), "Searching")
    : a.stale
      ? h("span", "sec-meta warn", { key: "stale" }, icon("warn"), s.canSearch ? "Search again to update" : v.kind === "gear" && !ticks(s) ? "Tick a stat to search" : "Out of date")
      : h("span", "sec-meta", { key: "total" }, `${a.total.toLocaleString("en-US")} listed${v.kind === "unique" && a.stats === 0 ? ", any rolls" : ""}`);
  const rates = ratesLine(v);
  return h("section", `sec results${a.stale || busy ? " stale" : ""}`, { key: "results" },
    h("h2", "sec-head", null, h("span", "sec-title", null, found.length === 10 ? "Ten cheapest listings" : "Cheapest listings"), note),
    found.length === 0
      ? h("div", "answer", { key: "none" }, a.total > 0 ? message("info", "note", "These listings have no price to show.", "Use Trade to see them in your browser.") : noListings(v))
      : h("div", "answer", { key: "some" },
          h("table", `ruled asks${pictures ? " with-orbs" : ""}${longest > 3 ? " long" : longest < 2 ? " short" : ""}${tight ? " tight" : ""}`, null,
            h("thead", "", null, h("tr", "", null, h("th", "c-ask", { scope: "col" }, "Asking price"), convert && h("th", "c-value", { key: "value", scope: "col" }, `In ${v.unit}`), h("th", "c-age", { key: "age", scope: "col" }, "Listed"))),
            h("tbody", "", null, found.map(row))),
          h("div", "under", null,
            a.total < 5 && h("p", "rough", { key: "rough" }, icon("info", "icon sm"), `Only ${plural(a.total, "listing")}, so this is a rough guide.`),
            h("p", "", { key: "asks" }, "Asking prices, not sales. It may sell for less."),
            rates && h("p", "small", { key: "rates" }, rates),
            Date.now() - a.at > 60_000 && h("p", "small", { key: "at" }, `Searched ${ago(a.at)}.`))));
}

/** The listings' own shape while they load, so they come in without moving anything. */
const loadingListings = (tight) =>
  h("section", "sec results", { key: "loading" },
    h("h2", "sec-head", null, h("span", "sec-title", null, "Ten cheapest listings"), h("span", "sec-meta", null, icon("pending", "icon spin"), "Searching the trade site")),
    h("div", `waiting${tight ? " tight" : ""}`, { "aria-hidden": "true" }, h("div", "wait-head"), Array.from({ length: 10 }, () => h("div", "wait-row", null, h("span", "sk"), h("span", "sk"))), h("div", "wait-foot")));

function results(v, { tight }) {
  const s = v.search;
  if (!s.live) return message("info", "note", "Live search is switched off in Settings.", "Use Trade to search in your browser.");
  if (s.answer) return listings(v, tight);
  if (v.league === null) return pickLeague(v);
  if (s.state === "searching") return loadingListings(tight);
  const stopped = problem(v);
  if (stopped) return message(...stopped);
  if (s.by === "base") return h("div", "say plain", { key: "idle" }, h("div", "", null, h("p", "", null, "The ten cheapest listings will show here."), h("p", "", null, "The item isn't sent anywhere until you search.")));
  if (v.kind === "gear" && !s.rows.some((r) => r.searchable)) return message("info", "note", "This item has no stats to search by.", "Use Trade to search in your browser.");
  if (v.kind === "gear" && !ticks(s)) return message("info", "note", ui.noHigh ? "No high rolls to search by. Tick a stat to search." : "Tick a stat to search.");
  if (s.clickFirst || v.kind === "unique") return message("info", "note", "Click Search to see the ten cheapest listings.");
  return h("div", "say plain", { key: "idle" }, h("div", "", null, h("p", "", null, "The ten cheapest listings will show here."), h("p", "", null, "The item isn't sent anywhere until you search.")));
}

// ---- Items sold on the Currency Exchange
/** The sampled hours in their direction's colour. A day without trades leaves a gap. */
function graph(points, tone) {
  const width = 446, height = 124, px = 18, top = 26, bottom = height - 26;
  const prices = points.map((p) => p.price).filter((p) => p !== null);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  // The same decimals on every day, so they compare at a glance.
  const digits = hi >= 100 || prices.every(Number.isInteger) ? 0 : hi >= 10 ? 1 : hi >= 1 ? 2 : Math.min(6, Math.ceil(-Math.log10(hi)) + 1);
  const say = (n) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const r = (n) => Math.round(n * 10) / 10;
  const x = (i) => r(points.length > 1 ? px + (i * (width - 2 * px)) / (points.length - 1) : width - px);
  const y = (p) => r(hi === lo ? (top + bottom) / 2 : top + ((hi - p) / (hi - lo)) * (bottom - top));
  const runs = [];
  points.forEach((p, i) => {
    if (p.price === null) return;
    if (i && points[i - 1].price !== null) runs.at(-1).push(i);
    else runs.push([i]);
  });
  const lines = runs.filter((run) => run.length > 1).map((run) => ({ run, line: run.map((i) => `${x(i)},${y(points[i].price)}`).join(" ") }));
  return h("svg", `trend ${tone}`, { viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": `Price, one hour each day: ${points.map((p) => (p.price === null ? "no trades" : say(p.price))).join(", ")}` },
    h("linearGradient", "", { id: "trend-fill", x1: 0, y1: 0, x2: 0, y2: 1 }, h("stop", "", { offset: 0, "stop-opacity": 0.22 }), h("stop", "", { offset: 1, "stop-opacity": 0 })),
    lines.map(({ run, line }) => h("polygon", "trend-area", { points: `${x(run[0])},${height - 1} ${line} ${x(run.at(-1))},${height - 1}` })),
    h("path", "trend-base", { d: `M0 ${height - 0.5}H${width}` }),
    lines.map(({ line }) => h("polyline", "trend-line", { points: line })),
    points.flatMap((p, i) => {
      if (p.price === null) return [];
      const last = i === points.length - 1;
      const near = [points[i - 1]?.price, points[i + 1]?.price].filter((n) => typeof n === "number");
      const below = near.length > 0 && near.reduce((a, n) => a + n, 0) / near.length > p.price;
      const cy = y(p.price);
      const half = widthOf(say(p.price)) * 0.56; // the last one is bold
      return [h("circle", "trend-dot", { cx: x(i), cy, r: last ? 4.5 : 3 }), h("text", `trend-text${last ? " now" : ""}`, { x: r(Math.max(half, Math.min(width - half, x(i)))), y: r(cy + (below ? 19 : -10)), "text-anchor": "middle" }, say(p.price))];
    }));
}

function exchange(v) {
  const x = v.exchange;
  const foot = h("footer", "foot actions", { key: "foot" }, trade(v));
  const p = x.price;
  if (v.league === null) return [pickLeague(v), foot];
  if (x.state === "failed") return [message("warn", "warn", "The exchange's prices couldn't be loaded.", "Use Trade to look on the trade site."), foot];
  if (x.state === "noTrades") return [message("info", "note", "No trades in the last six hours.", "Use Trade to see what sellers ask."), foot];
  if (x.state === "offline" && !p) return [message("warn", "warn", "Couldn't load the exchange's prices.", "Check your internet, then press the key again."), foot];

  const wait = h("span", "sk");
  const row = (cls, name, value, label = name) => h("tr", cls, { key: name }, h("th", "", { scope: "row" }, label), h("td", "", null, value));
  const pct = p?.change ? Math.round(p.change.pct) : 0;
  // A small price is easier to read the other way round: how many one orb buys.
  const under = p?.thin ? [icon("info", "icon sm"), "Few sold, a rough guide"] : p && p.price > 0 && p.price < 0.1 ? [`1 ${p.unit} buys about ${num(Math.round(1 / p.price))}`] : undefined;
  const average = under ? ["Average price", h("span", "thin", null, ...under)] : "Average price";
  const tone = pct > 0 ? "ok" : pct < 0 ? "bad" : "";
  const change = !p || (x.weekLoading && !p.change)
    ? wait
    : !p.change
      ? h("span", "none", null, "no earlier trades")
      : h("span", `change ${tone}`, null, pct !== 0 && icon(pct > 0 ? "up" : "below", "icon sm"), pct === 0 ? "about the same" : `${pct > 0 ? "up" : "down"} ${Math.abs(pct).toLocaleString("en-US")}%`);
  // Before a league began there's nothing: those days are left out once it's known.
  let points = p?.points ?? [];
  if (!x.weekLoading) points = points.slice(Math.max(0, points.findIndex((q) => q.price !== null)));
  const days = points.length > 1 ? Math.round((points.at(-1).hour - points[0].hour) / DAY) : 0;
  const span = days || p?.change?.days || 7;
  const few = !!p && !x.weekLoading && points.filter((q) => q.price !== null).length < 2;
  return [
    x.state === "offline" && h("p", "notice warn", { key: "offline" }, icon("warn"), "Couldn't load new prices. This is the last price PoEssential saved."),
    h("section", "sec", { key: "facts" }, h("table", "ruled facts-table", null, h("tbody", "", null,
      row("first", "Average price", p ? price(num(p.price), p.unit) : wait, average),
      p?.divine && (p.divine >= 1 ? row("", "In divine", price(num(p.divine), "divine")) : row("", "1 divine buys", num(1 / p.divine))),
      row("", "In the hour", p ? hourSpan(p.hour) : wait),
      row("", "Traded that hour", p ? p.traded.toLocaleString("en-US") : wait),
      row("", `Change over ${plural(p?.change?.days ?? span, "day")}`, change)))),
    !few && h("section", "sec", { key: "week" },
      h("h2", "sec-head", null, h("span", "sec-title", null, span === 1 ? "Last day" : `Last ${span} days`), h("span", "sec-sub", null, x.weekLoading ? "loading" : `in ${p?.unit ?? v.unit}, one hour from each day`)),
      p ? graph(points, tone) : h("div", "graph-wait", { key: "wait" }),
      h("div", "graph-ends", null, h("span", "", null, `${plural(span, "day")} ago`), h("span", "", null, p && x.state === "offline" ? "Saved hour" : "Latest hour"))),
    foot,
  ];
}

function nothing(v) {
  const text = v.reason === "unidentified" ? ["Identify it first.", "PoEssential can't price an unidentified item."] : ["PoEssential can't price this kind of item yet.", "Use Trade to look for it in your browser."];
  return [message("info", "note", ...text), v.league === null && pickLeague(v), h("footer", "foot actions", { key: "foot" }, trade(v))];
}

const keyHint = (p) => h("footer", "hint", { key: "keys" }, h("span", "kbd", null, "Esc"), " closes", p.hotkey && [h("span", "sep", null, "·"), h("span", "kbd", null, p.hotkey), " prices another item"]);

// ---- Drawing
function content(v) {
  const fit = v.search && fitNames(v.search.rows, v.kind === "gear" && v.search.by === "stats");
  const body = v.exchange ? exchange(v) : v.search ? [strip(v, fit), results(v, fit)] : nothing(v);
  // With many stats the room goes to the listings.
  return [head(v), divineLine(v, fit?.tight), ...body, payload.showHint && !fit?.tight && keyHint(payload)].flat().filter(Boolean);
}
/** How tall the panel is with this in it. It fills a window that is taller than it needs (it never gets shorter for an item): measured without that. */
function measure() {
  root.classList.add("measure");
  const height = root.scrollHeight + 2;
  root.classList.remove("measure");
  return height;
}
/** How tall it gets with ten listings: the loading ones have their shape. Undefined when none can come. */
function roomFor(v) {
  if (!v.search?.live || (v.kind === "gear" && v.search.by === "stats" && !v.search.canChoose && !v.search.rows.some((r) => r.searchable))) return undefined;
  patch(root, content({ ...v, league: v.league ?? "Standard", search: { ...v.search, state: "searching", answer: null, typing: null } }));
  return measure();
}

/** Brings the page up to date, and tells the window when its height changed (`always` for a new item: it opens on the answer, which also says how tall it may become). */
function redraw(always = false) {
  if (!payload || !root?.isConnected || !fontsReady) return;
  const v = payload.price;
  root.className = `frame panel price-check${v.search?.typing ? " typing" : ""}`;
  // Drawn first and replaced below, before anything shows.
  const room = always ? roomFor(v) : undefined;
  patch(root, content(v));
  // The currency menu opens upwards, unless that would leave the panel.
  const menu = root.querySelector(".pick-menu.upward");
  if (menu && menu.getBoundingClientRect().top < root.getBoundingClientRect().top + 4) {
    ui.down = true;
    return redraw(always);
  }
  const height = measure();
  if (always || height !== sentHeight) onHeight?.(height, room);
  sentHeight = height;
  countDown(v.search?.live ? v.search.block : null);
}

let timer;
/** A wait counts down on the page. When it's over, the main process sends a new view. */
function countDown(block) {
  clearTimeout(timer);
  if (block && block.until > Date.now()) timer = setTimeout(() => redraw(), Math.max(50, (block.until - Date.now()) % 1000));
}

/** Draws a price check in `box`. `isNew`: another item, not an update of the open one. `resize(height, room)`: room only for an item that can have listings. */
export function showPrice(box, p, isNew, resize) {
  payload = p;
  onHeight = resize;
  if (isNew) {
    ui = { noHigh: p.price.kind === "gear" && !ticks(p.price.search) };
    root = document.createElement("article");
    root._v = { props: {} };
    box.replaceChildren(root);
    loadOrbs();
  }
  redraw(isNew);
}
/** Something else is shown now. */
export function leavePrice() {
  payload = null;
  clearTimeout(timer);
}

/** The state in a sentence, for screen readers. */
export function priceSentence({ price: v }) {
  const s = v.search;
  const p = v.exchange?.price;
  if (p) return `${v.item.name}: average price ${num(p.price)} ${currencyName(p.unit)}, ${hourSpan(p.hour)}.`;
  const a = s?.answer;
  if (a && !a.stale && s.state !== "searching") return a.listings.length ? `${v.item.name}: cheapest asking price ${listed(a.listings[0].amount)} ${currencyName(a.listings[0].currency)}, ${a.total} listed.` : `${v.item.name}: no listings.`;
  return "";
}

// ---- What the player does. One listener, so patching never has to move handlers.
document.addEventListener("click", (e) => {
  if (!payload || !root?.contains(e.target)) return;
  const id = payload.requestId;
  const at = e.target.closest("[data-act]");
  const act = at?.disabled ? undefined : at?.dataset.act;
  // A tick reports itself as a change (below); its label isn't "elsewhere".
  const ticking = e.target.closest("label.tick");
  const menu = ui.menu;
  if (menu && act !== "menu") {
    ui.menu = null;
    ui.down = false;
  }
  const api = bridge();
  const row = Number(at?.dataset.row);
  if (act === "menu") {
    ui.menu = menu === at.dataset.menu ? null : at.dataset.menu;
    ui.down = false;
    if (payload.price.search?.typing) api?.endTyping(id);
  } else if (act === "min") api?.min(id, row, Number(at.dataset.value));
  else if (act === "type") api?.type(id, row);
  else if (act === "by") api?.by(id, at.dataset.by);
  else if (act === "league" || act === "currency" || act === "margin") api?.[act](id, Number(at.dataset.index));
  else if (act === "search" || act === "trade") api?.[act](id);
  else if (!ticking && payload.price.search?.typing) api?.endTyping(id);
  if (ui.menu !== menu) redraw();
});
document.addEventListener("change", (e) => {
  if (!payload || !root?.contains(e.target)) return;
  const { act, row } = e.target.dataset;
  if (act === "tick") bridge()?.tick(payload.requestId, Number(row), e.target.checked);
  else if (act === "base") bridge()?.onlyBase(payload.requestId, e.target.checked);
});
