/**
 * Load Balancer Junction battle backdrop: a railway junction on an autumn afternoon. One track comes in at the front and fans
 * out to several, a gantry of signals shows which way is free, a signal box watches over the points, and a long goods train
 * crosses the viaduct in the distance.
 * Pure and deterministic: `paintJunction(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: a low sun from the upper left.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const JUNCTION_FRAMES = 4;
const GROUND = 84, DECK = 47, SUN = { x: 112, y: 16 }, WAGON = 32;

// Dark to light within each ramp: 24 colours.
const SKY = [0, 1, 2, 3];
const HILL = [4, 5, 6];
const LEAF = [7, 8, 9, 10];
const STONE = [11, 12, 13, 14];
const BRICK = [15, 16, 17];
const STEEL = [18, 19, 20];
const GO = 21, STOP = 22, GLOW = 23;
export const JUNCTION_PALETTE: readonly number[] = [
  0x6f9cc4, 0x9cc3d6, 0xf2d9a6, 0xfff3cf, // the afternoon sky
  0x5b7596, 0x7f97a8, 0xa9b7b0, // far hills
  0x4a2f33, 0x8d4a2f, 0xcf7a34, 0xf0b64c, // autumn leaves
  0x3b3444, 0x685c66, 0x978880, 0xcdbda0, // stone and ballast
  0x5a2530, 0x96413a, 0xc96d4f, // brick and wagons
  0x20263a, 0x4b5a74, 0xc3d2dc, // iron and rails
  0x4fd08a, 0xe8413c, 0xfff0a0, // signals and lit windows
];

function sky(c: PaintCanvas): void {
  for (let y = 0; y < GROUND; y++) for (let x = 0; x < SCENE_W; x++) {
    const d = Math.hypot(x - SUN.x, (y - SUN.y) * 1.2);
    const cloud = Math.max(0, noise(x / 34 + 5, y / 6 + 2) - 0.56) * 1.7;
    c.shade(x, y, SKY, 0.08 + (y / GROUND) * 0.66 + Math.exp(-d / 30) * 0.7 + cloud);
    if (d < 8) c.set(x, y, SKY[3]);
  }
}

function hills(c: PaintCanvas): void {
  const ridge = (x: number, k: number) => (k === 0 ? 38 + Math.sin(x / 37 + 1) * 9 + noise(x / 9, 2) * 5 : 24 + Math.sin(x / 26 + 4) * 7 + noise(x / 5, 6) * 4);
  for (const k of [0, 1]) for (let x = 0; x < SCENE_W; x++) {
    const h = Math.round(ridge(x, k)), lit = ridge(x + 2, k) > ridge(x - 2, k);
    for (let i = 0; i <= h; i++) {
      const y = GROUND - i, n = noise(x / 4, y / 3 + k * 40) - 0.5;
      if (k === 0) c.shade(x, y, HILL, (lit ? 0.72 : 0.36) + n * 0.4);
      else c.shade(x, y, [HILL[0], LEAF[1], LEAF[2]], (lit ? 0.55 : 0.28) + n * 0.9);
    }
  }
}

/** Arches of stone, 32 pixels apart, with the sky and the hills showing through. */
function viaduct(c: PaintCanvas): void {
  for (let x = 0; x < SCENE_W; x++) for (let y = DECK; y < GROUND; y++) {
    const u = (x + 16) % 32 - 16, top = DECK + 9;
    const open = y >= top && (y < top + 11 ? Math.hypot(u, y - top - 11) < 11 : Math.abs(u) < 11);
    if (open) {
      if (u < -8 && y > top + 3) c.set(x, y, STONE[1]); // the inner side of the pier, in shadow
      continue;
    }
    const edge = y >= top - 2 && y < top + 11 && Math.hypot(u, y - top - 11) < 13;
    if (y < DECK + 2) c.set(x, y, y === DECK ? STONE[3] : STONE[1]);
    else if (edge) c.shade(x, y, STONE, Math.floor(Math.atan2(y - top - 11, u) * 5 + 20) % 2 ? 0.85 : 0.6);
    else if (y % 5 === 0 || (x + Math.floor(y / 5) * 4) % 8 === 0) c.set(x, y, STONE[1]);
    else c.shade(x, y, STONE, (u < 0 && u > -14 ? 0.5 : 0.68) + (noise(Math.floor(x / 8) * 3, Math.floor(y / 5) * 5) - 0.5) * 0.3);
  }
}

