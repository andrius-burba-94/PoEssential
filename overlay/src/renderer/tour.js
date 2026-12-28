// The tour: a few screens, each a short video and a couple of sentences. It opens with the main
// window once per start (after the game is picked) until "Don't show this at start" is ticked,
// and from Settings > How it works. One screen can also open by itself (openOne), as the answer to
// "How to add my character?".
import { svg } from "./icons.js";
import { el } from "./ui.js";

const $ = (id) => document.getElementById(id);

/** Where each game's players find guides and Path of Building. */
const LINKS = {
  poe1: {
    pob: "https://github.com/PathOfBuildingCommunity/PathOfBuilding/releases/latest",
    sites: [["pobb.in", "https://pobb.in"], ["poe.ninja", "https://poe.ninja"], ["Maxroll", "https://maxroll.gg/poe"]],
  },
  poe2: {
    pob: "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest",
    sites: [["pobb.in", "https://pobb.in"], ["poe.ninja", "https://poe.ninja"], ["Maxroll", "https://maxroll.gg/poe2"], ["Mobalytics", "https://mobalytics.gg/poe-2"]],
  },
};
const NEVERSINK = "https://github.com/NeverSinkDev/NeverSink-Filter";

const b = (text) => el("strong", "", text);
function a(text, href) {
  const link = el("a", "", text);
  link.href = href;
  link.target = "_blank";
  link.rel = "noreferrer";
  return link;
}
/** "a, b, c or d" as nodes. */
function listOf(nodes) {
  return nodes.flatMap((n, i) => (i === 0 ? [n] : [i === nodes.length - 1 ? " or " : ", ", n]));
}

/**
 * The screens. `label` names the step in the step list, `video` is the file in tour/<game>/
 * (an .mp4 with a .jpg poster next to it; made by tour-videos/), `text` gets { game, hotkey, priceKey }
 * and returns text and nodes.
 */
const STEPS = [
  {
    label: "The check",
    title: "Hover an item, press the hotkey",
    video: "check",
    text: (c) => [
      "In game, hover any item and press ",
      el("span", "kbd", c.hotkey),
      ". PoEssential answers ",
      b("Keep"),
      ", ",
      b("Craft"),
      ", ",
      b("Maybe"),
      " or ",
      b("Skip"),
      " next to your cursor, and says why. Play in windowed fullscreen, or the panel can't show over the game.",
      ...(c.priceKey ? [" Press ", el("span", "kbd", c.priceKey), " instead to see its price."] : []),
    ],
  },
  {
    label: "Your guide",
    title: "Add your build guide",
    video: "guide",
    text: (c) => [
      "Paste a guide link from ",
      ...listOf(LINKS[c.game.id].sites.map(([name, href]) => a(name, href))),
      ", or a Path of Building code. The guide's gear becomes what every item is checked against, and guides with several stages work from leveling to endgame.",
    ],
  },
  {
    label: "Your character",
    title: "Add your character from Path of Building",
    video: "pob",
    text: (c) => [
      "Import your character in ",
      a(c.game.pob, LINKS[c.game.id].pob),
      " and save the build. PoEssential lists your saved builds, so adding yours takes one click, and it stays in sync every time you save. That's where the DPS, life and EHP numbers come from.",
    ],
  },
  {
    label: "Item targets",
    title: "Set your own rules for each slot",
    video: "targets",
    text: () => [
      "In ",
      b("Item targets"),
      ", click a slot to decide what counts as a good item there: must-have and nice-to-have stats, the base, or a specific unique. No guide? Make your own list from scratch.",
    ],
  },
  {
    label: "Tree and filter",
    title: "Plan your tree, light up your drops",
    video: "more",
    text: () => [
      "In ",
      b("Passive tree"),
      ", click passives to see what Path of Building says they change; nothing is saved to your build. ",
      b("Loot filter"),
      " highlights your build's bases and uniques on top of your own filter or ",
      a("NeverSink's", NEVERSINK),
      ".",
    ],
  },
];

/**
 * Wires up the tour dialog. `context()` returns { game: { id, pob }, hotkey, priceKey, hidden }; `onHide(hidden)`
 * runs when "Don't show this at start" is ticked or cleared. Returns { open(step), openOne(video) }.
 */
