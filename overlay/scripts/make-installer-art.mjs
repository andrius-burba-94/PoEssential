// Draws the installer wizard's side panel (welcome and finish pages): build/installerSidebar.bmp
// and build/uninstallerSidebar.bmp, 164x314, 24-bit BMP as NSIS requires. Dark panel, the app's
// logo (the four-link, scripts/brand-mark.mjs), a thin gold rule. Run: node scripts/make-installer-art.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { gold, markDistance } from "./brand-mark.mjs";

const W = 164;
const H = 314;
const SS = 4; // supersampling for smooth edges
const px = new Float32Array(W * H * 3);

const set = (x, y, [r, g, b], a = 1) => {
  const i = (y * W + x) * 3;
  px[i] = px[i] * (1 - a) + r * a;
  px[i + 1] = px[i + 1] * (1 - a) + g * a;
  px[i + 2] = px[i + 2] * (1 - a) + b * a;
};

// Background: warm near-black, a little lighter at the top.
for (let y = 0; y < H; y++) {
  const t = y / (H - 1);
  for (let x = 0; x < W; x++) set(x, y, [0x16 * (1 - t) + 0x0b * t, 0x13 * (1 - t) + 0x0a * t, 0x0f * (1 - t) + 0x09 * t]);
}

// The logo, 120 px wide (its holes show the panel).
const cx = (W - 1) / 2;
const cy = 112;
const SCALE = 120 / 108; // pixels per mark unit (the mark is 108 units wide)
for (let y = Math.floor(cy - 50); y <= cy + 50; y++) {
  for (let x = 0; x < W; x++) {
    let cover = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const mx = 60 + (x + (sx + 0.5) / SS - 0.5 - cx) / SCALE;
        const my = 60 + (y + (sy + 0.5) / SS - 0.5 - cy) / SCALE;
        if (markDistance(mx, my) <= 0) cover++;
      }
    }
    if (cover) set(x, y, gold(60 + (y - cy) / SCALE), cover / (SS * SS));
  }
}

// A thin gold rule with faded ends, and a small diamond under it.
const ruleY = 196;
for (let x = 24; x < W - 24; x++) {
  const fade = Math.min(1, (x - 24) / 30, (W - 25 - x) / 30);
  set(x, ruleY, [0xc9, 0xab, 0x6c], 0.55 * fade);
}
for (let y = ruleY + 10; y <= ruleY + 18; y++) {
  for (let x = Math.floor(cx - 5); x <= Math.ceil(cx + 5); x++) {
    const d = Math.abs(x - cx) + Math.abs(y - (ruleY + 14));
    if (d <= 4) set(x, y, [0xc9, 0xab, 0x6c], d > 3 ? 0.5 : 0.9);
  }
}

// BMP: BITMAPFILEHEADER + BITMAPINFOHEADER, bottom-up rows, BGR, rows padded to 4 bytes.
const rowSize = Math.ceil((W * 3) / 4) * 4;
const data = Buffer.alloc(rowSize * H);
for (let y = 0; y < H; y++) {
  const row = (H - 1 - y) * rowSize;
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    data[row + x * 3] = Math.round(px[i + 2]);
    data[row + x * 3 + 1] = Math.round(px[i + 1]);
    data[row + x * 3 + 2] = Math.round(px[i]);
  }
}
const header = Buffer.alloc(54);
header.write("BM", 0, "ascii");
header.writeUInt32LE(54 + data.length, 2);
header.writeUInt32LE(54, 10);
header.writeUInt32LE(40, 14);
header.writeInt32LE(W, 18);
header.writeInt32LE(H, 22);
header.writeUInt16LE(1, 26);
header.writeUInt16LE(24, 28);
header.writeUInt32LE(data.length, 34);
header.writeInt32LE(2835, 38);
header.writeInt32LE(2835, 42);
const bmp = Buffer.concat([header, data]);
mkdirSync(new URL("../build/", import.meta.url), { recursive: true });
writeFileSync(new URL("../build/installerSidebar.bmp", import.meta.url), bmp);
writeFileSync(new URL("../build/uninstallerSidebar.bmp", import.meta.url), bmp);
console.log(`build/installerSidebar.bmp, build/uninstallerSidebar.bmp (${bmp.length} bytes each)`);
