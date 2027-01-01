/**
 * Platform Port and Big Data Badlands battle backdrop: striped mesas in the sun, and a container port on the river below
 * them. A crane lifts a container from a ship, tentacles rise out of the water beside it, and birds circle over the rocks.
 * Pure and deterministic: `paintBadlands(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: the sun at the upper left.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const BADLANDS_FRAMES = 4;
const SHORE = 92;

// Dark to light within each ramp: 25 colours.
const SKY = [0, 1, 2, 3];
const ROCK = [4, 5, 6, 7, 8];
const HAZE = [9, 10, 11];
const WATER = [12, 13, 14];
const STEEL = [15, 16, 17];
const YELLOW = [18, 19];
const GREEN = [20, 21];
const KRAKEN = [22, 23];
const DARK = 24;
export const BADLANDS_PALETTE: readonly number[] = [
  0x3a8fb0, 0x6dbcc4, 0xb5dfcb, 0xfaf0cf, // the sky, from above to the horizon, and clouds
  0x5c2438, 0x98383a, 0xcb5b3c, 0xe99556, 0xf9d394, // the layers of rock
  0xa8708a, 0xcc9193, 0xe6b9a4, // mesas far away
  0x1c4a66, 0x2c7a8a, 0x7cc9bd, // the river
  0x3c4860, 0x74859a, 0xc7d3d8, // steel
  0xd98a1e, 0xffcf4a, // crane yellow
  0x2c6148, 0x66a05a, // cactus and green containers
  0x6a3a86, 0xb679c4, // tentacles
  0x2a1626, // outlines
];

function sky(c: PaintCanvas): void {
  for (let y = 0; y < SHORE; y++) for (let x = 0; x < SCENE_W; x++) c.shade(x, y, SKY, y / 78);
  // The sun, and long thin clouds.
  for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) {
    const d = Math.hypot(x, y);
    if (d <= 9) c.set(41 + x, 15 + y, SKY[3]);
    else if (d <= 11 && (x + y) % 2 === 0) c.set(41 + x, 15 + y, SKY[2]);
  }
  for (const [x0, y0, w] of [[62, 16, 44], [150, 9, 60], [208, 22, 44], [96, 27, 30], [0, 46, 22]]) for (let x = 0; x < w; x++) {
    const t = x / w, h = Math.sin(Math.PI * t) * (2 + noise((x0 + x) / 6, y0) * 4);
    for (let y = -Math.round(h); y <= 1; y++) c.set(x0 + x, y0 + y, y > 0 || (y > -1 && x % 3) ? SKY[2] : SKY[3]);
  }
}

/** Mesas are steep on top and run out into slopes of rubble. `h(x)` is the top line, the layers follow the height. */
function mesa(c: PaintCanvas, x0: number, x1: number, top: number, foot: number, seed: number, ramp: readonly number[]): void {
  const far = ramp === HAZE, cliff = (foot - top) * 0.62;
  for (let y = top; y <= foot; y++) {
    const d = y - top, slope = d < cliff ? d * 0.1 : cliff * 0.1 + (d - cliff) * 1.15;
    const ragL = (noise(y / 3, seed) - 0.5) * 4, ragR = (noise(y / 3, seed + 7) - 0.5) * 4;
    const l = Math.round(x0 - slope + ragL), r = Math.round(x1 + slope + ragR);
    for (let x = l; x <= r; x++) {
      if (!far && (x === l || x === r || d === 0)) { c.set(x, y, DARK); continue; }
      // Layers bend a little. Each has a brightness of its own.
      const layer = Math.floor((d + (noise(x / 24, seed) - 0.5) * 5) / (far ? 5 : 3.5));
      const stripe = [0.15, 0.75, 0.4, 1, 0.3, 0.6, 0, 0.85][(layer * 3 + seed) % 8 < 0 ? 0 : (layer * 3 + seed) % 8];
      const gully = noise(x / (far ? 5 : 3.5) + seed, d < cliff ? y / 40 : y / 9);
      const t = (x - l) / Math.max(1, r - l);
      let v = 0.22 + stripe * 0.56 + (gully - 0.5) * 0.3 + (t < 0.6 ? 0.12 : -0.2);
      if (d < 3) v = t < 0.6 ? 1 : 0.7;
      if (d > cliff) v = v * 0.55 + 0.2;
      c.shade(x, y, ramp, v);
    }
  }
}

