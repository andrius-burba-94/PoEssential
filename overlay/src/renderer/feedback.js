// "Report a problem" and "Share an idea": a small window that opens a filled-in GitHub issue in the
// browser. It shows everything that goes along; the app itself sends nothing (main/report.ts).
import { svg } from "./icons.js";
import { el } from "./ui.js";

const $ = (id) => document.getElementById(id);

const KINDS = {
  bug: { title: "Report a problem", label: "What happened?", placeholder: "What you did, what you expected and what you got" },
  idea: { title: "Share an idea", label: "What would help you?", placeholder: "What you're trying to do, and what the app could do for you there" },
};

/** Wires the window and every [data-feedback] button that opens it. */
export function mountFeedback(api) {
  const dialog = $("feedback-dialog");
  const text = $("feedback-text");
  const radios = Object.keys(KINDS).map((k) => $(`feedback-${k}`));
  let kind = "bug";
  let taken = false;

  const say = (message, cls = "") => {
    $("feedback-status").className = `status ${cls}`;
    $("feedback-status").textContent = message;
  };

  function pick(next) {
    kind = next;
    for (const r of radios) {
      const on = r.dataset.kind === kind;
      r.setAttribute("aria-checked", String(on));
      r.tabIndex = on ? 0 : -1;
    }
    $("feedback-h").textContent = KINDS[kind].title;
    $("feedback-label").textContent = KINDS[kind].label;
    text.placeholder = KINDS[kind].placeholder;
    $("feedback-bug-only").hidden = kind !== "bug";
    say("");
  }

  async function open(next) {
    pick(next);
    // What was typed stays until it has been taken to GitHub, so closing by accident loses nothing.
    if (taken && !dialog.open) text.value = "";
    taken = false;
    if (!dialog.open) dialog.showModal();
    text.focus();
    const { details, log } = await api.reportInfo();
    $("feedback-details").replaceChildren(...details.flatMap(([k, v]) => [el("dt", "", k), el("dd", "", v)]));
    $("feedback-log").textContent = log || "The log is empty.";
    $("feedback-copy").disabled = !log;
  }

  for (const b of document.querySelectorAll("[data-feedback]")) b.addEventListener("click", () => void open(b.dataset.feedback));
  $("feedback-close").append(svg("remove", "icon"));
  $("feedback-close").addEventListener("click", () => dialog.close());
  for (const r of radios) {
    r.addEventListener("click", () => pick(r.dataset.kind));
    r.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const other = radios.find((x) => x !== r);
      pick(other.dataset.kind);
      other.focus();
    });
  }
  $("feedback-copy").addEventListener("click", async () => {
    say((await api.copyReportLog()) ? "Log copied. Paste it into the Log box on GitHub." : "The log is empty.");
  });
  $("feedback-open").addEventListener("click", async () => {
    if (!text.value.trim()) {
      say(kind === "bug" ? "Write what happened first." : "Write your idea first.", "bad");
      text.focus();
      return;
    }
    const res = await api.openReport(kind, text.value);
    taken = res.ok;
    if (!res.ok) say("Your browser didn't open. Try again, or open the PoEssential page on GitHub yourself.", "bad");
    else if (res.pasted) say(`Your text was too long for the link, so it's on your clipboard. Paste it into "${KINDS[kind].label}" on GitHub${kind === "bug" ? ", then come back to copy the log" : ""}.`);
    else say("Opened in your browser. Submit it there to send it.");
  });
}
