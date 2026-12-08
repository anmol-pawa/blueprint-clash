// Cache hit-ratio models (ARCH §4). Pure maths, no randomness. Requests follow the independent
// reference model (IRM): each request picks key i with a fixed probability p_i, here Zipf(s).
// The exact simulators that validate these formulas live in `cacheSim.ts`.

/** Zipf(s) request probabilities over `keys` keys, most popular first. They sum to 1. */
export function zipfPopularity(keys: number, s: number): number[] {
  if (!Number.isInteger(keys) || keys < 1) throw new RangeError("keys must be a positive integer");
  if (!(s >= 0)) throw new RangeError("zipf exponent must be non-negative");
  const w = Array.from({ length: keys }, (_, i) => Math.pow(i + 1, -s));
  const total = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / total);
}

/**
 * Key popularity as (probability, how many keys share it) groups. `groupPopularity` builds one with
 * few groups for the tick model; a plain probability array is one key per group.
 */
export interface Popularity {
  readonly q: readonly number[];
  readonly n: readonly number[];
  readonly keys: number;
}

type Pop = readonly number[] | Popularity;

function asPop(p: Pop): Popularity {
  if (!Array.isArray(p)) return p as Popularity;
  const q = p as readonly number[];
  return { q, n: q.map(() => 1), keys: q.length };
}

/**
 * Merges runs of keys (sorted by popularity, most popular first) whose probabilities differ by at
 * most a factor 1 + `tolerance` into one group at their mean probability, keeping the total mass.
 * Zipf over 10^5 keys becomes about 10^3 groups at the default tolerance, and every formula here is
 * smooth in p_i, so the hit ratios move by far less than the simulators' noise (tested).
 */
export function groupPopularity(p: readonly number[], tolerance = 0.01): Popularity {
  const q: number[] = [];
  const n: number[] = [];
  let i = 0;
  while (i < p.length) {
    let j = i;
    let mass = 0;
    while (j < p.length && p[i] <= p[j] * (1 + tolerance)) mass += p[j++];
    q.push(mass / (j - i));
    n.push(j - i);
    i = j;
  }
  return { q, n, keys: p.length };
}

/** Expected number of distinct keys among the last `t` requests: sum of 1 - e^(-p_i t). */
function expectedDistinct({ q, n }: Popularity, t: number): number {
  let sum = 0;
  for (let i = 0; i < q.length; i++) sum += -n[i] * Math.expm1(-q[i] * t);
  return sum;
}

/**
 * Che's characteristic time T for an LRU cache of `capacity` entries, measured in requests:
 * the T with sum_i (1 - e^(-p_i T)) = capacity. A key is (approximately) cached iff it was requested
 * within the last T requests. Infinity when every key fits.
 */
