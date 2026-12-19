// Design preview check: anything in a report (or any root) drawn past the edge of its frame.
// In the browser console, or a test tool: await (await import("/preview/overflow-audit.js")).audit()
// Frames are the boxes with a visible edge; inside one that scrolls, only left/right count.
const FRAMES = ".report-modal-body, .art-tile, .rl, .rm, .rs-list li, .report-detail, .report-list, .report-card, .report-hero, .rd-league, .add-card, .char-row, .menu, .modal";
const SCROLLS = new Set(["auto", "scroll"]);

export function audit(root = document) {
  const out = [];
  for (const e of root.querySelectorAll(".report-app *, .menu *")) {
    if (!e.getClientRects().length) continue;
    // A folded <details> lays its content out without drawing it.
    if (e.closest("details:not([open])") && !e.closest("summary")) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const f = e.parentElement?.closest(FRAMES);
    if (!f) continue;
    const fr = f.getBoundingClientRect();
    const scrolls = SCROLLS.has(getComputedStyle(f).overflowY);
    const over = [r.left < fr.left - 1 && "left", r.right > fr.right + 1 && "right", !scrolls && r.top < fr.top - 1 && "top", !scrolls && r.bottom > fr.bottom + 1 && "bottom"].filter(Boolean);
    if (over.length) out.push(`${(e.className?.baseVal ?? e.className) || e.tagName} over ${over.join("+")} of ${String(f.className).split(" ")[0]}`);
  }
  // Text cut off without an ellipsis.
  for (const e of root.querySelectorAll(".report-app *, .menu *")) {
    if (e.children.length || !e.textContent.trim()) continue;
    const s = getComputedStyle(e);
    if (e.scrollWidth > e.clientWidth + 1 && s.overflow !== "visible" && s.textOverflow !== "ellipsis") out.push(`text cut: ${e.className} "${e.textContent.slice(0, 40)}"`);
  }
  return [...new Set(out)];
}