/** Wagons of three kinds. All repeat after 32 pixels in shape and colour, so a quarter of a wagon per frame closes the loop. */
function train(c: PaintCanvas, f: number): void {
  const shift = (f / JUNCTION_FRAMES) * WAGON;
  for (let x = 0; x < SCENE_W; x++) {
    const u = (((x + shift) % WAGON) + WAGON) % WAGON;
    if (u < 2 || u > 29) { c.set(x, DECK - 4, STEEL[0]); continue; } // the coupling
    for (let y = 0; y < 13; y++) {
      const py = DECK - 16 + y, frame = u === 2 || u === 29 || y === 0 || y === 12;
      if (frame) c.set(x, py, STEEL[0]);
      else if (y === 1) c.set(x, py, BRICK[2]);
      else if (u > 11 && u < 20) c.shade(x, py, STONE, u === 12 || u === 19 ? 0.2 : u === 15 ? 0.45 : 0.95 - y * 0.03); // sliding door
      else c.set(x, py, u % 4 === 1 ? BRICK[0] : y < 5 ? BRICK[2] : BRICK[1]);
    }
    c.set(x, DECK - 3, STEEL[0]);
  }
  // Wheels, with a spoke that turns by a quarter per frame.
  for (let k = -1; k < 9; k++) for (const at of [7, 24]) {
    const cx = k * WAGON + at - shift, cy = DECK - 3;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (Math.hypot(i, j) < 2.6) c.set(cx + i, cy + j, STEEL[Math.hypot(i, j) > 1.7 ? 0 : 1]);
    c.set(cx + [1, 0, -1, 0][f], cy + [0, 1, 0, -1][f], STEEL[2]);
  }
}

function tree(c: PaintCanvas, x: number, base: number, r: number, seed: number): void {
  c.rect(x - 1, base - r, 3, r, LEAF[0]);
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const n = noise((x + i) / 3 + seed, (base + j) / 3), d = Math.hypot(i, j * 1.1) / r;
    if (d < 0.78 + n * 0.3) c.shade(x + i, base - r - Math.round(r * 0.7) + j, LEAF, 0.55 - (i * 0.5 + j * 0.7) / r * 0.45 + (n - 0.5) * 0.8);
  }
}

/** Where the one track at the front leaves the picture, and the depth at which it splits (0 = horizon, 1 = front edge). */
const FRONT_X = 152, POINTS = 0.68;
/** Where the tracks meet the horizon. */
const ENDS = [42, 98, 142, 204, 270];
/** A track's centre at depth t: one line up to the points, then each bends towards its own end. */
const centre = (end: number, t: number) => {
  const s = Math.max(0, 1 - t / POINTS);
  return FRONT_X + (end - FRONT_X) * s ** 1.35;
};

function ground(c: PaintCanvas): void {
  for (let y = GROUND; y < SCENE_H; y++) {
    const t = (y - GROUND) / (SCENE_H - 1 - GROUND), z = 1 / (0.16 + t * 0.84), half = 1.6 + t * 17;
    const sleeper = Math.floor(z * 9) % 2 === 0;
    for (let x = 0; x < SCENE_W; x++) {
      const n = noise(x / (1.5 + t * 1.5), y / (1 + t)) - 0.5;
      const near = Math.min(...ENDS.map((e) => Math.abs(x - centre(e, t))));
      const grass = noise(x / 16, y / 5 + 60) * 0.5 + near / (half * 6);
      if (near < half * 2.1) c.shade(x, y, STONE, 0.6 + n * 0.75 - (near < half ? 0.06 : 0));
      else if (grass > 0.78) c.shade(x, y, LEAF, 0.55 + n * 0.9 + t * 0.08);
      else c.shade(x, y, STONE, 0.42 + n * 0.6);
    }
    for (const e of ENDS) {
      const m = centre(e, t);
      if (sleeper) for (let x = Math.round(m - half * 1.45); x <= m + half * 1.45; x++) c.set(x, y, noise(x / 5, y) > 0.55 ? LEAF[1] : LEAF[0]);
    }
    for (const e of ENDS) for (const side of [-1, 1]) {
      const at = Math.round(centre(e, t) + side * half), w = t > 0.55 ? 2 : 1;
      c.rect(at, y, w, 1, STEEL[2]);
      c.set(at + w, y, STEEL[t > 0.25 ? 0 : 1]);
    }
  }
}

