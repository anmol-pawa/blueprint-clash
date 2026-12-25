/**
 * Replication Mirrors battle backdrop: a lighthouse on a still mountain lake at night, and tall mirrors on the shore
 * that show it a moment late. The beacon turns through four frames; each mirror is one or two frames behind it.
 * Pure and deterministic: `paintMirrors(frame)` returns 256×144 palette indices.
 * Light: the aurora from above and the warm beacon. The lake is a real reflection of the painted sky.
 */
import { PaintCanvas, SCENE_H, SCENE_W, noise, type PaintedScene } from "./paint";

export const MIRRORS_FRAMES = 4;
const HORIZON = 66, SHORE = 104, TOWER_X = 126;

// Dark to light: 22 colours.
const SKY = [0, 1, 2, 3];
const AURORA = [2, 4, 5, 6];
const SNOW = [7, 8, 9, 10, 11];
const STONE = [12, 13, 14, 15];
const GOLD = [16, 17, 18, 19];
const LAMP = 20;
const PINE = 21;
export const MIRRORS_PALETTE: readonly number[] = [
  0x0e1233, 0x1a2354, 0x2a3b78, 0x44599a, // night sky
  0x2c7f8c, 0x55c9a4, 0xb9f5cf, // aurora
  0x1a1f45, 0x35416f, 0x62759f, 0xa3b7da, 0xe9f3ff, // rock and snow
  0x241d36, 0x4a3f5c, 0x7b6d86, 0xb9abb6, // stone
  0x4b2c2a, 0x93602f, 0xd9a748, 0xffe9a6, // gold and lamplight
  0xff9b4d, 0x16324a,
];
/** Each colour as the dark water shows it. */
const IN_WATER = [0, 0, 1, 2, 2, 4, 5, 0, 7, 8, 9, 10, 12, 12, 13, 14, 12, 16, 17, 18, 17, 0];

function sky(c: PaintCanvas): void {
  for (let y = 0; y <= HORIZON; y++) for (let x = 0; x < SCENE_W; x++) {
    c.shade(x, y, SKY, 0.12 + (y / HORIZON) * 0.72);
    // Two curtains of light: a bright lower hem, fading upwards in vertical rays.
    for (const [seed, base, tall] of [[3, 34, 27], [17, 20, 17]]) {
      const hem = base + Math.sin(x / 31 + seed) * 7 + (noise(x / 17, seed) - 0.5) * 9;
      const up = (hem - y) / tall;
      const glow = up < 0 ? 1 + up * 9 : 1 - up;
      const ray = 0.55 + noise(x / 3.2 + seed, seed) * 0.6;
      const v = glow * ray * (0.55 + noise(x / 45, seed + 5) * 0.6);
      if (v > 0.3) c.shade(x, y, AURORA, v * 0.95);
    }
  }
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(noise(i * 7.3, 2.2) * 331) % SCENE_W, y = Math.floor(noise(i * 3.7, 9.1) * 44);
    if (c.px[y * SCENE_W + x] <= 2) c.set(x, y, i % 5 ? SNOW[3] : SNOW[4]);
  }
}

/** Snowy peaks. Slopes that face the middle of the sky catch the light. */
function mountains(c: PaintCanvas): void {
  const range = (peaks: readonly (readonly [number, number, number])[], far: boolean) => {
    for (let x = 0; x < SCENE_W; x++) {
      let top = 0, side = 0;
      for (const [px, h, w] of peaks) {
        const jag = (noise(x / 4, px) - 0.5) * 5 + (noise(x / 11, px + 3) - 0.5) * 7;
        const v = h * (1 - Math.abs(x - px) / w) + jag;
        if (v > top) {
          top = v;
          side = x + (noise(x / 5, px + 9) - 0.5) * 8 < px ? -1 : 1;
        }
      }
      for (let i = 0; i <= Math.round(top); i++) {
        const y = HORIZON - i, lit = (x < TOWER_X ? 1 : -1) * side > 0;
        const snow = i > top * 0.42 + (noise(x / 3, y / 5) - 0.5) * 16;
        const grain = (noise(x / 3 + y / 4, y / 6) - 0.5) * 0.3;
        if (far) c.shade(x, y, [SKY[2], SKY[3], SNOW[2]], (snow ? 0.65 : 0.2) + (lit ? 0.25 : -0.1) + grain);
        else c.shade(x, y, SNOW, (snow ? 0.62 : 0.2) + (lit ? 0.24 : -0.14) + grain);
      }
    }
  };
  range([[94, 26, 46], [152, 30, 50]], true);
  range([[10, 38, 58], [58, 27, 40], [206, 34, 52], [250, 43, 50]], false);
  // A line of pines along the water.
  for (let x = 0; x < SCENE_W; x++) if (Math.abs(x - TOWER_X) > 26) {
    const h = 2 + ((x * 7) % 5) + Math.round(noise(x / 9, 40) * 4) - (Math.abs(x - TOWER_X) < 40 ? 3 : 0);
    for (let i = 0; i < h; i++) c.set(x, HORIZON - i, PINE);
  }
}