export function mountTour({ context, onHide }) {
  const dialog = $("tour");
  const video = $("tour-video");
  const stepsList = $("tour-steps");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let at = 0;
  /** One screen by itself: no steps, no way on, nothing about the next start. */
  let solo = false;
  let ctx = context();

  $("tour-close").append(svg("remove", "icon"));
  $("tour-expand").append(svg("expand", "icon"));
  const stepButtons = STEPS.map((s, i) => {
    const btn = el("button", "tour-step", el("span", "tour-step-mark"), el("span", "tour-step-label", s.label));
    btn.type = "button";
    btn.addEventListener("click", () => show(i));
    stepsList.append(el("li", "", btn));
    return btn;
  });

  function setPlayIcon() {
    const paused = video.paused;
    $("tour-play").replaceChildren(svg(paused ? "play" : "pause", "icon"));
    $("tour-play").setAttribute("aria-label", paused ? "Play the video" : "Pause the video");
    $("tour-play").title = paused ? "Play" : "Pause";
    $("tour-media").classList.toggle("paused", paused);
  }
  function play() {
    void video.play().catch(() => undefined);
  }
  function toggle() {
    if (video.paused) play();
    else video.pause();
  }

  function show(i, animate = true) {
    at = Math.max(0, Math.min(STEPS.length - 1, i));
    const step = STEPS[at];
    const last = at === STEPS.length - 1;
    for (const [n, btn] of stepButtons.entries()) {
      if (n === at) btn.setAttribute("aria-current", "step");
      else btn.removeAttribute("aria-current");
      btn.classList.toggle("done", n < at);
      btn.setAttribute("aria-label", `Step ${n + 1} of ${STEPS.length}: ${STEPS[n].label}`);
    }
    $("tour-title").textContent = step.title;
    $("tour-text").replaceChildren(...step.text(ctx));
    $("tour-back").hidden = solo || at === 0;
    $("tour-skip").hidden = solo || last;
    $("tour-next").textContent = solo ? "Got it" : last ? "Get started" : "Next";
    const file = `tour/${ctx.game.id === "poe2" ? "poe2" : "poe1"}/${step.video}`;
    $("tour-progress").style.transform = "scaleX(0)";
    $("tour-media").classList.remove("failed");
    video.poster = `${file}.jpg`;
    video.src = `${file}.mp4`;
    if (still.matches) video.pause();
    else play();
    setPlayIcon();
    if (animate && !still.matches) {
      const ease = "cubic-bezier(0.16, 1, 0.3, 1)";
      $("tour-copy").animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: ease });
      video.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
    }
  }

  video.addEventListener("play", setPlayIcon);
  video.addEventListener("pause", setPlayIcon);
  video.addEventListener("error", () => $("tour-media").classList.add("failed"));
  video.addEventListener("timeupdate", () => {
    if (video.duration) $("tour-progress").style.transform = `scaleX(${Math.min(1, video.currentTime / video.duration)})`;
  });
  // Full screen shows the browser's own controls (seek, pause, leave); the small view has ours.
  video.addEventListener("click", () => {
    if (document.fullscreenElement !== video) toggle();
  });
  video.addEventListener("dblclick", () => void video.requestFullscreen().catch(() => undefined));
  document.addEventListener("fullscreenchange", () => (video.controls = document.fullscreenElement === video));
  $("tour-play").addEventListener("click", toggle);
  $("tour-expand").addEventListener("click", () => void video.requestFullscreen().catch(() => undefined));

  $("tour-back").addEventListener("click", () => show(at - 1));
  $("tour-next").addEventListener("click", () => (solo || at === STEPS.length - 1 ? dialog.close() : show(at + 1)));
  $("tour-skip").addEventListener("click", () => dialog.close());
  $("tour-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", (e) => {
    if (solo || (e.target instanceof HTMLVideoElement && document.fullscreenElement)) return;
    if (e.key === "ArrowRight" && at < STEPS.length - 1) show(at + 1);
    else if (e.key === "ArrowLeft" && at > 0) show(at - 1);
  });
  // By itself it closes like the app's other dialogs, with a click outside. The tour doesn't: a stray
  // click at start would lose it.
  dialog.addEventListener("click", (e) => {
    if (!solo || e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });
  dialog.addEventListener("close", () => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  });
  $("tour-hide").addEventListener("change", () => onHide($("tour-hide").checked));

  function openAt(step, alone) {
    solo = alone;
    ctx = context();
    stepsList.hidden = $("tour-hide-row").hidden = solo;
    $("tour-close").setAttribute("aria-label", solo ? "Close" : "Close the tour");
    $("tour-hide").checked = !!ctx.hidden;
    if (!dialog.open) dialog.showModal();
    show(step, false);
    $("tour-next").focus();
  }

  return {
    open: (step = 0) => openAt(step, false),
    /** Opens the screen with this video by itself. */
    openOne: (video) => openAt(STEPS.findIndex((s) => s.video === video), true),
  };
}
