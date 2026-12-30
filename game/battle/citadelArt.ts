/**
 * Consensus Citadel battle backdrop: a white citadel on a snowy mountain at dawn. Five towers carry a crystal each. The
 * tallest one leads: its light runs along the chains to the others, whose crystals answer, first the near and then the far.
 * Pure and deterministic: `paintCitadel(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: the first sun from the left.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const CITADEL_FRAMES = 4;
const COURT = 88, WALL = 62;

// Dark to light within each ramp: 23 colours.
const SKY = [0, 1, 2, 3, 4];
const PEAK = [5, 6, 7];
const STONE = [8, 9, 10, 11, 12];
const GOLD = [13, 14, 15];
const CLOTH = [16, 17];
const GEM = [18, 19, 20];
const DARK = 21, LIGHT = 22;
export const CITADEL_PALETTE: readonly number[] = [
  0x4a5490, 0x7f78b4, 0xc094be, 0xf0b9ae, 0xffe3b8, // the sky at dawn
  0x5f689c, 0x8d93bd, 0xd9c6d6, // far peaks
  0x3a3f63, 0x6a7199, 0x9ca6c6, 0xcfd6e6, 0xf8f4ee, // marble and snow
  0x7a4a34, 0xc98a3a, 0xffd878, // gold roofs and inlays
  0x4b2a62, 0x8a3f8e, // banners
  0x1f5f7a, 0x3fb6c4, 0xb4fbf0, // crystals
  0x23253f, 0xffffff, // openings, and light
];

/** Towers from left to right: centre, half width, height of the eaves. The third leads. */
const TOWERS = [{ x: 24, r: 10, top: 42 }, { x: 70, r: 11, top: 34 }, { x: 122, r: 14, top: 31 }, { x: 174, r: 11, top: 34 }, { x: 226, r: 10, top: 42 }];
const LEADER = 2;
/** The crystal of a tower floats this far above its eaves. */
const gemY = (i: number) => TOWERS[i].top - (i === LEADER ? 21 : 18);

function sky(c: PaintCanvas): void {
  for (let y = 0; y < COURT; y++) for (let x = 0; x < SCENE_W; x++) {
    const streak = Math.max(0, noise(x / 40 + 3, y / 4 + 9) - 0.55) * 0.9;
    c.shade(x, y, SKY, 0.02 + (y / COURT) * 0.95 + streak - x / 1400);
  }
}

function peaks(c: PaintCanvas): void {
  const ridge = (x: number, k: number) => {
    const wave = Math.abs(((x + k * 37) % 88) - 44) / 44;
    return (k ? 16 : 30) + wave * (k ? 18 : 24) + noise(x / 6, k * 9) * 7;
  };
  for (const k of [0, 1]) for (let x = 0; x < SCENE_W; x++) {
    const h = Math.round(ridge(x, k)), slope = ridge(x + 3, k) - ridge(x - 3, k);
    for (let i = 0; i <= h; i++) {
      const n = noise(x / 3 + i / 2, i / 5 + k * 20) - 0.5, lit = slope > 0 ? 0.85 : 0.3;
      c.shade(x, COURT - i, PEAK, lit - (h - i) / 90 + n * 0.6 - (k ? 0.12 : 0) + (i > h - 3 ? 0.2 : 0));
    }
  }
}

/** Courses of marble, rounded for a tower (u runs from -1 at the lit side to 1). */
function marble(c: PaintCanvas, x: number, y: number, u: number): void {
  const row = Math.floor(y / 5), joint = y % 5 === 0 || (x + (row % 2) * 4) % 9 === 0;
  c.shade(x, y, STONE, 0.8 - (u + 0.45) ** 2 * 0.36 - (joint ? 0.16 : 0) + (noise(Math.floor(x / 9) * 3, row * 5) - 0.5) * 0.14);
}

function wall(c: PaintCanvas): void {
  for (let x = 0; x < SCENE_W; x++) {
    const merlon = x % 10 < 6;
    for (let y = merlon ? WALL - 5 : WALL; y <= COURT; y++) marble(c, x, y, 0.35 + (y - WALL) / 70);
    if (merlon) c.set(x, WALL - 5, STONE[4]);
    c.set(x, WALL + 1, STONE[1]);
    c.set(x, WALL + 2, STONE[4]);
  }
  // Narrow windows with a warm light behind them.
  for (const x of [44, 52, 94, 150, 198, 206]) {
    c.rect(x - 1, 69, 4, 10, STONE[1]);
    c.rect(x, 70, 2, 8, GOLD[1]);
    c.set(x, 70, GOLD[2]);
  }
}