function river(c: PaintCanvas): void {
  for (let y = 76; y < SHORE; y++) for (let x = 0; x < 152; x++) c.shade(x, y, WATER, 0.32 + (noise(x / 9, y / 1.4) - 0.5) * 0.9 + (y < 79 ? 0.35 : 0));
  // The quay: a wall with fenders, and its bright edge.
  for (let x = 0; x < SCENE_W; x++) {
    const edge = x < 110 ? SHORE - 1 : 80;
    for (let y = edge; y < SHORE + 3; y++) c.set(x, y, y === edge ? STEEL[2] : y === edge + 1 ? STEEL[1] : x % 14 < 3 ? DARK : STEEL[0]);
  }
}

const BOXES: [number, number][] = [[ROCK[1], ROCK[2]], [GREEN[0], GREEN[1]], [WATER[0], WATER[1]], [YELLOW[0], YELLOW[1]], [STEEL[1], STEEL[2]], [KRAKEN[0], KRAKEN[1]]];
/** A container seen from the side: 17 by 7 with ribs, a lit top edge and a dark frame. */
function box(c: PaintCanvas, x0: number, y0: number, colour: number, w = 17): void {
  const [dark, light] = BOXES[colour];
  c.rect(x0, y0, w, 7, DARK);
  for (let y = 1; y < 6; y++) for (let x = 1; x < w - 1; x++) c.set(x0 + x, y0 + y, y === 1 || x % 3 !== 0 ? light : dark);
  for (let x = 1; x < w - 1; x++) c.set(x0 + x, y0 + 5, dark);
}

function ship(c: PaintCanvas): void {
  const stacks = [3, 4, 3, 4];
  stacks.forEach((n, s) => { for (let k = 0; k < n; k++) box(c, 21 + s * 17, 69 - (k + 1) * 6, (s * 2 + k * 5 + (k >> 1)) % 6); });
  // The bridge at the stern.
  c.rect(4, 40, 15, 30, DARK);
  c.rect(5, 41, 13, 28, STEEL[2]);
  c.rect(14, 41, 4, 28, STEEL[1]);
  for (const y of [44, 51, 58]) { c.rect(6, y, 11, 3, WATER[0]); c.rect(7, y, 2, 1, WATER[2]); }
  c.rect(7, 33, 6, 8, DARK);
  c.rect(8, 34, 4, 6, ROCK[2]);
  c.rect(8, 35, 4, 2, SKY[3]);
  for (let y = 0; y < 16; y++) {
    const l = Math.max(0, Math.round(1 + y * 0.35)), r = Math.round(101 - y * 0.75 - (y > 3 ? 1 : 0));
    for (let x = l; x <= r; x++) c.set(x, 69 + y, x === l || x === r || y === 0 ? DARK : y < 3 ? SKY[3] : y > 11 ? ROCK[1] : x % 23 === 0 ? STEEL[0] : y < 6 ? STEEL[1] : STEEL[0]);
  }
  c.rect(90, 74, 2, 4, YELLOW[1]);
}

/** A beam with diagonal bars. */
function girder(c: PaintCanvas, x0: number, y0: number, w: number, h: number): void {
  c.rect(x0 - 1, y0 - 1, w + 2, h + 2, DARK);
  const along = w > h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = along ? x : y, s = along ? y : x, n = along ? h : w, rim = s === 0 || s === n - 1, bar = (t % (2 * n) < n ? t % n : n - 1 - (t % n)) === s;
    c.set(x0 + x, y0 + y, rim ? (s === 0 ? YELLOW[1] : YELLOW[0]) : bar ? YELLOW[1] : DARK);
  }
}

const CRANE = { left: 112, right: 138, beam: 27 };
function crane(c: PaintCanvas): void {
  const { left, right, beam } = CRANE;
  // Ropes from the peak to both ends of the beam.
  for (const [x1, y1] of [[58, beam], [155, beam]]) for (let t = 0; t <= 100; t++) c.set(Math.round(125 + ((x1 - 125) * t) / 100), Math.round(8 + ((y1 - 8) * t) / 100), DARK);
  girder(c, left, beam + 5, 5, 76 - beam);
  girder(c, right, beam + 5, 5, 76 - beam);
  girder(c, left + 5, 54, right - left - 5, 4);
  girder(c, 122, 8, 5, beam - 8);
  girder(c, 54, beam, 104, 5);
  // The cabin with its window, and the wheels on the rail.
  c.rect(117, beam + 6, 12, 10, DARK);
  c.rect(118, beam + 7, 10, 8, SKY[3]);
  c.rect(119, beam + 9, 5, 4, WATER[1]);
  c.rect(119, beam + 9, 2, 1, WATER[2]);
  for (const x of [left - 2, right - 2]) { c.rect(x, 80, 9, 4, DARK); c.rect(x + 1, 81, 2, 2, STEEL[2]); c.rect(x + 6, 81, 2, 2, STEEL[2]); }
}

