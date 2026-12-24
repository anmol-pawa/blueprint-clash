/**
 * Cache Caverns battle backdrop: a crystal cave where the city keeps what it wants to find again.
 * Pure and deterministic (no DOM, no Pixi): `paintCaverns(frame)` returns 256×144 palette indices.
 * One light: a glow deep in the cave, behind the pool, so edges facing it are bright.
 * Everything still is painted once; only the pool, drips, lantern and glints change per frame.
 */
export const CAVERNS_W = 256;
export const CAVERNS_H = 144;
export const CAVERNS_FRAMES = 4;
const HORIZON = 96;

// Four ramps, dark to light, plus two accents: 18 colours.
const ROCK = [0, 1, 2, 3, 4];
const GLOW = [1, 5, 6, 7, 8];
const CRYSTAL = [9, 10, 11, 12];
const WOOD = [13, 14, 15];
const [GOLD, FLAME] = [16, 17];
export const CAVERNS_PALETTE: readonly number[] = [
  0x0b0d1f, 0x171b38, 0x272e55, 0x3d4876, 0x5d6b9c, // rock
  0x12385a, 0x1a6483, 0x35a0ad, 0xa4ecdf, // glow and water
  0x4a2a80, 0x7d47c0, 0xb786ee, 0xf1defd, // crystal
  0x3a2420, 0x6e4630, 0xa97645, // wood
  0xf2c14e, 0xfff0b0,
];

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

function hash(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise in 0..1. */
function noise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - xi), v = s(y - yi);
  const top = hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u;
  const low = hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u;
  return top * (1 - v) + low * v;
}

class Canvas {
  readonly px = new Uint8Array(CAVERNS_W * CAVERNS_H);
  set(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < CAVERNS_W && y < CAVERNS_H) this.px[y * CAVERNS_W + x] = c;
  }
  /** A ramp colour for brightness v, with a narrow dither band between steps. */
  shade(x: number, y: number, ramp: readonly number[], v: number): void {
    const t = clamp(v) * (ramp.length - 1);
    const base = Math.min(ramp.length - 1, Math.floor(t));
    const up = clamp((t - base - 0.3) / 0.4) > BAYER[(y & 3) * 4 + (x & 3)];
    this.set(x, y, ramp[Math.min(ramp.length - 1, base + (up ? 1 : 0))]);
  }
  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
  }
}

/** The far chamber: light spreading from behind the pool, broken up by rock. */
function farChamber(c: Canvas): void {
  for (let y = 0; y < HORIZON; y++) for (let x = 0; x < CAVERNS_W; x++) {
    const d = Math.hypot((x - 126) / 92, (y - 84) / 62);
    c.shade(x, y, GLOW, 0.86 - d * 0.78 + (noise(x / 9, y / 5) - 0.5) * 0.24);
  }
}

/** A wall of rock with a cave-shaped hole; the edge that faces the light is bright. */
function archway(c: Canvas, halfWidth: number, top: number, seed: number, tone: number): void {
  const inside = (x: number, y: number) => {
    const wobble = (noise(x / 11 + seed, y / 9 + seed) - 0.5) * 0.36 + (noise(x / 4 + seed, y / 4) - 0.5) * 0.1;
    return Math.hypot((x - 126) / halfWidth, Math.min(0, y - 82) / (82 - top)) + wobble < 1;
  };
  for (let y = 0; y < HORIZON; y++) for (let x = 0; x < CAVERNS_W; x++) {
    if (inside(x, y)) continue;
    const inward = x < 126 ? 1 : -1;
    const rim = inside(x + inward, y) || inside(x, y + 1) ? 0.55 : inside(x + 3 * inward, y + 2) ? 0.28 : 0;
    const strata = noise(x / 14 + seed, y / 3.5) * 0.3 + noise(x / 5, y / 5 + seed) * 0.18;
    c.shade(x, y, ROCK, tone + strata + rim - 0.12);
  }
}

/** Hanging (dir 1) or standing (dir -1) spike with a lit side towards the glow. */
function spike(c: Canvas, x0: number, y0: number, len: number, half: number, dir: 1 | -1): void {
  for (let i = 0; i < len; i++) {
    const w = Math.round(half * (1 - i / len) ** 1.35);
    for (let dx = -w; dx <= w; dx++) {
      const side = (x0 < 126 ? dx : -dx) / (w + 1);
      const band = i % 6 === 5 ? -0.14 : 0;
      c.shade(x0 + dx, y0 + i * dir, ROCK, Math.abs(dx) === w && side < 0 ? 0 : 0.45 + side * 0.42 + band);
    }
  }
}

