/**
 * Network Heights battle backdrop: a relay station on a green mountain top above a sea of clouds. A tall red and white mast
 * sends out waves, cable cars carry crates to a second station on the next summit, and warning lamps blink in turn.
 * Pure and deterministic: `paintHeights(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: a clear morning sun from the upper left.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const HEIGHTS_FRAMES = 4;
const MEADOW = 90, CLOUDS = 62;

// Dark to light within each ramp: 23 colours.
const SKY = [0, 1, 2, 3];
const CLOUD = [4, 5, 6, 7];
const ROCK = [8, 9, 10, 11];
const GRASS = [12, 13, 14, 15];
const RED = [16, 17, 18];
const WOOD = [19, 20];
const DARK = 21, GLOW = 22;
export const HEIGHTS_PALETTE: readonly number[] = [
  0x2f74b5, 0x5ba6d6, 0x9ad4e6, 0xe2f3e8, // the morning sky
  0x86a5cc, 0xb4cce4, 0xe0ecf5, 0xffffff, // the sea of clouds
  0x323a5a, 0x56637f, 0x8a95a5, 0xc6ccc8, // rock and concrete
  0x1f4f4a, 0x35804f, 0x6db054, 0xc0dc70, // the meadow
  0x742438, 0xd0443c, 0xf79468, // masts and cable cars
  0x6b4a3a, 0xb98452, // wood
  0x1b2038, 0xffe788, // outlines, and light
];

const MAST = { x: 46, top: 7, foot: 86 }, FAR = { x: 222, top: 25, foot: 54 };
/** The cable runs from the big mast to the far station and sags in between. */
const CABLE = { x0: 50, y0: 40, x1: 218, y1: 45, sag: 11 };
const cableY = (x: number) => {
  const s = (x - CABLE.x0) / (CABLE.x1 - CABLE.x0);
  return CABLE.y0 + (CABLE.y1 - CABLE.y0) * s + Math.sin(s * Math.PI) * CABLE.sag;
};

function sky(c: PaintCanvas): void {
  for (let y = 0; y < MEADOW; y++) for (let x = 0; x < SCENE_W; x++) {
    const veil = Math.max(0, noise(x / 46 + 2, y / 5 + 13) - 0.6) * 1.5;
    c.shade(x, y, SKY, 0.04 + (y / CLOUDS) * 0.86 + veil - x / 1800);
  }
}

/** A summit with a lit left side: pale in the distance, or near, with a flat green top to build on. */
function summit(c: PaintCanvas, cx: number, top: number, spread: number, seed: number, haze: number): void {
  for (let x = -90; x <= 90; x++) {
    const h = top + Math.max(0, Math.abs(x) - (haze > 0 ? 0 : 14)) * spread + (noise((cx + x) / 5, seed) - 0.5) * 9 * Math.min(1, Math.abs(x) / 8);
    for (let y = Math.round(h); y < MEADOW; y++) {
      const ridge = x + (noise(y / 5, seed + 4) - 0.5) * 12, n = noise((cx + x) / 3 + y / 4, y / 6 + seed) - 0.5;
      const v = (ridge < 0 ? 0.72 : 0.26) + n * 0.55;
      if (haze > 0) c.shade(cx + x, y, [CLOUD[0], CLOUD[1], CLOUD[2]], v * 0.7 + haze * ((y - top) / 60));
      else if (y - h < 3 || (y < top + 16 && n > 0.06)) c.shade(cx + x, y, GRASS, v + 0.05);
      else c.shade(cx + x, y, ROCK, v);
    }
  }
}