function ground(c: PaintCanvas): void {
  for (let y = SHORE + 2; y < SCENE_H; y++) for (let x = 0; x < SCENE_W; x++) {
    const t = (y - SHORE) / (SCENE_H - SHORE), sx = (x - 128) / (0.5 + t * 1.1), sy = Math.sqrt(t) * 60;
    // Dried mud: plates with dark cracks that grow towards the front.
    const wx = sx / 15 + (noise(sx / 8, sy / 6) - 0.5) * 1.1, wy = sy / 7 + (noise(sx / 9 + 40, sy / 6) - 0.5) * 1.1, odd = Math.floor(wy) % 2 ? 0.5 : 0;
    const fx = Math.abs(((wx + odd) % 1 + 1) % 1 - 0.5), fy = Math.abs((wy % 1 + 1) % 1 - 0.5), crack = Math.max(fx, fy) > 0.46;
    const plate = noise(Math.floor(wx + odd) * 3.7, Math.floor(wy) * 5.1);
    c.shade(x, y, ROCK, crack ? 0.3 : 0.56 + (plate - 0.5) * 0.3 + (noise(x / 2, y / 2) - 0.5) * 0.18 + (fy > 0.36 && !crack && wy % 1 < 0.5 ? 0.1 : 0));
  }
}

function cactus(c: PaintCanvas, x0: number, foot: number, h: number): void {
  const limb = (x: number, y: number, w: number, hh: number) => {
    c.rect(x - 1, y - 1, w + 2, hh + 1, DARK);
    for (let i = 0; i < w; i++) c.rect(x + i, y, 1, hh, i < w / 2 && i % 2 === 0 ? GREEN[1] : GREEN[0]);
  };
  limb(x0 - 6, foot - h * 0.7 | 0, 3, h * 0.3 | 0);
  limb(x0 + 7, foot - h * 0.85 | 0, 3, h * 0.35 | 0);
  limb(x0 - 6, (foot - h * 0.42) | 0, 7, 3);
  limb(x0 + 3, (foot - h * 0.52) | 0, 7, 3);
  limb(x0, foot - h, 4, h);
  c.rect(x0 - 6, (foot - h * 0.5) | 0, 3, 4, GREEN[1]);
  c.rect(x0 + 1, foot - h - 2, 2, 2, KRAKEN[1]);
}

/** A round slab of layered rock. */
function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = -ry - 1; y <= ry + 8; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 6) / ry), px = cx + x, py = cy + y;
    if (top <= 1) {
      if (top > 0.93) c.set(px, py, ROCK[4]);
      else if (top > 0.68 && top < 0.78) c.set(px, py, x < 0 ? WATER[1] : WATER[0]);
      else c.shade(px, py, ROCK, 0.86 - x / (rx * 7) + (noise(px / 5, py / 2) - 0.5) * 0.35);
    } else if (side <= 1) {
      const d = y - Math.sqrt(Math.max(0, 1 - (x / rx) ** 2)) * ry;
      c.set(px, py, d < 2 ? ROCK[x < 0 ? 3 : 2] : d < 4 ? ROCK[1] : ROCK[0]);
    } else if (Math.hypot(x / (rx + 1), (y - 6) / (ry + 1)) <= 1) c.set(px, py, DARK);
  }
}

