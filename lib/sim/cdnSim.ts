// Seeded event simulator for a CDN (edges by region plus an optional origin shield), used only to
// validate the closed forms in `cdn.ts` (ARCH §4 validation tests). Each tier can be bounded by a
// capacity (exact LRU), by a ttl (expire-after-write), or both.
import { KeySampler } from "./cacheSim";
import type { CdnRegion } from "./cdn";
import { Rng } from "./rng";

export interface TierSpec {
  /** LRU capacity in objects; Infinity = unbounded. */
  capacity: number;
  /** Seconds a fetched copy stays valid; Infinity = never expires. */
  ttl: number;
}

export interface CdnSimSpec {
  regions: readonly CdnRegion[];
  /** One spec for every edge, or one per region. */
  edge: TierSpec | readonly TierSpec[];
  /** Null = edges fetch from the origin. */
  shield: TierSpec | null;
  /** With a shield: an edge copy expires when the shield's copy does (`Age` passed on). */
  ageFromShield: boolean;
  /** Requests skipped before counting (cache warm-up). */
  warmup: number;
  /** Requests counted. */
  requests: number;
  seed: number;
}

export interface CdnSimResult {
  regions: { requests: number; edgeHits: number }[];
  shieldRequests: number;
  shieldHits: number;
  originFetches: number;
  /** Simulated seconds covered by the counted requests. */
  seconds: number;
}

/** One cache tier: insertion-ordered Map as the LRU list, value = expiry time. */
class Tier {
  private readonly entries = new Map<number, number>();
  constructor(private readonly spec: TierSpec) {}

  /** Expiry of a valid copy (and marks it most recent), or null on a miss. */
  lookup(key: number, now: number): number | null {
    const expiry = this.entries.get(key);
    if (expiry === undefined) return null;
    this.entries.delete(key);
    if (expiry <= now) return null;
    this.entries.set(key, expiry);
    return expiry;
  }

  store(key: number, expiry: number): void {
    if (this.spec.capacity <= 0) return;
    this.entries.delete(key);
    this.entries.set(key, expiry);
    if (this.entries.size > this.spec.capacity) this.entries.delete(this.entries.keys().next().value as number);
  }
}

export function simulateCdn(spec: CdnSimSpec): CdnSimResult {
  const { regions } = spec;
  const edgeSpecs = Array.isArray(spec.edge) ? (spec.edge as readonly TierSpec[]) : regions.map(() => spec.edge as TierSpec);
  const edges = edgeSpecs.map((s) => new Tier(s));
  const shield = spec.shield ? new Tier(spec.shield) : null;
  const samplers = regions.map((r) => new KeySampler(r.popularity));
  const total = regions.reduce((a, r) => a + r.rate, 0);
  const cumulative: number[] = [];
  regions.reduce((acc, r) => {
    cumulative.push(acc + r.rate);
    return acc + r.rate;
  }, 0);
  const rng = new Rng(spec.seed);
  const out: CdnSimResult = {
    regions: regions.map(() => ({ requests: 0, edgeHits: 0 })),
    shieldRequests: 0,
    shieldHits: 0,
    originFetches: 0,
    seconds: 0,
  };
  let now = 0;
  let start = 0;
  for (let n = 0; n < spec.warmup + spec.requests; n++) {
    now += rng.exp(total);
    if (n === spec.warmup) start = now;
    const counting = n >= spec.warmup;
    const u = rng.next() * total;
    let r = 0;
    while (r < regions.length - 1 && cumulative[r] < u) r++;
    const key = samplers[r].sample(rng);
    if (counting) out.regions[r].requests += 1;
    if (edges[r].lookup(key, now) !== null) {
      if (counting) out.regions[r].edgeHits += 1;
      continue;
    }
    let expiry: number;
    if (shield) {
      if (counting) out.shieldRequests += 1;
      const held = shield.lookup(key, now);
      if (held !== null) {
        if (counting) out.shieldHits += 1;
        expiry = held;
      } else {
        if (counting) out.originFetches += 1;
        expiry = now + spec.shield!.ttl;
        shield.store(key, expiry);
      }
      if (!spec.ageFromShield) expiry = now + edgeSpecs[r].ttl;
      else expiry = Math.min(expiry, now + edgeSpecs[r].ttl);
    } else {
      if (counting) out.originFetches += 1;
      expiry = now + edgeSpecs[r].ttl;
    }
    edges[r].store(key, expiry);
  }
  out.seconds = now - start;
  return out;
}
