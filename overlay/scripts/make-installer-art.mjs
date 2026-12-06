// Draws the installer wizard's side panel (welcome and finish pages): build/installerSidebar.bmp
// and build/uninstallerSidebar.bmp, 164x314, 24-bit BMP as NSIS requires. Dark panel, the app's
// gold diamond, a thin gold rule. Run: node scripts/make-installer-art.mjs
import { mkdirSync, writeFileSync } from "node:fs";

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

// The diamond (same colours as the app icon).
const cx = (W - 1) / 2;
const cy = 112;
const R = 44;
const RIM = 6;
for (let y = cy - R - 2; y <= cy + R + 2; y++) {
  for (let x = Math.floor(cx - R - 2); x <= Math.ceil(cx + R + 2); x++) {
    let cover = 0;
    let rim = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const d = Math.abs(x + (sx + 0.5) / SS - 0.5 - cx) + Math.abs(y + (sy + 0.5) / SS - 0.5 - cy);
        if (d <= R) {
          cover++;
          if (d > R - RIM) rim++;
        }
      }
    }
    if (!cover) continue;
    const t = rim / cover;
    const lift = Math.max(0, 1 - (x - cx + R + (y - cy + R)) / (4 * R)) * 0.2 * (1 - t);
    const c = (a, b) => Math.min(255, (a * (1 - t) + b * t) * (1 + lift));
    set(x, y, [c(0xc8, 0x6b), c(0xaa, 0x5a), c(0x6e, 0x3a)], cover / (SS * SS));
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
