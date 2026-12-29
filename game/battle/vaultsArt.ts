/**
 * Data Vaults battle backdrop: a records hall deep under the city. A round steel door with a slowly turning wheel, walls of
 * small brass-labelled drawers, a ladder on a rail, message capsules in a glass tube, and hanging lamps over a polished floor.
 * Pure and deterministic: `paintVaults(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: the lamps, from above and a little to the left.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const VAULTS_FRAMES = 4;
const FLOOR = 88, DOOR = { x: 98, y: 48, r: 37 };

// Dark to light within each ramp: 22 colours.
const WALL = [0, 1, 2, 3];
const STEEL = [4, 5, 6, 7, 8];
const WOOD = [9, 10, 11, 12];
const BRASS = [13, 14, 15, 16];
const GLOW = [17, 18, 19];
const GLASS = [20, 21];
export const VAULTS_PALETTE: readonly number[] = [
  0x0f1a2b, 0x1b2d40, 0x2a4455, 0x43636c, // the rock and its shadow
  0x232c45, 0x3f4d6b, 0x66779a, 0x9fb0c8, 0xe2ebf2, // steel
  0x2e1a24, 0x52292b, 0x7d4234, 0xa8643f, // drawers of dark wood
  0x5e3f1f, 0x9c6b26, 0xdba33c, 0xffe08a, // brass
  0x1c6b74, 0x36b5a8, 0xb4f5dc, // light behind the door
  0x31607a, 0x7fc3cf, // the glass tube
];

const LAMPS = [{ x: 28, y: 25 }, { x: 150, y: 22 }, { x: 236, y: 25 }] as const;

/** Lamp light that reaches a point of the back wall, 0 to about 1. */
const lampLight = (x: number, y: number) => LAMPS.reduce((sum, l) => {
  const dx = (x - l.x) / 44, dy = (y - l.y - 12) / 46;
  return sum + (y > l.y + 1 ? 0.62 : 0.18) * Math.exp(-(dx * dx + dy * dy) * 1.5);
}, 0);

function rock(c: PaintCanvas): void {
  for (let y = 0; y < FLOOR; y++) for (let x = 0; x < SCENE_W; x++) {
    const rough = noise(x / 14, y / 9) * 0.6 + noise(x / 4, y / 3 + 9) * 0.4;
    c.shade(x, y, WALL, 0.05 + (rough - 0.4) * 0.45 + lampLight(x, y) * 0.55);
  }
}

/** A cabinet of drawers between two posts. */
function cabinet(c: PaintCanvas, x0: number, cols: number, top: number): void {
  const w = cols * 13, height = FLOOR - top - 4;
  for (let y = top; y < FLOOR; y++) for (let x = x0; x < x0 + w; x++) {
    const u = (x - x0) % 13, v = (y - top) % 9, col = Math.floor((x - x0) / 13), row = Math.floor((y - top) / 9);
    const light = 0.18 + lampLight(x, y) * 0.95 - ((y - top) / height) * 0.12;
    if (y >= top + height) c.shade(x, y, WOOD, 0.1);
    else if (u === 0 || v === 0) c.set(x, y, WOOD[0]);
    else {
      const edge = v === 1 || u === 1 ? 0.24 : v === 8 || u === 12 ? -0.22 : 0;
      c.shade(x, y, WOOD, light + edge + (noise(col * 3.3 + x0, row * 4.7) - 0.5) * 0.28 + (noise(x / 5, y * 1.7) - 0.5) * 0.12);
    }
  }
  for (let col = 0; col < cols; col++) for (let row = 0; row < Math.floor(height / 9); row++) {
    const x = x0 + col * 13 + 4, y = top + row * 9 + 3, lit = lampLight(x, y) > 0.34;
    c.rect(x, y, 6, 2, BRASS[lit ? 2 : 1]);
    c.rect(x + 1, y, 4, 1, lit ? BRASS[3] : BRASS[2]);
    c.rect(x + 2, y + 3, 2, 1, BRASS[lit ? 2 : 0]);
  }
  // Cornice and posts.
  for (let x = x0 - 2; x < x0 + w + 2; x++) {
    c.shade(x, top - 3, WOOD, 0.75 + lampLight(x, top) * 0.5);
    c.shade(x, top - 2, WOOD, 0.45 + lampLight(x, top) * 0.4);
    c.set(x, top - 1, WOOD[0]);
  }
  for (const x of [x0 - 2, x0 + w]) for (let y = top; y < FLOOR; y++) {
    c.shade(x, y, WOOD, 0.4 + lampLight(x, y) * 0.8);
    c.set(x + 1, y, WOOD[0]);
  }
}

