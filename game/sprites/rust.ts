// Rust on an overdue creature (GDD §6): a pure recolour of its frames, so every sprite gets it without extra art.
import { type Frame, type SpriteDef, TRANSPARENT, bounds, hexToRgb } from "./pixel";

type Rgb = [number, number, number];
const RUST_RAMP = ["#4f2412", "#8c421c", "#c0672a", "#e39a50"] as const;
const DUST = "#d9ccb0";
/** Characters tried for the new palette entries; a sprite's own keys are skipped. */
const KEY_POOL = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const luma = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
/** Pulls a colour towards a dull brown-grey of the same brightness. */
const dull = (c: Rgb, by: number): Rgb => {
  const l = luma(c);
  const grey: Rgb = [Math.min(255, l * 1.05), l * 0.98, l * 0.86];
  return c.map((v, i) => v + (grey[i] - v) * by) as Rgb;
};

function hash(x: number, y: number): number {
  let h = Math.imul(x + 101, 374761393) ^ Math.imul(y + 57, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise with 7-pixel cells: gives blotches instead of static. */
function blotch(x: number, y: number): number {
  const cell = 7;
  const [gx, gy] = [Math.floor(x / cell), Math.floor(y / cell)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [tx, ty] = [ease(x / cell - gx), ease(y / cell - gy)];
  const top = hash(gx, gy) * (1 - tx) + hash(gx + 1, gy) * tx;
  const low = hash(gx, gy + 1) * (1 - tx) + hash(gx + 1, gy + 1) * tx;
  return top * (1 - ty) + low * ty;
}

/**
 * Level 1 (dusty): faded colours and dust on upward-facing edges. Level 2 (rusty): duller still, with rust blotches that
 * keep the original shading. Outlines and eye whites are never touched, so the silhouette and the face stay readable.
 * Blotches are anchored to the creature's bounding box, so they move with it instead of crawling over it.
 */
export function rusted(def: SpriteDef, level: 1 | 2): SpriteDef {
  const keys = [...KEY_POOL].filter((k) => !(k in def.palette) && k !== TRANSPARENT);
  const [dust, ...ramp] = keys.slice(0, 1 + RUST_RAMP.length);
  const palette: Record<string, string> = { [dust]: DUST };
  RUST_RAMP.forEach((c, i) => (palette[ramp[i]] = c));
  const lum: Record<string, number> = {};
  for (const [k, v] of Object.entries(def.palette)) {
    const rgb = hexToRgb(v) as Rgb;
    lum[k] = luma(rgb);
    palette[k] = lum[k] < 45 || lum[k] > 235 ? v : hex(dull(rgb, level === 1 ? 0.4 : 0.55));
  }
  const paintable = (c: string | undefined) => c !== undefined && c !== TRANSPARENT && lum[c] >= 45 && lum[c] <= 235;
  const weather = (frame: Frame): string[] => {
    const b = bounds(frame);
    if (!b) return [...frame];
    return frame.map((row, y) =>
      [...row]
        .map((c, x) => {
          if (!paintable(c)) return c;
          const [u, v] = [x - b.x, y - b.y];
          if (level === 2 && blotch(u, v) + (hash(u, v) - 0.5) * 0.16 > 0.53) return ramp[Math.min(3, Math.floor((lum[c] - 45) / 48))];
          const lit = !paintable(frame[y - 1]?.[x]);
          return lit && hash(u + 7, v + 3) < 0.7 ? dust : c;
        })
        .join(""),
    );
  };
  const anims = Object.fromEntries(Object.entries(def.anims).map(([name, frames]) => [name, frames.map(weather)]));
  return { ...def, id: `${def.id}-rust${level}`, palette, anims };
}
