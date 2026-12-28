// Generates the PWA icons with zero dependencies (pure JS PNG encoder + simple SDF rasterizer).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

// ---------- PNG encoder ----------
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- Drawing helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function maskCircle(px, py, cx, cy, r) {
  const d = Math.hypot(px - cx, py - cy) - r;
  return 1 - smooth(-0.75, 0.75, d);
}
function maskRoundRect(px, py, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const qx = Math.abs(px - cx) - ((x1 - x0) / 2 - r);
  const qy = Math.abs(py - cy) - ((y1 - y0) / 2 - r);
  const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  return 1 - smooth(-0.75, 0.75, d);
}
function maskSegment(px, py, ax, ay, bx, by, w) {
  const vx = bx - ax;
  const vy = by - ay;
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1);
  const d = Math.hypot(px - (ax + vx * t), py - (ay + vy * t)) - w / 2;
  return 1 - smooth(-0.75, 0.75, d);
}

const BG = hex('#12121d');
const BG2 = hex('#22223a');
const AMBER = hex('#ffb86b');
const LIGHT = hex('#f4f6ff');
const DARK = hex('#12121d');

function blend(buf, i, color, a) {
  if (a <= 0) return;
  const r = buf[i], g = buf[i + 1], b = buf[i + 2], al = buf[i + 3] / 255;
  const na = a + al * (1 - a);
  if (na <= 0) return;
  buf[i] = Math.round((color[0] * a + r * al * (1 - a)) / na);
  buf[i + 1] = Math.round((color[1] * a + g * al * (1 - a)) / na);
  buf[i + 2] = Math.round((color[2] * a + b * al * (1 - a)) / na);
  buf[i + 3] = Math.round(na * 255);
}

function drawIcon(size, { maskable = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const S = size;
  // For maskable icons the glyph is scaled down into the 80% safe zone.
  const s = maskable ? 0.78 : 1;
  const toLocal = (nx, ny) => [S * (0.5 + (nx - 0.5) * s), S * (0.5 + (ny - 0.5) * s)];
  const [padX, padY] = toLocal(0.5, 0.59);
  const padR = 0.285 * s * S;
  const innerR = 0.175 * s * S;
  const centerR = 0.05 * s * S;
  const [ax1, ay1] = toLocal(0.2, 0.2);
  const [ax2, ay2] = toLocal(0.47, 0.44);
  const [bx1, by1] = toLocal(0.8, 0.2);
  const [bx2, by2] = toLocal(0.53, 0.44);
  const stickW = 0.085 * s * S;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const i = (y * size + x) * 4;
      const sx = x + 0.5;
      const sy = y + 0.5;

      // Background gradient
      const grad = clamp(nx * 0.35 + ny * 0.65, 0, 1);
      const bg = [0, 1, 2].map((k) => Math.round(BG[k] + (BG2[k] - BG[k]) * grad * 0.8));
      if (maskable) {
        blend(buf, i, bg, 1);
      } else {
        // Rounded-square app icon
        const rr = maskRoundRect(sx, sy, 0.02 * S, 0.02 * S, 0.98 * S, 0.98 * S, 0.22 * S);
        blend(buf, i, bg, rr);
      }

      // Pad: amber outer ring with dark inner disc and amber hub
      const ring = maskCircle(sx, sy, padX, padY, padR);
      blend(buf, i, AMBER, ring);
      const hole = maskCircle(sx, sy, padX, padY, innerR);
      blend(buf, i, BG, hole);
      const center = maskCircle(sx, sy, padX, padY, centerR);
      blend(buf, i, AMBER, center);

      // Soft halo just outside the pad
      const haloD = Math.abs(Math.hypot(sx - padX, sy - padY) - (padR + 0.045 * s * S));
      const halo = 1 - smooth(0.006 * s * S, 0.016 * s * S, haloD);
      if (ring < 0.05 && halo > 0.02) blend(buf, i, AMBER, halo * 0.55);

      // Sticks
      blend(buf, i, LIGHT, maskSegment(sx, sy, ax1, ay1, ax2, ay2, stickW));
      blend(buf, i, LIGHT, maskSegment(sx, sy, bx1, by1, bx2, by2, stickW));
    }
  }
  return encodePng(size, size, buf);
}

const outputs = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
];
for (const [name, size, opts] of outputs) {
  writeFileSync(join(outDir, name), drawIcon(size, opts));
  console.log(`wrote public/icons/${name} (${size}x${size})`);
}