/** One faceted crystal: three facets and a dark outline, leaning by `lean` pixels over its height. */
function crystal(c: Canvas, x0: number, base: number, h: number, half: number, lean: number): void {
  for (let i = 0; i < h; i++) {
    const y = base - i, up = i / h;
    const w = up > 0.72 ? Math.round(half * (1 - (up - 0.72) / 0.28)) : half;
    const cx = Math.round(x0 + lean * up);
    for (let dx = -w - 1; dx <= w + 1; dx++) {
      const f = (x0 < 126 ? dx : -dx) / (half + 0.01);
      const facet = f > 0.35 ? 3 : f > -0.3 ? 2 : 1;
      const edge = Math.abs(dx) === w + 1;
      c.set(cx + dx, y, edge ? ROCK[0] : CRYSTAL[Math.max(0, facet - (up < 0.22 ? 1 : 0) - (up > 0.72 ? 0 : i % 9 === 8 ? 1 : 0))]);
    }
  }
}

function cluster(c: Canvas, x: number, base: number, size: number): void {
  const s = (v: number) => Math.round(v * size);
  crystal(c, x - s(9), base, s(17), s(3), -s(5));
  crystal(c, x + s(9), base, s(20), s(3), s(6));
  crystal(c, x, base, s(32), s(5), s(1));
  crystal(c, x + s(5), base + 1, s(12), s(3), s(3));
  crystal(c, x - s(5), base + 1, s(10), s(2), -s(2));
}

/** A buttress of rock from the left wall, so that the niche is cut into something. */
function buttress(c: Canvas): void {
  const inside = (x: number, y: number) => x < 92 + (noise(y / 7, 5) - 0.5) * 12 + Math.max(0, y - 72) * 0.35 - Math.max(0, 34 - y) * 1.6;
  for (let y = 18; y < HORIZON; y++) for (let x = 0; x < 112; x++) {
    if (!inside(x, y)) continue;
    const rim = !inside(x + 1, y) ? 0.6 : !inside(x + 4, y) ? 0.32 : 0;
    c.shade(x, y, ROCK, 0.17 + noise(x / 13, y / 4 + 40) * 0.3 + noise(x / 5 + 9, y / 5) * 0.16 + rim - 0.1);
  }
}

/** A niche cut into the rock with a shelf of stored things: chests, jars and a lantern. */
function niche(c: Canvas, x: number, y: number): void {
  const w = 52, h = 25;
  for (let j = -2; j < h + 2; j++) for (let i = -2; i < w + 2; i++) {
    const corner = Math.hypot(Math.max(0, 7 - i, i - (w - 8)), Math.max(0, 7 - j)) > 7;
    const frame = i < 0 || j < 0 || i >= w;
    if (corner) continue;
    if (j >= h) c.set(x + i, y + j, WOOD[j === h ? 2 : 0]);
    else if (frame) c.set(x + i, y + j, ROCK[j < 0 || i >= w ? 3 : 1]);
    else c.shade(x + i, y + j, ROCK, 0.3 - j / 90 + (Math.hypot(i - 26, j - 10) < 13 ? 0.24 : 0));
  }
  const floor = y + h;
  for (const cx of [x + 5, x + 35]) {
    c.rect(cx - 1, floor - 10, 14, 10, ROCK[0]);
    c.rect(cx, floor - 9, 12, 3, WOOD[2]);
    c.rect(cx, floor - 6, 12, 5, WOOD[1]);
    c.rect(cx, floor - 2, 12, 1, WOOD[0]);
    c.rect(cx + 2, floor - 9, 1, 8, GOLD);
    c.rect(cx + 9, floor - 9, 1, 8, GOLD);
    c.rect(cx + 5, floor - 7, 2, 3, FLAME);
  }
  // A jar of glowing shards on top of the right chest, a small one on the left.
  c.rect(x + 38, floor - 17, 7, 7, ROCK[0]);
  c.rect(x + 39, floor - 16, 5, 5, GLOW[3]);
  c.rect(x + 39, floor - 16, 1, 4, GLOW[4]);
  c.rect(x + 39, floor - 18, 5, 1, WOOD[2]);
  c.rect(x + 8, floor - 14, 5, 4, ROCK[0]);
  c.rect(x + 9, floor - 13, 3, 3, CRYSTAL[2]);
  c.rect(x + 9, floor - 15, 3, 1, WOOD[2]);
}

function lantern(c: Canvas, x: number, y: number, frame: number): void {
  c.rect(x - 1, y - 7, 1, 7, ROCK[4]);
  c.rect(x - 4, y, 7, 9, ROCK[0]);
  c.rect(x - 3, y + 1, 5, 7, GOLD);
  c.rect(x - 2, y + (frame % 2 ? 3 : 2), 3, frame % 2 ? 4 : 5, FLAME);
  c.rect(x - 4, y - 1, 7, 1, WOOD[2]);
}

