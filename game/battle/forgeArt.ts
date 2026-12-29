/**
 * API Forge battle backdrop: a mountain smithy on a clear night. The stream runs over a wooden flume and turns a water wheel,
 * a furnace burns in the stone house, sparks rise from its chimney, and freshly forged keys hang on a rack in the yard.
 * Pure and deterministic: `paintForge(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: the moon from the upper right (cool edges), and the furnace from the left (warm yard).
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const FORGE_FRAMES = 4;
const YARD = 90, HOUSE = 78, FIRE = { x: 36, y: 74 }, WHEEL = { x: 112, y: 62, r: 25 }, MOON = { x: 224, y: 17 };

// Dark to light within each ramp: 24 colours.
const NIGHT = [0, 1, 2, 3];
const SNOW = [4, 5, 6];
const STONE = [7, 8, 9, 10];
const WOOD = [11, 12, 13, 14];
const EMBER = [15, 16, 17, 18];
const WATER = [19, 20, 21];
const PINE = [22, 23];
export const FORGE_PALETTE: readonly number[] = [
  0x101a3a, 0x1b2b57, 0x2c4478, 0x4b6a9c, // the night sky
  0x5d7cab, 0x9dbbd8, 0xeaf4fb, // snow and moon
  0x1d1d30, 0x37384f, 0x595a70, 0x8a8b9c, // stone
  0x26182a, 0x4a2c34, 0x7c4c3c, 0xb67f50, // wood
  0x8c2a2e, 0xdd5a2b, 0xfba63c, 0xfff0ac, // fire and hot metal
  0x1f5f86, 0x45a3bd, 0xb9ecec, // water
  0x12293a, 0x1f4650, // pines
];

function sky(c: PaintCanvas): void {
  for (let y = 0; y < YARD; y++) for (let x = 0; x < SCENE_W; x++) {
    const d = Math.hypot(x - MOON.x, y - MOON.y);
    c.shade(x, y, NIGHT, 0.04 + (y / YARD) * 0.62 + Math.exp(-d / 26) * 0.5 + (noise(x / 40, y / 7) - 0.5) * 0.16);
    if (d < 9.5) c.shade(x, y, SNOW, 0.92 - (noise(x / 3, y / 3) - 0.35) * 0.55 - (d > 8.4 ? 0.3 : 0));
  }
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(noise(i * 7.3, 1) * 340 - 40), y = Math.floor(noise(i * 5.1, 9) * 54 - 6);
    if (Math.hypot(x - MOON.x, y - MOON.y) > 20) c.set(x, y, i % 4 === 0 ? SNOW[2] : SNOW[0]);
  }
}

function mountains(c: PaintCanvas): void {
  const ridge = (x: number, k: number) => k === 0
    ? 30 + 26 * Math.abs(Math.sin(x / 41 + 1.9)) + noise(x / 6, 3) * 8
    : 15 + 13 * Math.abs(Math.sin(x / 24 + 0.5)) + noise(x / 5, 8) * 6;
  for (const k of [0, 1]) for (let x = 0; x < SCENE_W; x++) {
    const h = Math.round(ridge(x, k)), facesMoon = ridge(x + 2, k) < ridge(x - 2, k);
    for (let i = 0; i <= h; i++) {
      const y = YARD - i, cap = k === 0 && i > 34 + noise(x / 3, 5) * 9;
      if (cap) c.shade(x, y, SNOW, (facesMoon ? 0.85 : 0.25) + (noise(x / 4, y / 3) - 0.5) * 0.5);
      else c.shade(x, y, k === 0 ? [NIGHT[1], NIGHT[2], SNOW[0]] : [NIGHT[0], NIGHT[1], NIGHT[2]], (facesMoon ? 0.55 : 0.2) + (noise(x / 5, y / 4) - 0.5) * 0.5);
    }
  }
}

function pine(c: PaintCanvas, x: number, base: number, h: number): void {
  for (let j = 0; j < h; j++) {
    const tier = j % 7, half = Math.round(((j / h) * 0.75 + (tier / 7) * 0.3) * h * 0.3);
    for (let i = -half; i <= half; i++) {
      const edge = i > half - 2;
      c.set(x + i, base - h + j, edge && tier > 1 ? SNOW[0] : i > 0 || (i + j) % 3 === 0 ? PINE[1] : PINE[0]);
    }
  }
  c.rect(x - 1, base, 2, 3, WOOD[0]);
}

/** Blocks in rows, each with a lit upper edge. `warm` is the light of the fire. */
function stones(c: PaintCanvas, x: number, y: number, light: number, warm: number): void {
  const row = Math.floor(y / 7), u = (x + (row % 2) * 7) % 14, v = y % 7;
  const tone = (noise(Math.floor((x + (row % 2) * 7) / 14) * 3.1, row * 5.7) - 0.5) * 0.3;
  if (u === 0 || v === 0) c.set(x, y, STONE[0]);
  else if (warm > 0.45) c.shade(x, y, [STONE[1], WOOD[2], EMBER[1], EMBER[2]], (warm - 0.4) * 1.1 + tone * 0.4 + (v === 1 ? 0.12 : 0));
  else c.shade(x, y, STONE, light + tone + (v === 1 ? 0.18 : v === 6 ? -0.12 : 0));
}

