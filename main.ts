// news-image-20261204 — "Sum up 4 December's world news in one image"
// A program that draws the day's front page in code and writes it to /output/entry.png.
// Node 22, standard library only. No network, no external assets, fully deterministic:
// the same bytes come out of every run (fixed deflate level, no timestamps, no randomness).
//
// The image: a newspaper front page for FRIDAY 4 DECEMBER 2026 — six stories verified
// from AP / Reuters / Just Security reporting of that day, drawn as flat vector panels
// with a hand-written 5x7 bitmap font, plus a bottom ticker of three more stories.
//
// Run locally:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Raster: a plain RGB framebuffer, 1024 x 1024.
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;
const px = new Uint8Array(W * H * 3);

type RGB = [number, number, number];

const NAVY: RGB = [15, 29, 51]; // canvas / header
const NAVY2: RGB = [27, 58, 92]; // lighter navy (globe)
const PAPER: RGB = [250, 247, 240]; // panel paper
const INK: RGB = [17, 24, 39]; // headline ink
const GREY: RGB = [55, 65, 81]; // caption ink
const WHITE: RGB = [255, 255, 255];
const YELLOW: RGB = [245, 197, 24]; // header accent
const MUTED: RGB = [148, 163, 184]; // header subtitle

function fillAll(c: RGB): void {
  for (let i = 0; i < W * H; i++) {
    px[i * 3] = c[0];
    px[i * 3 + 1] = c[1];
    px[i * 3 + 2] = c[2];
  }
}

function setPixel(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) setPixel(xx, yy, c);
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) setPixel(x, y, c);
    }
  }
}

// Circle outline, 1px, plotted parametrically.
function circleOutline(cx: number, cy: number, r: number, c: RGB): void {
  const steps = Math.max(24, Math.floor(2 * Math.PI * r));
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    setPixel(Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a)), c);
  }
}

// Bresenham line, 1px.
function drawLine(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  let ax = Math.round(x0);
  let ay = Math.round(y0);
  const bx = Math.round(x1);
  const by = Math.round(y1);
  const dx = Math.abs(bx - ax);
  const dy = -Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    setPixel(ax, ay, c);
    if (ax === bx && ay === by) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      ax += sx;
    }
    if (e2 <= dx) {
      err += dx;
      ay += sy;
    }
  }
}

// Thick line: stamp small filled circles along the Bresenham path.
function drawThickLine(x0: number, y0: number, x1: number, y1: number, t: number, c: RGB): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    fillCircle(x, y, t / 2, c);
  }
}

// Filled polygon (simple, non self-intersecting): even-odd scanline fill.
function fillPoly(points: Array<[number, number]>, c: RGB): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) setPixel(x, y, c);
    }
  }
}

