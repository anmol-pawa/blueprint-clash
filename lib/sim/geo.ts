import { Rng } from "./rng";

/**
 * Finding what is near (CURRICULUM H13): a real geohash encoder, and four ways to search a flat map, each of which counts
 * the positions it reads. Distances are in kilometres on a plane, which is fine for a city and wrong for a continent.
 */
export interface Point {
  x: number;
  y: number;
}
export interface Search {
  found: number[];
  /** Positions that were read and compared with the circle. */
  read: number;
  /** Index entries that were looked up: cells of a grid or nodes of a tree. */
  lookups: number;
}
const within = (p: Point, q: Point, r: number) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 <= r * r;
/** Whether a square of side `s` at (x, y) touches the circle. */
const touches = (x: number, y: number, s: number, q: Point, r: number) =>
  within({ x: Math.max(x, Math.min(q.x, x + s)), y: Math.max(y, Math.min(q.y, y + s)) }, q, r);

export function scanAll(points: readonly Point[], q: Point, r: number): Search {
  return { found: points.flatMap((p, i) => (within(p, q, r) ? [i] : [])), read: points.length, lookups: 0 };
}

/** An index on one coordinate: reads the whole strip, since the second coordinate cannot narrow it down. */
export function strip(points: readonly Point[], q: Point, r: number): Search {
  const inStrip = points.flatMap((p, i) => (Math.abs(p.x - q.x) <= r ? [i] : []));
  return { found: inStrip.filter((i) => within(points[i], q, r)), read: inStrip.length, lookups: 1 };
}

/** Cells of a fixed size. `ownCellOnly` is the classic mistake: it forgets the neighbours. */
export class Grid {
  private cells = new Map<string, number[]>();
  constructor(private points: readonly Point[], readonly size: number) {
    points.forEach((p, i) => {
      const k = this.key(p.x, p.y);
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    });
  }
  private key(x: number, y: number): string {
    return `${Math.floor(x / this.size)},${Math.floor(y / this.size)}`;
  }
  search(q: Point, r: number, ownCellOnly = false): Search {
    const s = this.size, out: Search = { found: [], read: 0, lookups: 0 };
    const visit = (i: number, j: number) => {
      out.lookups++;
      for (const k of this.cells.get(`${i},${j}`) ?? []) {
        out.read++;
        if (within(this.points[k], q, r)) out.found.push(k);
      }
    };
    if (ownCellOnly) visit(Math.floor(q.x / s), Math.floor(q.y / s));
    else for (let i = Math.floor((q.x - r) / s); i <= Math.floor((q.x + r) / s); i++) for (let j = Math.floor((q.y - r) / s); j <= Math.floor((q.y + r) / s); j++) if (touches(i * s, j * s, s, q, r)) visit(i, j);
    out.found.sort((a, b) => a - b);
    return out;
  }
}

/** A square that splits into four once it holds more than `capacity` points. */
export class QuadTree {
  private items: number[] = [];
  private children?: QuadTree[];
  constructor(private points: readonly Point[], private x: number, private y: number, private s: number, private capacity: number, private depth = 0) {}
  static over(points: readonly Point[], side: number, capacity: number): QuadTree {
    const t = new QuadTree(points, 0, 0, side, capacity);
    points.forEach((_, i) => t.add(i));
    return t;
  }
  private childFor(i: number): QuadTree {
    const p = this.points[i], h = this.s / 2;
    return this.children![(p.x >= this.x + h ? 1 : 0) + (p.y >= this.y + h ? 2 : 0)];
  }
  add(i: number): void {
    if (this.children) return this.childFor(i).add(i);
    this.items.push(i);
    // The depth limit keeps many points at one place from splitting for ever.
    if (this.items.length <= this.capacity || this.depth >= 20) return;
    const h = this.s / 2;
    this.children = [0, 1, 2, 3].map((k) => new QuadTree(this.points, this.x + (k & 1) * h, this.y + (k >> 1) * h, h, this.capacity, this.depth + 1));
    for (const k of this.items) this.childFor(k).add(k);
    this.items = [];
  }
  search(q: Point, r: number, out: Search = { found: [], read: 0, lookups: 0 }): Search {
    if (!touches(this.x, this.y, this.s, q, r)) return out;
    out.lookups++;
    if (this.children) for (const c of this.children) c.search(q, r, out);
    else for (const i of this.items) {
      out.read++;
      if (within(this.points[i], q, r)) out.found.push(i);
    }
    if (this.depth === 0) out.found.sort((a, b) => a - b);
    return out;
  }
}

/** Mean number of cells of side `s` that a circle of radius `r` touches, if it lies anywhere. */
export function cellsTouched(r: number, s: number): number {
  return (Math.PI * r * r + 4 * r * s + s * s) / (s * s);
}
/** Mean share of the true results that the centre's own cell holds, for r <= s and evenly spread points. */
export function shareInOwnCell(r: number, s: number): number {
  if (r > s) throw new Error("only for circles no wider than two cells");
  return 1 - (8 * r) / (3 * Math.PI * s) + (r * r) / (2 * Math.PI * s * s);
}
/** How often something that drives straight on in a random direction enters another cell, per unit of time. */
export function cellChanges(speed: number, s: number): number {
  return (4 * speed) / (Math.PI * s);
}

/** A seeded city: `centreShare` of the points lie around the middle (bell-shaped, `spread` km), the rest anywhere. */
export function cityPoints(seed: number, n: number, side: number, centreShare: number, spread: number): Point[] {
  const rng = new Rng(seed), out: Point[] = [];
  while (out.length < n) {
    let x = rng.next() * side, y = rng.next() * side;
    if (rng.next() < centreShare) {
      const d = spread * Math.sqrt(-2 * Math.log(rng.next())), a = 2 * Math.PI * rng.next();
      x = side / 2 + d * Math.cos(a);
      y = side / 2 + d * Math.sin(a);
    }
    if (x >= 0 && y >= 0 && x < side && y < side) out.push({ x, y });
  }
  return out;
}

const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";
/** Standard geohash: halves longitude and latitude in turn, five halvings per character. */
export function geohash(lat: number, lon: number, length: number): string {
  const box = [[-180, 180], [-90, 90]], at = [lon, lat];
  let out = "";
  for (let k = 0, bits = 0; k < 5 * length; k++) {
    const b = box[k % 2], mid = (b[0] + b[1]) / 2, high = at[k % 2] >= mid;
    b[high ? 0 : 1] = mid;
    bits = bits * 2 + (high ? 1 : 0);
    if (k % 5 === 4) {
      out += BASE32[bits];
      bits = 0;
    }
  }
  return out;
}
export function sharedPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n;
}