function house(c: PaintCanvas): void {
  // Chimney, behind the roof.
  for (let y = 8; y < 40; y++) for (let x = 50; x < 66; x++) stones(c, x, y, 0.28 + (x - 50) / 42, 0);
  c.rect(48, 6, 20, 3, STONE[2]);
  c.rect(48, 6, 20, 1, STONE[3]);
  c.rect(48, 9, 20, 1, STONE[0]);
  for (let y = 40; y < YARD; y++) for (let x = 0; x < HOUSE; x++) {
    const glow = Math.exp(-(((x - FIRE.x) / 26) ** 2 + ((y - FIRE.y) / 20) ** 2));
    stones(c, x, y, 0.3 + (x / HOUSE) * 0.18, glow);
  }
  // Roof: rows of shingles, with snow along the top.
  for (let y = 20; y < 45; y++) {
    const right = 58 + Math.round((y - 20) * 1.1);
    for (let x = 0; x < right; x++) {
      const row = Math.floor((y - 20) / 5), v = (y - 20) % 5, u = (x + (row % 2) * 4) % 8;
      const snow = y < 24 + noise(x / 6, 4) * 6;
      if (snow) c.shade(x, y, SNOW, 0.75 - (y - 20) * 0.08 + (noise(x / 5, y) - 0.5) * 0.3);
      else c.shade(x, y, WOOD, v === 4 ? 0.02 : u === 0 ? 0.1 : 0.42 + v * -0.05 + (noise(Math.floor((x + (row % 2) * 4) / 8) * 2.7, row * 3.3) - 0.5) * 0.35);
    }
    c.set(right, y, STONE[0]);
  }
  c.rect(0, 45, 86, 2, STONE[0]);
  // The arch of the furnace.
  for (let y = -21; y <= 16; y++) for (let x = -19; x <= 19; x++) {
    const d = y < 0 ? Math.hypot(x, y) : Math.abs(x), px = FIRE.x + x, py = FIRE.y + y;
    if (d > 19 || py >= YARD) continue;
    const wedge = Math.floor((Math.atan2(y, x) + Math.PI) * 4.2) % 2;
    if (d > 18) c.set(px, py, STONE[0]);
    else if (d > 13.5) c.shade(px, py, [STONE[1], STONE[2], STONE[3], EMBER[2]], (y < 0 ? (wedge ? 0.5 : 0.38) : Math.floor(py / 5) % 2 ? 0.5 : 0.38) + (d < 15 ? 0.45 : 0));
    else c.set(px, py, EMBER[0]);
  }
}

function fire(c: PaintCanvas, f: number): void {
  const phase = (f / FORGE_FRAMES) * Math.PI * 2;
  for (let y = -13; y <= 15; y++) for (let x = -13; x <= 13; x++) {
    if ((y < 0 ? Math.hypot(x, y) : Math.abs(x)) > 13.4) continue;
    // Three tongues that lean and stretch, each with its own phase.
    let heat = 0;
    for (const [cx, tall, shift] of [[-6, 17, 0], [1, 24, 2.1], [7, 15, 4.2]]) {
      const up = (15 - y) / (tall + Math.sin(phase + shift) * 3), lean = Math.sin(phase + shift + up * 2.5) * 1.8 * up;
      heat = Math.max(heat, 1.25 - up - Math.abs(x - cx - lean) / (6.5 * (1.1 - Math.min(1, up) * 0.8)));
    }
    c.shade(FIRE.x + x, FIRE.y + y, [WOOD[0], EMBER[0], EMBER[1], EMBER[2], EMBER[3]], 0.12 + Math.max(0, heat) * 0.95);
  }
  // Coals.
  for (let x = -12; x <= 12; x++) c.set(FIRE.x + x, FIRE.y + 15, (x + f * 3 + 40) % 5 < 2 ? EMBER[3] : EMBER[1]);
}

