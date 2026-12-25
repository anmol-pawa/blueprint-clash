/**
 * Shared tools for painted battle backdrops: a palette-index canvas, ordered dithering and value noise.
 * Pure and deterministic (no DOM, no Pixi), so scenes can be tested in Node.
 */
export const SCENE_W = 256;
export const SCENE_H = 144;

/** A painted, looping backdrop: `paint(frame)` returns SCENE_W x SCENE_H palette indices. */
export interface PaintedScene {
  frames: number;
  palette: readonly number[];
  paint: (frame: number) => Uint8Array;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const clamp = (v: number) => Math.max(0, Math.min(1, v));

function hash(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise in 0..1. */
export function noise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - xi), v = s(y - yi);
  const top = hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u;
  const low = hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u;
  return top * (1 - v) + low * v;
}

export class PaintCanvas {
  readonly px = new Uint8Array(SCENE_W * SCENE_H);
  set(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < SCENE_W && y < SCENE_H) this.px[y * SCENE_W + x] = c;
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

/** One frame as RGBA pixels, ready for `ImageData`. */
export function sceneRGBA(scene: PaintedScene, frame: number): Uint8ClampedArray<ArrayBuffer> {
  const px = scene.paint(frame);
  const out = new Uint8ClampedArray(px.length * 4);
  px.forEach((v, i) => {
    const rgb = scene.palette[v];
    out.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], i * 4);
  });
  return out;
}
