// CDN edge caches by region and an origin shield (ARCH §4, D3e1). Pure maths, no randomness;
// lib/sim/cdnSim.ts is the seeded event simulator the tests compare against.
//
// Model: a catalog of K objects. Region r sends requests at rate λ_r (Poisson), choosing object i
// with probability p_ri (its own popularity, so regions can have different hot sets). Each region
// has one edge cache. An edge miss goes to the origin shield if there is one (a single mid-tier
// cache shared by every edge), else straight to the origin.
//
// Two kinds of tier, matching the two things that bound a real CDN cache:
//  - TTL-bound (`ttlCdn`): space is plentiful, objects expire `ttl` seconds after they were fetched
//    (expire-after-write; a hit does not extend them). Exact for Poisson requests, by renewal cycles.
//  - Capacity-bound (`lruCdn`): no expiry, each tier is an LRU of a given number of objects. Edges use
//    Che's approximation; the shield treats the edges' miss streams as Poisson, an approximation that
//    the simulator checks and that the tests pin.
import { cheCharacteristicTime } from "./cache";

export interface CdnRegion {
  /** Short label, for reports. */
  name: string;
  /** Requests per second from this region. */
  rate: number;
  /** Probability of each catalog object (same length for every region, sums to 1). */
  popularity: readonly number[];
}

export interface RegionResult {
  name: string;
  rate: number;
  /** Share of this region's requests served by its edge. */
  edgeHitRatio: number;
  /** Edge misses per second (sent to the shield, or to the origin with no shield). */
  edgeMissRate: number;
}

export interface CdnResult {
  regions: RegionResult[];
  /** Request-weighted edge hit ratio over all regions. */
  edgeHitRatio: number;
  /** Share of edge misses the shield serves; null with no shield. */
  shieldHitRatio: number | null;
  /** Requests per second reaching the origin. */
  originRate: number;
  /** Share of all requests that reach the origin (1 − overall offload). */
  originShare: number;
}

function validateRegions(regions: readonly CdnRegion[]): number {
  if (regions.length === 0) throw new RangeError("at least one region");
  const keys = regions[0].popularity.length;
  if (keys === 0) throw new RangeError("the catalog must have at least one object");
  for (const r of regions) {
    if (!(r.rate >= 0) || !Number.isFinite(r.rate)) throw new RangeError(`${r.name}: rate must be finite and non-negative`);
    if (r.popularity.length !== keys) throw new RangeError(`${r.name}: popularity must cover the same catalog`);
    let sum = 0;
    for (const p of r.popularity) {
      if (!(p >= 0)) throw new RangeError(`${r.name}: probabilities must be non-negative`);
      sum += p;
    }
    if (Math.abs(sum - 1) > 1e-9) throw new RangeError(`${r.name}: popularity must sum to 1`);
  }
  return keys;
}

function summarise(regions: readonly CdnRegion[], edgeHits: number[], shieldHitRatio: number | null, originRate: number): CdnResult {
  let total = 0;
  let hits = 0;
  const out = regions.map((r, j) => {
    total += r.rate;
    hits += edgeHits[j];
    return {
      name: r.name,
      rate: r.rate,
      edgeHitRatio: r.rate > 0 ? edgeHits[j] / r.rate : 0,
      edgeMissRate: r.rate - edgeHits[j],
    };
  });
  return {
    regions: out,
    edgeHitRatio: total > 0 ? hits / total : 0,
    shieldHitRatio,
    originRate,
    originShare: total > 0 ? originRate / total : 0,
  };
}

/**
 * TTL-bound CDN, exact for Poisson requests.
 *
 * No shield: every edge fetches from the origin and holds the copy `ttl` seconds. Object i at region
 * r is one renewal cycle per miss: a miss, then on average λ_ri·ttl hits, then an idle gap. So the
 * edge hit ratio is λ_ri·ttl / (1 + λ_ri·ttl) and the origin sees Σ_r λ_ri / (1 + λ_ri·ttl): every
 * region pays its own fetch, and quiet regions (small λ_ri·ttl) mostly miss.
 *
 * With a shield that passes the copy's age on (an edge copy expires when the shield's does, which is
 * what an `Age` header does): all copies of object i expire together, so after an expiry every tier
 * is empty and the next request from anywhere (rate Λ_i = Σ_r λ_ri) starts a new cycle of length ttl
 * plus an idle gap of mean 1/Λ_i. The origin sees Λ_i / (1 + Λ_i·ttl), one fetch per cycle for the
 * whole world. Region r misses its edge at most once per cycle: on the starting request if it came
 * from r (probability λ_ri/Λ_i), else if r asks at all during the ttl (1 − e^(−λ_ri·ttl)). Its
 * requests per cycle are λ_ri/Λ_i + λ_ri·ttl. The trade-off this shows: the shield cuts origin load
 * sharply, but edge copies are younger-dying, so edge hit ratios drop a little.
 */
