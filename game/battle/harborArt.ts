/**
 * Message Harbor battle backdrop: a trading port at sunrise. A freighter stacked with mail containers lies at the quay, a
 * gantry crane lowers a crate, and a conveyor carries parcels along the water's edge without ever stopping.
 * Pure and deterministic: `paintHarbor(frame)` returns 256×144 palette indices. The four frames loop seamlessly.
 * Light: the low sun behind the left of the ship, so edges that face left are warm.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const HARBOR_FRAMES = 4;
const HORIZON = 62, QUAY = 98, SUN_X = 40, CRANE_X = 208;

// Dark to light within each ramp: 24 colours.
const SKY = [0, 1, 2, 3, 4];
const SEA = [5, 6, 7, 8];
const STEEL = [9, 10, 11, 12];
const RED = [13, 14, 15];
const TEAL = [16, 17, 18];
const WOOD = [19, 20, 21, 22];
const PAPER = 23;
export const HARBOR_PALETTE: readonly number[] = [
  0x5b7fb8, 0x8fa8cf, 0xd6b7c0, 0xf7c89b, 0xfff0c2, // morning sky
  0x17324f, 0x265a78, 0x4a8ea0, 0xf3c795, // sea, and the sun on it
  0x1c1f33, 0x3b435e, 0x6b7690, 0xa9b3c1, // steel and haze
  0x6a2333, 0xb5403c, 0xe8794f, // red paint
  0x174a50, 0x2b8279, 0x6cc3a0, // green paint
  0x3a2430, 0x74473a, 0xb07b4c, 0xe2b777, // wood and sand
  0xfff8e4,
];

function sky(c: PaintCanvas): void {
  for (let y = 0; y <= HORIZON; y++) for (let x = 0; x < SCENE_W; x++) {
    const sun = Math.hypot((x - SUN_X) / 1.5, y - (HORIZON - 12));
    c.shade(x, y, SKY, (y / HORIZON) * 0.66 + Math.max(0, 0.34 - sun / 210));
    if (Math.hypot(x - SUN_X, y - (HORIZON - 12)) < 9) c.set(x, y, PAPER);
    // Long flat clouds, lit from below.
    const bank = noise(x / 34 + 4, y / 5) * 0.65 + noise(x / 11, y / 2.6 + 9) * 0.35;
    if (y < HORIZON - 14 && bank > 0.63) c.shade(x, y, [SKY[1], SKY[2], SKY[3], SKY[4]], 0.35 + (bank - 0.63) * 3 + (y / HORIZON) * 0.35);
  }
}

/** The town across the bay: hazy blocks, a church and a hill. */
function town(c: PaintCanvas): void {
  for (let x = 0; x < SCENE_W; x++) {
    const hill = Math.round(7 + 9 * Math.exp(-(((x - 150) / 46) ** 2)) + noise(x / 9, 3) * 4);
    for (let i = 0; i < hill; i++) c.shade(x, HORIZON - i, [SKY[1], SKY[2]], 0.5 + (i / hill) * 0.4);
  }
  for (let x = 70; x < SCENE_W; ) {
    const w = 5 + Math.floor(noise(x, 1) * 8), h = 6 + Math.floor(noise(x, 7) * 12);
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) {
      const window = i % 3 === 1 && j % 4 === 2 && noise(x + i, j) > 0.4;
      c.set(x + i, HORIZON - j, window ? SKY[4] : i === 0 ? STEEL[3] : STEEL[2]);
    }
    for (let i = 0; i <= w / 2; i++) c.rect(x + i, HORIZON - h - i, w - 2 * i, 1, RED[1]);
    x += w + 1 + Math.floor(noise(x, 12) * 5);
  }
  for (let i = 0; i < 27; i++) c.rect(168, HORIZON - i, 5, 1, STEEL[2]);
  for (let i = 0; i < 9; i++) c.rect(168 + Math.ceil(i / 4), HORIZON - 27 - i, 5 - 2 * Math.ceil(i / 4), 1, TEAL[1]);
}

function sea(c: PaintCanvas, frame: number): void {
  const slide = [0, 1, 2, 1][frame % HARBOR_FRAMES];
  for (let y = HORIZON + 1; y < QUAY + 4; y++) for (let x = 0; x < SCENE_W; x++) {
    const near = (y - HORIZON) / (QUAY - HORIZON);
    c.shade(x, y, SEA.slice(0, 3), 0.95 - near * 0.75 + (noise(x / 13, y / 2) - 0.5) * 0.25);
    const wave = noise((x + slide * 2) / (5 + near * 9), y * 1.9);
    if (wave > 0.8) c.set(x, y, SEA[2]);
    // The sun's path, broken up by the waves.
    if (Math.abs(x - SUN_X) < 5 + near * 13 && noise((x + slide * 3) / 5, y * 2.3) > 0.5) c.set(x, y, wave > 0.55 ? SKY[4] : SEA[3]);
  }
}