/** The lighthouse. `turn` is where the lamp points: 0 left, 1 at us, 2 right, 3 away. */
function lighthouse(c: PaintCanvas, x: number, base: number, h: number, turn: number): void {
  const w = Math.max(2, Math.round(h / 9));
  if (turn === 0 || turn === 2) {
    const dir = turn === 0 ? -1 : 1, lamp = base - h + Math.round(h * 0.1);
    for (let i = w + 1; i < h * 1.7; i++) for (let j = -Math.round(i * 0.09); j <= Math.round(i * 0.09); j++) {
      const fade = 1 - i / (h * 1.7);
      const px = x + dir * i, py = lamp + j - Math.round(i * 0.08);
      if (fade > 0.6 || (fade > 0.3 ? (px + py) % 2 === 0 : px % 2 === 0 && py % 2 === 0)) c.set(px, py, fade > 0.45 ? GOLD[3] : GOLD[2]);
    }
  }
  for (let i = 0; i < Math.round(h * 0.76); i++) {
    const half = Math.round(w * (1.35 - 0.45 * (i / h)));
    const band = Math.floor(i / Math.max(3, h / 7)) % 2 === 1;
    for (let u = -half - 1; u <= half + 1; u++) {
      const edge = Math.abs(u) === half + 1;
      c.shade(x + u, base - i, band ? [STONE[0], STONE[1], STONE[2]] : [STONE[1], STONE[2], STONE[3], SNOW[4]], edge ? 0 : 0.72 - (u / (half + 1)) * 0.45);
      if (edge) c.set(x + u, base - i, STONE[0]);
    }
  }
  const deck = base - Math.round(h * 0.76);
  c.rect(x - w - 2, deck, 2 * w + 5, 2, STONE[0]);
  c.rect(x - w - 2, deck, 2 * w + 5, 1, GOLD[2]);
  const room = Math.max(3, Math.round(h * 0.13));
  c.rect(x - w + 1, deck - room, 2 * w - 1, room, turn === 3 ? GOLD[1] : LAMP);
  c.rect(x - Math.max(0, w - 3), deck - room + 1, 2 * Math.max(0, w - 3) + 1, room - 1, turn === 3 ? GOLD[2] : GOLD[3]);
  for (let i = 0; i <= w; i++) c.rect(x - w + i, deck - room - 1 - i, 2 * (w - i) + 1, 1, i === 0 ? STONE[0] : GOLD[i % 2]);
  if (turn === 1) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0], [0, 1], [0, -1], [0, 2], [0, -2], [w + 2, 0], [-w - 2, 0], [w + 4, 0], [-w - 4, 0]]) c.set(x + dx, deck - Math.ceil(room / 2) + dy, GOLD[3]);
}

function islet(c: PaintCanvas): void {
  for (let dx = -23; dx <= 23; dx++) {
    const top = Math.round(6 * (1 - (dx / 23) ** 2) * (0.75 + noise(dx / 4, 8) * 0.5));
    for (let i = 0; i <= top; i++) c.shade(TOWER_X + dx, HORIZON - i, SNOW, i >= top - 1 ? 0.95 - Math.abs(dx) / 60 : 0.25 + noise(dx / 3, i) * 0.3);
  }
}

interface Mirror { x: number; base: number; rx: number; ry: number; late: number }
const MIRRORS: readonly Mirror[] = [
  { x: 19, base: 113, rx: 13, ry: 27, late: 1 },
  { x: 239, base: 112, rx: 13, ry: 27, late: 2 },
];

/** A standing oval mirror in a gold frame. Its glass shows the lighthouse as it was `late` frames ago. */
function mirror(c: PaintCanvas, m: Mirror, frame: number, scene: Uint8Array): void {
  const cy = m.base - m.ry - 7;
  const glass = new PaintCanvas();
  glass.px.set(scene);
  lighthouse(glass, TOWER_X, HORIZON - 5, 36, (frame - m.late + 2 * MIRRORS_FRAMES) % MIRRORS_FRAMES);
  // Feet first, then the frame over them.
  for (const s of [-1, 1]) for (let i = 0; i < 12; i++) c.rect(m.x + s * (4 + Math.round(i * 0.55)), m.base - 11 + i, 2, 1, GOLD[i % 4 ? 1 : 0]);
  c.rect(m.x - 9, m.base - 2, 19, 1, GOLD[1]);
  for (let y = -m.ry - 4; y <= m.ry + 4; y++) for (let x = -m.rx - 4; x <= m.rx + 4; x++) {
    const inner = Math.hypot(x / m.rx, y / m.ry), outer = Math.hypot(x / (m.rx + 3), y / (m.ry + 3));
    if (inner <= 1) {
      const v = glass.px[(cy + y - (cy - 44)) * SCENE_W + TOWER_X + x];
      const glint = Math.abs(x + y * 0.55 + 6) < 1.1 && Math.abs(y) < m.ry * 0.62;
      c.set(m.x + x, cy + y, inner > 0.93 ? STONE[0] : glint && v <= 4 ? SNOW[3] : v);
    } else if (outer <= 1) {
      const bead = Math.floor(((Math.atan2(y, x) + 7) * 26) / Math.PI) % 3 === 0;
      c.shade(m.x + x, cy + y, GOLD, 0.62 - (x / m.rx) * 0.22 - (y / m.ry) * 0.3 + (bead ? 0.22 : -0.08));
    } else if (Math.hypot(x / (m.rx + 4), y / (m.ry + 4)) <= 1) c.set(m.x + x, cy + y, STONE[0]);
  }
  c.rect(m.x - 2, cy - m.ry - 7, 5, 4, STONE[0]);
  c.rect(m.x - 1, cy - m.ry - 6, 3, 2, AURORA[3]);
}

