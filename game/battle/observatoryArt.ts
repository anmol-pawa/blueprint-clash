/**
 * Observatory and Security Gate battle backdrop: a copper observatory on a hill at night, its dome open and its telescope
 * on the stars, and below it a long wall with a gatehouse. Two sentry beams sweep the ground beyond, the rune over the gate
 * glows, and a comet crosses the sky.
 * Pure and deterministic: `paintObservatory(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: the moon at the upper left, and warm lamps along the wall.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const OBSERVATORY_FRAMES = 4;
const YARD = 88;

// Dark to light within each ramp: 23 colours.
const SKY = [0, 1, 2, 3];
const STONE = [4, 5, 6, 7];
const COPPER = [8, 9, 10, 11];
const LEAF = [12, 13, 14];
const BRICK = [15, 16, 17];
const LAMP = [18, 19, 20];
const DARK = 21, MOON = 22;
export const OBSERVATORY_PALETTE: readonly number[] = [
  0x141238, 0x2a2261, 0x51398a, 0x9460a8, // the night sky and the galaxy
  0x2c2f52, 0x4c5479, 0x7f8aa8, 0xbcc6d4, // stone in moonlight
  0x15474f, 0x23787a, 0x4fb39c, 0xb2e8c4, // green copper
  0x122a38, 0x1f4d4c, 0x3c7a5a, // trees and grass
  0x4b2340, 0x86384a, 0xc0644f, // brick and roof tiles
  0xc9752f, 0xf7b648, 0xfff0ad, // lamplight
  0x0c0b22, 0xf7f7ea, // outlines, and the moon and stars
];

const DOME = { x: 74, y: 40, r: 27 }, GATE = { x: 186, top: 34 };

function sky(c: PaintCanvas): void {
  for (let y = 0; y < YARD; y++) for (let x = 0; x < SCENE_W; x++) {
    // The galaxy is a slanted band with ragged edges.
    const d = Math.abs(y - (74 - x * 0.34)) / 20, cloud = noise(x / 17, y / 8 + 3);
    c.shade(x, y, SKY, 0.02 + (y / YARD) * 0.36 + Math.max(0, 1 - d) * (0.1 + cloud * 0.55));
  }
  for (let k = 0; k < 130; k++) {
    const x = Math.floor(noise(k * 5.7, 2) * 330 - 37), y = Math.floor(noise(k * 3.3, 9) * 100 - 16), big = k % 13 === 0;
    c.set(x, y, k % 3 === 0 ? MOON : SKY[3]);
    if (big) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + dx, y + dy, SKY[3]);
  }
  // The moon, with seas.
  for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
    const d = Math.hypot(x, y);
    if (d <= 9.4) c.set(20 + x, 17 + y, d > 8.4 && x + y > 3 ? STONE[2] : noise(x / 4 + 9, y / 4 + 5) > 0.6 ? STONE[3] : MOON);
  }
}

function hills(c: PaintCanvas): void {
  for (let x = 0; x < SCENE_W; x++) {
    const far = 66 + (noise(x / 26, 50) - 0.5) * 20;
    for (let y = Math.round(far); y < YARD + 4; y++) c.shade(x, y, [SKY[1], STONE[0], LEAF[1]], 0.15 + (y - far) / 45 + (noise(x / 5, y / 3) - 0.5) * 0.3);
    // The hill of the observatory.
    const near = 69 + Math.max(0, Math.abs(x - DOME.x) - 38) * 0.42 + (noise(x / 7, 31) - 0.5) * 3;
    for (let y = Math.round(near); y < YARD + 4; y++) c.shade(x, y, LEAF, (y - near < 2 ? 0.85 : 0.42) + (noise(x / 3, y / 2) - 0.5) * 0.7 - (x > DOME.x ? 0.12 : 0));
  }
}

function tree(c: PaintCanvas, x0: number, foot: number, h: number): void {
  c.rect(x0, foot - 3, 2, 4, DARK);
  for (let y = 0; y < h; y++) {
    const w = 1 + (y / h) * h * 0.32 * (0.6 + 0.4 * ((y % 6) / 6));
    for (let x = -Math.round(w) - 1; x <= Math.round(w) + 1; x++) {
      if (Math.abs(x) > w) c.set(x0 + x, foot - 3 - h + y, DARK);
      else c.shade(x0 + x, foot - 3 - h + y, LEAF, 0.55 - (x / (w + 1)) * 0.45 + (noise((x0 + x) / 2, y / 2) - 0.5) * 0.5);
    }
  }
}

/** The round house, the dome with its open slit, and the telescope that looks out of it. */
function observatory(c: PaintCanvas): void {
  const { x: cx, y: cy, r } = DOME;
  for (let y = -r - 1; y <= 0; y++) for (let x = -r - 1; x <= r + 1; x++) {
    const d = Math.hypot(x, y);
    if (d > r + 1) continue;
    const px = cx + x, py = cy + y;
    if (d > r) { c.set(px, py, DARK); continue; }
    // The slit runs from the top down towards the telescope.
    const bend = x - Math.sqrt(Math.max(0, r * r - y * y)) * 0.45;
    if (Math.abs(bend) < 6 && y < -4) {
      if (Math.abs(bend) > 4.6) c.set(px, py, COPPER[3]);
      else c.set(px, py, y > -9 ? LAMP[y > -6 ? 1 : 0] : DARK);
      continue;
    }
    const rib = Math.abs(((Math.asin(Math.max(-1, Math.min(1, x / Math.sqrt(r * r - y * y + 0.01)))) / Math.PI) * 9 + 20) % 1 - 0.5) > 0.43;
    const v = 0.62 - (x / r) * 0.42 - (y / r) * 0.22 + (noise(px / 3, py / 3) - 0.5) * 0.3;
    c.shade(px, py, COPPER, rib ? v - 0.35 : v);
  }
  // The telescope leans out of the slit.
  for (let t = 0; t < 32; t++) for (let w = -6; w <= 6; w++) {
    const wide = t > 26 ? 5 : t > 11 ? 4 : 3;
    if (Math.abs(w) > wide + 1) continue;
    const x = Math.round(cx + 10 + t * 0.76 - w * 0.65), y = Math.round(cy - 14 - t * 0.65 - w * 0.76);
    const ring = t === 11 || t === 12 || t > 28;
    const v = Math.abs(w) > wide || t === 0 || t === 31 ? DARK : ring ? LAMP[w > 0 ? 1 : 0] : STONE[w > 1 ? 3 : w > -2 ? 2 : 1];
    c.set(x, y, v);
    c.set(x + 1, y, v);
  }
  c.rect(cx - r - 3, cy + 1, 2 * r + 7, 1, DARK);
  for (let x = -r - 2; x <= r + 2; x++) { c.set(cx + x, cy + 2, x < 8 ? STONE[3] : STONE[2]); c.set(cx + x, cy + 3, x < 8 ? STONE[2] : STONE[1]); }
  c.rect(cx - r - 3, cy + 4, 2 * r + 7, 1, DARK);
  for (let y = cy + 5; y < 73; y++) for (let x = -r + 1; x <= r - 1; x++) {
    const joint = (y - cy) % 5 === 0 || (x + (Math.floor((y - cy) / 5) % 2) * 5 + 60) % 10 === 0;
    c.shade(cx + x, y, STONE, 0.72 - (x / r) * 0.42 + (noise((cx + x) / 6, y / 4) - 0.5) * 0.3 - (joint ? 0.25 : 0));
  }
  c.rect(cx - r, cy + 5, 1, 28, DARK);
  c.rect(cx + r, cy + 5, 1, 28, DARK);
  for (const x of [-18, 13]) {
    c.rect(cx + x - 1, cy + 11, 8, 12, DARK);
    c.rect(cx + x, cy + 12, 6, 10, LAMP[1]);
    c.rect(cx + x, cy + 12, 6, 2, LAMP[2]);
    c.rect(cx + x + 2, cy + 12, 1, 10, BRICK[0]);
    c.rect(cx + x, cy + 16, 6, 1, BRICK[0]);
  }
  c.rect(cx - 6, cy + 13, 13, 20, DARK);
  c.rect(cx - 5, cy + 14, 11, 19, BRICK[1]);
  for (const x of [-3, 0, 3]) c.rect(cx + x, cy + 14, 1, 19, BRICK[0]);
  c.rect(cx + 3, cy + 23, 1, 2, LAMP[2]);
}

