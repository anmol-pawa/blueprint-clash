// A CDN in front of an origin in the fluid tick model (ARCH §4, D3e3b).
//
// The component with `ComponentSpec.cdn` is the edge fleet: one edge cache per region, an optional
// origin shield, and its outgoing edges are the fetches to the origin. Each tick it reports the edge
// hit ratio by region and the share of requests that reach the origin; the simulation scales the
// outgoing edges' weight by that share (as a cache-aside edge does with its miss ratio) and adds the
// edge-to-shield round trip to every edge miss.
//
// Hit ratios come from lib/sim/cdn.ts:
//  - TTL tiers (`ttl` policy: expire-after-write, no size limit; the shield passes the copy's age on,
//    so every copy of an object expires together). Steady state: `ttlCdn` at this tick's regional
//    rates (exact for Poisson). After a purge (or a cold start) nothing can expire for one TTL, so
//    while less than one TTL has passed an edge holds object i iff its region asked for it since the
//    purge, and the shield holds it iff anyone did: with N_r region-r requests since the purge,
//    P(edge r holds i) = 1 − e^(−p_ri·N_r), exact for Poisson at any rate profile. The origin fetches
//    each object once, on its first request. After one TTL the steady state applies; the real curve
//    dips briefly then (copies fetched just after the purge expire together), which the model omits.
//  - LRU tiers (`lru` policy: a fixed number of objects per tier, no expiry). Steady state: `lruCdn`
//    (Che per edge; the shield's renewal model), which does not depend on the rate, so it is computed
//    once. After a purge an edge with no shield warms by Che's window min(N_r, T_r) (as `CacheModel`).
//    A cold LRU shield's warm-up has no model here, so purge and cold start need no shield or TTL tiers.
import { cappedWindowMean, cheCharacteristicTime, groupPopularity, type Popularity } from "./cache";
import { lruCdn, regionalPopularity, ttlCdn, type CdnRegion, type CdnResult } from "./cdn";

export interface CdnTickRegion {
  name: string;
  /** Share of the CDN's requests from this region (shares sum to 1). */
  share: number;
}

export interface CdnSpec {
  regions: CdnTickRegion[];
  /** Objects in the catalog. */
  keys: number;
  /** Zipf exponent of object popularity. */
  zipf: number;
  /** Share of each region's requests that follow its own rotated hot set (0 = one world); see `regionalPopularity`. */
  locality: number;
  policy: "ttl" | "lru";
  /** TTL policy: seconds a copy lives after the origin fetch (Cache-Control max-age). */
  ttl: number;
  /** LRU policy: objects each edge holds. */
  edgeCapacity: number;
  /** Put an origin shield (one mid-tier cache) between the edges and the origin. */
  shield: boolean;
  /** LRU policy with a shield: objects the shield holds. */
  shieldCapacity: number;
  /** One-way seconds from an edge to the shield (paid twice by every edge miss when there is a shield). */
  shieldLatency: number;
  /** Simulated seconds at which every tier is purged (a bad deploy invalidated, a cache-key change). */
  purgeAt: number[];
  /** Start empty instead of in steady state. Default false. */
  startCold?: boolean;
}

export interface CdnRegionTick {
  name: string;
  /** Requests per second from this region. */
  rate: number;
  edgeHitRatio: number;
}

export interface CdnTick {
  /** Requests per second the edges served this tick. */
  requests: number;
  edgeHitRatio: number;
  regions: CdnRegionTick[];
  /** Share of edge misses the shield served, or null without a shield. */
  shieldHitRatio: number | null;
  /** Requests per second sent to the origin. */
  originRate: number;
  /** originRate / requests (the outgoing edges' weight is scaled by it). */
  originShare: number;
  /** True while the tiers are refilling after a purge or a cold start. */
  warming: boolean;
}

/** Largest catalog the tick model accepts (TTL ticks cost O(keys × regions)). */
export const MAX_CDN_KEYS = 20_000;

