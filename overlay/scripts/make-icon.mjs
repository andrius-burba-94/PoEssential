// Draws the app icon (the tray's gold diamond, larger) as build/icon.png, 256x256.
// No image tools needed: a tiny PNG writer. Run: node scripts/make-icon.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const SIZE = 256;
const px = Buffer.alloc(SIZE * SIZE * 4);
const c = (SIZE - 1) / 2;
const R = 118; // outer radius (Manhattan distance)
const EDGE = 16; // dark rim width
const SS = 4; // supersampling for smooth edges

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let cover = 0;
    let rim = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const d = Math.abs(x + (sx + 0.5) / SS - 0.5 - c) + Math.abs(y + (sy + 0.5) / SS - 0.5 - c);
        if (d <= R) {
          cover++;
          if (d > R - EDGE) rim++;
        }
      }
    }
    if (!cover) continue;
    const t = rim / cover;
    // Inner gold #c8aa6e, rim #6b5a3a; a soft top-left highlight on the face.
    const lift = Math.max(0, 1 - (x + y) / SIZE) * 0.18 * (1 - t);
    const mix = (a, b) => Math.round(Math.min(255, (a * (1 - t) + b * t) * (1 + lift)));
    const i = (y * SIZE + x) * 4;
    px[i] = mix(0xc8, 0x6b);
    px[i + 1] = mix(0xaa, 0x5a);
    px[i + 2] = mix(0x6e, 0x3a);
    px[i + 3] = Math.round((cover / (SS * SS)) * 255);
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