/** Sparks climb 36 pixels in a loop: each frame moves every spark a quarter of the way to the place of the next one. */
function sparks(c: PaintCanvas, f: number): void {
  for (let i = 0; i < 4; i++) {
    const up = i + f / FORGE_FRAMES, y = 4 - Math.round(up * 2), x = 58 + Math.round(Math.sin(up * 2.3) * 3 + up * 1.4);
    c.set(x, y, i < 1 ? EMBER[3] : i < 2 ? EMBER[2] : EMBER[1]);
    c.set(x - 5 + i, y + 1, i < 2 ? EMBER[1] : EMBER[0]);
  }
}

/** The flume that brings the water from the hills on the right, along the top of the key rack, to the wheel. */
function flume(c: PaintCanvas, f: number): void {
  for (const x of [126, 146]) for (let y = 36; y < YARD; y++) {
    c.set(x, y, WOOD[1]);
    c.set(x + 1, y, WOOD[2]);
    c.set(x + 2, y, WOOD[3]);
    c.set(x + 3, y, WOOD[0]);
  }
  for (let x = 112; x < SCENE_W; x++) {
    c.set(x, 30, (x + f * 4) % 16 < 5 ? WATER[2] : WATER[1]); // moves left by 4 of 16
    c.set(x, 31, (x + f * 4 + 6) % 16 < 4 ? WATER[2] : WATER[0]);
    c.set(x, 32, WOOD[3]);
    c.set(x, 33, (x * 7) % 11 < 3 ? WOOD[1] : WOOD[2]);
    c.set(x, 34, WOOD[2]);
    c.set(x, 35, WOOD[0]);
  }
}

/** Eight buckets, so an eighth of a turn over the four frames closes the loop. */
function wheel(c: PaintCanvas, f: number): void {
  const sector = Math.PI / 4, turn = -(f / FORGE_FRAMES) * sector, { x: cx, y: cy, r } = WHEEL;
  for (let y = -r - 3; y <= r + 3; y++) for (let x = -r - 3; x <= r + 3; x++) {
    const d = Math.hypot(x, y), a = Math.atan2(y, x) - turn, nearest = Math.round(a / sector) * sector, off = Math.sin(a - nearest) * d;
    const moon = (x * 0.6 - y * 0.8) / Math.max(1, d), px = cx + x, py = cy + y;
    if (d < 2.2) c.set(px, py, STONE[3]);
    else if (d < 4.6) c.shade(px, py, STONE, 0.4 + moon * 0.4);
    else if (d < 5.4) c.set(px, py, STONE[0]);
    else if (d > r - 5 && d < r - 0.5) c.shade(px, py, WOOD, d < r - 4 ? 0.05 : 0.5 + moon * 0.42 + (noise(d, a * 4) - 0.5) * 0.15);
    else if (d > r - 7 && d < r + 3 && Math.abs(off) < 1.7) c.shade(px, py, WOOD, 0.72 - off * 0.25); // paddles
    else if (d < r - 4 && Math.abs(off) < 1.3) c.shade(px, py, WOOD, 0.55 + moon * 0.2 - off * 0.2);
    else if (d < r - 4 && Math.abs(off) < 2.2) c.set(px, py, WOOD[0]);
    else if (d >= r - 0.5 && d < r + 0.5) c.set(px, py, WOOD[0]);
  }
  // Water falls onto the paddles on the left side of the flume and leaves at the bottom.
  for (let y = 31; y < 88; y++) {
    const reach = Math.sqrt(Math.max(0, r * r - (y - cy) ** 2)), x = cx - Math.round(Math.max(reach, 6)) - 1;
    for (let i = 0; i < 3; i++) if ((y - f * 2 + i * 3 + 80) % 8 < 5) c.set(x - i + 1, y, i === 1 ? WATER[2] : WATER[1]);
  }
}

function pool(c: PaintCanvas, f: number): void {
  for (let y = 86; y < 92; y++) for (let x = 80; x < 152; x++) {
    if (Math.hypot((x - 115) / 37, (y - 88.5) / 3.6) > 1) continue;
    const wave = (x + y * 5 + f * 4) % 16;
    c.set(x, y, wave < 3 ? WATER[2] : wave < 9 ? WATER[1] : WATER[0]);
  }
}