// ---------------------------------------------------------------------------
// PNG encoder: 8-bit RGB, no filter, zlib level 9, hand-rolled CRC32.
// ---------------------------------------------------------------------------

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, 'ascii'), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodePNG(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2 = RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter type 0 (None)
    Buffer.from(px.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Bitmap font: 5x7 glyphs, written by hand for this entry. Each glyph is 7 rows
// of 5 bits (bit 4 = leftmost pixel). ALL CAPS layout; lowercase is not used.
// ---------------------------------------------------------------------------

const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  ',': [0, 0, 0, 0, 12, 4, 8],
  ':': [0, 12, 12, 0, 12, 12, 0],
  ';': [0, 12, 12, 0, 12, 4, 8],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '-': [0, 0, 0, 14, 0, 0, 0],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '?': [14, 17, 1, 6, 4, 0, 4],
  '&': [12, 18, 20, 8, 21, 18, 13],
  '%': [25, 26, 2, 4, 8, 11, 19],
  '+': [0, 4, 4, 31, 4, 4, 0],
};

// Advance (pixels) of one glyph at a given scale: 5 glyph columns + a small gap.
function glyphAdvance(scale: number): number {
  return 5 * scale + Math.max(1, Math.floor(scale / 2));
}

function textWidth(str: string, scale: number): number {
  const adv = glyphAdvance(scale);
  return str.length * adv - Math.max(1, Math.floor(scale / 2));
}

function drawText(str: string, x: number, y: number, scale: number, c: RGB): void {
  const adv = glyphAdvance(scale);
  let cx = x;
  for (const ch of str) {
    const g = FONT[ch] ?? FONT['?'];
    for (let row = 0; row < 7; row++) {
      const bits = g[row];
      for (let col = 0; col < 5; col++) {
        if (bits & (1 << (4 - col))) {
          fillRect(cx + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    cx += adv;
  }
}

// Draw one line centred on cx.
function drawTextCentred(str: string, cx: number, y: number, scale: number, c: RGB): void {
  drawText(str, cx - Math.floor(textWidth(str, scale) / 2), y, scale, c);
}

// ---------------------------------------------------------------------------
// Icons: one flat scene per story, drawn in the band (bx, by, bw, bh).
// ---------------------------------------------------------------------------

// Ellipse outline, plotted parametrically.
function ellipseOutline(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  const steps = Math.max(24, Math.floor(2 * Math.PI * Math.max(rx, ry)));
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    setPixel(Math.round(cx + rx * Math.cos(a)), Math.round(cy + ry * Math.sin(a)), c);
  }
}

// 1. Sarov — radiation trefoil with burst rays.
function iconSarov(bx: number, by: number, bw: number, bh: number, accent: RGB): void {
  const cx = bx + bw / 2;
  const cy = by + bh / 2 + 2;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI + Math.PI / 8;
    drawLine(
      Math.round(cx + 32 * Math.cos(a)),
      Math.round(cy + 32 * Math.sin(a)),
      Math.round(cx + 40 * Math.cos(a)),
      Math.round(cy + 40 * Math.sin(a)),
      accent,
    );
  }
  for (let k = 0; k < 3; k++) {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3;
    fillCircle(Math.round(cx + 13 * Math.cos(a)), Math.round(cy + 13 * Math.sin(a)), 11, accent);
  }
  fillCircle(cx, cy, 7, INK);
  fillCircle(cx, cy, 3, PAPER);
}

// 2. Houthi strike — missile climbing on a dotted trail, flame at the tail.
function iconMissile(bx: number, by: number, bw: number, bh: number, accent: RGB): void {
  // Dotted trail arcing down to the lower left.
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    fillCircle(Math.round(bx + 90 - t * 55), Math.round(by + 58 + t * t * 14), 2, MUTED);
  }
  // Flame at the tail.
  fillPoly(
    [
      [bx + 78, by + 52],
      [bx + 58, by + 62],
      [bx + 72, by + 66],
      [bx + 88, by + 60],
    ],
    YELLOW,
  );
  // Body: a long diagonal bar.
  fillPoly(
    [
      [bx + 82, by + 50],
      [bx + 330, by + 6],
      [bx + 342, by + 14],
      [bx + 94, by + 58],
    ],
    accent,
  );
  // Nose cone.
  fillPoly(
    [
      [bx + 330, by + 6],
      [bx + 368, by + 2],
      [bx + 342, by + 14],
    ],
    INK,
  );
  // Tail fins.
  fillPoly(
    [
      [bx + 82, by + 50],
      [bx + 66, by + 40],
      [bx + 78, by + 58],
    ],
    INK,
  );
  fillPoly(
    [
      [bx + 94, by + 58],
      [bx + 88, by + 72],
      [bx + 104, by + 62],
    ],
    INK,
  );
}

// 3. Kyiv — skyline under a small drone.
function iconKyiv(bx: number, by: number, bw: number, bh: number, accent: RGB): void {
  const base = by + bh - 4;
  const heights = [34, 52, 28, 58, 40, 48, 26, 56, 36, 44];
  const bwEach = Math.floor(bw / heights.length);
  for (let i = 0; i < heights.length; i++) {
    const x = bx + i * bwEach + 3;
    fillRect(x, base - heights[i], bwEach - 6, heights[i], INK);
    // A few lit windows.
    if (i % 3 === 0) fillRect(x + 6, base - heights[i] + 8, 5, 5, YELLOW);
    if (i % 4 === 1) fillRect(x + 10, base - heights[i] + 20, 5, 5, YELLOW);
  }
  // Drone above the skyline.
  const dx = bx + bw / 2;
  const dy = by + 12;
  drawThickLine(dx - 16, dy - 8, dx + 16, dy + 8, 3, accent);
  drawThickLine(dx - 16, dy + 8, dx + 16, dy - 8, 3, accent);
  fillCircle(dx - 18, dy - 10, 4, accent);
  fillCircle(dx + 18, dy - 10, 4, accent);
  fillCircle(dx - 18, dy + 10, 4, accent);
  fillCircle(dx + 18, dy + 10, 4, accent);
  fillCircle(dx, dy, 5, accent);
}

// 4. Hormuz — oil tanker on waves, a spiked mine beside it.
function iconTanker(bx: number, by: number, bw: number, bh: number, accent: RGB): void {
  const hullTop = by + 26;
  const hullBot = by + 50;
  fillPoly(
    [
      [bx + 30, hullTop],
      [bx + 420, hullTop],
      [bx + 398, hullBot],
      [bx + 52, hullBot],
    ],
    INK,
  );
  fillRect(bx + 30, hullTop + 8, 390, 5, accent); // hull stripe
  // Superstructure + funnel.
  fillRect(bx + 330, by + 8, 52, 18, PAPER);
  fillRect(bx + 336, by + 12, 8, 6, INK);
  fillRect(bx + 352, by + 12, 8, 6, INK);
  fillRect(bx + 368, by + 12, 8, 6, INK);
  fillRect(bx + 396, by + 4, 10, 22, accent);
  // Waves.
  for (let x = bx + 10; x < bx + bw - 10; x += 4) {
    const y = by + 58 + Math.round(3 * Math.sin((x - bx) / 18));
    setPixel(x, y, accent);
    setPixel(x, y + 8, accent);
  }
  // Spiked mine.
  const mx = bx + 66;
  const my = by + 14;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI;
    drawLine(
      Math.round(mx + 8 * Math.cos(a)),
      Math.round(my + 8 * Math.sin(a)),
      Math.round(mx + 14 * Math.cos(a)),
      Math.round(my + 14 * Math.sin(a)),
      accent,
    );
  }
  fillCircle(mx, my, 9, accent);
}

// 5. Papua — map pin with the toll inside it.
function iconPin(bx: number, by: number, bw: number, bh: number, accent: RGB): void {
  const cx = bx + bw / 2;
  const cy = by + 28;
  fillCircle(cx, cy, 24, accent);
  fillPoly(
    [
      [cx - 17, cy + 14],
      [cx + 17, cy + 14],
      [cx, cy + 40],
    ],
    accent,
  );
  fillCircle(cx, cy, 14, PAPER);
  drawText('62', cx - Math.floor(textWidth('62', 2) / 2), cy - 7, 2, accent);
}

// 6. Venezuela — plane flying home on a dotted path.
function iconPlane(bx: number, by: number, bw: number, bh: number, accent: RGB): void {
  // Dotted return path.
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    fillCircle(Math.round(bx + 30 + t * 380), Math.round(by + 62 - Math.sin(t * Math.PI) * 18), 2, MUTED);
  }
  const px0 = bx + 130;
  const py0 = by + 26;
  // Fuselage.
  fillPoly(
    [
      [px0, py0 + 4],
      [px0 + 170, py0],
      [px0 + 205, py0 + 6],
      [px0 + 170, py0 + 12],
      [px0, py0 + 12],
    ],
    accent,
  );
  // Tail fin.
  fillPoly(
    [
      [px0 + 8, py0 + 4],
      [px0 + 26, py0 - 16],
      [px0 + 40, py0 + 4],
    ],
    accent,
  );
  // Wing.
  fillPoly(
    [
      [px0 + 78, py0 + 10],
      [px0 + 118, py0 + 34],
      [px0 + 132, py0 + 34],
      [px0 + 104, py0 + 10],
    ],
    accent,
  );
  // Windows.
  for (let i = 0; i < 5; i++) fillRect(px0 + 30 + i * 22, py0 + 4, 6, 4, PAPER);
}