function tower(c: PaintCanvas, i: number): void {
  const { x: cx, r, top } = TOWERS[i];
  for (let y = top; y <= COURT; y++) for (let x = -r; x <= r; x++) marble(c, cx + x, y, x / r);
  for (let y = top; y <= COURT; y++) { c.set(cx - r - 1, y, STONE[1]); c.set(cx + r + 1, y, STONE[0]); }
  // A gallery under the roof, on small brackets.
  for (let x = -r - 3; x <= r + 3; x++) {
    c.shade(cx + x, top, STONE, 0.95 - (x + r) / (r * 7));
    c.shade(cx + x, top + 1, STONE, 0.7 - (x + r) / (r * 5));
    c.set(cx + x, top + 2, STONE[1]);
    if ((x + 40) % 4 < 2) c.set(cx + x, top + 3, STONE[1]);
  }
  // The dome, with ribs.
  const h = i === LEADER ? 14 : 11;
  for (let j = 0; j < h; j++) {
    const half = Math.round((r + 1) * Math.sqrt(1 - (j / h) ** 2));
    for (let x = -half; x <= half; x++) {
      const u = x / (half + 0.5), rib = Math.abs(Math.sin(u * 4.4)) < 0.17;
      c.shade(cx + x, top - 1 - j, GOLD, Math.abs(x) === half ? 0 : 0.86 - (u + 0.5) ** 2 * 0.42 - (rib ? 0.3 : 0));
    }
  }
  c.rect(cx - 1, top - h - 2, 3, 2, GOLD[0]);
  // A pointed window, and a banner below it.
  const w = i === LEADER ? 4 : 3, y0 = top + 9;
  for (let j = 0; j < 12; j++) {
    const half = Math.min(w, Math.floor(j * 0.9) + 1) - 1;
    for (let x = -half - 1; x <= half + 1; x++) c.set(cx + x, y0 + j, Math.abs(x) > half ? STONE[1] : x === 0 || j === 6 ? DARK : j < 6 ? GOLD[2] : GOLD[1]);
  }
  c.rect(cx - w, y0 + 12, w * 2 + 1, 1, STONE[4]);
  if (i === LEADER) return;
  for (let j = 0; j < 17; j++) for (let x = -4; x <= 4; x++) {
    if (j > 13 && Math.abs(x) < j - 13) continue;
    c.set(cx + x, y0 + 15 + j, Math.abs(x) === 4 ? GOLD[1] : x > 1 ? CLOTH[0] : CLOTH[1]);
  }
  for (const [dx, dy] of [[0, 4], [-1, 5], [0, 5], [1, 5], [-2, 6], [2, 6], [-1, 7], [0, 7], [1, 7], [0, 8]]) c.set(cx + dx, y0 + 15 + dy, GOLD[2]);
}

/** The gate stands at the foot of the leading tower. */
function gate(c: PaintCanvas): void {
  const cx = TOWERS[LEADER].x;
  for (let y = 58; y <= COURT; y++) for (let x = -11; x <= 11; x++) {
    const d = y < 69 ? Math.hypot(x, y - 69) : Math.abs(x);
    if (d < 7.5) c.set(cx + x, y, x === 0 ? DARK : (y - 58) % 6 === 0 ? GOLD[0] : Math.abs(x) % 3 === 0 ? DARK : CLOTH[0]);
    else if (d < 10.5) c.shade(cx + x, y, STONE, (Math.floor(y < 69 ? Math.atan2(y - 69, x) * 4 + 20 : y / 4) % 2 ? 0.95 : 0.72) - (x > 0 ? 0.12 : 0));
    else if (d < 11.5) c.set(cx + x, y, STONE[1]);
  }
  c.set(cx + 2, 78, GOLD[2]);
  c.set(cx - 2, 78, GOLD[2]);
}

/** The court: slabs of marble under blown snow, with a golden ring and five rays inlaid in perspective. */
function court(c: PaintCanvas): void {
  const cx = TOWERS[LEADER].x + 4, cy = 113;
  for (let y = COURT; y < SCENE_H; y++) {
    const t = (y - COURT) / (SCENE_H - 1 - COURT), z = 1 / (0.2 + t * 0.8);
    for (let x = 0; x < SCENE_W; x++) {
      const px = (x - cx) * z, row = Math.floor(z * 6), n = noise(x / (2 + t * 3), y / (1 + t));
      const joint = Math.floor(z * 6) !== Math.floor((1 / (0.2 + ((y + 1 - COURT) / (SCENE_H - 1 - COURT)) * 0.8)) * 6) || (((px + (row % 2) * 14) % 28) + 28) % 28 < z * 0.9;
      const dx = (x - cx) / 104, dy = (y - cy) / 21, d = Math.hypot(dx, dy);
      const ray = [-2.6, -1.95, -1.32, -0.62, 0.2].some((a) => d > 0.3 && d < 0.86 && Math.abs(Math.atan2(dy, dx) - a) < 0.022 / d);
      const drift = noise(x / 22 + 4, y / 6 + 30) + Math.max(0, 0.16 - t) * 1.6;
      if (drift > 0.64) c.shade(x, y, STONE, 0.8 + (n - 0.5) * 0.35 + (drift - 0.64) * 0.6);
      else if (Math.abs(d - 0.9) < 0.028 || Math.abs(d - 0.27) < 0.03 || ray) c.set(x, y, n > 0.55 ? GOLD[2] : GOLD[1]);
      else c.shade(x, y, STONE, (joint ? 0.22 : 0.5) + (n - 0.5) * 0.22 + (noise(row * 7.3, Math.floor((px + (row % 2) * 14) / 28) * 3.1) - 0.5) * 0.22);
    }
  }
}