function bricks(c: PaintCanvas, x0: number, y0: number, w: number, h: number, light: number): void {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const row = Math.floor((y - y0) / 4), joint = (y - y0) % 4 === 3 || (x + (row % 2) * 4) % 8 === 0;
    c.shade(x, y, STONE, light - ((x - x0) / w) * 0.25 + (noise(Math.floor((x + (row % 2) * 4) / 8) * 3.1, row * 1.7) - 0.5) * 0.35 - (joint ? 0.28 : 0));
  }
}

function battlements(c: PaintCanvas, x0: number, y: number, w: number): void {
  c.rect(x0 - 1, y - 1, w + 2, 1, DARK);
  for (let x = x0; x < x0 + w - 2; x += 8) {
    c.rect(x - 1, y - 6, 7, 6, DARK);
    c.rect(x, y - 5, 5, 5, STONE[2]);
    c.rect(x, y - 5, 5, 1, STONE[3]);
  }
}

function tower(c: PaintCanvas, x0: number, top: number, w: number): void {
  c.rect(x0 - 1, top, w + 2, YARD - top + 3, DARK);
  bricks(c, x0, top, w, YARD - top + 2, 0.78);
  c.rect(x0 - 3, top - 1, w + 6, 4, DARK);
  c.rect(x0 - 2, top, w + 4, 2, STONE[3]);
  // A pointed roof of tiles with a ball on top.
  for (let k = 0; k < 19; k++) {
    const half = (w / 2 + 4) * (1 - k / 19), mid = x0 + w / 2, y = top - 2 - k;
    for (let x = Math.floor(mid - half) - 1; x <= mid + half + 1; x++) {
      if (x < mid - half || x > mid + half) c.set(x, y, DARK);
      else c.set(x, y, (k % 4 === 0) ? BRICK[0] : x < mid - half * 0.3 ? BRICK[2] : x < mid + half * 0.45 ? BRICK[1] : BRICK[0]);
    }
  }
  c.rect(x0 + w / 2 - 1, top - 23, 2, 3, LAMP[1]);
  c.rect(x0 + w / 2 - 3, top + 9, 6, 10, DARK);
  c.rect(x0 + w / 2 - 2, top + 10, 4, 8, LAMP[1]);
  c.rect(x0 + w / 2 - 2, top + 10, 4, 2, LAMP[2]);
}