export function ttlCdn(regions: readonly CdnRegion[], ttl: number, shield: boolean): CdnResult {
  const keys = validateRegions(regions);
  if (!(ttl >= 0) || !Number.isFinite(ttl)) throw new RangeError("ttl must be finite and non-negative");
  const edgeHits = regions.map(() => 0);
  let origin = 0;
  let shieldRequests = 0;
  for (let i = 0; i < keys; i++) {
    let total = 0;
    for (const r of regions) total += r.rate * r.popularity[i];
    if (total === 0) continue;
    if (!shield) {
      regions.forEach((r, j) => {
        const l = r.rate * r.popularity[i];
        edgeHits[j] += (l * l * ttl) / (1 + l * ttl);
        origin += l / (1 + l * ttl);
      });
      continue;
    }
    const cycles = total / (1 + total * ttl);
    origin += cycles;
    regions.forEach((r, j) => {
      const l = r.rate * r.popularity[i];
      if (l === 0) return;
      const start = l / total;
      const misses = start + (1 - start) * -Math.expm1(-l * ttl);
      edgeHits[j] += cycles * (start + l * ttl - misses);
      shieldRequests += cycles * misses;
    });
  }
  const shieldHitRatio = shield ? (shieldRequests > 0 ? 1 - origin / shieldRequests : 0) : null;
  return summarise(regions, edgeHits, shieldHitRatio, origin);
}

/**
 * Capacity-bound CDN: every tier is an LRU of a fixed number of objects, nothing expires.
 *
 * Edge r: Che's characteristic time T_r (in region-r requests) for its popularity and capacity; object
 * i hits with probability 1 − e^(−p_ri·T_r) and misses at rate m_ri = λ_r·p_ri·e^(−p_ri·T_r). Hit
 * ratios do not depend on the rate, only on popularity and capacity.
 *
 * Shield (capacity `shieldCapacity`, or null for none): an LRU fed by the edges' misses. Those are
 * not Poisson: an edge cannot miss the same object twice within T_r / λ_r seconds, so the shield
 * mostly sees each edge's object again only after a long gap. `shieldHitRatio` models each edge's
 * miss stream as a renewal process with that dead time (an approximation, within about 2 % of the
 * simulator in the tests); `poissonShieldHitRatio` is the naive Poisson merge, which overstates the
 * shield's hit ratio (up to about 2× when big edges sit in front of a small shield).
 */
export function lruCdn(regions: readonly CdnRegion[], edgeCapacity: number | readonly number[], shieldCapacity: number | null): CdnResult {
  const keys = validateRegions(regions);
  const caps = typeof edgeCapacity === "number" ? regions.map(() => edgeCapacity) : edgeCapacity;
  if (caps.length !== regions.length) throw new RangeError("one edge capacity per region");
  for (const c of caps) if (!(c >= 0)) throw new RangeError("capacities must be non-negative");
  if (shieldCapacity !== null && !(shieldCapacity >= 0)) throw new RangeError("shield capacity must be non-negative");
  const missRate = new Float64Array(keys);
  const ts = regions.map((r, j) => cheCharacteristicTime(r.popularity, caps[j]));
  const edgeHits = regions.map((r, j) => {
    const t = ts[j];
    let hit = 0;
    for (let i = 0; i < keys; i++) {
      const p = r.popularity[i];
      if (p === 0) continue;
      const stay = t === Infinity ? 1 : -Math.expm1(-p * t);
      hit += p * stay;
      missRate[i] += r.rate * p * (1 - stay);
    }
    return r.rate * hit;
  });
  let misses = 0;
  for (let i = 0; i < keys; i++) misses += missRate[i];
  if (shieldCapacity === null || misses === 0) {
    return summarise(regions, edgeHits, shieldCapacity === null ? null : 0, misses);
  }
  const shieldHit = shieldHitRatio(regions, ts, shieldCapacity);
  return summarise(regions, edgeHits, shieldHit, misses * (1 - shieldHit));
}

/** One edge's miss stream for one object: rate m, dead time d (no two misses closer than d), tail rate ν. */
interface MissStream {
  m: number;
  d: number;
  nu: number;
}

/**
 * Edge LRU miss streams as renewal processes. Under Che, object i is cached at edge r while its last
 * request is under d = T_r / λ_r seconds old, so two misses are never closer than d. The gap between
 * misses is approximated as d plus an exponential whose mean makes the gap's mean 1/m (exact mean,
 * exact dead time, shape approximated).
 */
function missStream(rate: number, p: number, t: number): MissStream | null {
  if (p === 0 || rate === 0 || t === Infinity) return null;
  const m = rate * p * Math.exp(-p * t);
  if (m === 0) return null;
  const d = t / rate;
  return { m, d, nu: 1 / Math.max(1e-300, 1 / m - d) };
}

/** P(gap ≤ x) for the stream's own renewal gaps. */
function gapCdf(s: MissStream, x: number): number {
  return x <= s.d ? 0 : -Math.expm1(-s.nu * (x - s.d));
}

/** P(at least one miss in the last x seconds) at a random time: m ∫₀ˣ P(gap > u) du. */
function recentMiss(s: MissStream, x: number): number {
  const tail = x <= s.d ? 0 : -Math.expm1(-s.nu * (x - s.d)) / s.nu;
  return Math.min(1, s.m * (Math.min(x, s.d) + tail));
}