function doorFrame(c: PaintCanvas): void {
  const { x: cx, y: cy, r } = DOOR;
  for (let y = -r - 7; y <= r + 7; y++) for (let x = -r - 7; x <= r + 7; x++) {
    const d = Math.hypot(x, y), py = cy + y;
    if (d > r + 6.5 || py >= FLOOR) continue;
    // Lit from the upper left: the side of the ring that faces it is bright.
    const facing = (-x * 0.55 - y * 0.83) / Math.max(1, d);
    if (d > r + 5.5) c.set(cx + x, py, STEEL[0]);
    else if (d > r) c.shade(cx + x, py, STEEL, 0.42 + facing * (d > r + 3 ? 0.42 : -0.3));
    else if (d > r - 2) c.shade(cx + x, py, GLOW, 0.5 + noise(x / 3, y / 3) * 0.5); // light leaks through the gap
    else if (d > r - 3.2) c.set(cx + x, py, STEEL[0]);
    else {
      const rim = d > r - 9, groove = Math.abs(d - (r - 9.5)) < 0.8 || Math.abs(d - 18) < 0.8;
      const brushed = (noise(d * 1.3, Math.atan2(y, x) * 2.5 + 9) - 0.5) * 0.2;
      // A soft double highlight, as on turned metal.
      const sheen = Math.cos(2 * (Math.atan2(y, x) + 2.2)) * 0.16;
      c.shade(cx + x, py, STEEL, groove ? 0.06 : (rim ? 0.5 : 0.4) + facing * (rim ? 0.26 : 0.16) + sheen + brushed);
    }
  }
  // Bolts on the rim of the door and on the frame.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.2, x = Math.round(cx + Math.cos(a) * (r - 6)), y = Math.round(cy + Math.sin(a) * (r - 6));
    c.rect(x - 1, y - 1, 3, 3, BRASS[0]);
    c.rect(x - 1, y - 1, 2, 2, BRASS[2]);
    c.set(x - 1, y - 1, BRASS[3]);
  }
  // Hinges on the right.
  for (const y of [cy - 18, cy + 11]) {
    for (let j = 0; j < 9; j++) for (let i = 0; i < 13; i++) c.shade(cx + r - 3 + i, y + j, STEEL, j === 0 ? 0.95 : j === 8 || i === 12 ? 0.05 : 0.62 - j * 0.05);
    c.rect(cx + r + 2, y + 3, 3, 3, BRASS[2]);
  }
}