/** The wall across the picture, and the gatehouse with its raised grille. */
function gate(c: PaintCanvas): void {
  c.rect(0, 73, SCENE_W, 18, DARK);
  bricks(c, 0, 74, SCENE_W, 16, 0.6);
  for (let x = 0; x < SCENE_W; x++) c.set(x, 74, STONE[3]);
  battlements(c, 2, 73, 254);
  const { x: cx, top } = GATE;
  c.rect(cx - 21, top + 14, 42, YARD - top - 11, DARK);
  bricks(c, cx - 20, top + 15, 40, YARD - top - 13, 0.7);
  battlements(c, cx - 19, top + 14, 40);
  tower(c, cx - 38, top + 4, 18);
  tower(c, cx + 20, top + 4, 18);
  for (let y = top + 28; y < YARD + 3; y++) for (let x = -13; x <= 13; x++) {
    const arch = Math.hypot(x, Math.min(0, y - (top + 41)));
    if (arch > 13) continue;
    if (arch > 11) { c.set(cx + x, y, (Math.floor(Math.atan2(y - top - 41, x) * 4) + 40) % 2 ? STONE[3] : STONE[2]); continue; }
    const grille = y < top + 43 && ((x + 12) % 5 === 0 || (y - top) % 5 === 0);
    const tip = y >= top + 43 && y < top + 46 && (x + 12) % 5 === 0;
    c.set(cx + x, y, grille || tip ? STONE[1] : y > YARD - 5 - Math.abs(x) / 3 ? LAMP[0] : DARK);
  }
  // Two banners.
  for (const x of [cx - 32, cx + 26]) for (let y = 0; y < 17; y++) for (let k = 0; k < 7; k++) {
    if (y > 13 && Math.abs(k - 3) < y - 13) continue;
    c.set(x + k, top + 27 + y, k === 0 || k === 6 ? COPPER[0] : k === 3 && y > 3 && y < 10 ? LAMP[2] : COPPER[k < 3 ? 2 : 1]);
  }
}

