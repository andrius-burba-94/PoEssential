// Draws the app icon as build/icon.png, 256x256: the four-link logo (scripts/brand-mark.mjs) on a
// dark rounded tile with a thin gold frame, like the app's windows.
// No image tools needed: a tiny PNG writer. Run: node scripts/make-icon.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { gold, markDistance } from "./brand-mark.mjs";

const SIZE = 256;
const px = Buffer.alloc(SIZE * SIZE * 4);
const SS = 4; // supersampling for smooth edges
const U = SIZE / 120; // pixels per design unit (the logo board's 120 x 120 icon)
const TILE = [0x14, 0x11, 0x0d];
const FRAME = [0x6b, 0x5a, 0x3a];

/** Signed distance to the tile's rounded square (2..118, corner radius 26), in design units. */
function tileDistance(x, y) {
  const qx = Math.abs(x - 60) - (58 - 26);
  const qy = Math.abs(y - 60) - (58 - 26);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 26;
}

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const u = (x + (sx + 0.5) / SS) / U;
        const v = (y + (sy + 0.5) / SS) / U;
        const t = tileDistance(u, v);
        if (t > 1.25) continue;
        let c = t > -1.25 ? FRAME : TILE;
        // The logo sits at translate(8 9) scale(.87) on the tile.
        const mu = (u - 8) / 0.87;
        const mv = (v - 9) / 0.87;
        if (t <= -1.25 && markDistance(mu, mv) <= 0) c = gold(mv);
        r += c[0]; g += c[1]; b += c[2]; a++;
      }
    }
    if (!a) continue;
    const i = (y * SIZE + x) * 4;
    px[i] = Math.round(r / a);
    px[i + 1] = Math.round(g / a);
    px[i + 2] = Math.round(b / a);
    px[i + 3] = Math.round((a / (SS * SS)) * 255);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let v = n;
  for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
  return v >>> 0;
});
const crc32 = (buf) => {
  let v = 0xffffffff;
  for (const b of buf) v = crcTable[(v ^ b) & 0xff] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) px.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
mkdirSync(new URL("../build/", import.meta.url), { recursive: true });
writeFileSync(new URL("../build/icon.png", import.meta.url), png);
console.log(`build/icon.png (${png.length} bytes)`);
