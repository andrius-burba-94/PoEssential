// Settings, Price check: its key, live search, and the league and currency prices are looked up in.
// The pop-up changes the league and the currency too; both places show the same saved choice.
import { leagueField, showLeague } from "./trade.js";
import { el, infoTip } from "./ui.js";

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** A setting like those in settings.html: name (and an info button), what it does, its controls, and room for a problem. */
function setting(name, hint, controls, { info, problem } = {}) {
  const title = el("h3", "", name);
  return el("div", "setting", el("div", "setting-text", info ? el("div", "setting-name", title, info) : title, el("p", "hint", hint)), el("div", "setting-ctl", ...controls), problem);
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
  const about = infoTip("What a search sends", [
    el("p", "", "A search also says the item's rarity, whether it is corrupted or mirrored, its base (for uniques, with Only this base, or as a base item, then with its item level, quality and rune sockets), whether six sockets are linked, and which listings count (the Status you picked under Item targets)."),
    el("p", "", "Pricing an item can also download the site's list of leagues, the Currency Exchange's hourly prices and, once, the pictures of three orbs (from where item pictures come from). None of these requests says which item it's for."),
    el("p", "", "Every request names PoEssential and its version, and never your account or character."),
    el("p", "", "Switched off, nothing is searched. Prices from the Currency Exchange still work, and Trade still opens the search in your browser."),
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
    setting("Hotkey", "Hover an item in game and press it to see its price. While you type a minimum on the pop-up, it catches the number keys, Backspace and Enter, so they don't reach the game.", [recorder.box, recorder.button, remove], { problem: recorder.problem }),
    setting(
      "Live search",
      "Pricing a unique, or searching for other gear, sends its name (uniques), the ticked stats with their minimums, its type, the league and the currency to the official trade site, pathofexile.com. Grinding Gear Games doesn't offer this search for apps, so the site may refuse it or make you wait. Searches may also count towards the limit in your browser.",
      [el("label", "check", live, el("span", "", "On"))],
      { info: about },
    ),
    setting("League", "Used for every price, and for the searches in Item targets and Guide gap. You can also change it on the pop-up.", [holder], { problem: leagueProblem }),
    setting("Price currency", currencyHint, [currency]),
    setting("Minimums", "A search starts from the item's own numbers, or below them to find more items to compare with. You can also change it on the pop-up.", [margin]),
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
      currencyHint.textContent = `Which listings a search finds. Prices in other currencies also show their value in ${p.unit}.`;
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