function yard(c: PaintCanvas): void {
  for (let y = YARD; y < SCENE_H; y++) for (let x = 0; x < SCENE_W; x++) {
    const t = (y - YARD) / (SCENE_H - YARD), n = noise(x / (3 + t * 2), y / 2) - 0.5;
    // Flagstones on the road that leads from the gate to the front, and grass beside it.
    const mid = GATE.x - Math.pow(t, 0.8) * 86, half = 13 + t * 58, off = (x - mid) / half;
    if (Math.abs(off) < 1 + n * 0.12) {
      const row = Math.floor(Math.sqrt(t) * 11), joint = Math.abs((Math.sqrt(t) * 11) % 1) < 0.13 || Math.abs((off * 4 + (row % 2) * 0.5 + 20) % 1) < 0.07;
      c.shade(x, y, STONE, (joint ? 0.16 : 0.5) + (noise(Math.floor(off * 4 + (row % 2) * 0.5 + 20) * 2.7, row * 3.1) - 0.5) * 0.4 + n * 0.2);
    } else c.shade(x, y, LEAF, 0.45 + n * 0.9 + (noise(x / 24, y / 8) - 0.5) * 0.5 - t * 0.1);
  }
  for (let k = 0; k < 60; k++) {
    const x = Math.floor(noise(k * 6.1, 5) * 310 - 25), y = YARD + 6 + Math.floor(noise(k * 2.9, 19) * 50);
    if (y < SCENE_H && x >= 0 && x < SCENE_W && c.px[y * SCENE_W + x] >= LEAF[0] && c.px[y * SCENE_W + x] <= LEAF[2]) {
      for (const [dx, dy] of [[0, 0], [0, -1], [-1, -2], [1, -1], [2, -2]]) c.set(x + dx, y + dy, dx > 0 ? LEAF[2] : LEAF[0]);
      if (k % 4 === 0) c.set(x, y - 3, COPPER[3]);
    }
  }
}

/** A round slab of stone with an inlaid ring of copper. */
function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = -ry - 1; y <= ry + 7; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 5) / ry), px = cx + x, py = cy + y;
    if (top <= 1) {
      const ray = Math.abs(((Math.atan2(y / ry, x / rx) / Math.PI) * 6 + 12) % 1 - 0.5) < 0.05;
      if (top > 0.94) c.set(px, py, STONE[3]);
      else if (top > 0.7 && top < 0.82) c.set(px, py, x < 0 ? COPPER[2] : COPPER[1]);
      else c.shade(px, py, STONE, (ray && top > 0.3 ? 0.35 : 0.72) - x / (rx * 6) + (noise(px / 4, py / 2) - 0.5) * 0.35);
    } else if (side <= 1) c.shade(px, py, STONE, (x + 200) % 11 === 0 ? 0 : 0.3 - x / (rx * 5));
    else if (Math.hypot(x / (rx + 1), (y - 5) / (ry + 1)) <= 1) c.set(px, py, DARK);
  }
}