/** A container with ribs and a painted letter on its side. */
function container(c: PaintCanvas, x: number, y: number, ramp: readonly number[], letter: boolean): void {
  c.rect(x, y, 17, 9, STEEL[0]);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 16; i++) c.set(x + i, y + j, j === 0 || i === 0 ? ramp[2] : i % 3 === 2 ? ramp[0] : ramp[1]);
  if (!letter) return;
  c.rect(x + 4, y + 2, 9, 5, PAPER);
  for (let i = 0; i < 5; i++) {
    c.set(x + 4 + i, y + 2 + Math.floor(i * 0.7), ramp[0]);
    c.set(x + 12 - i, y + 2 + Math.floor(i * 0.7), ramp[0]);
  }
}

function freighter(c: PaintCanvas, frame: number): void {
  const bob = frame % HARBOR_FRAMES === 2 ? 1 : 0, deck = 68 + bob, bow = 58, stern = 176;
  // Hull: a raked bow on the left, a red band along the waterline.
  for (let j = 0; j < 19; j++) for (let x = bow + Math.round(j * 0.55); x < stern - Math.round(j * 0.2); x++) {
    const edge = x < bow + Math.round(j * 0.55) + 2;
    c.shade(x, deck + j, j > 13 ? RED : STEEL, edge ? 1 : j === 0 ? 0.95 : 0.42 - j / 60 + (x % 22 === 0 ? -0.25 : 0) + (noise(x / 6, j / 3) - 0.5) * 0.12);
  }
  // The raised bow, leaning out over the water, with an anchor.
  for (let j = 1; j <= 6; j++) for (let x = bow - Math.round(j * 0.55); x < bow + 13; x++) c.set(x, deck - j, j === 6 || x < bow - Math.round(j * 0.55) + 2 ? STEEL[3] : STEEL[1]);
  c.rect(bow + 9, deck + 3, 1, 5, STEEL[3]);
  c.rect(bow + 7, deck + 7, 5, 1, STEEL[3]);
  // Containers, stacked by rows.
  const stack = [3, 2, 3, 3];
  stack.forEach((high, col) => {
    for (let k = 0; k < high; k++) {
      const n = col * 3 + k;
      container(c, 76 + col * 18, deck - 9 * (k + 1), [RED, TEAL, WOOD.slice(1), TEAL, RED][n % 5], n % 2 === 0);
    }
  });
  // Bridge and funnel, with smoke that drifts one step per frame.
  c.rect(151, deck - 24, 19, 24, STEEL[0]);
  for (let j = 0; j < 23; j++) for (let i = 0; i < 17; i++) c.set(152 + i, deck - 23 + j, i < 2 ? PAPER : j % 7 === 6 ? STEEL[2] : STEEL[3]);
  for (const j of [2, 9, 16]) for (let i = 0; i < 4; i++) c.rect(154 + i * 4, deck - 23 + j, 2, 3, j === 2 ? SEA[0] : i % 2 ? SKY[4] : SEA[1]);
  c.rect(160, deck - 34, 7, 11, RED[1]);
  c.rect(160, deck - 34, 2, 11, RED[2]);
  c.rect(160, deck - 32, 7, 2, PAPER);
  for (let p = 0; p < 4; p++) {
    const age = p + (frame % HARBOR_FRAMES) / HARBOR_FRAMES, r = 1.5 + age * 1.1;
    const px = 164 + age * 6, py = deck - 38 - age * 4;
    for (let y = -5; y <= 5; y++) for (let x = -6; x <= 6; x++) {
      if (Math.hypot(x, y * 1.3) < r && (age < 2 || (Math.round(px + x) + Math.round(py + y)) % 2 === 0)) c.set(Math.round(px + x), Math.round(py + y), y > 0 ? SKY[2] : SKY[3]);
    }
  }
}

/** The gantry crane. Its crate goes down and up again over the four frames. */
function crane(c: PaintCanvas, frame: number): void {
  const beam = 20, foot = QUAY + 3;
  const post = (x0: number, y0: number, x1: number, y1: number, w: number, k: number) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) c.rect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), w, 1, k);
  };
  for (const [x, dark] of [[CRANE_X - 12, false], [CRANE_X + 20, true]] as const) {
    for (let y = beam; y < foot; y++) {
      c.rect(x, y, 5, 1, RED[1]);
      c.set(x, y, dark ? RED[1] : RED[2]);
      c.set(x + 4, y, RED[0]);
    }
  }
  for (let k = 0; k < 2; k++) {
    post(CRANE_X - 8, 30 + k * 22, CRANE_X + 20, 50 + k * 22, 2, RED[0]);
    c.rect(CRANE_X - 8, 50 + k * 22, 28, 2, RED[1]);
  }
  c.rect(146, beam - 1, 100, 1, RED[2]);
  c.rect(146, beam, 100, 4, RED[1]);
  c.rect(146, beam + 4, 100, 1, RED[0]);
  for (let x = 150; x < 246; x += 8) c.rect(x, beam + 1, 3, 2, RED[0]);
  post(CRANE_X + 4, 4, 150, beam - 1, 1, STEEL[1]);
  post(CRANE_X + 4, 4, 244, beam - 1, 1, STEEL[1]);
  c.rect(CRANE_X + 1, 4, 6, beam - 4, RED[1]);
  c.rect(CRANE_X + 1, 4, 1, beam - 4, RED[2]);
  // Cab, trolley, cables and the crate.
  c.rect(CRANE_X - 22, beam + 5, 9, 8, STEEL[0]);
  c.rect(CRANE_X - 21, beam + 6, 6, 5, SKY[4]);
  const drop = 13 + [0, 4, 8, 4][frame % HARBOR_FRAMES], tx = 173;
  c.rect(tx, beam + 5, 12, 3, STEEL[0]);
  for (const x of [tx + 1, tx + 10]) c.rect(x, beam + 8, 1, drop - 8, STEEL[0]);
  container(c, tx - 2, beam + drop, WOOD.slice(1), true);
}