/** The wheel: six spokes, so a turn of 60 degrees over the four frames closes the loop. */
function wheel(c: PaintCanvas, frame: number): void {
  const turn = ((frame % VAULTS_FRAMES) / VAULTS_FRAMES) * (Math.PI / 3);
  for (let y = -17; y <= 17; y++) for (let x = -17; x <= 17; x++) {
    const d = Math.hypot(x, y), facing = (-x * 0.55 - y * 0.83) / Math.max(1, d), px = DOOR.x + x, py = DOOR.y + y;
    const a = Math.atan2(y, x) - turn, nearest = Math.round(a / (Math.PI / 3)) * (Math.PI / 3), off = Math.sin(a - nearest) * d;
    if (d < 3.2) c.shade(px, py, GLOW, 1.1 - d / 5);
    else if (d < 6) c.shade(px, py, BRASS, 0.55 + facing * 0.5);
    else if (d < 6.9) c.set(px, py, BRASS[0]);
    else if (d > 12.2 && d < 15.6) c.shade(px, py, BRASS, 0.52 + facing * (d > 13.8 ? 0.45 : -0.25));
    else if (d < 17 && Math.abs(off) < 1.5) c.shade(px, py, BRASS, 0.55 - off * 0.25);
    else if (d < 17 && (Math.abs(off) < 2.4 || (d >= 15.6 && d < 16.4) || (d > 11.4 && d <= 12.2))) c.set(px, py, STEEL[0]);
  }
}

function ladder(c: PaintCanvas): void {
  c.rect(160, 13, SCENE_W - 160, 1, BRASS[2]);
  c.rect(160, 14, SCENE_W - 160, 1, BRASS[0]);
  for (let y = 11; y < FLOOR + 3; y++) {
    const x = 163 + Math.round((FLOOR - y) * 0.2);
    for (const dx of [0, 10]) {
      c.set(x + dx, y, WOOD[3]);
      c.set(x + dx + 1, y, WOOD[1]);
      c.set(x + dx + 2, y, WOOD[0]);
    }
    if (y % 8 === 4) c.rect(x + 2, y, 8, 1, WOOD[3]);
    if (y % 8 === 5) c.rect(x + 2, y, 8, 1, WOOD[0]);
  }
}

function lamp(c: PaintCanvas, l: (typeof LAMPS)[number]): void {
  for (let y = 0; y < l.y - 5; y++) c.set(l.x, y, y % 3 === 2 ? BRASS[0] : BRASS[1]);
  for (let j = 0; j < 7; j++) {
    const half = 2 + Math.round((j / 6) ** 1.4 * 8);
    for (let i = -half; i <= half; i++) c.shade(l.x + i, l.y - 5 + j, [GLOW[0], GLOW[0], GLOW[1], GLOW[2]], 0.62 - i / (half * 2.2) - j * 0.05);
  }
  c.rect(l.x - 10, l.y + 2, 21, 1, BRASS[2]);
}
function bulb(c: PaintCanvas, l: (typeof LAMPS)[number], strong: boolean): void {
  c.rect(l.x - 4, l.y + 3, 9, 2, BRASS[3]);
  c.rect(l.x - 2, l.y + 5, 5, 1, strong ? BRASS[3] : BRASS[2]);
  if (strong) for (const i of [-6, 6]) c.set(l.x + i, l.y + 4, BRASS[2]);
}

/** A glass tube along the ceiling. Capsules are 64 pixels apart and move a quarter of that per frame. */
function tube(c: PaintCanvas, frame: number): void {
  const step = (frame % VAULTS_FRAMES) * 16;
  for (let x = 0; x < SCENE_W; x++) {
    const u = (x - step + 640) % 64;
    c.set(x, 3, GLASS[1]);
    c.set(x, 9, GLASS[0]);
    for (let y = 4; y < 9; y++) {
      const capsule = u >= 20 && u < 33;
      const end = u === 20 || u === 32;
      if (capsule && !(end && (y === 4 || y === 8))) c.set(x, y, u < 23 || u > 29 ? BRASS[y < 6 ? 3 : 1] : y === 4 ? GLOW[2] : y < 7 ? GLOW[1] : GLOW[0]);
      else c.set(x, y, y === 4 && x % 9 < 5 ? GLASS[1] : (x + y) % 2 ? WALL[1] : GLASS[0]);
    }
    if (x % 48 < 3) for (let y = 2; y < 11; y++) c.set(x, y, x % 48 === 0 ? BRASS[2] : y === 2 ? BRASS[2] : BRASS[1]);
  }
}

