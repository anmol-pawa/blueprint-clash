/**
 * Shard Archipelago battle backdrop: one great crystal, broken into shards that each stand on an island of their own.
 * Pure and deterministic: `paintArchipelago(frame)` returns 256×144 palette indices.
 * One light: a low sun behind the middle island, so edges facing it are bright and the sea carries its track.
 * Everything still is painted once; the sea, the couriers' boats, the shard glints and the pennants change per frame.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const ARCHIPELAGO_FRAMES = 4;
const HORIZON = 62, SHORE = 104;
const SUN_X = 126, SUN_Y = 50;

// Six ramps, dark to light, plus an accent: 23 colours (sand and shard borrow from other ramps).
const SKY = [0, 1, 2, 3, 4];
const SEA = [5, 6, 7, 8, 9];
const ROCK = [10, 11, 12, 13];
const SAND = [12, 14, 15, 16];
const SHARD = [17, 18, 19, 4];
const LEAF = [5, 20, 21];
const RED = 22;
export const ARCHIPELAGO_PALETTE: readonly number[] = [
  0x3b3f7a, 0x7a5a9c, 0xc9789a, 0xf4a97f, 0xffe6b0, // sky
  0x14284f, 0x1f4a78, 0x2f7a9c, 0x5fb3b8, 0xffdba0, // sea, with the sun on its crests
  0x2a2140, 0x4d3a5c, 0x7d5a6c, 0xb98a7c, // rock
  0xa87a58, 0xd6a873, 0xf3d6a0, // sand
  0x1d6f86, 0x37b7b5, 0x9cf0dc, // shard
  0x2a6a58, 0x63a05a, // leaf
  0xc8434f,
];

function sky(c: PaintCanvas): void {
  for (let y = 0; y < HORIZON; y++) for (let x = 0; x < SCENE_W; x++) {
    const d = Math.hypot((x - SUN_X) / 150, (y - SUN_Y) / 58);
    c.shade(x, y, SKY, 0.93 - d * 0.88);
    if (Math.hypot(x - SUN_X, y - SUN_Y) < 13) c.set(x, y, SKY[4]);
    // Long flat clouds, lit from below, thinning out towards the sun.
    const cloud = noise(x / 30 + 7, y / 4.2) * 0.7 + noise(x / 9, y / 2.4 + 30) * 0.3;
    const above = noise(x / 30 + 7, (y + 2) / 4.2) * 0.7 + noise(x / 9, (y + 2) / 2.4 + 30) * 0.3;
    if (y > 5 && y < 46 && cloud > 0.64) c.shade(x, y, SKY, 0.93 - d * 0.88 + (above < 0.64 ? 0.24 : -0.13));
  }
}

/** Where an island's top edge is, `dx` from its middle, or 0 outside it. */
function islandTop(dx: number, half: number, h: number, seed: number): number {
  const t = Math.abs(dx) / half;
  if (t >= 1) return 0;
  return Math.round(h * (1 - t ** 2.6) * (0.82 + noise(dx / 5 + seed, seed) * 0.36));
}

interface Island { x: number; base: number; half: number; h: number; shard: number; seed: number; palms: number[] }
const ISLANDS: readonly Island[] = [
  { x: 126, base: 68, half: 22, h: 8, shard: 22, seed: 3, palms: [-13] },
  { x: 62, base: 73, half: 24, h: 9, shard: 26, seed: 11, palms: [14] },
  { x: 192, base: 73, half: 27, h: 9, shard: 27, seed: 19, palms: [-16, 18] },
  { x: 14, base: 86, half: 27, h: 12, shard: 34, seed: 27, palms: [17] },
  { x: 243, base: 88, half: 25, h: 13, shard: 36, seed: 35, palms: [-15] },
];

/** A cut crystal: straight sides, a slanted point, a bright facet towards the sun and dark ones away from it. */
function shard(c: PaintCanvas, x0: number, base: number, h: number): void {
  const half = Math.max(2, Math.round(h / 6));
  const lit = x0 <= SUN_X ? 1 : -1;
  const shoulder = Math.round(h * 0.68);
  for (let i = 0; i < h; i++) {
    // The point leans towards the light: its far side is cut back twice as fast as its near side.
    const t = i < shoulder ? 0 : (i - shoulder + 1) / (h - shoulder);
    const far = Math.round(-half + 1.6 * half * t), near = Math.round(half - 0.4 * half * t);
    const ridge = Math.round(half * 0.25 + 0.35 * half * t);
    for (let u = far - 1; u <= near + 1; u++) {
      const edge = u === far - 1 || u === near + 1 || i === h - 1;
      const facet = u > ridge ? 3 : u === ridge ? 2 : t > 0 ? (u > ridge - 2 ? 2 : 1) : u > -half * 0.45 ? 1 : 0;
      // One slanted crack of light across the body.
      const crack = t === 0 && u < ridge && i - u === Math.round(h * 0.4);
      c.set(x0 + lit * u, base - i, edge ? ROCK[0] : SHARD[crack ? 2 : facet]);
    }
  }
}