/** The quay wall, its planks, and the platforms for the fighters. */
function quay(c: PaintCanvas): void {
  for (let y = QUAY; y < SCENE_H; y++) for (let x = 0; x < SCENE_W; x++) {
    const depth = (y - QUAY) / (SCENE_H - QUAY);
    const row = Math.floor(Math.sqrt(depth) * 7), seam = Math.floor(Math.sqrt((y - 1 - QUAY < 0 ? 0 : y - 1 - QUAY) / (SCENE_H - QUAY)) * 7) !== row;
    const end = (x + row * 37) % 61 === 0;
    c.shade(x, y, WOOD, seam || end ? 0.12 : 0.62 - depth * 0.2 + (noise(x / 19, y * 1.3 + row * 5) - 0.5) * 0.42 - x / 1500);
  }
}

function platform(c: PaintCanvas, cx: number, cy: number, rx: number, ry: number): void {
  for (let y = -ry - 1; y <= ry + 7; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 6) / ry);
    if (top <= 1) {
      // A coil of rope around a deck of pale boards.
      if (top > 0.86) c.shade(cx + x, cy + y, WOOD.slice(1), ((x + y * 2 + 200) % 5 < 2 ? 0.4 : 0.95) - y / (ry * 6));
      else c.shade(cx + x, cy + y, STEEL.slice(1), ((x + 120) % 13 === 0 ? 0.2 : 0.72) - x / (rx * 5) + (noise(x / 9, y) - 0.5) * 0.2);
    } else if (side <= 1) c.shade(cx + x, cy + y, WOOD, (x + 60) % 9 === 0 ? 0 : 0.42 - x / (rx * 4));
    else if (Math.hypot(x / (rx + 1), (y - 6) / (ry + 1)) <= 1) c.set(cx + x, cy + y, WOOD[0]);
  }
}

/** Parcels and letters take turns. The pattern repeats every 32 pixels and moves 8 per frame, so frame 4 equals frame 0. */
function conveyor(c: PaintCanvas, frame: number): void {
  const y = QUAY - 1, shift = (frame % HARBOR_FRAMES) * 8;
  for (let x = 16; x < SCENE_W; x += 32) {
    c.rect(x, y + 6, 3, 8, STEEL[1]);
    c.rect(x, y + 6, 1, 8, STEEL[2]);
  }
  c.rect(0, y, SCENE_W, 7, STEEL[0]);
  c.rect(0, y + 1, SCENE_W, 1, STEEL[2]);
  for (let x = -8; x < SCENE_W; x += 8) {
    c.rect(x + 2, y + 3, 4, 3, STEEL[2]);
    c.set(x + 2 + (frame % 4), y + 4, STEEL[0]);
  }
  for (let n = -2; n < 17; n++) {
    const x = n * 16 + shift;
    if (n % 2 === 0) {
      c.rect(x, y - 8, 13, 9, WOOD[0]);
      c.rect(x + 1, y - 7, 11, 7, WOOD[2]);
      c.rect(x + 1, y - 7, 11, 1, WOOD[3]);
      c.rect(x + 1, y - 7, 1, 7, WOOD[3]);
      c.rect(x + 6, y - 7, 2, 7, PAPER);
    } else {
      c.rect(x, y - 8, 13, 9, STEEL[0]);
      c.rect(x + 1, y - 7, 11, 7, PAPER);
      for (let i = 0; i < 6; i++) {
        c.set(x + 1 + i, y - 7 + Math.floor(i * 0.7), STEEL[2]);
        c.set(x + 11 - i, y - 7 + Math.floor(i * 0.7), STEEL[2]);
      }
      c.rect(x + 6, y - 4, 2, 2, RED[1]);
    }
  }
}

let still: Uint8Array | undefined;

export function paintHarbor(frame: number): Uint8Array {
  if (!still) {
    const back = new PaintCanvas();
    sky(back);
    town(back);
    still = back.px;
  }
  const c = new PaintCanvas();
  c.px.set(still);
  sea(c, frame);
  freighter(c, frame);
  quay(c);
  crane(c, frame);
  conveyor(c, frame);
  platform(c, 188, 86, 42, 9);
  platform(c, 66, 132, 52, 11);
  return c.px;
}

export const HARBOR_SCENE: PaintedScene = { frames: HARBOR_FRAMES, palette: HARBOR_PALETTE, paint: paintHarbor };
