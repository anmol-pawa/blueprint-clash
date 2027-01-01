/**
 * Counting with little memory (CURRICULUM H13): a working HyperLogLog and count-min sketch, and their error formulas.
 * The error of a HyperLogLog (`hllStdError`) and the sizing of Bloom filters are in `lib/estimation`. Not built for speed: lessons and tests only.
 */

/** 32-bit hash of a number, a different one per seed. */
export function hash32(v: number, seed: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const part of [v >>> 0, Math.floor(v / 2 ** 32) >>> 0]) {
    h = Math.imul(h ^ part, 0xcc9e2d51);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h = (h ^ (h >>> 16)) >>> 0;
  }
  return h;
}

/** Counts different values. Each of 2^bits registers remembers the longest run of leading zeros that it saw. */
export class HyperLogLog {
  readonly registers: Uint8Array;
  constructor(readonly bits: number) {
    this.registers = new Uint8Array(2 ** bits);
  }
  add(v: number): void {
    const slot = hash32(v, 1) >>> (32 - this.bits), run = Math.clz32(hash32(v, 2)) + 1;
    if (run > this.registers[slot]) this.registers[slot] = run;
  }
  /** The registers of the union are the larger of each pair, so nothing is counted twice. */
  merge(other: HyperLogLog): HyperLogLog {
    if (other.bits !== this.bits) throw new Error("sizes differ");
    const out = new HyperLogLog(this.bits);
    this.registers.forEach((v, i) => (out.registers[i] = Math.max(v, other.registers[i])));
    return out;
  }
  count(): number {
    const m = this.registers.length;
    let sum = 0, empty = 0;
    for (const r of this.registers) {
      sum += 2 ** -r;
      if (r === 0) empty++;
    }
    const raw = ((0.7213 / (1 + 1.079 / m)) * m * m) / sum;
    // With few values, the number of empty registers says more.
    return raw <= 2.5 * m && empty > 0 ? m * Math.log(m / empty) : raw;
  }
}
/** Bytes for the registers, at 6 bits each. */
export const hllBytes = (registers: number): number => (registers * 6) / 8;

/** Counts how often each value came. Every row may only count too much, so the smallest row is the best. */
export class CountMin {
  private cells: Float64Array;
  constructor(readonly width: number, readonly depth: number) {
    this.cells = new Float64Array(width * depth);
  }
  private at(v: number, row: number): number {
    return row * this.width + (hash32(v, 100 + row) % this.width);
  }
  add(v: number, times = 1): void {
    for (let r = 0; r < this.depth; r++) this.cells[this.at(v, r)] += times;
  }
  count(v: number): number {
    let best = Infinity;
    for (let r = 0; r < this.depth; r++) best = Math.min(best, this.cells[this.at(v, r)]);
    return best;
  }
}
/** A count is too high by at most `tooMuch`, except with the chance `unless`. */
export function countMinBound(width: number, depth: number, events: number): { tooMuch: number; unless: number } {
  return { tooMuch: (Math.E / width) * events, unless: Math.exp(-depth) };
}

/** Different users in `days` days, if each of `users` comes on any day with the same chance, independently. */
export function differentUsers(users: number, dailyChance: number, days: number): number {
  return users * (1 - (1 - dailyChance) ** days);
}