const edgeAt = (x: number) => SHORE + Math.round((noise(x / 22, 6) - 0.5) * 8);

function lake(c: PaintCanvas, frame: number): void {
  const slide = [0, 1, 2, 1][frame % MIRRORS_FRAMES];
  const above = c.px.slice();
  for (let y = HORIZON + 1; y < SHORE + 6; y++) for (let x = 0; x < SCENE_W; x++) {
    const near = (y - HORIZON) / (SHORE - HORIZON);
    // Still water: rows shift a little more the closer they are.
    const sway = Math.round((noise(slide * 0.6 + 3, y * 1.7) - 0.5) * (1 + near * 5));
    const from = Math.max(0, HORIZON - Math.round((y - HORIZON) * 1.45));
    const sx = Math.max(0, Math.min(SCENE_W - 1, x + sway));
    const streak = noise((x + slide * 3) / 16, y * 3.1) > 0.83;
    c.set(x, y, streak ? (near < 0.5 ? SKY[3] : AURORA[1]) : IN_WATER[above[from * SCENE_W + sx]]);
  }
}

/** The near shore: snow, two polished discs for the fighters, a few tufts and stones. */
function shore(c: PaintCanvas): void {
  for (let x = 0; x < SCENE_W; x++) for (let y = edgeAt(x) - 1; y < SCENE_H; y++) {
    const depth = (y - edgeAt(x)) / (SCENE_H - SHORE);
    if (depth < 0) c.set(x, y, SNOW[1]);
    else c.shade(x, y, SNOW.slice(1), 0.86 - depth * 0.42 + (noise(x / 15, y / 4) - 0.5) * 0.5 - (depth < 0.05 ? 0.25 : 0));
  }
  for (const [cx, cy, rx, ry] of [[188, 86, 42, 9], [66, 132, 52, 11]]) for (let y = -ry - 1; y <= ry + 7; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const top = Math.hypot(x / rx, y / ry), side = Math.hypot(x / rx, (y - 6) / ry);
    if (top <= 1) {
      const rim = top > 0.88, shine = Math.abs(((x + y * 3 + 200) % 34) - 8) < 4 && top < 0.8;
      if (rim) c.shade(cx + x, cy + y, GOLD, 0.72 - y / (ry * 3));
      else c.shade(cx + x, cy + y, [SKY[2], SKY[3], SNOW[2], SNOW[3]], (shine ? 0.82 : 0.42) - y / (ry * 5));
    } else if (side <= 1) c.shade(cx + x, cy + y, STONE, (x + 60) % 11 === 0 ? 0 : 0.5 - x / (rx * 4));
    else if (Math.hypot(x / (rx + 1), (y - 6) / (ry + 1)) <= 1) c.set(cx + x, cy + y, STONE[0]);
  }
  for (const [x, y] of [[134, 118], [148, 131], [206, 124], [226, 135], [172, 112]]) {
    c.rect(x, y, 6, 3, STONE[1]);
    c.rect(x + 1, y - 1, 4, 2, SNOW[4]);
    c.rect(x, y + 3, 7, 1, SNOW[1]);
  }
}

let still: { back: Uint8Array; front: Uint8Array } | undefined;

/** The unchanging parts, once. `front` is what covers the lake: 255 means see-through. */
function stillLayers(): { back: Uint8Array; front: Uint8Array } {
  if (still) return still;
  const back = new PaintCanvas();
  sky(back);
  mountains(back);
  islet(back);
  const front = new PaintCanvas();
  front.px.fill(255);
  shore(front);
  return (still = { back: back.px, front: front.px });
}

export function paintMirrors(frame: number): Uint8Array {
  const { back, front } = stillLayers();
  const c = new PaintCanvas();
  c.px.set(back);
  lighthouse(c, TOWER_X, HORIZON - 5, 36, frame % MIRRORS_FRAMES);
  lake(c, frame);
  front.forEach((v, i) => {
    if (v !== 255) c.px[i] = v;
  });
  for (const m of MIRRORS) mirror(c, m, frame, back);
  return c.px;
}

export const MIRRORS_SCENE: PaintedScene = { frames: MIRRORS_FRAMES, palette: MIRRORS_PALETTE, paint: paintMirrors };