/** A key as a smith would draw it: ring, shaft, collar and bit. The last one is still hot. */
function key(c: PaintCanvas, x: number, y: number, length: number, teeth: number, hot: boolean): void {
  const ramp = hot ? EMBER : [WOOD[1], WOOD[3], EMBER[2], EMBER[3]];
  for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
    const d = Math.hypot(i, j);
    if (d < 5.4 && d > 2.5) c.shade(x + i, y + j, ramp, 0.55 + (i - j) * 0.07);
  }
  for (let j = 5; j < length; j++) {
    c.set(x - 1, y + j, ramp[1]);
    c.set(x, y + j, ramp[2]);
    c.set(x + 1, y + j, j % 7 === 0 ? ramp[3] : ramp[1]);
  }
  c.rect(x - 2, y + 7, 5, 2, ramp[2]);
  for (let t = 0; t < teeth; t++) {
    c.rect(x + 2, y + length - 2 - t * 3, 3 + (t % 2) * 2, 2, ramp[2]);
    c.set(x + 2, y + length - 2 - t * 3, ramp[3]);
  }
}
function rack(c: PaintCanvas): void {
  for (const x of [172, 248]) for (let y = 34; y < YARD + 2; y++) for (let i = 0; i < 5; i++) c.set(x + i, y, WOOD[i === 0 ? 0 : i === 4 ? 3 : i === 3 ? 2 : 1]);
  for (let x = 166; x < SCENE_W; x++) for (let y = 36; y < 41; y++) c.shade(x, y, WOOD, y === 36 ? 1 : y === 40 ? 0 : 0.5 + (noise(x / 9, y * 2.1) - 0.5) * 0.4);
  [[184, 25, 2, 0], [199, 32, 3, 0], [214, 22, 1, 0], [228, 29, 2, 0], [241, 25, 3, 1]].forEach(([x, length, teeth, hot]) => {
    c.rect(x, 41, 1, 3, STONE[3]);
    key(c, x, 48, length, teeth, hot === 1);
  });
}

/** Flagstones with snow at the edges, warm where the furnace shines on them. */
function yard(c: PaintCanvas): void {
  for (let y = YARD; y < SCENE_H; y++) {
    const depth = (y - YARD) / (SCENE_H - YARD), z = 1 / (0.2 + depth * 0.8);
    for (let x = 0; x < SCENE_W; x++) {
      const v = z * 3.1, row = Math.floor(v), u = (x - 128) * z * 0.034 + 40 + (row % 2) * 0.5;
      const joint = u - Math.floor(u) < 0.05 * z ** 0.4 || v - row < 0.07;
      const warm = Math.exp(-(((x - FIRE.x - depth * 22) / (24 + depth * 34)) ** 2)) * (1 - depth * 0.75);
      const tone = (noise(Math.floor(u) * 3.7, row * 2.9) - 0.5) * 0.26 + (noise(x / 5, y / 2) - 0.5) * 0.14;
      const drift = noise(x / 22, y / 6 + 30) + Math.max(0, (x - 150) / 420) - warm * 0.7;
      if (drift > 0.72) c.shade(x, y, SNOW, 0.15 + (drift - 0.72) * 3 + (noise(x / 4, y / 2) - 0.5) * 0.3);
      else if (joint) c.set(x, y, STONE[0]);
      else if (warm + tone * 0.4 > 0.26) c.shade(x, y, [STONE[2], WOOD[1], WOOD[2], WOOD[3], EMBER[2]], (warm - 0.24) * 1.05 + tone * 0.8);
      else c.shade(x, y, STONE, 0.42 + depth * 0.1 + tone);
    }
  }
}

function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  // Two great anvils of dark iron, with a hot rim.
  for (let y = -ry - 1; y <= ry + 9; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 7) / ry);
    if (top <= 1) {
      const ring = top > 0.84 && top < 0.92;
      if (ring) c.shade(cx + x, cy + y, EMBER, 0.55 - x / (rx * 3));
      else c.shade(cx + x, cy + y, STONE, 0.62 + x / (rx * 4) + (noise(x / 8, y / 1.5) - 0.5) * 0.22);
    } else if (side <= 1) c.shade(cx + x, cy + y, STONE, 0.3 + x / (rx * 4) + ((x + 200) % 14 < 2 ? -0.2 : 0));
    else if (Math.hypot(x / (rx + 1), (y - 7) / (ry + 1)) <= 1) c.set(cx + x, cy + y, STONE[0]);
  }
}

let still: Uint8Array | undefined;

export function paintForge(frame: number): Uint8Array {
  if (!still) {
    const back = new PaintCanvas();
    sky(back);
    mountains(back);
    for (const [x, h] of [[92, 34], [140, 28], [158, 42], [180, 30], [206, 38], [236, 33], [252, 44]]) pine(back, x, YARD - 1, h);
    yard(back);
    house(back);
    rack(back);
    still = back.px;
  }
  const c = new PaintCanvas(), f = frame % FORGE_FRAMES;
  c.px.set(still);
  fire(c, f);
  sparks(c, f);
  flume(c, f);
  pool(c, f);
  wheel(c, f);
  platform(c, 188, 86, 42, 9);
  platform(c, 66, 132, 52, 11);
  return c.px;
}

export const FORGE_SCENE: PaintedScene = { frames: FORGE_FRAMES, palette: FORGE_PALETTE, paint: paintForge };
