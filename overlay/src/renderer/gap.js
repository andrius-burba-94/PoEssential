// The Guide gap report (docs/spec-guide-gap.md): what the guide stage has that the character
// hasn't, ranked by what it's worth, with Path of Building's numbers. Mounted in its own window
// (gap-window.js) or in the main window's report dialog (settings.js). Text only, no HTML strings.
import { artTile, el, infoTip, watchScroll } from "./ui.js";
import { gemText, refreshGemCard } from "./gem-hover.js";
import { svg } from "./icons.js";
import { rarityClass, slotName } from "./format.js";
import { DEFAULT_TRADE_STATUS, leagueField, statusSelect } from "./trade.js";

// ---- Numbers ----

const MINUS = "−";
function compact(n) {
  if (n < 0) return `${MINUS}${compact(-n)}`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return Math.round(n).toLocaleString("en-US");
}
function pct(p) {
  const a = Math.abs(p);
  const body = a >= 10 ? a.toFixed(0) : a.toFixed(1);
  return `${p > 0 ? "+" : p < 0 ? MINUS : ""}${body}%`;
}
const signed = (n) => `${n > 0 ? "+" : n < 0 ? MINUS : ""}${compact(Math.abs(n))}`;
/** A change, never colour alone: an arrow and a signed number. */
function change(text, dir) {
  const s = el("span", `d ${dir > 0 ? "up" : dir < 0 ? "down" : ""}`);
  if (dir) s.append(svg(dir > 0 ? "up" : "below", "icon tri"));
  s.append(text);
  return s;
}
function ago(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const m = Math.round(ms / 60000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

// ---- Plain words for each kind of line ----

/** "Weapon 2" -> "off hand", "Ring 1" -> "left ring": the slot as a player says it. */
function slotWords(slot) {
  const set = /Swap/.test(slot) ? " (weapon swap)" : / Set 3$/.test(slot) ? " (weapon set 3)" : "";
  if (/^Weapon 1/.test(slot)) return `main hand${set}`;
  if (/^Weapon 2/.test(slot)) return `off hand${set}`;
  if (/^Jewel/.test(slot)) return "jewel";
  return slotName(slot).toLowerCase();
}
/** What to do, in a few words, and what it is. */
function words(line) {
  const t = line.title;
  switch (line.kind) {
    case "gear":
      return { title: `Upgrade your ${slotWords(line.slot ?? t)}`, sub: line.subtitle ? `The guide uses ${line.subtitle}` : "" };
    case "flask":
      return { title: `Use the guide's ${/^Charm/.test(line.slot ?? "") ? "charm" : "flask"}`, sub: line.subtitle ?? "" };
    case "jewel":
      return { title: "Socket the guide's jewel", sub: line.subtitle ?? "" };
    case "skill":
      return { title: `Use the guide's gems for ${t.replace(/ setup$/, "")}`, sub: line.subtitle ?? "" };
    case "newSkill":
      return { title: `${t.replace(/^Add /, "Add the guide's ")}`, sub: line.subtitle ?? "" };
    case "passives":
    case "ascendancy": {
      const m = /^(.*?)(?: \+ (\d+) on the way)?$/.exec(t);
      const name = m?.[1] ?? t;
      const more = Number(m?.[2] ?? 0);
      return {
        title: `Take ${name}`,
        sub: [line.kind === "ascendancy" ? "Ascendancy passive" : "Passive", more ? `and ${more} passive${more === 1 ? "" : "s"} on the way` : ""].filter(Boolean).join(" "),
      };
    }
    case "smallPassives":
      return { title: `Take the guide's ${t.replace(/^\d+ other /, "other ")}`, sub: t };
    default:
      return { title: t, sub: line.subtitle ?? "" };
  }
}
const KIND_ICON = { jewel: "jewel", flask: "flask", skill: "book", newSkill: "book", passives: "tree", smallPassives: "tree", ascendancy: "diamond" };
function iconFor(line) {
  if (line.kind === "gear" && line.slot) {
    const s = line.slot.toLowerCase();
    for (const k of ["helmet", "gloves", "boots", "belt", "amulet"]) if (s.includes(k)) return k;
    if (s.includes("ring")) return "ring";
    if (s.includes("body")) return "body";
    if (s.includes("weapon")) return "weapon";
  }
  if (line.kind === "flask" && /^Charm/.test(line.slot ?? "")) return "charm";
  return KIND_ICON[line.kind] ?? "diamond";
}
/** The line's picture (the guide's item or gem), over its kind's icon. */
const picture = (line, cls) => artTile(line.art, svg(iconFor(line), "icon kind"), cls);

/**
 * Shows the report in `root`. `api` is window.poeGap (its own window) or poeSettings.gap (the
 * dialog). `opts.onLeave` runs when an action takes the player elsewhere (Item targets).
 */
export function mountGap(root, api, opts = {}) {
  root.classList.add("report-app");
  let status = { state: "idle" };
  let tab = "damage";
  /** The line the side panel shows: pinned by a click, else the one hovered or focused. */
  let pinned;
  /** Trade search's picks as last read from the app: Status, and { league, leagues, current }. */
  let tradeStatus = DEFAULT_TRADE_STATUS;
  let tradeLeague = null;
  let shown;

  /** A line's words with its gems' names showing their cards. `at`: where on the page (unique). */
  const named = (text, line, at, opts) => gemText(text, line.gems, { ask: api.gemCards, at: `gap:${at}`, ...opts });
  /** In the ranked list: after a short rest, above or below the name, so the side panel stays readable. */
  const IN_LIST = { focusable: false, wait: 250, stack: true };
  /** In the side panel: over the list, clear of the panel. */
  const inPanel = () => root.querySelector(".report-detail");

  const metricOf = (line) => (tab === "damage" ? line.delta.dpsPct : line.delta.ehpPct);
  const metricName = () => (tab === "damage" ? "damage" : "EHP");

  // ---- The summary band: where you stand, and what to start with ----

  function meter(label, you, guide, note) {
    const ratio = guide > 0 ? you / guide : you > 0 ? Infinity : 1;
    const fill = Math.max(0.02, Math.min(1, Number.isFinite(ratio) ? ratio : 1));
    const bar = el("span", "rm-bar", el("span", `rm-fill${ratio >= 1 ? " ahead" : ""}`));
    bar.firstChild.style.width = `${(fill * 100).toFixed(1)}%`;
    const words =
      guide <= 0 ? "the guide shows 0 here" : ratio >= 1.005 ? `${pct((ratio - 1) * 100).replace("+", "")} ahead of the guide` : ratio >= 0.995 ? "level with the guide" : `${Math.round(ratio * 100)}% of the guide`;
    return el("div", "rm",
      el("span", "rm-k", label, note ?? null),
      el("span", "rm-v", el("b", null, compact(you)), el("span", "rm-of", ` / ${compact(guide)}`)),
      bar,
      el("span", `rm-words${ratio >= 1 ? " ok" : ""}`, words),
    );
  }

  function hero(r) {
    const refresh = el("button", "btn sm", svg("undo", "icon"), "Run again");
    refresh.type = "button";
    refresh.title = "Read your character and the guide again and redo every comparison";
    refresh.addEventListener("click", () => void run(true));
    const skipped = new Set(r.skipped);
    const top = r.damage.find((l) => !skipped.has(l.id)) ?? r.defence.find((l) => !skipped.has(l.id));
    const fromDamage = top && r.damage.includes(top);
    const lead = top
      ? el("div", "rh-lead",
          picture(top, "art-tile lg"),
          el("div", null,
            el("h2", "rh-title", ...named(`${words(top).title} first`, top, "hero", { stack: true })),
            el("p", "rh-sub", "On its own it's worth ", change(`${pct(fromDamage ? top.delta.dpsPct : top.delta.ehpPct)} ${fromDamage ? "damage" : "EHP"}`, 1), "."),
          ))
      : el("div", "rh-lead", el("div", null, el("h2", "rh-title", "You match the guide"), el("p", "rh-sub", "Nothing worth 1% or more of your damage or defences.")));
    const own = r.totals.guideOwn[r.dpsKey] ?? 0;
    const fair = infoTip("About these numbers", [
      el("p", null, "Both builds use ", el("strong", null, "your"), " Path of Building settings (charges, buffs, enemy conditions), so the comparison is fair."),
      el("p", null, `With its own settings the guide shows ${compact(own)} ${r.dpsLabel}.`),
    ]);
    const age = [r.characterUpdatedAt ? `Character read ${ago(r.characterUpdatedAt)}` : "", `report from ${ago(r.createdAt)}`].filter(Boolean).join(" · ");
    return el("section", "report-hero plate",
      el("div", "rh-who",
        el("p", "rh-pair", el("strong", null, r.character.label), el("span", "rh-vs", "against"), el("strong", null, r.guide.label)),
        el("p", "rh-meta", age, refresh),
      ),
      el("div", "rh-body",
        lead,
        el("div", "rh-meters",
          meter("Damage", r.totals.yours[r.dpsKey] ?? 0, r.totals.guide[r.dpsKey] ?? 0, fair),
          meter("Life", r.totals.yours.Life ?? 0, r.totals.guide.Life ?? 0),
          meter("Effective HP", r.totals.yours.TotalEHP ?? 0, r.totals.guide.TotalEHP ?? 0),
        ),
      ),
    );
  }

  // ---- The guide's Path of Building settings ----

  function settings(r) {
    if (!r.settings.length && !r.smallSettings) return null;
    const list = el("ul", "rs-list");
    for (const s of r.settings) {
      const shares = [];
      if (Math.abs(s.dpsPct) >= 1) shares.push(change(`${pct(s.dpsPct)} damage`, Math.sign(s.dpsPct)));
      if (Math.abs(s.ehpPct) >= 1) shares.push(change(`${pct(s.ehpPct)} EHP`, Math.sign(s.ehpPct)));
      list.append(el("li", null,
        el("span", "rs-label", s.label),
        el("span", "rs-vals", `Guide: ${s.guide.toLowerCase()} · you: ${s.yours.toLowerCase()}`),
        el("span", "rs-share", ...shares),
      ));
    }
    if (r.smallSettings) list.append(el("li", "rs-more", `${r.smallSettings} more small difference${r.smallSettings === 1 ? "" : "s"}, under 1% each.`));
    const tip = infoTip("About these settings", [
      el("p", null, "What the guide's author told Path of Building to assume in a fight (charges, buffs, enemy conditions), in its Configuration tab."),
      el("p", null, "Each number is how much of the guide's own result comes from it. The comparison above uses your settings on both builds, so these don't count against you."),
    ]);
    return el("section", "report-card plate", el("h2", "rc-h", "The guide's numbers also count on", tip), list);
  }

  // ---- The ranked list and the side panel ----

  function lineRow(line, r, best) {
    const m = metricOf(line);
    const w = words(line);
    const secondary = tab === "damage"
      ? (Math.abs(line.delta.ehpPct) >= 1 ? `${pct(line.delta.ehpPct)} EHP` : "")
      : (Math.abs(line.delta.dpsPct) >= 1 ? `${pct(line.delta.dpsPct)} damage` : line.delta.life ? `${signed(line.delta.life)} life` : "");
    const hunting = (r.hunted ?? []).includes(line.id);
    const bar = el("span", "rl-bar", el("span", null));
    bar.firstChild.style.width = `${Math.max(3, Math.min(100, (m / best) * 100)).toFixed(1)}%`;
    const row = el("button", `rl${pinned === line.id ? " pinned" : ""}`,
      picture(line),
      el("span", "rl-text",
        el("span", "rl-title", ...named(w.title, line, `row:${line.id}:t`, IN_LIST), hunting ? el("span", "rl-badge", "Tracking") : null),
        w.sub ? el("span", "rl-sub", ...named(w.sub, line, `row:${line.id}:s`, IN_LIST)) : null,
      ),
      el("span", "rl-num", change(`${pct(m)} ${metricName()}`, Math.sign(m)), bar, secondary ? el("span", "rl-sec", secondary) : null),
    );
    row.type = "button";
    row.dataset.id = line.id;
    row.setAttribute("aria-pressed", pinned === line.id ? "true" : "false");
    row.addEventListener("mouseenter", () => showDetail(line));
    row.addEventListener("focus", () => showDetail(line));
    row.addEventListener("click", () => {
      pinned = pinned === line.id ? undefined : line.id;
      render();
    });
    return row;
  }

  const STAT_ROWS = (r) => [
    [r.dpsKey, "Damage"], ["Life", "Life"], ["EnergyShield", "Energy shield"], ["TotalEHP", "Effective HP"],
    ["FireResist", "Fire res."], ["ColdResist", "Cold res."], ["LightningResist", "Lightning res."], ["ChaosResist", "Chaos res."],
    ["Armour", "Armour"], ["Evasion", "Evasion"], ["Spirit", "Spirit"],
  ];

  function detail(line, r) {
    if (!line) return el("div", "rd-empty", svg("info", "icon"), el("p", null, "Point at a line to see what it changes. Click it to keep it here."));
    const w = words(line);
    const box = el("div", "rd-body");
    const g = line.guideItem;
    box.append(el("header", "rd-head",
      picture(line, "art-tile xl"),
      el("div", null,
        el("h3", "rd-title", ...named(w.title, line, "panel:t", { beside: inPanel })),
        g?.name ? el("p", `rd-item ${rarityClass(g.rarity)}`, g.name) : null,
        el("p", "rd-sub", ...named(g?.base && g.base !== g.name ? g.base : g?.name ? "" : w.sub, line, "panel:s", { beside: inPanel })),
      ),
    ));
    const table = el("table", "rd-stats");
    for (const [key, label] of STAT_ROWS(r)) {
      const b = line.before[key], a = line.after[key];
      if (b === undefined && a === undefined) continue;
      if (Math.abs((a ?? 0) - (b ?? 0)) < Math.max(0.5, Math.abs(b ?? 0) * 0.001)) continue;
      table.append(el("tr", null, el("th", null, label), el("td", null, compact(b ?? 0)), el("td", "arrow", "→"), el("td", null, compact(a ?? 0)),
        el("td", null, change(signed((a ?? 0) - (b ?? 0)), Math.sign((a ?? 0) - (b ?? 0))))));
    }
    if (table.childElementCount) box.append(el("h4", "rd-h", "Your numbers if you match it"), table);
    if (line.parts.length) {
      const parts = el("ul", "rd-parts");
      const biggest = Math.max(1, ...line.parts.map((p) => Math.abs(tab === "damage" ? p.delta?.dpsPct ?? 0 : p.delta?.ehpPct ?? 0)));
      for (const p of line.parts) {
        const d = p.delta;
        const bits = [];
        if (d && Math.abs(d.dpsPct) >= 0.5) bits.push(change(`${pct(d.dpsPct)} damage`, Math.sign(d.dpsPct)));
        if (d && Math.abs(d.ehpPct) >= 0.5) bits.push(change(`${pct(d.ehpPct)} EHP`, Math.sign(d.ehpPct)));
        if (d && !bits.length && Math.abs(d.life) >= 1) bits.push(change(`${signed(d.life)} life`, Math.sign(d.life)));
        const size = Math.abs(tab === "damage" ? d?.dpsPct ?? 0 : d?.ehpPct ?? 0);
        const bar = el("span", "rl-bar", el("span", null));
        bar.firstChild.style.width = `${Math.max(size ? 4 : 0, Math.min(100, (size / biggest) * 100)).toFixed(1)}%`;
        parts.append(el("li", null, el("span", "rp-label", ...named(p.label, line, `panel:${p.id}`, { beside: inPanel })), el("span", "rp-num", ...(bits.length ? bits : [el("span", "muted", "no change")])), bar));
      }
      const what = line.kind === "skill" ? "What each of the guide's gems adds" : "What each missing mod adds on its own";
      box.append(el("h4", "rd-h", what), parts);
    }
    for (const [i, n] of line.notes.entries()) box.append(el("p", "rd-note", svg("info", "icon"), el("span", null, ...named(n, line, `panel:n${i}`, { beside: inPanel }))));
    if (line.craft) {
      const c = line.craft;
      box.append(el("p", "rd-note craft", svg("craft", "icon"),
        el("span", null, "Crafting bench: add ", el("strong", null, c.name), ` to your ${slotWords(line.slot ?? "")} (it has an open ${c.affix}).`, c.replacesCraft ? " It replaces your current bench craft." : "")));
    }
    box.append(...actions(line, box));
    return box;
  }

  function actions(line, box) {
    const out = [];
    const row = el("div", "rd-actions");
    let explain;
    if (line.huntable) {
      const on = (status.report?.hunted ?? []).includes(line.id);
      const hunt = el("button", `btn sm${on ? " primary" : ""}`, svg(on ? "check" : "diamond", "icon"), on ? "Tracking in game" : "Track in game");
      hunt.type = "button";
      hunt.setAttribute("aria-pressed", on ? "true" : "false");
      hunt.title = on ? "Click to stop tracking" : "";
      hunt.addEventListener("click", async () => {
        status = await api.hunt(line.id, !on);
        render();
      });
      row.append(hunt);
      const slot = slotWords(line.slot ?? "");
      explain = el("p", "rd-explain", on
        ? `Tracking. When you check a ${slot} item in game with the hotkey, the panel shows a line like “Has 2 of 3 mods you're tracking”. It stops by itself once this gap is closed.`
        : `In game, the item check will point out ${slot} items that have what yours is missing, with a line like “Has 2 of 3 mods you're tracking”.`);
    }
    if (line.trade) {
      const trade = el("button", "btn sm", svg("search", "icon"), "Trade search");
      trade.type = "button";
      trade.title = "Search the official trade site for the guide's item in this slot (opens your browser)";
      trade.addEventListener("click", () => void searchTrade(line, box));
      row.append(trade);
    }
    if (line.editSlot) {
      const edit = el("button", "btn sm", svg("edit", "icon"), "Edit slot rule");
      edit.type = "button";
      edit.title = "Open Item targets on this slot, to change what counts as a good item there";
      edit.addEventListener("click", () => {
        void api.editSlot(line.editSlot);
        opts.onLeave?.();
      });
      row.append(edit);
    }
    const skip = el("button", "btn sm", svg("skip", "icon"), "Skip this");
    skip.type = "button";
    skip.title = "Hide this line for this character and guide stage (for example an item you won't chase)";
    skip.addEventListener("click", async () => {
      pinned = undefined;
      shown = undefined;
      status = await api.skip(line.id, true);
      render();
    });
    row.append(skip);
    out.push(row);
    if (line.trade) out.push(tradePicks(box));
    if (explain) out.push(explain);
    return out;
  }

  /** Trade search: opens the browser with the picked Status, in the player's league. */
  async function searchTrade(line, box) {
    const res = await api.trade(line.id);
    tradeMsg(box);
    if (res.ok) return;
    if (res.needLeague) {
      tradeMsg(box, "The trade site's league list couldn't be loaded: type your league's name below, then search again.");
      box.querySelector(".rd-trade-league")?.focus();
    } else tradeMsg(box, res.error ?? "Couldn't open the trade site.");
  }

  function tradeMsg(box, text) {
    box.querySelector(".rd-trade-msg")?.remove();
    if (text) box.querySelector(".rd-trade")?.before(el("p", "rd-note bad rd-trade-msg", svg("warn", "icon"), text));
  }

  /**
   * Trade search's Status and League, the same picks as Item targets' (saved at once, for both):
   * Instant Buyout and the current league unless the player picked others.
   */
  function tradePicks(box) {
    const status = statusSelect(tradeStatus);
    status.id = "rd-trade-status";
    status.addEventListener("change", () => {
      tradeStatus = status.value;
      void api.tradeStatus(tradeStatus);
    });
    void api.tradeStatus().then((v) => {
      if (typeof v === "string" && v !== tradeStatus) tradeStatus = status.value = v;
    });

    const holder = el("div", "rd-trade-field");
    const fill = (l) => {
      const field = leagueField(l);
      field.classList.add("rd-trade-league");
      field.id = "rd-trade-league";
      field.addEventListener("change", () => {
        void api.league(field.value).then((res) => {
          if (res?.error) return tradeMsg(box, res.error);
          tradeMsg(box);
          if (res) tradeLeague = res;
        });
      });
      holder.replaceChildren(field);
    };
    if (tradeLeague) fill(tradeLeague);
    else {
      const wait = el("select", null, el("option", null, "Loading leagues…"));
      wait.disabled = true;
      holder.append(wait);
    }
    // The saved pick (Item targets can change it too); redrawn only when it changed.
    void api.league().then((res) => {
      const l = res ?? { league: null, leagues: [], current: null };
      const same = tradeLeague && tradeLeague.league === l.league && tradeLeague.leagues.join("\n") === l.leagues.join("\n");
      tradeLeague = l;
      if (!same && holder.isConnected) fill(l);
    });

    const row = (label, field, id) => {
      const k = el("label", null, label);
      k.htmlFor = id;
      return el("div", "rd-trade-row", k, field);
    };
    return el("div", "rd-trade", row("Status", status, "rd-trade-status"), row("League", holder, "rd-trade-league"));
  }

  function showDetail(line) {
    if (pinned) return;
    shown = line?.id;
    const panel = root.querySelector(".report-detail");
    const r = status.report;
    if (panel && r) panel.replaceChildren(detail(line, r));
    refreshGemCard();
  }

  function lines(r) {
    const skipped = new Set(r.skipped);
    const list = (tab === "damage" ? r.damage : r.defence).filter((l) => !skipped.has(l.id));
    const tabs = el("div", "seg small", ...[["damage", "Damage"], ["defence", "Defence"]].map(([k, label]) => {
      const b = el("button", "seg-btn", label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", tab === k ? "true" : "false");
      b.addEventListener("click", () => {
        tab = k;
        pinned = undefined;
        render();
      });
      return b;
    }));
    tabs.setAttribute("role", "radiogroup");
    tabs.setAttribute("aria-label", "Rank by");
    const body = el("div", "report-list scroll-panel");
    body.tabIndex = -1;
    const best = Math.max(1, ...list.map((l) => metricOf(l)));
    if (!list.length) body.append(el("p", "muted report-none", tab === "damage" ? "Nothing worth 1% or more of your damage." : "Nothing worth 1% or more of your life or EHP."));
    for (const l of list) body.append(lineRow(l, r, best));
    const other = tab === "damage" ? r.other.dpsPct : r.other.ehpPct;
    if (list.length && other >= 1) {
      body.append(el("div", "rl-other", el("span", null, "Everything else together"), el("span", "muted", pct(other)),
        infoTip("What this is", el("p", null, "Changes work together: matching everything gives more than the lines added up. This is that difference, plus gaps under 1% each."), { side: "right" })));
    } else if (list.length && other <= -1) {
      body.append(el("p", "rl-other muted", "These overlap: together they're worth less than their sum."));
    }
    queueMicrotask(() => watchScroll(body));
    const current = [...r.damage, ...r.defence].find((l) => l.id === (pinned ?? shown));
    const aside = el("aside", "report-detail", detail(current, r));
    return el("section", "report-card plate report-main",
      el("header", "rc-head", el("h2", "rc-h", "What to fix first"), el("span", "rc-meta", tab === "damage" ? "by how much more damage each gives you" : "by how much more effective HP each gives you"), tabs),
      el("div", "report-split", body, aside),
    );
  }

  function extras(r) {
    const out = [];
    const notes = [...r.notes];
    if (r.extraPassives) notes.push(`You have ${r.extraPassives} passive${r.extraPassives === 1 ? "" : "s"} the guide doesn't take. Compare the trees on the Passive tree page.`);
    if (notes.length || r.errors.length) {
      const ul = el("ul", "report-notes");
      for (const [i, n] of notes.entries()) ul.append(el("li", null, svg("info", "icon"), el("span", null, ...named(n, { gems: r.noteGems }, `note${i}`, { stack: true }))));
      for (const e of r.errors) ul.append(el("li", "bad", svg("warn", "icon"), e));
      out.push(fold("Good to know", notes.length + r.errors.length, ul, "gap-notes-folded", true));
    }
    if (r.closed.length) {
      const ul = el("ul", "report-small");
      for (const c of r.closed) {
        const was = c.dpsPct >= 1 ? `${pct(c.dpsPct)} damage` : `${pct(c.ehpPct)} EHP`;
        ul.append(el("li", null, svg("check", "icon ok"), el("span", null, c.title), el("span", "muted", `done (was worth ${was})`)));
      }
      out.push(fold("Done since last time", r.closed.length, ul));
    }
    const all = new Map([...r.damage, ...r.defence].map((l) => [l.id, l]));
    const skipped = r.skipped.map((id) => all.get(id)).filter(Boolean);
    if (skipped.length) {
      const ul = el("ul", "report-small");
      for (const l of skipped) {
        const back = el("button", "btn ghost", "Show again");
        back.type = "button";
        back.addEventListener("click", async () => {
          status = await api.skip(l.id, false);
          render();
        });
        ul.append(el("li", null, el("span", null, ...named(words(l).title, l, `skipped:${l.id}`, { stack: true })), back));
      }
      out.push(fold("Skipped", skipped.length, ul));
    }
    return out;
  }

  /** A card that folds; `key` remembers the player's choice, `open` is the first state. */
  function fold(title, n, body, key, open = false) {
    const d = el("details", "report-card plate report-fold", el("summary", null, el("span", null, title), el("span", "rf-n", String(n))), body);
    d.open = key ? localStorage.getItem(key) !== "1" : open;
    if (key) d.addEventListener("toggle", () => localStorage.setItem(key, d.open ? "0" : "1"));
    return d;
  }

  // ---- States ----

  function waiting(s) {
    const bar = el("div", "report-progress", el("span", null));
    bar.firstChild.style.width = `${Math.round((s.progress ?? 0) * 100)}%`;
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(Math.round((s.progress ?? 0) * 100)));
    return el("section", "report-card plate report-state",
      el("h2", "rc-h", "Comparing you with the guide"),
      el("p", null, s.step ?? "Starting Path of Building…"),
      bar,
      el("p", "muted small", "Path of Building tries each piece of the guide on your character, one at a time. This takes a few seconds."),
    );
  }

  function problem(text, canRetry) {
    const box = el("section", "report-card plate report-state", el("h2", "rc-h", "No report yet"), el("p", null, text));
    if (canRetry) {
      const again = el("button", "btn primary", "Try again");
      again.type = "button";
      again.addEventListener("click", () => void run(true));
      box.append(again);
    }
    return box;
  }

  function render() {
    draw();
    refreshGemCard();
  }

  function draw() {
    const s = status;
    if (s.state === "running") return root.replaceChildren(waiting(s));
    if (s.state === "error") return root.replaceChildren(problem(s.error ?? "Something went wrong.", !s.notReady));
    if (s.state !== "done" || !s.report) return root.replaceChildren(waiting({ step: "Starting…", progress: 0 }));
    const r = s.report;
    const settingsCard = settings(r);
    root.replaceChildren(hero(r), lines(r), ...(settingsCard ? [settingsCard] : []), ...extras(r));
  }

  async function run(force) {
    const ready = await api.status();
    if (!ready.ready.ok) {
      status = { state: "error", error: ready.ready.reason, notReady: true };
      return render();
    }
    status = { state: "running", step: "Starting Path of Building…", progress: 0 };
    render();
    status = await api.run(force);
    render();
  }

  api.onChanged((s) => {
    // Progress and results from the run started here (or from the other place it's shown).
    if (!root.isConnected) return;
    status = s;
    render();
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pinned) {
      e.stopPropagation();
      pinned = undefined;
      render();
    }
  });
  void run(false);
  return { refresh: () => run(false) };
}