export function validateCdn(spec: CdnSpec): string[] {
  const errors: string[] = [];
  if (spec.regions.length < 1 || spec.regions.length > 8) errors.push("between 1 and 8 regions");
  let sum = 0;
  for (const r of spec.regions) {
    if (!(r.share >= 0)) errors.push(`${r.name}: share must be non-negative`);
    sum += r.share;
  }
  if (Math.abs(sum - 1) > 1e-6) errors.push("region shares must sum to 1");
  if (!Number.isInteger(spec.keys) || spec.keys < 1 || spec.keys > MAX_CDN_KEYS) errors.push(`keys must be an integer in [1, ${MAX_CDN_KEYS}]`);
  if (!(spec.zipf >= 0 && spec.zipf <= 3)) errors.push("zipf must be in [0, 3]");
  if (!(spec.locality >= 0 && spec.locality <= 1)) errors.push("locality must be in [0, 1]");
  if (spec.policy !== "ttl" && spec.policy !== "lru") errors.push("policy must be ttl or lru");
  if (spec.policy === "ttl" && !(spec.ttl > 0 && Number.isFinite(spec.ttl))) errors.push("ttl must be positive");
  if (spec.policy === "lru" && !(Number.isInteger(spec.edgeCapacity) && spec.edgeCapacity >= 0)) errors.push("edgeCapacity must be a non-negative integer");
  if (spec.policy === "lru" && spec.shield && !(Number.isInteger(spec.shieldCapacity) && spec.shieldCapacity >= 0)) errors.push("shieldCapacity must be a non-negative integer");
  if (!(spec.shieldLatency >= 0)) errors.push("shieldLatency must be non-negative");
  if (!spec.purgeAt.every((t) => Number.isFinite(t) && t >= 0)) errors.push("purge times must be non-negative");
  if (spec.policy === "lru" && spec.shield && (spec.purgeAt.length > 0 || spec.startCold)) {
    errors.push("purge and cold start need TTL tiers or no shield (a cold LRU shield has no warm-up model)");
  }
  return errors;
}

/** E over u in [0, f] of e^(−(A + B·u)). */
function meanDecay(a: number, b: number, f: number): number {
  const x = b * f;
  return x < 1e-9 ? Math.exp(-a) : (Math.exp(-a) * -Math.expm1(-x)) / x;
}

export class CdnTier {
  private readonly p: number[][];
  private readonly purges: number[];
  /** Region requests since the last purge (N_r). */
  private readonly since: number[];
  private lastPurge: number;
  private readonly steadyCache = new Map<string, CdnResult>();
  private readonly lruSteady: CdnResult | null = null;
  private readonly lruEdges: { pop: Popularity; t: number }[] = [];

  constructor(readonly spec: CdnSpec) {
    const errors = validateCdn(spec);
    if (errors.length > 0) throw new RangeError(errors.join("; "));
    this.p = regionalPopularity(spec.keys, spec.zipf, spec.regions.length, spec.locality);
    this.purges = [...spec.purgeAt].sort((a, b) => a - b);
    this.since = spec.regions.map(() => (spec.startCold ? 0 : Infinity));
    this.lastPurge = spec.startCold ? 0 : -Infinity;
    if (spec.policy === "lru") {
      // Hit ratios of LRU tiers do not depend on the rate: any positive rates in the right shares do.
      this.lruSteady = lruCdn(this.regionsAt(1), spec.edgeCapacity, spec.shield ? spec.shieldCapacity : null);
      this.lruEdges = this.p.map((row) => {
        const pop = groupPopularity([...row].sort((x, y) => y - x));
        return { pop, t: cheCharacteristicTime(pop, spec.edgeCapacity) };
      });
    }
  }

  private regionsAt(total: number): CdnRegion[] {
    return this.spec.regions.map((r, j) => ({ name: r.name, rate: total * r.share, popularity: this.p[j] }));
  }

  private steadyTtl(total: number): CdnResult {
    const key = total.toPrecision(6);
    let out = this.steadyCache.get(key);
    if (!out) {
      out = ttlCdn(this.regionsAt(Number(key)), this.spec.ttl, this.spec.shield);
      if (this.steadyCache.size > 4096) this.steadyCache.clear();
      this.steadyCache.set(key, out);
    }
    return out;
  }

