/* ORBITA — icon generator
 *
 * Draws the app mark (a cream orbit ring with one planet on sage) and
 * writes every PNG the manifest and pages reference, plus the SVG favicon.
 * No dependencies: shapes are signed-distance functions, supersampled for
 * anti-aliasing, and encoded with node:zlib.
 *
 *   node tools/make-icons.mjs
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'brand');
const SAGE = [0x52, 0x6b, 0x5d]; // --accent (sage)
const CREAM = [0xf8, 0xf8, 0xf5]; // --canvas

/* Geometry in unit space (0..1), before the maskable safe-zone scale. */
const RING_R = 0.27;
const RING_W = 0.05;
const PLANET_R = 0.085;
const PLANET_GAP = 0.035;
const ANGLE = -Math.PI / 4; // top right
const PLANET = [0.5 + RING_R * Math.cos(ANGLE), 0.5 + RING_R * Math.sin(ANGLE)];

/* Coverage of each shape at a point, then composited. */
function colourAt(x, y, scale, corner) {
  const cx = 0.5 + (x - 0.5) / scale;
  const cy = 0.5 + (y - 0.5) / scale;

  if (corner > 0 && outsideRounded(x, y, corner)) return null;

  const distCentre = Math.hypot(cx - 0.5, cy - 0.5);
  const distPlanet = Math.hypot(cx - PLANET[0], cy - PLANET[1]);

  if (distPlanet <= PLANET_R) return CREAM;
  if (distPlanet <= PLANET_R + PLANET_GAP) return SAGE;
  if (Math.abs(distCentre - RING_R) <= RING_W / 2) return CREAM;
  return SAGE;
}

function outsideRounded(x, y, r) {
  const dx = Math.max(r - x, 0, x - (1 - r));
  const dy = Math.max(r - y, 0, y - (1 - r));
  return dx > 0 && dy > 0 && Math.hypot(dx, dy) > r;
}

function render(size, { scale = 1, corner = 0 } = {}) {
  const SS = 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colourAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, scale, corner);
          if (!c) continue;
          r += c[0]; g += c[1]; b += c[2]; a += 1;
        }
      }
      const i = (py * size + px) * 4;
      if (a) {
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(g / a);
        rgba[i + 2] = Math.round(b / a);
      }
      rgba[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return png(size, size, rgba);
}

/* --- Minimal PNG encoder (RGBA, 8-bit, no interlace) --------------------- */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;  // bit depth
  header[9] = 6;  // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* --- Output -------------------------------------------------------------- */

function svg() {
  const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const n = (v) => +(v * 64).toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${n(0.22)}" fill="${hex(SAGE)}"/>
  <circle cx="32" cy="32" r="${n(RING_R)}" fill="none" stroke="${hex(CREAM)}" stroke-width="${n(RING_W)}"/>
  <circle cx="${n(PLANET[0])}" cy="${n(PLANET[1])}" r="${n(PLANET_R + PLANET_GAP)}" fill="${hex(SAGE)}"/>
  <circle cx="${n(PLANET[0])}" cy="${n(PLANET[1])}" r="${n(PLANET_R)}" fill="${hex(CREAM)}"/>
</svg>
`;
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon-192.png': render(192, { corner: 0.22 }),
  'icon-512.png': render(512, { corner: 0.22 }),
  /* Maskable: full bleed, mark inside the central 80% safe zone. */
  'icon-maskable-512.png': render(512, { scale: 0.8 }),
  /* iOS rounds the corners itself and shows transparency as black. */
  'apple-touch-icon.png': render(180),
  'icon-32.png': render(32, { corner: 0.22 }),
  'favicon.svg': svg(),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(OUT, name), data);
  console.log(`wrote assets/brand/${name}`);
}