/** Rows of billows, each a chain of round heads. `sway` moves the rows a little to and fro. */
function clouds(c: PaintCanvas, f: number, first: number, last: number): void {
  const sway = [0, 1, 2, 1][f];
  for (let row = first; row <= last; row++) {
    const base = CLOUDS + row * 7, dir = row % 2 ? -1 : 1;
    for (let x = 0; x < SCENE_W; x++) {
      let best = 99, lit = 0;
      const wx = x + dir * sway;
      for (let k = -1; k < 17; k++) {
        const cx = k * 17 + row * 7 + noise(k, row * 9) * 9, r = 8 + noise(k + 3, row * 5) * 8, d = (wx - cx) / r;
        if (Math.abs(d) >= 1) continue;
        const y = base - Math.sqrt(1 - d * d) * r * 0.8;
        if (y < best) { best = y; lit = d; }
      }
      for (let y = Math.round(Math.min(best, base)); y < MEADOW + 4; y++) {
        const depth = (y - best) / 13;
        c.shade(x, y, CLOUD, 1.02 - depth * 0.75 - Math.max(0, lit) * 0.3 + (noise(wx / 4, y / 3 + row * 8) - 0.5) * 0.22);
      }
    }
  }
}

/** A lattice mast in bands of red and white, lit from the left. */
function mast(c: PaintCanvas, m: { x: number; top: number; foot: number }, half: number, band: number): void {
  const h = m.foot - m.top;
  for (let y = m.top; y <= m.foot; y++) {
    const t = (y - m.top) / h, w = Math.round(1 + t * half), red = Math.floor((y - m.top) / band) % 2 === 0;
    const u = ((y - m.top) % band) / band, brace = Math.round((u * 2 - 1) * w);
    c.set(m.x + brace, y, red ? RED[0] : ROCK[1]);
    c.set(m.x - brace, y, red ? RED[0] : ROCK[1]);
    if ((y - m.top) % band === 0) for (let x = -w; x <= w; x++) c.set(m.x + x, y, red ? RED[1] : ROCK[3]);
    c.set(m.x - w - 1, y, red ? RED[2] : ROCK[2]);
    c.set(m.x - w, y, red ? RED[1] : CLOUD[3]);
    c.set(m.x + w, y, red ? RED[1] : ROCK[3]);
    c.set(m.x + w + 1, y, red ? RED[0] : ROCK[0]);
  }
  c.rect(m.x, m.top - 5, 1, 5, DARK);
}

/** A dish that looks to the right (dir 1) or to the left. */
function dish(c: PaintCanvas, cx: number, cy: number, r: number, dir: number): void {
  for (let j = -r - 1; j <= r + 1; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i / 0.62, j);
    if (d > r + 1) continue;
    c.set(cx + i, cy + j, DARK);
    if (d <= r) c.shade(cx + i, cy + j, [ROCK[1], ROCK[2], ROCK[3], CLOUD[3]], 0.75 - (j / r) * 0.25 + ((i * dir) / r) * 0.35);
  }
  for (let k = 0; k < 4; k++) c.set(cx + dir * k, cy, DARK);
  c.set(cx + dir * 4, cy, RED[1]);
}

function farStation(c: PaintCanvas): void {
  mast(c, FAR, 4, 5);
  dish(c, FAR.x - 5, 37, 4, -1);
  c.rect(FAR.x + 5, 46, 17, 10, DARK);
  c.rect(FAR.x + 6, 47, 15, 8, ROCK[3]);
  c.rect(FAR.x + 16, 47, 5, 8, ROCK[2]);
  for (const x of [8, 12]) c.rect(FAR.x + x, 49, 2, 3, DARK);
  for (let k = 0; k < 4; k++) c.rect(FAR.x + 3 + k, 46 - k, 21 - k * 2, 1, k === 3 ? RED[2] : RED[1]);
}