/** Large polished tiles that mirror the light of the door and of the lamps. */
function floor(c: PaintCanvas): void {
  for (let y = FLOOR; y < SCENE_H; y++) {
    const depth = (y - FLOOR) / (SCENE_H - FLOOR), z = 1 / (0.16 + depth * 0.84);
    for (let x = 0; x < SCENE_W; x++) {
      const u = (x - 128) * z * 0.031 + 40.5, v = z * 2.3, dark = (Math.floor(u) + Math.floor(v)) % 2 === 0;
      const seam = u - Math.floor(u) < 0.035 * z ** 0.5;
      const door = Math.exp(-(((x - DOOR.x) / 30) ** 2)) * (1 - depth) * 0.5;
      const lamps = LAMPS.reduce((s, l) => s + Math.exp(-(((x - l.x) / 13) ** 2)) * (1 - depth * 0.8) * 0.3, 0);
      const ripple = (noise(x / 9, y / 2) - 0.5) * 0.14;
      if (y < FLOOR + 2) c.set(x, y, y === FLOOR ? STEEL[2] : STEEL[0]);
      else if (seam) c.set(x, y, WALL[0]);
      else if (door + ripple > 0.33) c.shade(x, y, [WALL[2], GLOW[0], GLOW[1]], (door + ripple - 0.33) * 3 + (dark ? 0 : 0.25));
      else c.shade(x, y, dark ? [WALL[0], WALL[1], STEEL[1]] : [WALL[1], WALL[2], WALL[3], STEEL[3]], 0.24 + depth * 0.2 + door * 0.6 + lamps + ripple);
    }
  }
}

function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = -ry - 1; y <= ry + 9; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 7) / ry);
    if (top <= 1) {
      const ring = (top > 0.8 && top < 0.9) || (top > 0.38 && top < 0.46);
      c.shade(cx + x, cy + y, ring ? BRASS : STEEL, (ring ? 0.7 : 0.6) - x / (rx * 3.2) + (noise(x / 9, y / 1.5) - 0.5) * 0.16);
    } else if (side <= 1) {
      const rivet = (x + 200) % 12 < 2 && Math.abs(Math.hypot(x / rx, (y - 4) / ry) - 1) < 0.09;
      c.shade(cx + x, cy + y, rivet ? BRASS : STEEL, rivet ? 0.7 : 0.3 - x / (rx * 4));
    } else if (Math.hypot(x / (rx + 1), (y - 7) / (ry + 1)) <= 1) c.set(cx + x, cy + y, STEEL[0]);
  }
}

/** Drawers that light up one after the other, as if somebody followed an index. */
const LOOKUPS = [[4, 37], [199, 28], [212, 55], [30, 64]] as const;

let still: Uint8Array | undefined;

export function paintVaults(frame: number): Uint8Array {
  if (!still) {
    const back = new PaintCanvas();
    rock(back);
    cabinet(back, 0, 4, 16);
    cabinet(back, 169, 7, 16);
    doorFrame(back);
    floor(back);
    ladder(back);
    for (const l of LAMPS) lamp(back, l);
    still = back.px;
  }
  const c = new PaintCanvas(), f = frame % VAULTS_FRAMES;
  c.px.set(still);
  wheel(c, f);
  tube(c, f);
  LAMPS.forEach((l, i) => bulb(c, l, (f + i) % VAULTS_FRAMES !== 0));
  const [x, y] = LOOKUPS[f];
  c.rect(x, y, 6, 2, GLOW[2]);
  for (let i = -2; i < 8; i++) for (const j of [-2, 3]) c.set(x + i, y + j, GLOW[1]);
  platform(c, 188, 86, 42, 9);
  platform(c, 66, 132, 52, 11);
  return c.px;
}

export const VAULTS_SCENE: PaintedScene = { frames: VAULTS_FRAMES, palette: VAULTS_PALETTE, paint: paintVaults };
