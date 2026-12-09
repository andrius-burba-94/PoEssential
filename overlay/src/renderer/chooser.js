// Game chooser: pick PoE1 or PoE2 when PoEssential starts.
import { svg } from "./icons.js";

const api = window.poeChooser;
const $ = (id) => document.getElementById(id);

$("brand-mark").append(svg("diamond", "icon brand"));

const info = await api.info();
const last = info?.last === "poe2" ? "poe2" : "poe1";
$(`pick-${last}`).classList.add("last");
$(`pick-${last}`).focus();

for (const btn of document.querySelectorAll(".game")) {
  btn.addEventListener("click", () => {
    for (const b of document.querySelectorAll(".game")) b.disabled = true;
    void api.choose(btn.dataset.game, $("remember").checked);
  });
}