function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  // A round marble dais with a golden rim and a cap of snow.
  for (let y = -ry - 1; y <= ry + 8; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 6) / ry), px = cx + x, py = cy + y;
    if (top <= 1) {
      if (top > 0.93) c.set(px, py, STONE[4]);
      else if (top > 0.82) c.set(px, py, x < rx * 0.3 ? GOLD[2] : GOLD[1]);
      else c.shade(px, py, STONE, 0.82 - x / (rx * 6) + (noise(px / 5, py / 2) - 0.5) * 0.3);
    } else if (side <= 1) c.shade(px, py, STONE, (x + 200) % 11 === 0 ? 0.1 : 0.42 - x / (rx * 4));
    else if (Math.hypot(x / (rx + 1), (y - 6) / (ry + 1)) <= 1) c.set(px, py, STONE[0]);
  }
}

/** Height of the chain between towers i and i + 1, for s from 0 to 1. */
const chainY = (i: number, s: number) => {
  const a = TOWERS[i].top + 1, b = TOWERS[i + 1].top + 1;
  return a + (b - a) * s + Math.sin(s * Math.PI) * 7;
};

/**
 * Frame 0: the leader's crystal flares. 1: the light is on the inner chains. 2: the near towers answer, and the light
 * goes on. 3: the far towers answer.
 */
function signals(c: PaintCanvas, f: number): void {
  for (let i = 0; i + 1 < TOWERS.length; i++) {
    const x0 = TOWERS[i].x + TOWERS[i].r + 4, x1 = TOWERS[i + 1].x - TOWERS[i + 1].r - 4;
    const inner = i === 1 || i === 2, on = f === (inner ? 1 : 2);
    for (let x = x0; x <= x1; x++) {
      const y = Math.round(chainY(i, (x - x0) / (x1 - x0)));
      c.set(x, y, on ? GEM[2] : x % 3 === 0 ? STONE[1] : DARK);
      if (on) { c.set(x, y - 1, GEM[1]); c.set(x, y + 1, GEM[1]); }
    }
  }
  TOWERS.forEach(({ x }, i) => {
    const far = Math.abs(i - LEADER), lit = f === (far === 0 ? 0 : far + 1), size = i === LEADER ? 6 : 4, y = gemY(i);
    if (lit) for (let j = -size - 5; j <= size + 5; j++) for (let k = -size - 5; k <= size + 5; k++) {
      const d = Math.hypot(k, j), ray = (k === 0 || j === 0) && d < size + 5;
      if (ray || (d < size + 3 && (k + j) % 2 === 0)) c.set(x + k, y + j, ray ? LIGHT : GEM[2]);
    }
    for (let j = -size; j <= size; j++) {
      const half = Math.floor((size - Math.abs(j)) * 0.6);
      for (let k = -half; k <= half; k++) c.set(x + k, y + j, lit ? (Math.abs(k) === half ? GEM[2] : LIGHT) : k < 0 ? GEM[2] : Math.abs(k) === half && half > 0 ? GEM[0] : GEM[1]);
    }
  });
}

/** Light snow. Every flake falls to the place of the next one, so the loop closes. */
function snow(c: PaintCanvas, f: number): void {
  const step = 24;
  for (let k = 0; k < 22; k++) {
    const x = Math.floor(noise(k * 3.7, 1) * 97 + k * 11.6) % SCENE_W, off = Math.floor(noise(k * 5.1, 8) * step);
    for (let y = off - step + (f / CITADEL_FRAMES) * step; y < SCENE_H; y += step) c.set(x + Math.round(Math.sin((y / step) * Math.PI * 2 + k) * 2), Math.round(y), LIGHT);
  }
}

let still: Uint8Array | undefined;

export function paintCitadel(frame: number): Uint8Array {
  if (!still) {
    const back = new PaintCanvas();
    sky(back);
    peaks(back);
    wall(back);
    TOWERS.forEach((_, i) => tower(back, i));
    gate(back);
    court(back);
    platform(back, 188, 86, 42, 9);
    platform(back, 66, 132, 52, 10);
    still = back.px;
  }
  const c = new PaintCanvas(), f = frame % CITADEL_FRAMES;
  c.px.set(still);
  signals(c, f);
  snow(c, f);
  return c.px;
}

export const CITADEL_SCENE: PaintedScene = { frames: CITADEL_FRAMES, palette: CITADEL_PALETTE, paint: paintCitadel };