/** An arm that tapers and rolls up at its tip, with pale suckers on the inner side. It ends at the water line. */
function tentacle(c: PaintCanvas, x0: number, foot: number, h: number, thick: number, sway: number): void {
  // Walk along the arm: first up with a slight bend, then ever tighter to the left.
  const spine: [number, number, number, number][] = [];
  let x = x0, y = foot + 3, a = -1.35 + sway * 0.05;
  const steps = Math.round(h * 1.9);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    spine.push([x, y, thick * (1 - t * 0.8), a]);
    a += t < 0.5 ? -0.012 - sway * 0.004 : -(0.03 + (t - 0.5) * 0.5) * (24 / h);
    x += Math.cos(a);
    y += Math.sin(a);
  }
  const dab = (px: number, py: number, r: number, colour: (i: number, j: number) => number) => {
    for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) if (Math.hypot(i, j) <= r && py + j < foot) c.set(Math.round(px + i), Math.round(py + j), colour(i, j));
  };
  for (const [px, py, r] of spine) dab(px, py, r + 1, () => DARK);
  spine.forEach(([px, py, r, dir], k) => {
    dab(px, py, r, (i, j) => (i * Math.sin(dir) - j * Math.cos(dir) > -r * 0.2 ? KRAKEN[1] : KRAKEN[0]));
    if (k % 5 === 3 && r > 1.3) dab(px + Math.sin(dir) * r * 0.6, py - Math.cos(dir) * r * 0.6, 0.7, () => ROCK[4]);
  });
  for (let i = -Math.round(thick) - 3; i <= thick + 3; i++) if ((i + sway + 20) % 3) c.set(x0 + i, foot, WATER[2]);
}

/** What moves: the load of the crane, the arms in the water, glints, smoke and birds. */
function moving(c: PaintCanvas, f: number): void {
  const swing = [0, 1, 2, 1][f], { beam } = CRANE;
  const hook = 84, load = 34 + swing * 2;
  c.rect(hook - 5, beam + 5, 11, 4, DARK);
  c.rect(hook - 4, beam + 6, 9, 2, STEEL[2]);
  for (const x of [hook - 4, hook + 4]) c.rect(x, beam + 9, 1, load - beam - 9, DARK);
  c.rect(hook - 9, load - 2, 19, 2, YELLOW[0]);
  box(c, hook - 10, load, 0, 21);
  tentacle(c, 106, 87, 29, 3.6, swing - 1);
  tentacle(c, 96, 90, 13, 2.4, 1 - swing);
  for (const [k, [x, y]] of [[4, 87], [30, 89], [62, 87], [86, 90], [98, 82], [20, 88], [75, 88]].entries()) c.rect(x + ((f + k) % 4) * 2, y, 4 - ((f + k) % 2), 1, WATER[2]);
  // Smoke from the funnel rises two pixels per frame and repeats after eight.
  for (let p = 0; p < 3; p++) {
    const up = p * 8 + f * 2, r = 1.5 + up * 0.1;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) if (Math.hypot(i, j) <= r && (up < 14 || (i + j + up) % 2 === 0)) c.set(Math.round(10 + up * 0.35 + i), 30 - up + j, i < 0 ? SKY[3] : STEEL[2]);
  }
  // Two birds beat their wings; they sail on a small circle.
  for (const [k, [x, y]] of [[204, 15], [221, 22]].entries()) {
    const turn = ((f + k) * Math.PI) / 2, bx = Math.round(x + Math.cos(turn) * 3), by = Math.round(y + Math.sin(turn)), up = (f + k) % 2;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, -up], [2, -up], [-2, 1 - 2 * up], [3, 1 - 2 * up], [-3, 1 - 2 * up], [4, 1 - 2 * up]]) c.set(bx + dx, by + dy, DARK);
  }
}

let still: Uint8Array | undefined;

export function paintBadlands(frame: number): Uint8Array {
  if (!still) {
    const c = new PaintCanvas();
    sky(c);
    for (const [l, r, top, seed] of [[-10, 34, 50, 2], [60, 92, 44, 5], [118, 150, 50, 8], [206, 262, 42, 12]]) mesa(c, l, r, top, 84, seed, HAZE);
    mesa(c, 158, 176, 21, 90, 21, ROCK);
    mesa(c, 190, 244, 33, 91, 33, ROCK);
    for (let y = 80; y < SHORE; y++) for (let x = 140; x < SCENE_W; x++) c.shade(x, y, ROCK, 0.62 + (noise(x / 6, y / 2) - 0.5) * 0.5);
    river(c);
    ship(c);
    ground(c);
    crane(c);
    for (const [x, y, k] of [[147, 77, 1], [147, 71, 3], [150, 65, 5]]) box(c, x, y, k);
    platform(c, 188, 86, 42, 9);
    platform(c, 66, 132, 52, 10);
    cactus(c, 243, 128, 27);
    cactus(c, 136, 112, 14);
    still = c.px;
  }
  const c = new PaintCanvas();
  c.px.set(still);
  moving(c, frame % BADLANDS_FRAMES);
  return c.px;
}

export const BADLANDS_SCENE: PaintedScene = { frames: BADLANDS_FRAMES, palette: BADLANDS_PALETTE, paint: paintBadlands };
