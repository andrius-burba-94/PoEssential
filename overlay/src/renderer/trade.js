// The trade search pickers Item targets and Guide gap share: the trade site's Status filter and
// the league. Text only, no HTML strings.
import { el } from "./ui.js";

/** The trade site's Status choices, in its order and words (main/store.ts TRADE_STATUSES). */
export const TRADE_STATUSES = [
  ["securable", "Instant Buyout"],
  ["available", "Instant Buyout and In Person"],
  ["onlineleague", "In Person (Online in League)"],
  ["online", "In Person (Online)"],
  ["any", "Any"],
];
export const DEFAULT_TRADE_STATUS = "securable";

/** The Status dropdown, on `value`. */
export function statusSelect(value) {
  const select = el("select");
  select.title = "Which listings the trade site shows";
  for (const [id, label] of TRADE_STATUSES) {
    const o = el("option", null, label);
    o.value = id;
    select.append(o);
  }
  select.value = value;
  return select;
}

/** Brings a drawn league field to a league picked elsewhere. False: it can't show it, so it needs drawing again. */
export function showLeague(field, league) {
  if (field instanceof HTMLSelectElement && [...field.options].some((o) => o.value === league)) field.value = league;
  return field.value === league;
}

/** The league picker: a list of the trade site's leagues, or a text field without them (offline). */
export function leagueField(l) {
  if (!l?.leagues?.length) {
    const input = el("input");
    input.type = "text";
    input.maxLength = 60;
    input.placeholder = "Your league, e.g. Standard";
    if (l?.league) input.value = l.league;
    return input;
  }
  const select = el("select");
  // A private league isn't in the public list: keep it as the first choice.
  const names = l.league && !l.leagues.includes(l.league) ? [l.league, ...l.leagues] : l.leagues;
  for (const name of names) {
    const o = el("option", null, name === l.current ? `${name} (current league)` : name);
    o.value = name;
    select.append(o);
  }
  select.value = l.league ?? l.current ?? names[0];
  return select;
}