  /**
   * Edge hits and origin fetches per second for TTL tiers during the first `f` (≤ 1) of a tick that
   * starts N_r requests after a purge, with region rates `rates`. Nothing expires yet: an edge holds
   * an object iff its region asked since the purge; the origin is fetched on an object's first request.
   */
  private warmTtl(rates: number[], f: number): { edgeHits: number[]; shieldRequests: number; origin: number } {
    const keys = this.spec.keys;
    const edgeHits = rates.map(() => 0);
    let shieldRequests = 0;
    let origin = 0;
    for (let i = 0; i < keys; i++) {
      let aAll = 0;
      let bAll = 0;
      for (let j = 0; j < rates.length; j++) {
        const q = this.p[j][i];
        if (q === 0) continue;
        const a = q * this.since[j];
        const b = q * rates[j];
        const miss = b * meanDecay(a, b, f); // region-j requests for i that find no edge copy, per second
        edgeHits[j] += b - miss;
        shieldRequests += miss;
        aAll += a;
        bAll += b;
      }
      origin += bAll * meanDecay(aAll, bAll, f);
    }
    return { edgeHits, shieldRequests, origin: this.spec.shield ? origin : shieldRequests };
  }

  /** One tick starting at second t in which the edges serve `requests` per second. Ticks in order. */
  tick(t: number, requests: number): CdnTick {
    const spec = this.spec;
    if (this.purges.length > 0 && this.purges[0] <= t) {
      while (this.purges.length > 0 && this.purges[0] <= t) this.purges.shift();
      this.since.fill(0);
      this.lastPurge = t;
    }
    const total = Math.max(0, requests);
    const rates = spec.regions.map((r) => total * r.share);
    let edgeHits: number[];
    let origin: number;
    let shieldRequests: number;
    let warming = false;
    if (spec.policy === "ttl") {
      const warmFor = Math.max(0, Math.min(1, this.lastPurge + spec.ttl - t));
      const steady = this.steadyTtl(total);
      const steadyHits = steady.regions.map((r) => r.rate * r.edgeHitRatio);
      const steadyShield = steady.regions.reduce((s, r) => s + r.edgeMissRate, 0);
      if (warmFor > 0 && total > 0) {
        warming = true;
        const w = this.warmTtl(rates, warmFor);
        const rest = 1 - warmFor;
        edgeHits = w.edgeHits.map((h, j) => h * warmFor + steadyHits[j] * rest);
        shieldRequests = w.shieldRequests * warmFor + steadyShield * rest;
        origin = w.origin * warmFor + steady.originRate * rest;
      } else {
        edgeHits = steadyHits;
        shieldRequests = steadyShield;
        origin = steady.originRate;
      }
    } else {
      const steady = this.lruSteady as CdnResult;
      warming = this.since.some((n, j) => n < this.lruEdges[j].t && rates[j] > 0);
      edgeHits = rates.map((rate, j) => {
        const e = this.lruEdges[j];
        const ratio = this.since[j] < e.t ? cappedWindowMean(e.pop, e.t, this.since[j], this.since[j] + rate) : steady.regions[j].edgeHitRatio;
        return rate * ratio;
      });
      shieldRequests = total - edgeHits.reduce((a, b) => a + b, 0);
      origin = spec.shield ? shieldRequests * (1 - (steady.shieldHitRatio ?? 0)) : shieldRequests;
    }
    for (let j = 0; j < rates.length; j++) this.since[j] += rates[j];
    const hits = edgeHits.reduce((a, b) => a + b, 0);
    return {
      requests: total,
      edgeHitRatio: total > 0 ? hits / total : 0,
      regions: spec.regions.map((r, j) => ({ name: r.name, rate: rates[j], edgeHitRatio: rates[j] > 0 ? edgeHits[j] / rates[j] : 0 })),
      shieldHitRatio: spec.shield ? (shieldRequests > 0 ? 1 - origin / shieldRequests : 0) : null,
      originRate: origin,
      originShare: total > 0 ? origin / total : 0,
      warming,
    };
  }
}