/**
 * Shield hit ratio behind LRU edges. Che's rule in time units: object i is at the shield iff some edge
 * missed it within the last T_s seconds, with T_s chosen so the expected objects held equal the
 * capacity. Edges are independent; a request from edge r hits iff r's own previous miss is within
 * T_s (its renewal gap) or another edge missed within T_s (a random look back into its stream).
 * Treating the merged miss stream as Poisson instead ignores the dead time and overstates the
 * shield's hit ratio, a lot when edges are large (they have already absorbed the reuse).
 */
function shieldHitRatio(regions: readonly CdnRegion[], ts: readonly number[], capacity: number): number {
  const keys = regions[0].popularity.length;
  const streams: (MissStream | null)[][] = [];
  let objects = 0;
  let total = 0;
  for (let i = 0; i < keys; i++) {
    const row = regions.map((r, j) => missStream(r.rate, r.popularity[i], ts[j]));
    if (row.some((s) => s !== null)) {
      streams.push(row);
      objects += 1;
      for (const s of row) if (s) total += s.m;
    }
  }
  if (capacity >= objects) return 1;
  if (capacity === 0) return 0;
  const held = (x: number): number => {
    let sum = 0;
    for (const row of streams) {
      let none = 1;
      for (const s of row) if (s) none *= 1 - recentMiss(s, x);
      sum += 1 - none;
    }
    return sum;
  };
  let lo = 0;
  let hi = 1 / total;
  while (held(hi) < capacity) hi *= 2;
  for (let k = 0; k < 100 && hi - lo > 1e-9 * hi; k++) {
    const mid = (lo + hi) / 2;
    if (held(mid) < capacity) lo = mid;
    else hi = mid;
  }
  const x = (lo + hi) / 2;
  let hits = 0;
  for (const row of streams) {
    const miss = row.map((s) => (s ? 1 - recentMiss(s, x) : 1));
    const none = miss.reduce((a, b) => a * b, 1);
    row.forEach((s, j) => {
      if (!s) return;
      const others = miss[j] > 0 ? none / miss[j] : 0;
      hits += s.m * (1 - (1 - gapCdf(s, x)) * others);
    });
  }
  return hits / total;
}

/** The plain Poisson-merge shield (Che on the merged miss rates); kept to show its optimism. */
export function poissonShieldHitRatio(regions: readonly CdnRegion[], edgeCapacity: number | readonly number[], shieldCapacity: number): number {
  const keys = validateRegions(regions);
  const caps = typeof edgeCapacity === "number" ? regions.map(() => edgeCapacity) : edgeCapacity;
  const missRate = new Float64Array(keys);
  regions.forEach((r, j) => {
    const t = cheCharacteristicTime(r.popularity, caps[j]);
    for (let i = 0; i < keys; i++) {
      const p = r.popularity[i];
      if (p > 0 && t !== Infinity) missRate[i] += r.rate * p * Math.exp(-p * t);
    }
  });
  const misses = missRate.reduce((a, b) => a + b, 0);
  if (misses === 0) return 0;
  const q = Array.from(missRate, (m) => m / misses);
  const t = cheCharacteristicTime(q, shieldCapacity);
  let hit = 0;
  for (let i = 0; i < keys; i++) if (q[i] > 0) hit += q[i] * (t === Infinity ? 1 : -Math.expm1(-q[i] * t));
  return hit;
}

/**
 * Per-region popularity with a local hot set. A share `locality` of region r's requests follow a
 * Zipf(s) ranking rotated by r·⌊K/R⌋ objects (content popular only there: local news, language,
 * sports); the rest follow the global Zipf(s) ranking (object 0 hottest). locality 0 = one world.
 * Region 0's rotation is zero, so its local hot set is the global one (the home market).
 */
export function regionalPopularity(keys: number, s: number, regions: number, locality: number): number[][] {
  if (!Number.isInteger(keys) || keys < 1) throw new RangeError("keys must be a positive integer");
  if (!Number.isInteger(regions) || regions < 1) throw new RangeError("regions must be a positive integer");
  if (!(locality >= 0 && locality <= 1)) throw new RangeError("locality must be in [0, 1]");
  if (!(s >= 0)) throw new RangeError("zipf exponent must be non-negative");
  const w = Array.from({ length: keys }, (_, i) => Math.pow(i + 1, -s));
  const total = w.reduce((a, b) => a + b, 0);
  const z = w.map((x) => x / total);
  const shift = Math.floor(keys / regions);
  return Array.from({ length: regions }, (_, r) => {
    const p = z.map((x) => (1 - locality) * x);
    for (let i = 0; i < keys; i++) p[(i + r * shift) % keys] += locality * z[i];
    return p;
  });
}

/**
 * The catalog as a cache sees it when its key holds something that does not change the answer: each object turns into
 * `variants` entries, all equally likely.
 */
export function splitKey(popularity: readonly number[], variants: number): number[] {
  if (!Number.isInteger(variants) || variants < 1) throw new RangeError("variants must be a positive integer");
  return popularity.flatMap((p) => Array<number>(variants).fill(p / variants));
}
