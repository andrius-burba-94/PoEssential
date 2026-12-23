// Turns a storyboard into a HyperFrames composition: filmed screens laid out in one "world", a
// camera over it, a cursor, typed text and a few captions. Everything on screen is a function of
// the timeline's time, so every render is the same.

const FRAME = { w: 1920, h: 1080 };
const r2 = (n) => Math.round(n * 100) / 100;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export class Demo {
  /** `world` is the size of the filmed scene in its own pixels (the app window, or a desktop of windows). */
  constructor({ duration, world }) {
    this.duration = duration;
    this.world = world;
    this.layers = [];
    this.extras = [];
    this.captions = [];
    this.lines = [];
    this.z = 1;
    this.camera = undefined;
    this.pointer = undefined;
    this.typed = 0;
    /** Height kept free at the bottom of the frame for the caption: views are framed above it. */
    this.band = 150;
  }

  // ---- Pictures

  /** Puts a filmed picture into the world, hidden. `at` moves it (a second window, a panel). */
  #layer(img, at = {}) {
    const id = `L${this.layers.length + 1}`;
    const box = { x: at.x ?? img.x, y: at.y ?? img.y, w: img.w, h: img.h };
    this.layers.push({ id, file: img.file, ...box, z: this.z++ });
    return { id, ...box };
  }

  /** The picture on screen from the first frame. */
  start(img, at) {
    const l = this.#layer(img, at);
    this.lines.push(`gsap.set("#${l.id}", { opacity: 1 });`);
    return l;
  }

  /** A screen changes: the new picture takes over (a click's result, a menu opening). */
  cut(t, img, { fade = 0.1, at } = {}) {
    const l = this.#layer(img, at);
    this.lines.push(`tl.fromTo("#${l.id}", { opacity: 0 }, { opacity: 1, duration: ${fade}, ease: "power1.out" }, ${r2(t)});`);
    return l;
  }

  /** A panel arrives on its own (the in-game overlay): it settles in from slightly small. */
  pop(t, img, at, { dur = 0.32 } = {}) {
    const l = this.#layer(img, at);
    this.lines.push(`gsap.set("#${l.id}", { transformOrigin: "0% 0%" });`);
    this.lines.push(`tl.fromTo("#${l.id}", { opacity: 0, scale: 0.94, filter: "blur(6px)" }, { opacity: 1, scale: 1, filter: "blur(0px)", duration: ${dur}, ease: "expo.out" }, ${r2(t)});`);
    return l;
  }

  /** Takes a picture away again. */
  hide(t, layer, dur = 0.16) {
    this.lines.push(`tl.to("#${layer.id}", { opacity: 0, duration: ${dur}, ease: "power2.in" }, ${r2(t)});`);
  }

  // ---- Camera

  /** Where the camera sits for a view: a rect to frame (with padding) or { cx, cy, z }. */
  #view(v) {
    let { cx, cy, z } = v;
    if (v.w !== undefined) {
      const pad = v.pad ?? 0;
      z = Math.min(FRAME.w / (v.w + pad * 2), (FRAME.h - this.band) / (v.h + pad * 2));
      cx = v.x + v.w / 2;
      cy = v.y + v.h / 2;
    }
    if (v.maxZ) z = Math.min(z, v.maxZ);
    // The view's centre sits in the middle of the frame above the caption band. Stay inside the
    // world where it's larger than the frame; centre it where it's smaller.
    const place = (c, size, frame, mid) => (size * z <= frame ? (frame - size * z) / 2 : Math.min(0, Math.max(frame - size * z, mid - c * z)));
    return { x: r2(place(cx, this.world.w, FRAME.w, FRAME.w / 2)), y: r2(place(cy, this.world.h, FRAME.h, (FRAME.h - this.band) / 2)), scale: r2(z) };
  }

  /** Moves the camera. The first call (at 0) is where the video opens. */
  look(t, view, dur = 0.9, ease = "power2.inOut") {
    const v = this.#view(view);
    if (!this.camera) this.lines.push(`gsap.set("#world", { transformOrigin: "0 0", x: ${v.x}, y: ${v.y}, scale: ${v.scale} });`);
    else if (dur === 0) this.lines.push(`tl.set("#world", { x: ${v.x}, y: ${v.y}, scale: ${v.scale} }, ${r2(t)});`);
    else this.lines.push(`tl.to("#world", { x: ${v.x}, y: ${v.y}, scale: ${v.scale}, duration: ${dur}, ease: "${ease}" }, ${r2(t)});`);
    this.camera = v;
  }

  // ---- Cursor

  /** Moves the cursor's tip to a point of the world. The first call places it. */
  move(t, p, dur = 0.6) {
    const x = r2(p.cx ?? p.x);
    const y = r2(p.cy ?? p.y);
    if (!this.pointer) this.lines.push(`gsap.set("#cursor", { x: ${x}, y: ${y} });`);
    else if (dur === 0) this.lines.push(`tl.set("#cursor", { x: ${x}, y: ${y} }, ${r2(t)});`);
    else this.lines.push(`tl.to("#cursor", { x: ${x}, y: ${y}, duration: ${dur}, ease: "power3.inOut" }, ${r2(t)});`);
    this.pointer = { x, y };
  }

  /** A click: the cursor dips. Follow it with the screen's answer (cut) a moment later. */
  click(t) {
    this.lines.push(`tl.to("#cursor-art", { scale: 0.8, duration: 0.07, ease: "power2.in" }, ${r2(t)});`);
    this.lines.push(`tl.to("#cursor-art", { scale: 1, duration: 0.16, ease: "power2.out" }, ${r2(t + 0.07)});`);
  }

  /** Shows or hides the cursor. */
  cursor(t, on) {
    this.lines.push(`tl.to("#cursor", { opacity: ${on ? 1 : 0}, duration: 0.15 }, ${r2(t)});`);
  }

  // ---- Typing

  /** Types text into the world, a key at a time, at (x, y = the text's vertical centre). Gone at `until`. */
  type(t, { x, y, text, until, size = 15, color = "#ece6da", per = 0.045, font = "Alegreya Sans", weight = 400 }) {
    const id = `T${++this.typed}`;
    const chars = [...text].map((c, i) => `<span id="${id}c${i}">${c === " " ? "&nbsp;" : esc(c)}</span>`).join("");
    this.extras.push(`<div id="${id}" class="typed" style="left:${r2(x)}px;top:${r2(y)}px;font-size:${size}px;color:${color};font-family:'${font}',sans-serif;font-weight:${weight}">${chars}</div>`);
    [...text].forEach((_, i) => this.lines.push(`tl.set("#${id}c${i}", { opacity: 1 }, ${r2(t + i * per)});`));
    if (until !== undefined) this.lines.push(`tl.set("#${id}", { opacity: 0 }, ${r2(until)});`);
    return t + text.length * per;
  }

  // ---- Words

  /** A short line at the bottom of the frame: what is happening, in a few words. */
  caption(t, text, hold) {
    const id = `cap${this.captions.length + 1}`;
    this.captions.push({ id, t, dur: hold, text });
    this.lines.push(`tl.fromTo("#${id}-in", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "power2.out" }, ${r2(t)});`);
    this.lines.push(`tl.to("#${id}-in", { opacity: 0, filter: "blur(6px)", duration: 0.16, ease: "power2.in" }, ${r2(t + hold - 0.18)});`);
    this.#scrim(id, t, hold);
  }

  /** The dark foot under a caption, so it reads over whatever the screen shows there. */
  #scrim(id, t, hold) {
    this.lines.push(`tl.fromTo("#${id}-s", { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "power1.out" }, ${r2(t - 0.05)});`);
    this.lines.push(`tl.to("#${id}-s", { opacity: 0, duration: 0.2, ease: "power1.in" }, ${r2(t + hold - 0.22)});`);
  }

  /** The hotkey, as keys at the bottom of the frame: they appear, get pressed at `press`, and leave. */
  keys(t, label, keys, press, hold) {
    const id = `keys${this.captions.length + 1}`;
    const caps = keys.map((k, i) => `<b id="${id}-k${i}">${esc(k)}</b>`).join("<u>+</u>");
    this.captions.push({ id, t, dur: hold, html: `<span>${esc(label)}</span>${caps}` });
    this.lines.push(`tl.fromTo("#${id}-in", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.2, ease: "power2.out" }, ${r2(t)});`);
    keys.forEach((_, i) => {
      this.lines.push(`tl.to("#${id}-k${i}", { y: 5, backgroundColor: "#3a2c17", duration: 0.07, ease: "power2.in" }, ${r2(press + i * 0.05)});`);
      this.lines.push(`tl.to("#${id}-k${i}", { y: 0, backgroundColor: "#1c1711", duration: 0.2, ease: "power2.out" }, ${r2(press + 0.22)});`);
    });
    this.lines.push(`tl.to("#${id}-in", { opacity: 0, filter: "blur(6px)", duration: 0.16, ease: "power2.in" }, ${r2(t + hold - 0.18)});`);
    this.#scrim(id, t, hold);
  }

  /** A dip to dark for a change of place: do the change (cut, look) at the returned time. */
  dip(t) {
    this.lines.push(`tl.to("#veil", { opacity: 1, duration: 0.16, ease: "power1.in" }, ${r2(t)});`);
    this.lines.push(`tl.to("#veil", { opacity: 0, duration: 0.24, ease: "power1.out" }, ${r2(t + 0.22)});`);
    return t + 0.18;
  }

  /** Anything else: HTML in the world, and timeline lines for it. */
  html(markup) {
    this.extras.push(markup);
  }
  tl(line) {
    this.lines.push(line);
  }

  // ---- The file

  render() {
    const D = this.duration;
    const layers = this.layers.map((l) => `      <img id="${l.id}" src="assets/${l.file}" alt="" style="left:${r2(l.x)}px;top:${r2(l.y)}px;width:${r2(l.w)}px;height:${r2(l.h)}px;z-index:${l.z}">`).join("\n");
    const captions = this.captions
      .map((c) => `    <div id="${c.id}" class="clip cap" data-start="${r2(c.t)}" data-duration="${r2(c.dur)}" data-track-index="1" data-track-kind="captions"><div id="${c.id}-s" class="cap-scrim"></div><div id="${c.id}-in" class="cap-in">${c.html ?? `<i></i><span>${esc(c.text)}</span>`}</div></div>`)
      .join("\n");
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${FRAME.w}, height=${FRAME.h}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      @font-face { font-family: "Alegreya Sans"; font-weight: 400; src: url("assets/fonts/alegreya-sans-400-latin.woff2") format("woff2"); }
      @font-face { font-family: "Alegreya Sans"; font-weight: 500; src: url("assets/fonts/alegreya-sans-500-latin.woff2") format("woff2"); }
      @font-face { font-family: "Alegreya Sans"; font-weight: 700; src: url("assets/fonts/alegreya-sans-700-latin.woff2") format("woff2"); }
      @font-face { font-family: "Alegreya Sans SC"; font-weight: 700; src: url("assets/fonts/alegreya-sans-sc-700-latin.woff2") format("woff2"); }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${FRAME.w}px; height: ${FRAME.h}px; overflow: hidden; background: #0a0908; }
      #root { position: relative; width: ${FRAME.w}px; height: ${FRAME.h}px; overflow: hidden; background: #0a0908; }
      #scene { position: absolute; inset: 0; overflow: hidden; background: radial-gradient(ellipse 80% 70% at 50% 40%, #1b1712, #0a0908 75%); }
      #world { position: absolute; left: 0; top: 0; width: ${this.world.w}px; height: ${this.world.h}px; will-change: transform; }
      #world img { position: absolute; display: block; opacity: 0; }
      .typed { position: absolute; z-index: 900; line-height: 1; white-space: nowrap; translate: 0 -50%; }
      .typed span { opacity: 0; }
      #cursor { position: absolute; left: 0; top: 0; z-index: 1000; width: 0; height: 0; }
      #cursor-art { position: absolute; left: -2px; top: -1px; width: 19px; height: 26px; transform-origin: 2px 1px; filter: drop-shadow(0 1.5px 2px rgb(0 0 0 / 0.6)); }
      #veil { position: absolute; inset: 0; z-index: 5; background: #0a0908; }
      .cap { position: absolute; inset: 0; }
      .cap-scrim { position: absolute; left: 0; right: 0; bottom: 0; height: 330px; opacity: 0; background: linear-gradient(0deg, rgb(8 7 6 / 0.94), rgb(8 7 6 / 0.8) 42%, rgb(8 7 6 / 0)); }
      .cap-in { position: absolute; left: 192px; bottom: 108px; display: flex; align-items: center; gap: 18px; padding: 15px 30px 17px 24px; background: rgb(11 10 8 / 0.94); border: 1px solid #6b5a3a; box-shadow: 0 0 0 1px #000, 0 18px 40px rgb(0 0 0 / 0.6); }
      .cap-in i { width: 13px; height: 13px; rotate: 45deg; background: #c9ab6c; flex: none; }
      .cap-in b { display: grid; place-items: center; min-width: 74px; height: 66px; padding: 0 20px; background: #1c1711; border: 1px solid #a88d4a; border-bottom-width: 5px; border-radius: 6px; font-family: "Alegreya Sans", sans-serif; font-weight: 700; font-size: 38px; color: #fbeccb; }
      .cap-in u { font-family: "Alegreya Sans", sans-serif; font-size: 36px; color: #c2b9a8; text-decoration: none; margin: 0 -4px; }
      .cap-in span { font-family: "Alegreya Sans SC", sans-serif; font-weight: 700; font-size: 46px; line-height: 1.1; letter-spacing: 0.02em; color: #f3dfae; white-space: nowrap; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${FRAME.w}" data-height="${FRAME.h}">
      <div id="scene" class="clip" data-start="0" data-duration="${D}" data-track-index="0" data-track-kind="graphics" data-layout-allow-overflow>
        <div id="world">
${layers}
${this.extras.map((e) => `          ${e}`).join("\n")}
          <div id="cursor"><svg id="cursor-art" viewBox="0 0 19 26" aria-hidden="true"><path d="M2 1v19.5l4.9-4.6 3.4 8 3-1.3-3.4-7.9h6.9z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round" /></svg></div>
        </div>
        <div id="veil"></div>
      </div>
${captions}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      // The video loops in the tour: it opens out of the dark and dips back into it.
      tl.fromTo("#veil", { opacity: 1 }, { opacity: 0, duration: 0.3, ease: "power1.out" }, 0);
      tl.to("#veil", { opacity: 1, duration: 0.3, ease: "power1.in" }, ${r2(D - 0.32)});
      ${this.lines.join("\n      ")}
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
`;
  }
}

/**
 * A value written out as JavaScript source, for the scripts capture.mjs runs in the filmed pages:
 * JSON, with the characters escaped that JSON leaves alone but that can end a script or a line.
 */
const UNSAFE_IN_CODE = { "<": "\\u003C", ">": "\\u003E", "/": "\\u002F", "\u2028": "\\u2028", "\u2029": "\\u2029" };
export function lit(value) {
  return JSON.stringify(value).replace(/[<>\/\u2028\u2029]/g, (c) => UNSAFE_IN_CODE[c]);
}

/**
 * What the videos call the hotkey. Players set their own, and the tour's words beside each video
 * name it, so the filmed screens and the captions never show a particular key.
 */
export const HOTKEY = "your key";
/** For a preview link: settings.html?…&hotkey=your%20key. */
export const HOTKEY_PARAM = `hotkey=${encodeURIComponent(HOTKEY)}`;

/** Room under the window for the caption, for a video that ends on something at the window's bottom edge: add it to the world's height. */
export const CAPTION_ROOM = 130;

/** A point inside a rect: fractions of its width and height from its top left. */
export const at = (r, fx = 0.5, fy = 0.5) => ({ x: r.x + r.w * fx, y: r.y + r.h * fy });

/** The same rect in a window that sits further right in the world. */
export const shift = (r, dx) => ({ ...r, x: r.x + dx, ...(r.cx !== undefined ? { cx: r.cx + dx } : {}) });