export function cheCharacteristicTime(p: Pop, capacity: number): number {
  if (!(capacity >= 0)) throw new RangeError("capacity must be non-negative");
  const pop = asPop(p);
  if (capacity === 0) return 0;
  if (capacity >= pop.keys) return Infinity;
  let lo = 0;
  let hi = capacity;
  while (expectedDistinct(pop, hi) < capacity) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-9 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (expectedDistinct(pop, mid) < capacity) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Hit ratio when a key is cached iff it was requested within the last `window` requests. */
function windowHitRatio({ q, n }: Popularity, window: number): number {
  if (window === Infinity) return 1;
  let h = 0;
  for (let i = 0; i < q.length; i++) h -= n[i] * q[i] * Math.expm1(-q[i] * window);
  return h;
}

/**
 * Mean of windowHitRatio(p, R) over R in [a, b], exact: the integral of p_i(1 - e^(-p_i R)) is
 * p_i R + e^(-p_i R). A tick's lookups span such a range, and the curve is concave, so the mean
 * (not the midpoint) is what a tick sees.
 */
function windowHitMean(pop: Popularity, a: number, b: number): number {
  if (b - a < 1e-9) return windowHitRatio(pop, a);
  const { q, n } = pop;
  let h = 0;
  for (let i = 0; i < q.length; i++) h += n[i] * (q[i] + (Math.exp(-q[i] * b) - Math.exp(-q[i] * a)) / (b - a));
  return h;
}

/** Mean of windowHitRatio(p, min(R, t)) over R in [from, to]. */
export function cappedWindowMean(pop: Popularity, t: number, from: number, to: number): number {
  const a = Math.max(0, from);
  const b = Math.max(a, to);
  if (b <= t) return windowHitMean(pop, a, b);
  const steady = windowHitRatio(pop, t);
  if (a >= t) return steady;
  return (windowHitMean(pop, a, t) * (t - a) + steady * (b - t)) / (b - a);
}

/** Steady-state LRU hit ratio by the Che approximation. */
export function lruHitRatio(p: Pop, capacity: number): number {
  const pop = asPop(p);
  return windowHitRatio(pop, cheCharacteristicTime(pop, capacity));
}

/**
 * LRU hit ratio after `requestsSinceFlush` requests to an empty cache (warm-up after a flush or a
 * cold start). Under Che's assumption a key is cached iff it was requested within the last
 * min(R, T) requests, since nothing from before the flush survives. Equals the steady state once R >= T.
 */
export function lruWarmupHitRatio(p: Pop, capacity: number, requestsSinceFlush: number): number {
  const pop = asPop(p);
  const t = cheCharacteristicTime(pop, capacity);
  return windowHitRatio(pop, Math.min(Math.max(0, requestsSinceFlush), t));
}

/** Mean LRU hit ratio of the requests numbered `from` to `to` after a flush (Che window, capped at T). */
export function lruWarmupMeanHitRatio(p: Pop, capacity: number, from: number, to: number): number {
  const pop = asPop(p);
  return cappedWindowMean(pop, cheCharacteristicTime(pop, capacity), from, to);
}

/**
 * Static LFU (keep the `capacity` most popular keys): the best any policy can do under IRM.
 * The gap to LRU is what frequency-aware policies (LFU, TinyLFU admission) can win back.
 */
export function lfuHitRatio(p: readonly number[], capacity: number): number {
  const sorted = [...p].sort((a, b) => b - a);
  let h = 0;
  for (let i = 0; i < Math.min(capacity, sorted.length); i++) h += sorted[i];
  return h;
}

/**
 * TTL cache with no size limit, expire-after-write (a hit does not extend the entry), Poisson
 * requests at `totalRate` per second. Each key's life is a renewal cycle: one miss, then on average
 * λ_i·ttl hits before it expires, so its hit ratio is λ_i·ttl / (1 + λ_i·ttl). Exact for Poisson.
 */
export function ttlHitRatio(p: Pop, totalRate: number, ttl: number): number {
  if (!(totalRate >= 0) || !(ttl >= 0)) throw new RangeError("rate and ttl must be non-negative");
  const { q, n } = asPop(p);
  let h = 0;
  for (let i = 0; i < q.length; i++) {
    const x = q[i] * totalRate * ttl;
    h += (n[i] * q[i] * x) / (1 + x);
  }
  return h;
}

/** Expected number of entries held by the TTL cache: sum of λ_i·ttl / (1 + λ_i·ttl). */
export function ttlOccupancy(p: Pop, totalRate: number, ttl: number): number {
  const { q, n } = asPop(p);
  let count = 0;
  for (let i = 0; i < q.length; i++) {
    const x = q[i] * totalRate * ttl;
    count += (n[i] * x) / (1 + x);
  }
  return count;
}

export interface CacheSpec {
  /** Distinct keys requested. */
  keys: number;
  /** Zipf exponent of key popularity (0 = uniform; real web/object workloads are often 0.6-1.2). */
  zipf: number;
  policy: "lru" | "ttl";
  /** LRU: entries the cache holds. */
  capacity: number;
  /** TTL: seconds an entry lives after it is written (expire-after-write, no size limit). */
  ttl: number;
  /** Simulated seconds at which the cache is emptied (deploy, failover, FLUSHALL). */
  flushAt: number[];
  /** Start in steady state instead of empty (a cold start is itself a stampede). Default false. */
  startWarm?: boolean;
}

/**
 * Per-edge cache state for the tick model. Warm-up is counted in requests since the last flush (R),
 * which makes it independent of the rate.
 * - LRU: Che window min(R, T), so the steady state is reached once R >= T.
 * - TTL: while less than one TTL has passed since the flush, a key is cached iff it was requested
 *   since the flush (exact for Poisson: 1 - e^(-p_i R)); after that the steady-state renewal formula.
 *   The real curve also dips briefly near t = ttl, because keys first written right after the flush
 *   expire together; the model omits that dip (stated in ARCH §4).
 */
export class CacheModel {
  private readonly p: Popularity;
  private readonly charTime: number;
  private readonly flushes: number[];
  private requestsSinceFlush = 0;
  private lastFlush = 0;
  private steadyLru: number | undefined;

  constructor(readonly spec: CacheSpec) {
    if (!(spec.capacity >= 0) || !(spec.ttl >= 0)) throw new RangeError("capacity and ttl must be non-negative");
    this.p = groupPopularity(zipfPopularity(spec.keys, spec.zipf));
    this.charTime = spec.policy === "lru" ? cheCharacteristicTime(this.p, spec.capacity) : 0;
    this.flushes = [...spec.flushAt].sort((a, b) => a - b);
    if (spec.startWarm) {
      this.requestsSinceFlush = Infinity;
      this.lastFlush = -Infinity;
    }
  }

  /**
   * Mean hit ratio of the `lookups` requests of the tick starting at second `t`, then advances the
   * state. Ticks must be fed in order; a flush at t applies before that tick's lookups.
   */
  tick(t: number, lookups: number): number {
    if (this.flushes.length > 0 && this.flushes[0] <= t) {
      while (this.flushes.length > 0 && this.flushes[0] <= t) this.flushes.shift();
      this.requestsSinceFlush = 0;
      this.lastFlush = t;
    }
    const from = this.requestsSinceFlush;
    const to = from + lookups;
    let hit: number;
    if (this.spec.policy === "lru") {
      if (from < this.charTime) hit = cappedWindowMean(this.p, this.charTime, from, to);
      else hit = this.steadyLru ??= windowHitRatio(this.p, this.charTime);
    } else if (t + 1 - this.lastFlush <= this.spec.ttl) hit = windowHitMean(this.p, from, to);
    else hit = ttlHitRatio(this.p, lookups, this.spec.ttl);
    this.requestsSinceFlush += lookups;
    return hit;
  }
}