/** Sentry beams from the two towers sway over the sky; only the night behind them is lit. */
function beams(c: PaintCanvas, f: number, night: Uint8Array): void {
  const sway = [0, 1, 2, 1][f];
  for (const [x0, lean] of [[GATE.x - 29, -0.62 - sway * 0.07], [GATE.x + 29, 0.3 + sway * 0.07]]) for (let y = 0; y < 16; y++) {
    const up = 16 - y, mid = x0 + lean * up * 1.7, half = 1 + up * 0.22;
    for (let x = Math.round(mid - half); x <= mid + half; x++) {
      if (x < 0 || x >= SCENE_W) continue;
      const i = y * SCENE_W + x;
      if (night[i] <= SKY[3] && c.px[i] === night[i] && (Math.abs(x - mid) < half * 0.5 || (x + y) % 2 === 0)) c.set(x, y, Math.min(SKY[3], night[i] + 1));
    }
  }
}

/** Lamps on the wall flicker, the rune over the gate pulses, stars twinkle, and a comet passes. */
function lights(c: PaintCanvas, f: number): void {
  const pulse = [0, 1, 2, 1][f];
  for (const [k, x] of [12, 44, 108, 134, 240].entries()) {
    const on = (f + k) % 4;
    c.rect(x, 78, 1, 6, DARK);
    c.rect(x - 1, 77, 3, 1, DARK);
    for (let j = -4; j <= 3; j++) for (let i = -4; i <= 4; i++) if (Math.hypot(i, j) < (on === 0 ? 3 : 4) && (i + j) % 2 === 0) c.set(x + i, 75 + j, LAMP[0]);
    c.rect(x - 1, 74, 3, 3, LAMP[1]);
    c.rect(x + (on === 1 ? 1 : 0), on === 2 ? 72 : 73, 1, 3, LAMP[2]);
  }
  // The rune: an open eye in a shield, the sign of the watch.
  const cx = GATE.x, cy = GATE.top + 21;
  for (let y = -5; y <= 6; y++) for (let x = -7; x <= 7; x++) {
    const w = y < 1 ? 6 : 6 - (y - 1) * 1.1;
    if (Math.abs(x) > w + 1) continue;
    const rim = Math.abs(x) > w || y === -5 || y === 6;
    const eye = Math.hypot(x / 4.4, y / 2.3);
    c.set(cx + x, cy + y, rim ? DARK : eye < 0.42 ? DARK : eye < 1 ? COPPER[1 + pulse] : COPPER[pulse === 2 ? 1 : 0]);
  }
  for (const [k, [x, y]] of [[112, 12], [138, 40], [206, 10], [244, 30], [40, 8], [122, 58]].entries()) {
    if ((f + k) % 4 > 1) continue;
    c.set(x, y, MOON);
    if ((f + k) % 4 === 0) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + dx, y + dy, SKY[3]);
  }
  if (f > 0) for (let k = 0; k < 13; k++) {
    const x = 113 + f * 9 - k, y = 14 + f * 4 - Math.round(k * 0.45);
    c.set(x, y, k < 3 ? MOON : k < 8 ? LAMP[2] : SKY[3]);
    if (k < 2) c.set(x, y + 1, MOON);
  }
}

let still: { night: Uint8Array; all: Uint8Array } | undefined;

export function paintObservatory(frame: number): Uint8Array {
  if (!still) {
    const c = new PaintCanvas();
    sky(c);
    const night = c.px.slice();
    hills(c);
    for (const [x, foot, h] of [[4, 80, 22], [17, 78, 17], [29, 76, 13], [118, 82, 18], [130, 84, 23], [142, 84, 15], [236, 82, 24], [249, 83, 17]]) tree(c, x, foot, h);
    observatory(c);
    gate(c);
    yard(c);
    platform(c, 188, 86, 42, 9);
    platform(c, 66, 132, 52, 10);
    still = { night, all: c.px };
  }
  const c = new PaintCanvas(), f = frame % OBSERVATORY_FRAMES;
  c.px.set(still.all);
  beams(c, f, still.night);
  lights(c, f);
  return c.px;
}

export const OBSERVATORY_SCENE: PaintedScene = { frames: OBSERVATORY_FRAMES, palette: OBSERVATORY_PALETTE, paint: paintObservatory };