function signalBox(c: PaintCanvas): void {
  const x0 = 6, w = 56;
  // Brick below, a glazed cabin above, and a roof with wide eaves.
  for (let y = 60; y < 92; y++) for (let x = x0 + 4; x < x0 + w - 4; x++) {
    const row = Math.floor(y / 3), joint = y % 3 === 0 || (x + (row % 2) * 3) % 6 === 0;
    c.set(x, y, joint ? BRICK[0] : noise(Math.floor((x + (row % 2) * 3) / 6) * 2.3, row * 4.1) > 0.62 || x < x0 + 8 ? BRICK[2] : BRICK[1]);
  }
  c.rect(x0 + 10, 70, 9, 22, STEEL[0]);
  c.rect(x0 + 11, 71, 7, 21, LEAF[1]);
  c.set(x0 + 16, 81, GLOW);
  for (const x of [x0 + 26, x0 + 39]) {
    c.rect(x, 68, 8, 11, STONE[3]);
    c.rect(x + 1, 69, 6, 9, STEEL[0]);
    c.rect(x + 1, 69, 3, 3, STEEL[1]);
  }
  c.rect(x0, 34, w, 26, STONE[3]);
  for (let k = 0; k < 6; k++) {
    const x = x0 + 2 + k * 9;
    c.rect(x, 38, 7, 14, STEEL[0]);
    for (let j = 0; j < 12; j++) for (let i = 0; i < 5; i++) c.shade(x + 1 + i, 39 + j, [BRICK[2], LEAF[3], GLOW], 0.85 - j * 0.045 + (i + j === 5 || i + j === 6 ? 0.3 : 0));
    c.rect(x + 1, 45, 5, 1, STONE[3]);
  }
  // The signalman at the levers.
  c.rect(x0 + 31, 43, 3, 3, LEAF[0]);
  c.rect(x0 + 30, 46, 5, 5, STEEL[0]);
  for (let k = 0; k < 4; k++) c.rect(x0 + 13 + k * 2, 47, 1, 4, STEEL[0]);
  c.rect(x0, 53, w, 1, STONE[1]);
  for (let x = x0; x < x0 + w; x += 4) c.rect(x, 54, 1, 5, STONE[2]);
  c.rect(x0 - 2, 59, w + 4, 2, LEAF[0]);
  for (let y = 0; y < 14; y++) {
    const inset = Math.round((13 - y) * 1.2);
    for (let x = x0 - 5 + inset; x < x0 + w + 5 - inset; x++) c.shade(x, 21 + y, STEEL, y === 13 ? 0 : (y % 4 === 3 ? 0.18 : 0.5) + (x < x0 + 14 ? 0.18 : 0) + (noise(x / 3, Math.floor(y / 4) * 7) - 0.5) * 0.25);
  }
  c.rect(x0 + 40, 11, 6, 13, BRICK[1]);
  c.rect(x0 + 40, 11, 2, 13, BRICK[2]);
  c.rect(x0 + 39, 10, 8, 2, STEEL[0]);
}

/** Smoke from the stove: puffs climb by a quarter of their distance per frame. */
function smoke(c: PaintCanvas, f: number): void {
  for (let i = 0; i < 4; i++) {
    const up = i + f / JUNCTION_FRAMES, cx = 49 + up * 4 + Math.sin(up * 2) * 1.5, cy = 8 - up * 3.2, r = 1.4 + up * 0.7;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (Math.hypot(x, y) < r) c.set(Math.round(cx + x), Math.round(cy + y), x + y < 0 ? SKY[3] : HILL[2]);
  }
}

