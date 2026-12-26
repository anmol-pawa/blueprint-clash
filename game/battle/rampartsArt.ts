/**
 * Reliability Ramparts battle backdrop: a mountain fortress in a passing storm. Beacon fires burn on its towers. The middle
 * one has gone out and only smokes, and its neighbours keep the signal alive. Banners wave and rain drives across.
 * Pure and deterministic: `paintRamparts(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: the evening sun under the clouds on the left, so edges that face left are warm.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const RAMPARTS_FRAMES = 4;
const HORIZON = 74, WALL = 58, WALK = 98;

// Dark to light within each ramp: 24 colours.
const STORM = [0, 1, 2, 3];
const GLOW = [4, 5, 6];
const PEAK = [7, 8, 9];
const STONE = [10, 11, 12, 13, 14];
const FIRE = [15, 16, 17, 18];
const CLOTH = [19, 20, 21];
const MOSS = [22, 23];
export const RAMPARTS_PALETTE: readonly number[] = [
  0x272a4a, 0x3d4168, 0x5c5f88, 0x8784a4, // storm clouds
  0xc98a86, 0xf0b47e, 0xffe0a3, // the clear strip in the west
  0x2f3b5c, 0x4a5a7c, 0x8fa0b8, // mountains and snow
  0x221f35, 0x433d57, 0x6c647a, 0x9d9299, 0xdcc3a4, // stone, warm where the sun hits it
  0x7a2a2c, 0xd9542f, 0xf8a13c, 0xfff0b0, // fire
  0x16504f, 0x2a8c7c, 0x74cfae, // banners
  0x3c5148, 0x65805a, // moss
];

/** The round towers: centre, half width, top of the wall walk, and whether the beacon burns. */
const TOWERS = [
  { x: 34, r: 15, top: 34, lit: true },
  { x: 120, r: 17, top: 24, lit: false },
  { x: 214, r: 16, top: 32, lit: true },
] as const;

function sky(c: PaintCanvas): void {
  for (let y = 0; y <= HORIZON; y++) for (let x = 0; x < SCENE_W; x++) {
    // A strip of clear evening sky under the clouds, brightest on the left.
    const low = y / HORIZON, warm = low * 1.5 - 0.62 - x / 620;
    if (warm > 0.34) c.shade(x, y, [STORM[3], ...GLOW], (warm - 0.34) * 2.1);
    // Heavy, rolling clouds: lit from below, dark on top.
    const roll = noise(x / 38 + 2, y / 13) * 0.6 + noise(x / 15, y / 6 + 7) * 0.3 + noise(x / 6, y / 3) * 0.1;
    const cover = roll + (0.62 - low) * 1.1;
    if (cover > 0.42 || warm <= 0.34) {
      const belly = noise(x / 38 + 2, (y + 5) / 13) * 0.6 + noise(x / 15, (y + 5) / 6 + 7) * 0.3;
      c.shade(x, y, STORM, 0.2 + low * 0.45 + (roll - belly) * 2.2 + (roll - 0.5) * 0.5 - x / 1400);
    }
  }
}

function mountains(c: PaintCanvas): void {
  const ridge = (x: number, k: number) => k === 0
    ? 30 + 17 * Math.abs(Math.sin(x / 37 + 0.6)) + noise(x / 7, 3) * 8
    : 14 + 13 * Math.abs(Math.sin(x / 26 + 2.2)) + noise(x / 5, 8) * 6;
  for (const k of [0, 1]) for (let x = 0; x < SCENE_W; x++) {
    const h = Math.round(ridge(x, k)), facesSun = ridge(x + 2, k) > ridge(x - 2, k);
    for (let i = 0; i <= h; i++) {
      const y = HORIZON + 6 - i, snow = k === 0 && i > 36 + noise(x / 3, 5) * 7;
      if (snow) c.shade(x, y, facesSun ? [GLOW[1], GLOW[2]] : [PEAK[1], PEAK[2]], 0.75 - (h - i) / 30 + (noise(x / 4, y / 3) - 0.3) * 0.7);
      else c.shade(x, y, PEAK.slice(0, 2), (k === 0 ? 0.62 : 0.15) + (facesSun ? 0.35 : 0) + (noise(x / 4, y / 5) - 0.5) * 0.4);
    }
  }
}

