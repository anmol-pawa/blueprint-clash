// Exact cache simulators under the independent reference model, used only to validate the
// closed forms in `cache.ts` (ARCH §4 validation tests). Seeded, so results are reproducible.
import { Rng } from "./rng";

/** Samples key indexes from a probability vector by binary search on the cumulative sums. */
export class KeySampler {
  private readonly cdf: Float64Array;
  constructor(p: readonly number[]) {
    this.cdf = new Float64Array(p.length);
    let acc = 0;
    p.forEach((pi, i) => {
      acc += pi;
      this.cdf[i] = acc;
    });
  }
  sample(rng: Rng): number {
    const u = rng.next() * this.cdf[this.cdf.length - 1];
    let lo = 0;
    let hi = this.cdf.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cdf[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}

export interface HitCount {
  hits: number;
  requests: number;
}

/** Exact LRU of `capacity` entries: skips `warmup` requests, then counts hits over `requests`. */
export function simulateLru(
  p: readonly number[],
  capacity: number,
  requests: number,
  seed: number,
  warmup = 0,
): HitCount {
  const rng = new Rng(seed);
  const sampler = new KeySampler(p);
  const lru = new Map<number, true>(); // Map keeps insertion order: the first key is the least recent.
  let hits = 0;
  for (let n = 0; n < warmup + requests; n++) {
    const k = sampler.sample(rng);
    const hit = lru.delete(k);
    if (hit && n >= warmup) hits += 1;
    if (capacity > 0) {
      lru.set(k, true);
      if (lru.size > capacity) lru.delete(lru.keys().next().value as number);
    }
  }
  return { hits, requests };
}

/** Exact LRU from empty; hit ratio of each consecutive window of `window` requests. */
export function simulateLruWindows(
  p: readonly number[],
  capacity: number,
  requests: number,
  window: number,
  seed: number,
): number[] {
  const rng = new Rng(seed);
  const sampler = new KeySampler(p);
  const lru = new Map<number, true>();
  const out: number[] = [];
  let hits = 0;
  for (let n = 1; n <= requests; n++) {
    const k = sampler.sample(rng);
    if (lru.delete(k)) hits += 1;
    if (capacity > 0) {
      lru.set(k, true);
      if (lru.size > capacity) lru.delete(lru.keys().next().value as number);
    }
    if (n % window === 0) {
      out.push(hits / window);
      hits = 0;
    }
  }
  return out;
}

/**
 * Exact TTL cache (expire-after-write, no size limit) with Poisson arrivals at `rate` per second,
 * from empty. Returns the hit ratio of each window of `windowSeconds`.
 */
export function simulateTtlWindows(
  p: readonly number[],
  rate: number,
  ttl: number,
  seconds: number,
  windowSeconds: number,
  seed: number,
): number[] {
  const rng = new Rng(seed);
  const sampler = new KeySampler(p);
  const expires = new Map<number, number>();
  const windows = Math.floor(seconds / windowSeconds);
  const hits = new Array<number>(windows).fill(0);
  const reqs = new Array<number>(windows).fill(0);
  for (let t = rng.exp(rate); t < windows * windowSeconds; t += rng.exp(rate)) {
    const k = sampler.sample(rng);
    const w = Math.floor(t / windowSeconds);
    reqs[w] += 1;
    const until = expires.get(k);
    if (until !== undefined && until > t) hits[w] += 1;
    else expires.set(k, t + ttl);
  }
  return hits.map((h, i) => (reqs[i] > 0 ? h / reqs[i] : 0));
}