// ---------------------------------------------------------------------------
// The front page.
// ---------------------------------------------------------------------------

interface Panel {
  kicker: string;
  accent: RGB;
  icon: (bx: number, by: number, bw: number, bh: number, accent: RGB) => void;
  headline: [string, string];
  caption: [string, string];
}

const PANELS: Panel[] = [
  {
    kicker: 'RUSSIA',
    accent: [192, 57, 43],
    icon: iconSarov,
    headline: ['BLAST KILLS 5 AT', 'NUCLEAR CENTRE'],
    caption: ['FIRE IN EXPLOSIVES', 'NO RADIATION LEAK'],
  },
  {
    kicker: 'YEMEN - SAUDI ARABIA',
    accent: [211, 84, 0],
    icon: iconMissile,
    headline: ['HOUTHI STRIKE', 'KILLS NAVY CHIEF'],
    caption: ["SYRIA'S NAVY CHIEF", 'KILLED, AP REPORTS'],
  },
  {
    kicker: 'UKRAINE',
    accent: [36, 113, 163],
    icon: iconKyiv,
    headline: ['KYIV UNDER FIRE', 'AS TALKS STALL'],
    caption: ['RUBIO: NO REAL TALKS', 'EU PLEDGES 1.8BN EUR'],
  },
  {
    kicker: 'IRAN - HORMUZ STRAIT',
    accent: [20, 143, 119],
    icon: iconTanker,
    headline: ['TANKERS HIT IN', 'HORMUZ STRAIT'],
    caption: ['IRAN: VESSELS STRUCK', 'UNDERWATER BLASTS'],
  },
  {
    kicker: 'INDONESIA',
    accent: [30, 132, 73],
    icon: iconPin,
    headline: ['PAPUA UNREST TOLL', 'RISES TO 62'],
    caption: ['62 DEAD AFTER', 'ANNIVERSARY UNREST'],
  },
  {
    kicker: 'VENEZUELA',
    accent: [125, 60, 152],
    icon: iconPlane,
    headline: ['GONZALEZ RETURNS', 'TO VENEZUELA'],
    caption: ['THOUSANDS WELCOME', 'EXILED LEADER HOME'],
  },
];