/** Courses of blocks. `v` is the brightness of the face; joints are darker, some blocks lighter. */
function masonry(c: PaintCanvas, x: number, y: number, u: number, v: number): void {
  const row = Math.floor(y / 6), shift = (row % 2) * 6, joint = y % 6 === 0 || (u + shift + 1200) % 12 === 0;
  const block = noise(Math.floor((u + shift) / 12) * 3.7, row * 5.3) - 0.5;
  c.shade(x, y, STONE, v + block * 0.2 - (joint ? 0.2 : 0));
}

function wall(c: PaintCanvas): void {
  for (let x = 0; x < SCENE_W; x++) {
    const tooth = x % 12 < 7;
    for (let y = WALL - (tooth ? 6 : 0); y < WALK + 6; y++) {
      const lit = 0.56 - (y - WALL) / 130 - x / 1100;
      if (y < WALL + 1) c.set(x, y, x % 12 === 0 || (y === WALL - 6 && tooth) ? STONE[4] : tooth ? STONE[2] : STONE[0]);
      else if (y < WALL + 4) c.shade(x, y, STONE, y === WALL + 1 ? 0.85 : 0.3);
      else masonry(c, x, y, x, lit);
    }
    // Moss that hangs from the ledge.
    const hang = Math.floor(noise(x / 5, 2) * 13 - 6);
    for (let i = 0; i < hang; i++) c.set(x, WALL + 4 + i, i === hang - 1 || noise(x, i) < 0.45 ? MOSS[0] : MOSS[1]);
  }
  // Narrow windows, some with a lamp behind them.
  for (const [x, lamp] of [[64, true], [82, false], [150, true], [168, false], [186, true], [240, false]] as const) {
    c.rect(x - 1, WALL + 12, 5, 11, STONE[0]);
    c.rect(x, WALL + 11, 3, 1, STONE[3]);
    if (lamp) {
      c.rect(x, WALL + 13, 3, 9, FIRE[1]);
      c.rect(x + 1, WALL + 14, 1, 7, FIRE[2]);
    }
  }
}

function tower(c: PaintCanvas, t: (typeof TOWERS)[number]): void {
  const round = (dx: number, r: number) => 0.78 - ((dx + r) / (2 * r)) ** 0.8 * 0.75;
  for (let y = t.top + 8; y < WALK + 4; y++) for (let dx = -t.r - 1; dx <= t.r + 1; dx++) {
    if (Math.abs(dx) > t.r) c.set(t.x + dx, y, STONE[0]);
    else masonry(c, t.x + dx, y, Math.round(Math.asin(dx / (t.r + 0.5)) * t.r), round(dx, t.r) - (y - t.top) / 420);
  }
  // The wider platform on brackets, with its battlements.
  const w = t.r + 4;
  for (let dx = -w - 1; dx <= w + 1; dx++) for (let y = t.top; y < t.top + 12; y++) {
    const px = t.x + dx, gap = (dx + 60) % 8 >= 5;
    if (y < t.top + 5 && gap) continue;
    if (y > t.top + 8 && ((dx + 60) % 6 >= 3 || Math.abs(dx) > w - (y - t.top - 8))) continue;
    if (Math.abs(dx) > w) c.set(px, y, STONE[0]);
    else c.shade(px, y, STONE, y === t.top || y === t.top + 6 ? 0.95 - ((dx + w) / (2 * w)) * 0.45 : round(dx, w) - (y > t.top + 8 ? 0.3 : 0));
  }
  // The iron basket of the beacon.
  c.rect(t.x - 1, t.top - 4, 3, 9, STONE[0]);
  c.rect(t.x - 6, t.top - 7, 13, 3, STONE[0]);
  c.rect(t.x - 5, t.top - 7, 11, 1, t.lit ? FIRE[1] : STONE[2]);
  for (const dx of [-6, -2, 2, 6]) c.rect(t.x + dx, t.top - 9, 1, 3, STONE[0]);
  // A window slit.
  c.rect(t.x - 2, t.top + 20, 3, 9, STONE[0]);
  c.rect(t.x - 1, t.top + 21, 1, 7, t.lit ? FIRE[2] : STONE[1]);
}