/** The cabin at the foot of the big mast: planks, two windows, a red roof. */
function station(c: PaintCanvas): void {
  const x0 = 60, y0 = 68, w = 44, h = 22;
  c.rect(x0 - 1, y0 - 1, w + 2, h + 2, DARK);
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const stone = y > y0 + h - 6;
    if (stone) c.shade(x, y, ROCK, ((x + (y % 3 === 0 ? 3 : 0)) % 7 === 0 ? 0.2 : 0.62) + (noise(Math.floor(x / 7), y) - 0.5) * 0.4);
    else c.set(x, y, (y - y0) % 4 === 3 || noise(x / 6, y) > 0.8 ? WOOD[0] : WOOD[1]);
  }
  c.rect(x0 + 32, y0, 12, h - 5, WOOD[0]);
  for (const x of [x0 + 5, x0 + 21]) {
    c.rect(x - 1, y0 + 4, 10, 9, CLOUD[3]);
    c.rect(x, y0 + 5, 8, 7, DARK);
    c.rect(x, y0 + 5, 3, 7, GLOW);
    c.rect(x + 4, y0 + 5, 4, 7, GLOW);
    c.rect(x, y0 + 8, 8, 1, WOOD[0]);
  }
  for (let k = 0; k < 11; k++) for (let x = x0 - 5 + k; x < x0 + w + 5 - k * 0.6; x++) {
    const y = y0 - 1 - k;
    c.set(x, y, k === 0 ? DARK : k === 10 ? RED[2] : (x + (k >> 1) * 3) % 6 === 0 || k % 2 === 0 ? RED[0] : x > x0 + 34 ? RED[0] : RED[1]);
  }
}

function meadow(c: PaintCanvas): void {
  for (let x = 0; x < SCENE_W; x++) {
    const rim = MEADOW - 3 + Math.round(noise(x / 11, 40) * 5);
    for (let y = rim; y < SCENE_H; y++) {
      const t = (y - rim) / (SCENE_H - rim), n = noise(x / (2 + t * 2), y / (1 + t)) - 0.5, big = noise(x / 30 + 8, y / 9) - 0.5;
      // A path of trodden stone winds from the cabin to the front.
      const mid = 92 + Math.sin(t * 3.4) * 44, near = Math.abs(x - mid) / (5 + t * 15);
      if (near < 0.85 + n * 0.5) c.shade(x, y, ROCK, 0.72 + n * 0.8 + (noise(x / 7, y / 3) - 0.5) * 0.5);
      else c.shade(x, y, GRASS, (y === rim ? 0.95 : 0.52) + n * 0.6 + big * 0.7 - t * 0.12);
    }
  }
  // Tufts, stones and flowers.
  for (let k = 0; k < 90; k++) {
    const x = Math.floor(noise(k * 7.3, 3) * 300 - 20), y = MEADOW + 5 + Math.floor(noise(k * 3.1, 17) * 52), kind = k % 5;
    if (kind < 2) for (const [dx, dy] of [[0, 0], [0, -1], [-1, -1], [1, -2], [1, -1]]) c.set(x + dx, y + dy, dx > 0 ? GRASS[3] : GRASS[0]);
    else if (kind === 2) { c.rect(x, y, 4, 2, ROCK[2]); c.rect(x + 1, y - 1, 2, 1, ROCK[3]); c.rect(x, y + 2, 4, 1, GRASS[0]); }
    else { c.set(x, y + 1, GRASS[0]); c.set(x, y, kind === 3 ? CLOUD[3] : RED[2]); c.set(x + 1, y, kind === 3 ? GLOW : RED[1]); }
  }
}

function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  // A landing pad of concrete with a red ring, set into the grass.
  for (let y = -ry - 1; y <= ry + 7; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 5) / ry), px = cx + x, py = cy + y;
    if (top <= 1) {
      if (top > 0.94) c.set(px, py, CLOUD[3]);
      else if (top > 0.68 && top < 0.8) c.set(px, py, x < 0 ? RED[2] : RED[1]);
      else c.shade(px, py, ROCK, 0.86 - x / (rx * 7) + (noise(px / 4, py / 2) - 0.5) * 0.4);
    } else if (side <= 1) c.shade(px, py, ROCK, (x + 200) % 13 === 0 ? 0 : 0.36 - x / (rx * 5));
    else if (Math.hypot(x / (rx + 1), (y - 5) / (ry + 1)) <= 1) c.set(px, py, DARK);
  }
}

