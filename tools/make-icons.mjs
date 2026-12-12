/* ORBITA — icon generator
 *
 * Draws the app mark (a cream orbit ring with one planet on sage) and
 * writes every PNG the manifest and pages reference, plus the SVG favicon
 * and the iOS launch screens (whose <link> tags it also writes into every
 * page).
 * No dependencies: shapes are signed-distance functions, supersampled for
 * anti-aliasing, and encoded with node:zlib.
 *
 *   node tools/make-icons.mjs
 */

import { writeFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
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

function png(width, height, pixels, channels = 4) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;  // bit depth
  header[9] = channels === 4 ? 6 : 2;  // RGBA or RGB
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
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

/* --- iOS launch screens -------------------------------------------------
 * iOS shows an apple-touch-startup-image while an installed web app starts,
 * and only when its size matches the device exactly; otherwise the screen
 * stays blank. One portrait image per device size, light and dark (picked
 * by the phone's appearance setting), with the mark centred on the app
 * background, like a native launch screen. Landscape is left out: the
 * manifest locks phones to portrait, and an iPad turned sideways simply
 * shows the background colour.
 */

const DARK_CANVAS = [0x15, 0x17, 0x14]; // --canvas in the dark theme
const SPLASH_ICON = 112;                // CSS px

/* [CSS width, CSS height, device pixel ratio, devices] — portrait. */
const DEVICES = [
  [440, 956, 3, 'iPhone 16 Pro Max, 17 Pro Max'],
  [420, 912, 3, 'iPhone Air'],
  [402, 874, 3, 'iPhone 16 Pro, 17, 17 Pro'],
  [430, 932, 3, 'iPhone 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus'],
  [393, 852, 3, 'iPhone 14 Pro, 15, 15 Pro, 16'],
  [428, 926, 3, 'iPhone 12 Pro Max, 13 Pro Max, 14 Plus'],
  [390, 844, 3, 'iPhone 12, 13, 14, 16e'],
  [375, 812, 3, 'iPhone X, XS, 11 Pro, 12 mini, 13 mini'],
  [414, 896, 3, 'iPhone XS Max, 11 Pro Max'],
  [414, 896, 2, 'iPhone XR, 11'],
  [414, 736, 3, 'iPhone 6s Plus, 7 Plus, 8 Plus'],
  [375, 667, 2, 'iPhone 6s, 7, 8, SE 2nd and 3rd gen'],
  [320, 568, 2, 'iPhone SE 1st gen'],
  [1032, 1376, 2, 'iPad Pro 13" (M4)'],
  [1024, 1366, 2, 'iPad Pro 12.9", iPad Air 13"'],
  [834, 1210, 2, 'iPad Pro 11" (M4)'],
  [834, 1194, 2, 'iPad Pro 11"'],
  [820, 1180, 2, 'iPad Air 10.9" and 11", iPad 10th gen and later'],
  [834, 1112, 2, 'iPad Air 3rd gen, iPad Pro 10.5"'],
  [810, 1080, 2, 'iPad 10.2"'],
  [744, 1133, 2, 'iPad mini 6th gen and later'],
  [768, 1024, 2, 'iPad mini 5th gen, iPad 9.7"'],
];

function renderSplash(width, height, dpr, background) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    pixels[i * 3] = background[0];
    pixels[i * 3 + 1] = background[1];
    pixels[i * 3 + 2] = background[2];
  }

  /* Only the mark is supersampled; the rest is a flat fill. */
  const size = Math.round(SPLASH_ICON * dpr);
  const left = Math.round((width - size) / 2);
  const top = Math.round((height - size) / 2);
  const SS = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colourAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, 1, 0.22) ?? background;
          r += c[0]; g += c[1]; b += c[2];
        }
      }
      const i = ((top + py) * width + left + px) * 3;
      pixels[i] = Math.round(r / (SS * SS));
      pixels[i + 1] = Math.round(g / (SS * SS));
      pixels[i + 2] = Math.round(b / (SS * SS));
    }
  }
  return png(width, height, pixels, 3);
}

const splashName = (w, h, dpr, theme) => `splash/${theme}-${w * dpr}x${h * dpr}.png`;

function splashLinks() {
  const lines = [];
  for (const theme of ['light', 'dark']) {
    for (const [w, h, dpr] of DEVICES) {
      const media = `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait) and (prefers-color-scheme: ${theme})`;
      lines.push(`  <link rel="apple-touch-startup-image" href="/assets/brand/${splashName(w, h, dpr, theme)}" media="${media}">`);
    }
  }
  return lines.join('\n');
}

/* Every page carries the links, because iOS reads them from whichever page
 * the student adds to the Home Screen. They are rewritten between markers
 * placed after the apple-touch-icon link. */
const ROOT = join(OUT, '..', '..');
const START = '  <!-- ios-launch-screens: generated by tools/make-icons.mjs -->';
const END = '  <!-- /ios-launch-screens -->';

function updatePages() {
  const pages = ['index.html', ...readdirSync(join(ROOT, 'pages')).filter((f) => f.endsWith('.html')).map((f) => `pages/${f}`)];
  const block = `${START}\n${splashLinks()}\n${END}`;
  for (const page of pages) {
    const file = join(ROOT, page);
    const html = readFileSync(file, 'utf8');
    const eol = html.includes('\r\n') ? '\r\n' : '\n';
    const text = html.replace(/\r\n/g, '\n');
    let next;
    if (text.includes(START)) {
      next = text.slice(0, text.indexOf(START)) + block + text.slice(text.indexOf(END) + END.length);
    } else {
      const anchor = text.match(/^ *<link rel="apple-touch-icon"[^\n]*\n/m);
      if (!anchor) continue;
      const at = anchor.index + anchor[0].length;
      next = `${text.slice(0, at)}${block}\n${text.slice(at)}`;
    }
    writeFileSync(file, next.replace(/\n/g, eol));
    console.log(`updated ${page}`);
  }
}

mkdirSync(OUT, { recursive: true });
mkdirSync(join(OUT, 'splash'), { recursive: true });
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
for (const [w, h, dpr] of DEVICES) {
  files[splashName(w, h, dpr, 'light')] = renderSplash(w * dpr, h * dpr, dpr, CREAM);
  files[splashName(w, h, dpr, 'dark')] = renderSplash(w * dpr, h * dpr, dpr, DARK_CANVAS);
}
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(OUT, name), data);
  console.log(`wrote assets/brand/${name}`);
}
updatePages();
