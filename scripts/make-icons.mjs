/**
 * Generates the PWA icons with no image dependencies: draws the SyncBeat bars
 * into an RGBA buffer and writes valid PNGs using Node's built-in zlib.
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "public");

const BG_TOP = [13, 11, 20];
const BG_BOTTOM = [7, 6, 11];
const ACCENT = [200, 255, 94];

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Signed distance to a rounded rectangle, for crisp anti-aliased capsules. */
function capsuleAlpha(px, py, x, y, w, h) {
  const r = w / 2;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  const dist = Math.hypot(px - cx, py - cy) - r;
  return Math.min(1, Math.max(0, 0.5 - dist));
}

function draw(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const pad = size * 0.5;
  const barWidth = size * 0.115;
  const baseline = size * 0.665;
  const bars = [
    { x: size * 0.283, h: size * 0.235 },
    { x: size * 0.443, h: size * 0.395 },
    { x: size * 0.603, h: size * 0.305 },
  ];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const t = y / size;
      let r = BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * t;
      let g = BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * t;
      let b = BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * t;

      // Soft accent glow behind the bars.
      const glow = Math.max(0, 1 - Math.hypot(x - size * 0.4, y - size * 0.48) / (size * 0.55));
      r += ACCENT[0] * glow * 0.1;
      g += ACCENT[1] * glow * 0.1;
      b += ACCENT[2] * glow * 0.1;

      let alpha = 0;
      for (const bar of bars) {
        const barY = baseline - bar.h;
        alpha = Math.max(alpha, capsuleAlpha(x, y, bar.x, barY, barWidth, bar.h));
      }
      if (alpha > 0) {
        const eased = Math.min(1, alpha * 1.15);
        r = r * (1 - eased) + ACCENT[0] * eased;
        g = g * (1 - eased) + ACCENT[1] * eased;
        b = b * (1 - eased) + ACCENT[2] * eased;
      }

      const i = (y * size + x) * 4;
      rgba[i] = Math.round(Math.min(255, r));
      rgba[i + 1] = Math.round(Math.min(255, g));
      rgba[i + 2] = Math.round(Math.min(255, b));
      rgba[i + 3] = 255;
      void pad;
    }
  }

  return encodePNG(size, size, rgba);
}

mkdirSync(outDir, { recursive: true });
for (const size of [192, 512]) {
  const file = join(outDir, `icon-${size}.png`);
  writeFileSync(file, draw(size));
  console.log(`wrote ${file}`);
}