/** Still water: the glow mirrored, broken by short flat streaks that slide sideways and return. */
function pool(c: Canvas, frame: number): void {
  for (let y = 85; y < HORIZON; y++) for (let x = 0; x < CAVERNS_W; x++) {
    const near = (y - 85) / 11;
    const d = Math.abs(x - 126) / 130;
    const slide = [0, 2, 4, 2][frame % CAVERNS_FRAMES] * (y % 2 ? 1 : -1);
    const streak = noise((x + slide) / (7 + near * 6), y * 7.3);
    c.shade(x, y, GLOW, 0.74 - d * 0.75 - near * 0.1 + (streak > 0.68 ? 0.3 : streak < 0.3 ? -0.2 : 0));
  }
  c.rect(0, 85, CAVERNS_W, 1, GLOW[1]);
}

function floorAndSlabs(c: Canvas): void {
  for (let y = HORIZON; y < CAVERNS_H; y++) for (let x = 0; x < CAVERNS_W; x++) {
    const depth = (y - HORIZON) / (CAVERNS_H - HORIZON);
    const lit = 0.74 - depth * 0.42 - Math.abs(x - 126) / 640;
    const row = Math.floor(Math.sqrt(depth) * 8 + noise(x / 26, y / 9) * 1.5);
    const crack = Math.floor(Math.sqrt(depth) * 8 + noise(x / 26, (y - 1) / 9) * 1.5) !== row;
    c.shade(x, y, ROCK, lit + (noise(x / 7, y / 3) - 0.5) * 0.3 - (crack ? 0.25 : 0));
  }
  c.rect(0, HORIZON, CAVERNS_W, 1, ROCK[4]);
  for (const [cx, cy, rx, ry] of [[188, 86, 42, 9], [66, 132, 52, 11]]) for (let y = -ry - 1; y <= ry + 6; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 5) / ry);
    if (top <= 1) c.shade(cx + x, cy + y, ROCK, top > 0.93 ? 1 : 0.8 - y / (ry * 9) + (noise((cx + x) / 6, (cy + y) / 2) - 0.5) * 0.3);
    else if (side <= 1) c.shade(cx + x, cy + y, CRYSTAL, y > 0 && (x + 60) % 9 === 0 ? 0 : 0.5 - x / (rx * 2.6));
    else if (Math.hypot(x / (rx + 1), (y - 5) / (ry + 1)) <= 1) c.set(cx + x, cy + y, ROCK[0]);
  }
}

const GLINTS = [[23, 71], [36, 82], [238, 70], [228, 84], [113, 87], [141, 90], [15, 80]];

let still: { back: Uint8Array; front: Uint8Array } | undefined;

/** The unchanging parts, once. `front` is what covers the pool: 255 means see-through. */
function stillLayers(): { back: Uint8Array; front: Uint8Array } {
  if (still) return still;
  const back = new Canvas();
  farChamber(back);
  archway(back, 98, 12, 3, 0.2);
  archway(back, 124, 2, 11, 0.06);
  for (const [x, len, half] of [[70, 20, 5], [84, 32, 6], [96, 15, 4], [128, 17, 4], [140, 27, 6], [152, 14, 4], [174, 20, 5], [14, 26, 7], [30, 15, 5], [226, 22, 6], [244, 32, 8]]) spike(back, x, 0, len, half, 1);
  buttress(back);
  niche(back, 34, 40);
  const front = new Canvas();
  front.px.fill(255);
  for (const [x, len, half] of [[104, 9, 4], [150, 7, 3], [216, 12, 5]]) spike(front, x, 97, len, half, -1);
  floorAndSlabs(front);
  cluster(front, 20, 101, 1);
  cluster(front, 240, 104, 1.1);
  cluster(front, 134, 112, 0.45);
  cluster(front, 214, 134, 0.6);
  return (still = { back: back.px, front: front.px });
}

export function paintCaverns(frame: number): Uint8Array {
  const { back, front } = stillLayers();
  const c = new Canvas();
  c.px.set(back);
  lantern(c, 113, 30, frame);
  pool(c, frame);
  // A drop falls from the middle stalactite into the pool.
  const drop = [22, 42, 66, 0][frame % 4];
  if (drop) c.rect(128, drop, 1, 3, GLOW[4]);
  else c.rect(124, 89, 9, 1, GLOW[4]);
  front.forEach((v, i) => {
    if (v !== 255) c.px[i] = v;
  });
  GLINTS.forEach(([x, y], i) => {
    if (i % CAVERNS_FRAMES !== frame % CAVERNS_FRAMES) return;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + dx, y + dy, CRYSTAL[3]);
  });
  return c.px;
}

export function cavernsRGBA(frame: number): Uint8ClampedArray<ArrayBuffer> {
  const px = paintCaverns(frame);
  const out = new Uint8ClampedArray(px.length * 4);
  px.forEach((v, i) => {
    const rgb = CAVERNS_PALETTE[v];
    out.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], i * 4);
  });
  return out;
}