const PANEL_W = 496;
const PANEL_H = 272;
const GAP = 16;

function drawPanel(p: Panel, px0: number, py0: number): void {
  fillRect(px0, py0, PANEL_W, PANEL_H, PAPER);
  fillRect(px0, py0, PANEL_W, 10, p.accent);
  drawText(p.kicker, px0 + 18, py0 + 20, 2, p.accent);
  p.icon(px0 + 18, py0 + 42, 460, 70, p.accent);
  drawText(p.headline[0], px0 + 18, py0 + 122, 5, INK);
  drawText(p.headline[1], px0 + 18, py0 + 162, 5, INK);
  drawText(p.caption[0], px0 + 18, py0 + 206, 4, GREY);
  drawText(p.caption[1], px0 + 18, py0 + 238, 4, GREY);
}

function drawHeader(): void {
  // Globe.
  const gx = 54;
  const gy = 66;
  fillCircle(gx, gy, 34, NAVY2);
  circleOutline(gx, gy, 34, YELLOW);
  ellipseOutline(gx, gy, 14, 34, YELLOW);
  drawLine(gx - 34, gy, gx + 34, gy, YELLOW);
  ellipseOutline(gx, gy, 30, 12, YELLOW);
  drawText('FRIDAY', 104, 18, 3, YELLOW);
  drawText('4 DECEMBER 2026', 104, 44, 7, WHITE);
  drawText('THE WORLD TODAY IN SIX STORIES', 104, 100, 3, MUTED);
  fillRect(8, 128, 1008, 3, YELLOW);
}

function drawTicker(): void {
  const y0 = 988;
  fillRect(8, y0, 1008, 28, NAVY2);
  const head = 'ALSO: ';
  const rest = 'FAKE CALL SCRIPT DENOUNCED  -  STORM KILLS 3 IN CALIFORNIA  -  BOLTON JAILED 6 MONTHS';
  const total = textWidth(head + rest, 2);
  let x = Math.floor((W - total) / 2);
  drawText(head, x, y0 + 7, 2, YELLOW);
  x += textWidth(head, 2);
  drawText(rest, x, y0 + 7, 2, WHITE);
}

function draw(): void {
  fillAll(NAVY);
  drawHeader();
  for (let i = 0; i < PANELS.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    drawPanel(PANELS[i], 8 + col * (PANEL_W + GAP), 132 + row * (PANEL_H + GAP));
  }
  drawTicker();
}

// ---------------------------------------------------------------------------
// Entry point.
// ---------------------------------------------------------------------------

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
draw();
const png = encodePNG();
writeFileSync(join(outDir, 'entry.png'), png);

// Gate self-check (same limits as the sealed gate): report on stderr, exit 0.
if (png.length > 1048576) console.error(`entry.png too large: ${png.length} bytes (max 1048576)`);
if (W > 1024 || H > 1024) console.error(`image too big: ${W}x${H} (max 1024x1024)`);
console.error(`wrote ${join(outDir, 'entry.png')} (${png.length} bytes, ${W}x${H})`);
