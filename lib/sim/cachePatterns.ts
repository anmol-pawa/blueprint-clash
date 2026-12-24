// Database load of the cache write patterns (CURRICULUM H4). Independent Poisson reads and writes per key,
// spread over the keys by one popularity curve, in steady state, with memory for every key (nothing is evicted).
// Validated against `simulatePattern`, an event-by-event run.
import { Rng } from "./rng";

export type CachePattern =
  | { kind: "none" }
  /** Fill on a miss; a write goes to the database and deletes the entry. Read-through loads the same way. */
  | { kind: "aside" }
  /** A write updates the database and the cache before it is confirmed. */
  | { kind: "through" }
  /** A write updates the cache; changed keys are saved every `flush` seconds. */
  | { kind: "back"; flush: number }
  /** A write goes to the database only; entries expire `ttl` seconds after they are loaded. */
  | { kind: "around"; ttl: number };

export interface PatternLoad {
  /** Database reads and writes per second. */
  reads: number;
  writes: number;
  /** Mean number of confirmed writes that a cache crash at a random moment would lose. */
  atRisk: number;
}

export function patternLoad(p: readonly number[], readRate: number, writeRate: number, pattern: CachePattern): PatternLoad {
  if (!(readRate >= 0) || !(writeRate >= 0)) throw new RangeError("rates must be non-negative");
  switch (pattern.kind) {
    case "none":
      return { reads: readRate, writes: writeRate, atRisk: 0 };
    case "aside": {
      // A read misses iff the previous event on its key was a write: probability w / (r + w), for every key.
      const total = readRate + writeRate;
      return { reads: total === 0 ? 0 : (readRate * writeRate) / total, writes: writeRate, atRisk: 0 };
    }
    case "through":
      return { reads: 0, writes: writeRate, atRisk: 0 };
    case "back": {
      if (!(pattern.flush > 0)) throw new RangeError("flush must be positive");
      let saves = 0;
      for (const q of p) saves += -Math.expm1(-q * writeRate * pattern.flush) / pattern.flush;
      return { reads: 0, writes: saves, atRisk: (writeRate * pattern.flush) / 2 };
    }
    case "around": {
      if (!(pattern.ttl > 0)) throw new RangeError("ttl must be positive");
      let misses = 0;
      for (const q of p) misses += (q * readRate) / (1 + q * readRate * pattern.ttl);
      return { reads: misses, writes: writeRate, atRisk: 0 };
    }
  }
}

/** Plays the pattern event by event for `seconds`, after a warm-up of the same length. Rates per second. */
export function simulatePattern(p: readonly number[], readRate: number, writeRate: number, pattern: CachePattern, seconds: number, seed: number): PatternLoad {
  const rng = new Rng(seed);
  const cumulative: number[] = [];
  p.reduce((sum, q, i) => (cumulative[i] = sum + q), 0);
  const pick = () => {
    const u = rng.next() * cumulative[cumulative.length - 1];
    let lo = 0, hi = p.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] > u) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  // Write patterns that keep every key cached start warm.
  const loadedAt = new Array<number>(p.length).fill(pattern.kind === "through" || pattern.kind === "back" ? 0 : -Infinity);
  const dirty = new Set<number>();
  let unsaved = 0, unsavedArea = 0, reads = 0, writes = 0, now = 0;
  let nextFlush = pattern.kind === "back" ? pattern.flush : Infinity;
  const count = (at: number) => (at > seconds ? 1 : 0);
  const advance = (to: number) => {
    unsavedArea += unsaved * Math.max(0, to - Math.max(now, seconds));
    now = to;
  };
  for (let t = rng.exp(readRate + writeRate); t < 2 * seconds; t += rng.exp(readRate + writeRate)) {
    while (nextFlush <= t) {
      advance(nextFlush);
      writes += dirty.size * count(nextFlush);
      dirty.clear();
      unsaved = 0;
      nextFlush += pattern.kind === "back" ? pattern.flush : Infinity;
    }
    advance(t);
    const key = pick();
    if (rng.next() * (readRate + writeRate) < readRate) {
      const life = pattern.kind === "around" ? pattern.ttl : Infinity;
      if (pattern.kind === "none") reads += count(t);
      else if (loadedAt[key] === -Infinity || t - loadedAt[key] >= life) {
        reads += count(t);
        loadedAt[key] = t;
      }
    } else if (pattern.kind === "back") {
      dirty.add(key);
      unsaved += 1;
    } else {
      writes += count(t);
      if (pattern.kind === "aside") loadedAt[key] = -Infinity;
    }
  }
  return { reads: reads / seconds, writes: writes / seconds, atRisk: unsavedArea / seconds };
}