/** Cable cars, 28 pixels apart and all alike, so a quarter of the way per frame closes the loop. */
function cableway(c: PaintCanvas, f: number): void {
  for (let x = CABLE.x0; x <= CABLE.x1; x++) c.set(x, Math.round(cableY(x)), DARK);
  const gap = 28;
  for (let k = 0; k < 7; k++) {
    const x = CABLE.x0 + k * gap + (f / HEIGHTS_FRAMES) * gap;
    if (x < CABLE.x0 + 8 || x > CABLE.x1 - 10) continue;
    const y = Math.round(cableY(x));
    c.rect(x - 1, y - 1, 3, 1, DARK);
    c.rect(x, y + 1, 1, 3, DARK);
    c.rect(x - 5, y + 4, 11, 9, DARK);
    c.rect(x - 4, y + 5, 9, 7, RED[1]);
    c.rect(x - 4, y + 5, 9, 1, RED[2]);
    c.rect(x - 3, y + 7, 3, 3, GLOW);
    c.rect(x + 1, y + 7, 3, 3, GLOW);
    c.rect(x + 4, y + 6, 1, 6, RED[0]);
  }
}

/** Waves leave the top of the big mast, two rings at a time; the lamps blink in turn. */
function signals(c: PaintCanvas, f: number): void {
  const x0 = MAST.x, y0 = MAST.top - 4;
  for (const k of [0, 1]) {
    const r = 6 + ((f / HEIGHTS_FRAMES) + k) * 12;
    for (let a = -90; a <= 90; a++) for (const dir of [-1, 1]) {
      const t = ((a / 90) * Math.PI) / 3.4;
      c.set(Math.round(x0 + dir * Math.cos(t) * r), Math.round(y0 + Math.sin(t) * r), r < 14 ? CLOUD[3] : r < 22 ? SKY[3] : SKY[2]);
    }
  }
  const lamp = (x: number, y: number, on: boolean) => {
    if (on) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (Math.abs(i) + Math.abs(j) < 3) c.set(x + i, y + j, GLOW);
    c.rect(x - 1, y - 1, 2, 2, on ? CLOUD[3] : RED[0]);
  };
  lamp(x0, y0 - 1 + 1, f < 2);
  lamp(FAR.x, FAR.top - 5, f >= 2);
}

let still: { back: Uint8Array; front: Uint8Array } | undefined;
/** Marks pixels of the front layer that nothing has painted. */
const EMPTY = 255;

export function paintHeights(frame: number): Uint8Array {
  if (!still) {
    const back = new PaintCanvas();
    sky(back);
    summit(back, 128, 34, 0.75, 21, 0.5);
    summit(back, 172, 42, 0.8, 33, 0.5);
    summit(back, 8, 44, 0.7, 27, 0.5);
    const front = new PaintCanvas();
    front.px.fill(EMPTY);
    meadow(front);
    mast(front, MAST, 9, 9);
    dish(front, MAST.x + 6, 30, 6, 1);
    dish(front, MAST.x - 8, 50, 5, -1);
    station(front);
    platform(front, 188, 86, 42, 9);
    platform(front, 66, 132, 52, 10);
    still = { back: back.px, front: front.px };
  }
  const c = new PaintCanvas(), f = frame % HEIGHTS_FRAMES;
  c.px.set(still.back);
  clouds(c, f, 0, 1);
  summit(c, 230, 53, 0.95, 45, 0);
  farStation(c);
  clouds(c, f, 2, 3);
  cableway(c, f);
  still.front.forEach((v, i) => { if (v !== EMPTY) c.px[i] = v; });
  signals(c, f);
  return c.px;
}

export const HEIGHTS_SCENE: PaintedScene = { frames: HEIGHTS_FRAMES, palette: HEIGHTS_PALETTE, paint: paintHeights };