function palm(c: PaintCanvas, x: number, base: number, h: number, dir: 1 | -1): void {
  let top = x;
  for (let i = 0; i < h; i++) {
    top = Math.round(x + dir * (i / h) ** 2 * 4);
    c.set(top, base - i, i % 3 === 2 ? ROCK[1] : ROCK[2]);
    c.set(top + 1, base - i, ROCK[0]);
  }
  for (const [ax, ay, len] of [[-1, 0.5, 7], [1, 0.5, 7], [-1, -0.15, 6], [1, -0.15, 6], [-0.35, -0.6, 4], [0.4, -0.6, 4]]) for (let i = 0; i < len; i++) {
    const y = base - h + Math.round(ay * i * 0.55 + (i / len) ** 2 * 3 - 1);
    const px = top + Math.round(ax * i);
    c.set(px, y, LEAF[(px < SUN_X) === ax > 0 ? 2 : 1]);
    c.set(px, y + 1, LEAF[i % 2]);
  }
}

function island(c: PaintCanvas, s: Island): void {
  for (let dx = -s.half; dx <= s.half; dx++) {
    const top = islandTop(dx, s.half, s.h, s.seed);
    for (let i = 0; i <= top; i++) {
      const toSun = (s.x < SUN_X - 20 ? dx : s.x > SUN_X + 20 ? -dx : -Math.abs(dx) + s.half / 2) / s.half;
      const grass = i > top - 2 - noise((s.x + dx) / 3, s.seed) * 2.5;
      if (grass) c.set(s.x + dx, s.base - i, LEAF[i === top ? 2 : 1]);
      else if (i < 2) c.set(s.x + dx, s.base - i, SAND[toSun > 0 ? 2 : 1]);
      else c.shade(s.x + dx, s.base - i, ROCK, 0.4 + toSun * 0.4 + (noise((s.x + dx) / 3, i / 2 + s.seed) - 0.5) * 0.5);
    }
  }
  const ground = s.base - islandTop(0, s.half, s.h, s.seed);
  for (const p of s.palms) palm(c, s.x + p, s.base - islandTop(p, s.half, s.h, s.seed) + 1, Math.round(s.shard * 0.5), p > 0 ? 1 : -1);
  // The plinth that holds the shard, then the shard itself.
  const w = Math.round(s.shard / 5) + 2;
  c.rect(s.x - w - 1, ground - 1, 2 * w + 3, 4, ROCK[0]);
  c.rect(s.x - w, ground - 1, 2 * w + 1, 2, SAND[2]);
  c.rect(s.x - w, ground - 1, 2 * w + 1, 1, SAND[3]);
  c.rect(s.x - w, ground + 1, 2 * w + 1, 1, ROCK[2]);
  shard(c, s.x, ground - 2, s.shard);
}

/** Rope bridges join neighbours into a ring, so that a key can always walk on to the next island. */
function bridge(c: PaintCanvas, x0: number, y0: number, x1: number, y1: number): void {
  for (let x = x0; x <= x1; x++) {
    const t = (x - x0) / (x1 - x0);
    const y = Math.round(y0 + (y1 - y0) * t + Math.sin(Math.PI * t) * 4);
    c.set(x, y, x % 3 ? SAND[1] : ROCK[0]);
    c.set(x, y + 1, ROCK[0]);
    c.set(x, y - 4, SAND[2]);
    if (x % 5 === 0) c.rect(x, y - 3, 1, 3, ROCK[1]);
  }
}

function sea(c: PaintCanvas, frame: number): void {
  const slide = [0, 2, 4, 2][frame % ARCHIPELAGO_FRAMES];
  for (let y = HORIZON; y < SHORE + 6; y++) for (let x = 0; x < SCENE_W; x++) {
    const near = (y - HORIZON) / (SHORE - HORIZON);
    const wave = noise((x + slide * (y % 2 ? 1 : -1)) / (5 + near * 9), y * 5.7);
    const track = Math.max(0, 1 - Math.abs(x - SUN_X) / (13 + near * 30));
    if (track > 0 && wave > 0.78 - track * 0.38) c.set(x, y, SEA[4]);
    else c.shade(x, y, SEA.slice(0, 4), 0.62 - near * 0.28 + track * 0.25 + (wave > 0.7 ? 0.28 : wave < 0.28 ? -0.2 : 0));
  }
}