function flame(c: PaintCanvas, x: number, base: number, frame: number): void {
  const f = frame % RAMPARTS_FRAMES, height = [15, 18, 14, 17][f], lean = [0, 1, 2, 1][f];
  for (let i = 0; i < height; i++) {
    const up = i / height, half = (1 - up) ** 0.7 * 6.2 * (0.75 + 0.5 * Math.sin(up * 3)) + noise(i / 2, f * 9) * 1.4 - 0.7;
    const mid = x + Math.round(up * up * (3 + lean) + Math.sin(i / 2.4 + f * (Math.PI / 2)) * up * 1.5);
    for (let dx = -Math.floor(half); dx <= Math.floor(half); dx++) {
      const core = Math.abs(dx) / (half + 0.01) + up * 0.75;
      c.set(mid + dx, base - i, core < 0.5 ? FIRE[3] : core < 0.95 ? FIRE[2] : FIRE[1]);
    }
  }
  // Sparks, blown to the right.
  for (let s = 0; s < 3; s++) {
    const age = (s * 4 + f) / 12;
    c.set(x + 4 + Math.round(age * 16 + Math.sin(age * 9) * 2), base - 12 - Math.round(age * 13), age < 0.6 ? FIRE[2] : FIRE[1]);
  }
}

/** Light on the clouds and stones around a burning beacon: a warm ring and a pale one, both dithered. */
function halo(c: PaintCanvas, x: number, y: number): void {
  for (let dy = -16; dy <= 14; dy++) for (let dx = -20; dx <= 20; dx++) {
    const d = Math.hypot(dx / 1.2, dy);
    if (d < 12 && (dx + dy + 60) % 2 === 0) c.set(x + dx, y + dy, d < 9 ? GLOW[0] : STORM[3]);
  }
}

function smoke(c: PaintCanvas, x: number, base: number, frame: number): void {
  for (let p = 0; p < 4; p++) {
    const age = p + (frame % RAMPARTS_FRAMES) / RAMPARTS_FRAMES, r = 2 + age * 1.1;
    const px = Math.round(x + age * age * 1.8), py = Math.round(base - age * 5);
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      if (Math.hypot(dx, dy * 1.2) < r && (age < 2 || (px + dx + py + dy) % 2 === 0)) c.set(px + dx, py + dy, dx + dy < 0 ? PEAK[2] : STORM[3]);
    }
  }
}

/** A long banner with a shield on it. The wave runs from the pole to the tip once per loop. */
function banner(c: PaintCanvas, x: number, y: number, frame: number): void {
  c.rect(x - 1, y - 3, 2, 26, STONE[0]);
  c.set(x - 1, y - 4, FIRE[2]);
  c.set(x, y - 4, FIRE[2]);
  const wave = (i: number) => Math.sin(i / 3.4 - (frame % RAMPARTS_FRAMES) * (Math.PI / 2)) * Math.min(1, i / 9) * 2;
  for (let i = 0; i < 25; i++) {
    const dy = Math.round(wave(i)), slope = wave(i + 1) - wave(i - 1), high = i > 19 ? 11 : 12;
    for (let j = 0; j < high; j++) {
      if (i > 18 && Math.abs(j - 5.5) < (i - 18) * 0.9) continue; // the swallowtail
      const trim = j === 0 || j === high - 1;
      const shield = Math.abs(i - 10) <= 3 - Math.max(0, j - 6) && j >= 3 && j <= 9;
      c.set(x + 1 + i, y + j + dy, shield ? (i < 10 ? GLOW[2] : GLOW[1]) : trim ? CLOTH[0] : CLOTH[slope > 0.35 ? 0 : slope < -0.35 ? 2 : 1]);
    }
  }
}

