// Settings, Price check: its key, live search, and the league and currency prices are looked up in.
// The pop-up changes the league and the currency too; both places show the same saved choice.
import { leagueField, showLeague } from "./trade.js";
import { el, infoTip } from "./ui.js";

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Its name (and an info button) beside its controls, what it does on whole lines below, and room for a problem. */
function setting(name, hint, controls, { info, problem } = {}) {
  return el("div", "setting lined",
    el("div", "setting-name", el("h3", "", name), info),
    el("div", "setting-ctl", ...controls),
    el("div", "setting-hint", ...[hint].flat().map((line) => el("p", "hint", line))),
    problem);
}
function button(label, cls = "btn") {
  const b = el("button", cls, label);
  b.type = "button";
  return b;
}
function problemLine() {
  const p = el("p", "status bad");
  p.setAttribute("role", "alert");
  return p;
}
function dropdown(label) {
  const s = el("select");
  s.setAttribute("aria-label", label);
  return s;
}

/**
 * Fills the section. Returns `recorder` (the parts settings.js records a key with), `render(state,
 * recording)` for every new state, and `shown()` for when the section opens: only then is the
 * trade site's league list asked for.
 */
export function mountPriceSettings(pane, api, onState) {
  const recorder = { pane: "price", box: el("span", "hotkey-box"), button: button("Change"), problem: problemLine() };
  recorder.box.setAttribute("aria-live", "polite");
  const remove = button("Remove", "btn ghost");
  remove.title = "Go without a price check key";
  remove.addEventListener("click", async () => {
    if (recorder.box.classList.contains("recording")) recorder.button.click(); // stops waiting for keys
    onState(await api.setHotkey("", "price"));
  });

  const live = el("input");
  live.type = "checkbox";
  live.setAttribute("aria-label", "Live search");
  live.addEventListener("change", async () => onState(await api.setPriceSearch(live.checked)));
  const part = (name, text) => el("p", "", el("strong", "", `${name}:`), ` ${text}`);
  const about = infoTip("What a search sends", [
    part("Sent", "the item's name (uniques), type and rarity, the stats you ticked with their minimums, the league, the currency, and which listings count (the Status you picked under Item targets). Also whether it's corrupted, mirrored or six-linked."),
    part("Its base", "sent for uniques, with Only this base, and as a base item, then with its item level, quality and rune sockets."),
    part("Limits", "Grinding Gear Games doesn't offer this search for apps, so the site may refuse it. Searches may also count towards the limit in your browser."),
    part("Also downloaded", "the list of leagues, the Currency Exchange's hourly prices and, once, three orb pictures. These requests don't say which item it's for."),
    part("Never sent", "your account or character. Every request names PoEssential and its version."),
    part("Switched off", "nothing is searched. Prices from the Currency Exchange still work, and Trade still opens the search in your browser."),
  ]);

  const currency = dropdown("Price currency");
  currency.addEventListener("change", async () => onState(await api.setPriceCurrency(currency.value)));
  const currencyHint = el("span");
  const margin = dropdown("Minimums");
  margin.addEventListener("change", async () => onState(await api.setPriceMargin(Number(margin.value))));

  const holder = el("div", "setting-field");
  const leagueProblem = problemLine();
  let leagues; // the trade site's list, once asked for
  let saved; // the league in use, as the app last said
  let drawn; // the one the field shows
  function drawLeague() {
    drawn = saved;
    if (!leagues) {
      const wait = dropdown("League");
      wait.append(el("option", "", saved ?? "Loading leagues…"));
      wait.disabled = true;
      holder.replaceChildren(wait);
      return;
    }
    const field = leagueField({ ...leagues, league: saved ?? leagues.league });
    field.setAttribute("aria-label", "League");
    field.addEventListener("change", async () => {
      const res = await api.tradeLeague(field.value);
      leagueProblem.textContent = res?.error ?? "";
      if (!res || res.error) return;
      leagues = res;
      saved = res.league;
      followLeague();
    });
    holder.replaceChildren(field);
  }
  /** Shows a league picked elsewhere. A name being typed here isn't replaced: that waits until the field is left. */
  function followLeague() {
    if (saved === drawn) return;
    if (leagues && showLeague(holder.firstChild, saved)) drawn = saved;
    else if (!holder.contains(document.activeElement)) drawLeague();
  }
  holder.addEventListener("focusout", () => setTimeout(followLeague));

  pane.replaceChildren(
    setting("Hotkey", "Hover an item in game and press this key to see its price.", [recorder.box, recorder.button, remove], { problem: recorder.problem }),
    setting(
      "Live search",
      ["Looks up uniques and other gear on the official trade site, pathofexile.com.", "It sends the item's details, never your account. Sometimes the site makes you wait or refuses a search."],
      [el("label", "check", live, el("span", "", "On"))],
      { info: about },
    ),
    setting("League", "The league you play in. Item targets and Guide gap search in it too.", [holder], { problem: leagueProblem }),
    setting("Price currency", currencyHint, [currency]),
    setting("Minimums", "The lowest stats a search accepts. Going below your item's values finds more items to compare.", [margin]),
  );
  drawLeague();

  return {
    recorder,
    render({ price: p }, recording) {
      if (!p) return;
      if (!recording) {
        recorder.box.textContent = p.hotkey || "None";
        recorder.box.className = "hotkey-box";
        recorder.problem.textContent = p.hotkeyError ?? "";
      }
      remove.hidden = !p.hotkey || recording;
      live.checked = p.search;
      const names = p.currencies.map((c) => (c === "any" ? "Any currency" : capital(c)));
      if (currency.options.length !== names.length || p.currencies.some((c, i) => currency.options[i].value !== c))
        currency.replaceChildren(...p.currencies.map((c, i) => Object.assign(el("option", "", names[i]), { value: c })));
      currency.value = p.currency;
      if (margin.options.length !== p.margins.length)
        margin.replaceChildren(...p.margins.map((m) => Object.assign(el("option", "", m ? `${m}% below the item` : "The item's own values"), { value: String(m) })));
      margin.value = String(p.margin);
      currencyHint.textContent = `Finds items sold for this currency. Other currencies also show their value in ${p.unit}.`;
      saved = p.league;
      followLeague();
      // The texts elsewhere that name the key; they leave it out when there is none.
      for (const x of document.querySelectorAll(".price-hotkey-text")) x.textContent = p.hotkey;
      for (const x of document.querySelectorAll(".with-price-hotkey")) x.hidden = !p.hotkey;
    },
    async shown() {
      const res = (await api.tradeLeague()) ?? { league: null, leagues: [], current: null };
      const sameList = leagues && res.leagues.join("\n") === leagues.leagues.join("\n");
      leagues = res;
      saved = res.league ?? saved;
      if (!sameList && !holder.contains(document.activeElement)) drawLeague();
      else followLeague();
    },
  };
}