const MASTS = [150, 178, 206, 234];
/** A lattice bridge over the tracks. It carries one signal for each way. */
function gantry(c: PaintCanvas): void {
  for (const x of [134, 247]) for (let y = 30; y < 96; y++) {
    c.set(x, y, STEEL[2]);
    c.set(x + 1, y, STEEL[1]);
    c.set(x + 5, y, STEEL[0]);
    const k = y % 6;
    c.set(x + 1 + Math.min(4, k), y, STEEL[1]);
  }
  c.rect(130, 30, 126, 2, STEEL[1]);
  c.rect(130, 29, 126, 1, STEEL[2]);
  c.rect(130, 38, 126, 2, STEEL[0]);
  for (let x = 130; x < SCENE_W; x++) {
    const k = (x - 130) % 12;
    c.set(x, 32 + (k < 6 ? k : 11 - k), STEEL[1]);
  }
  for (const x of MASTS) {
    c.rect(x, 8, 2, 21, STEEL[0]);
    c.rect(x, 8, 1, 21, STONE[3]);
    c.rect(x - 1, 6, 4, 2, STEEL[0]);
  }
}
/** One way is free in each frame, in turn: the arm is up and the lamp green. The others are at stop. */
function arms(c: PaintCanvas, f: number): void {
  MASTS.forEach((x, i) => {
    const free = i === f;
    for (let k = 0; k < 14; k++) {
      const y = 11 - (free ? Math.round(k * 0.7) : 0);
      for (let j = 0; j < 4; j++) c.set(x - 2 - k, y + j, j === 3 ? BRICK[0] : k === 10 || k === 11 ? SKY[3] : STOP);
    }
    c.rect(x + 2, 10, 5, 5, STEEL[0]);
    c.rect(x + 3, 11, 3, 3, free ? GO : STOP);
    c.set(x + 3, 11, GLOW);
  });
}

function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  // Two turntables: planks and a rail on a round pit of stone.
  for (let y = -ry - 1; y <= ry + 8; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 6) / ry), px = cx + x, py = cy + y;
    if (top <= 1) {
      if (top > 0.86) c.shade(px, py, STONE, 0.86 - x / (rx * 3));
      else if (Math.abs(Math.abs(y) - ry * 0.38) < 0.6) c.set(px, py, STEEL[2]);
      else c.shade(px, py, [LEAF[0], LEAF[1], LEAF[2]], (x + 200) % 7 === 0 ? 0 : 0.5 - x / (rx * 5) + (noise(Math.floor((x + 200) / 7) * 3.3, y / 4) - 0.5) * 0.35);
    } else if (side <= 1) c.shade(px, py, STONE, (x + 200) % 12 === 0 ? 0.05 : 0.36 - x / (rx * 4));
    else if (Math.hypot(x / (rx + 1), (y - 6) / (ry + 1)) <= 1) c.set(px, py, STONE[0]);
  }
}

let still: Uint8Array | undefined;

export function paintJunction(frame: number): Uint8Array {
  if (!still) {
    const back = new PaintCanvas();
    sky(back);
    hills(back);
    viaduct(back);
    still = back.px;
  }
  const c = new PaintCanvas(), f = frame % JUNCTION_FRAMES;
  c.px.set(still);
  train(c, f);
  // Everything in front of the train.
  for (const [x, base, r, seed] of [[78, 88, 9, 1], [96, 86, 6, 5], [122, 87, 8, 9]]) tree(c, x, base, r, seed);
  ground(c);
  signalBox(c);
  smoke(c, f);
  gantry(c);
  arms(c, f);
  platform(c, 188, 86, 42, 9);
  platform(c, 66, 132, 52, 10);
  return c.px;
}

export const JUNCTION_SCENE: PaintedScene = { frames: JUNCTION_FRAMES, palette: JUNCTION_PALETTE, paint: paintJunction };