/** A courier boat with one parcel: every key travels to exactly one island. */
function boat(c: PaintCanvas, x: number, y: number, dir: 1 | -1, frame: number): void {
  c.rect(x - 8, y, 17, 1, SAND[2]);
  c.rect(x - 7, y + 1, 15, 2, ROCK[2]);
  c.rect(x - 5, y + 3, 11, 1, ROCK[0]);
  c.rect(x, y - 13, 1, 13, ROCK[0]);
  for (let i = 0; i < 9; i++) for (let j = 0; j <= Math.round(i * 0.72); j++) c.set(x + dir * (j + 1), y - 12 + i, j === 0 ? SAND[2] : SAND[3]);
  c.rect(x + (dir > 0 ? -5 : 2), y - 4, 4, 4, ROCK[0]);
  c.rect(x + (dir > 0 ? -5 : 2), y - 4, 3, 3, SHARD[2]);
  c.rect(dir > 0 ? x - 3 - (frame % 2) : x + 1 + (frame % 2), y - 14, 3, 2, RED);
  c.rect(x - 10, y + 4, 21, 1, SEA[3]);
}

/** The near beach, with a stone jetty disc for each fighter. */
function beach(c: PaintCanvas): void {
  const edge = (x: number) => SHORE + Math.round((noise(x / 24, 4) - 0.5) * 9);
  for (let x = 0; x < SCENE_W; x++) for (let y = edge(x) - 1; y < SCENE_H; y++) {
    const depth = (y - edge(x)) / (SCENE_H - SHORE);
    if (depth < 0) c.set(x, y, SEA[4]);
    else c.shade(x, y, SAND, 0.98 - depth * 0.42 - Math.abs(x - SUN_X) / 420 + (noise(x / 13, y / 3) - 0.5) * 0.36 - (depth < 0.06 ? 0.3 : 0));
  }
  for (const [cx, cy, rx, ry] of [[188, 86, 42, 9], [66, 132, 52, 11]]) for (let y = -ry - 1; y <= ry + 7; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 6) / ry);
    const joint = Math.abs(top - 0.62) < 0.025 || (top > 0.62 && Math.abs(((Math.atan2(y / ry, x / rx) + 7) * 2.55) % 1) < 0.07);
    if (top <= 1) c.shade(cx + x, cy + y, ROCK, top > 0.94 ? 1 : joint ? 0.42 : 0.86 - y / (ry * 6) + (noise((cx + x) / 5, (cy + y) / 2) - 0.5) * 0.4);
    else if (side <= 1) c.shade(cx + x, cy + y, ROCK, (x + 60) % 11 === 0 ? 0 : 0.44 - x / (rx * 4));
    else if (Math.hypot(x / (rx + 1), (y - 6) / (ry + 1)) <= 1) c.set(cx + x, cy + y, ROCK[0]);
  }
  // Splinters of the great crystal, washed ashore.
  for (const [x, y, h] of [[142, 124, 9], [150, 127, 6], [235, 126, 12], [226, 130, 7], [12, 114, 8]]) shard(c, x, y, h);
}

let still: { back: Uint8Array; front: Uint8Array } | undefined;

/** The unchanging parts, once. `front` is what covers the sea: 255 means see-through. */
function stillLayers(): { back: Uint8Array; front: Uint8Array } {
  if (still) return still;
  const back = new PaintCanvas();
  sky(back);
  const front = new PaintCanvas();
  front.px.fill(255);
  bridge(front, 84, 69, 106, 65);
  bridge(front, 146, 65, 167, 69);
  bridge(front, 34, 79, 46, 70);
  bridge(front, 212, 70, 226, 80);
  for (const s of ISLANDS) island(front, s);
  beach(front);
  return (still = { back: back.px, front: front.px });
}

const GLINTS = [[127, 44], [66, 42], [189, 40], [19, 50], [238, 46], [142, 118], [235, 117]];

export function paintArchipelago(frame: number): Uint8Array {
  const { back, front } = stillLayers();
  const c = new PaintCanvas();
  c.px.set(back);
  sea(c, frame);
  front.forEach((v, i) => {
    if (v !== 255) c.px[i] = v;
  });
  const bob = frame % 4 === 1 || frame % 4 === 2 ? 1 : 0;
  boat(c, 84, 90 + bob, 1, frame);
  GLINTS.forEach(([x, y], i) => {
    if (i % ARCHIPELAGO_FRAMES !== frame % ARCHIPELAGO_FRAMES) return;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + dx, y + dy, SKY[4]);
  });
  return c.px;
}

export const ARCHIPELAGO_SCENE: PaintedScene = { frames: ARCHIPELAGO_FRAMES, palette: ARCHIPELAGO_PALETTE, paint: paintArchipelago };