/** The wall walk in front, where the fight takes place: large worn slabs, wet from the rain. */
function walk(c: PaintCanvas): void {
  for (let y = WALK; y < SCENE_H; y++) {
    const depth = (y - WALK) / (SCENE_H - WALK), row = Math.floor(Math.sqrt(depth) * 5), first = Math.floor(Math.sqrt(Math.max(0, y - 1 - WALK) / (SCENE_H - WALK)) * 5) !== row;
    for (let x = 0; x < SCENE_W; x++) {
      // Joints run towards the middle of the picture.
      const u = (x - 128) / (0.55 + depth * 0.75) + row * 23 + 600, size = 44;
      const joint = first || u % size < 1.1 / (0.55 + depth * 0.75);
      const slab = noise(Math.floor(u / size) * 2.9, row * 7.1) - 0.5;
      const wet = noise(x / 16, y / 2.4) > 0.72;
      if (y === WALK) c.set(x, y, STONE[4]);
      else if (joint) c.set(x, y, STONE[0]);
      else c.shade(x, y, wet ? [STONE[1], STORM[2], STORM[3], GLOW[0]] : STONE, (wet ? 0.6 : 0.42) + slab * 0.22 + (noise(x / 5, y / 2) - 0.5) * 0.16 - x / 1500);
    }
  }
}

function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = -ry - 1; y <= ry + 9; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 8) / ry);
    if (top <= 1) {
      // A round stone floor with a ring of brass.
      const ring = top > 0.74 && top < 0.82;
      const seam = Math.floor((Math.atan2(y / ry, x / rx) + Math.PI) * 3.2) !== Math.floor((Math.atan2(y / ry, (x + 1) / rx) + Math.PI) * 3.2) && top > 0.82;
      if (ring) c.shade(cx + x, cy + y, [FIRE[0], GLOW[0], GLOW[1], GLOW[2]], 0.62 - x / (rx * 2.4));
      else c.shade(cx + x, cy + y, STONE, (seam ? 0.35 : 0.8) - x / (rx * 5) + (noise(x / 6, y / 2) - 0.5) * 0.2);
    } else if (side <= 1) c.shade(cx + x, cy + y, STONE, ((x + 200) % 14 === 0 ? 0.08 : 0.4) - x / (rx * 4));
    else if (Math.hypot(x / (rx + 1), (y - 8) / (ry + 1)) <= 1) c.set(cx + x, cy + y, STONE[0]);
  }
}

/** Streaks on a grid that repeats every 32 x 48 pixels and falls a quarter of it per frame, so frame 4 equals frame 0. */
function rain(c: PaintCanvas, frame: number): void {
  const f = frame % RAMPARTS_FRAMES;
  for (let k = 0; k < 5; k++) {
    const x0 = Math.floor(noise(k * 3.1, 4) * 32) + k * 7, y0 = k * 10 + Math.floor(noise(k * 5.7, 9) * 9);
    for (let gx = -2; gx < 10; gx++) for (let gy = -2; gy < 5; gy++) {
      const x = x0 + gx * 32 - f * 8, y = y0 + gy * 48 + f * 12 + (((gx + 2) * 17) % 48);
      for (let i = 0; i < 5; i++) if (y + i < SCENE_H) c.set(x - Math.floor((i * 2) / 3), y + i, i < 2 ? STORM[2] : PEAK[2]);
    }
  }
}

let still: Uint8Array | undefined;

export function paintRamparts(frame: number): Uint8Array {
  if (!still) {
    const back = new PaintCanvas();
    sky(back);
    mountains(back);
    for (const t of TOWERS) if (t.lit) halo(back, t.x, t.top - 14);
    wall(back);
    for (const t of TOWERS) tower(back, t);
    walk(back);
    still = back.px;
  }
  const c = new PaintCanvas();
  c.px.set(still);
  for (const t of TOWERS) {
    if (t.lit) flame(c, t.x, t.top - 8, frame);
    else smoke(c, t.x, t.top - 11, frame);
  }
  banner(c, 66, 30, frame);
  banner(c, 156, 26, frame);
  rain(c, frame);
  platform(c, 188, 86, 42, 9);
  platform(c, 66, 132, 52, 11);
  return c.px;
}

export const RAMPARTS_SCENE: PaintedScene = { frames: RAMPARTS_FRAMES, palette: RAMPARTS_PALETTE, paint: paintRamparts };
