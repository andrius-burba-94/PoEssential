// "Update available": asks before PoEssential downloads and installs a new version.
// Closing the window counts as "Ask me later".
import { svg } from "./icons.js";

const api = window.poeUpdate;
const $ = (id) => document.getElementById(id);

$("brand-mark").append(svg("diamond", "icon brand"));

const info = await api.info();
$("new-version").textContent = info?.version ?? "";
$("current-version").textContent = info?.current ?? "";
$("notes").hidden = !info?.notesUrl;
$("notes").addEventListener("click", () => void api.notes());
$("install").focus();

for (const [id, choice] of [["install", "install"], ["later", "later"], ["remind", "remind"], ["skip", "skip"]]) {
  $(id).addEventListener("click", () => {
    for (const b of document.querySelectorAll(".actions .btn, .minor .btn")) b.disabled = true;
    void api.choose(choice);
  });
}
