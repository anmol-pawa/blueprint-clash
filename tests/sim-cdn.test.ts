import { describe, expect, it } from "vitest";
import { lruCdn, poissonShieldHitRatio, regionalPopularity, ttlCdn, type CdnRegion } from "../lib/sim/cdn";
import { simulateCdn, type CdnSimResult } from "../lib/sim/cdnSim";

const INF = Infinity;

function world(keys: number, s: number, rates: readonly number[], locality: number): CdnRegion[] {
  const pop = regionalPopularity(keys, s, rates.length, locality);
  return rates.map((rate, i) => ({ name: `r${i}`, rate, popularity: pop[i] }));
}

const edgeRatio = (sim: CdnSimResult, r: number) => sim.regions[r].edgeHits / sim.regions[r].requests;
const shieldRatio = (sim: CdnSimResult) => sim.shieldHits / sim.shieldRequests;
const originPerSecond = (sim: CdnSimResult) => sim.originFetches / sim.seconds;

describe("inputs", () => {
  it("regional popularity: sums to 1, locality 0 is one world, local hot sets rotate", () => {
    const one = regionalPopularity(100, 1, 4, 0);
    for (const p of one) expect(p).toEqual(one[0]);
    const mixed = regionalPopularity(100, 1, 4, 0.5);
    for (const p of mixed) expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    // Region 2's local hot object is object 50 (rotation 2 × 25), carrying half of Zipf's top share.
    const top = one[0][0];
    expect(mixed[2][50]).toBeCloseTo(0.5 * top + 0.5 * one[0][50], 12);
    expect(mixed[0][0]).toBeCloseTo(top, 12);
  });

  it("rejects bad regions and capacities", () => {
    expect(() => ttlCdn([], 10, false)).toThrow(RangeError);
    expect(() => ttlCdn([{ name: "a", rate: 1, popularity: [0.5, 0.4] }], 10, false)).toThrow(/sum to 1/);
    expect(() => ttlCdn(world(10, 1, [1], 0), -1, false)).toThrow(/ttl/);
    expect(() => ttlCdn([...world(10, 1, [1], 0), { name: "b", rate: 1, popularity: [1] }], 1, true)).toThrow(/same catalog/);
    expect(() => lruCdn(world(10, 1, [1, 2], 0), [5], null)).toThrow(/per region/);
    expect(() => lruCdn(world(10, 1, [1], 0), 5, -1)).toThrow(/shield/);
    expect(() => regionalPopularity(10, 1, 2, 1.5)).toThrow(/locality/);
  });
});

describe("TTL-bound CDN (exact)", () => {
  it("one object: hit ratio λτ / (1 + λτ); one region behind a shield changes nothing at the edge", () => {
    const one: CdnRegion[] = [{ name: "solo", rate: 2, popularity: [1] }];
    const plain = ttlCdn(one, 3, false);
    expect(plain.edgeHitRatio).toBeCloseTo(6 / 7, 12);
    expect(plain.originRate).toBeCloseTo(2 / 7, 12);
    const shielded = ttlCdn(one, 3, true);
    expect(shielded.edgeHitRatio).toBeCloseTo(6 / 7, 12);
    expect(shielded.shieldHitRatio).toBeCloseTo(0, 12);
    expect(shielded.originRate).toBeCloseTo(2 / 7, 12);
  });

  it("two equal regions on one object: origin Λ/(1 + Λτ) with a shield, Σ λ/(1 + λτ) without", () => {
    const two: CdnRegion[] = [
      { name: "a", rate: 1, popularity: [1] },
      { name: "b", rate: 1, popularity: [1] },
    ];
    expect(ttlCdn(two, 4, false).originRate).toBeCloseTo(2 / 5, 12);
    const shielded = ttlCdn(two, 4, true);
    expect(shielded.originRate).toBeCloseTo(2 / 9, 12);
    // Per cycle each region: requests 1/2 + 4, misses 1/2 + 1/2 (1 − e^−4).
    const misses = 0.5 + 0.5 * -Math.expm1(-4);
    expect(shielded.regions[0].edgeHitRatio).toBeCloseTo(1 - misses / 4.5, 12);
    expect(shielded.shieldHitRatio).toBeCloseTo(1 - 1 / (2 * misses), 12);
  });

  const regions = world(2000, 0.9, [200, 50, 10], 0.3);

  for (const shield of [false, true]) {
    it(`matches the simulator by region (${shield ? "shield passing Age on" : "no shield"})`, () => {
      const model = ttlCdn(regions, 60, shield);
      const sim = simulateCdn({
        regions,
        edge: { capacity: INF, ttl: 60 },
        shield: shield ? { capacity: INF, ttl: 60 } : null,
        ageFromShield: true,
        warmup: 50_000,
        requests: 600_000,
        seed: 3,
      });
      model.regions.forEach((r, j) => expect(Math.abs(edgeRatio(sim, j) - r.edgeHitRatio)).toBeLessThan(0.008));
      if (shield) expect(Math.abs(shieldRatio(sim) - (model.shieldHitRatio ?? 0))).toBeLessThan(0.008);
      expect(originPerSecond(sim) / model.originRate).toBeGreaterThan(0.98);
      expect(originPerSecond(sim) / model.originRate).toBeLessThan(1.02);
    });
  }

  it("lessons: quiet regions miss more; a shield cuts origin load but shortens edge copies", () => {
    const plain = ttlCdn(regions, 60, false);
    const shielded = ttlCdn(regions, 60, true);
    expect(plain.regions.map((r) => r.edgeHitRatio)).toEqual([
      expect.closeTo(0.884, 3),
      expect.closeTo(0.710, 3),
      expect.closeTo(0.466, 3),
    ]);
    expect(plain.originRate).toBeCloseTo(42.9, 1);
    expect(shielded.originRate).toBeCloseTo(25.3, 1);
    expect(shielded.shieldHitRatio).toBeCloseTo(0.458, 3);
    shielded.regions.forEach((r, j) => expect(r.edgeHitRatio).toBeLessThan(plain.regions[j].edgeHitRatio));
    expect(shielded.regions[2].edgeHitRatio).toBeCloseTo(0.415, 3);
    // A longer ttl helps the quiet region most (and is the staleness bill).
    expect(ttlCdn(regions, 600, false).regions[2].edgeHitRatio).toBeGreaterThan(0.75);
  });
});

describe("capacity-bound CDN (LRU tiers)", () => {
  it("edge hit ratio follows Che and does not depend on the request rate", () => {
    const regions = world(5000, 0.8, [200, 100, 50, 20], 0.3);
    const model = lruCdn(regions, 200, null);
    const sim = simulateCdn({ regions, edge: { capacity: 200, ttl: INF }, shield: null, ageFromShield: true, warmup: 200_000, requests: 800_000, seed: 5 });
    model.regions.forEach((r, j) => expect(Math.abs(edgeRatio(sim, j) - r.edgeHitRatio)).toBeLessThan(0.01));
    expect(model.shieldHitRatio).toBeNull();
    expect(model.originRate).toBeCloseTo(model.regions.reduce((a, r) => a + r.edgeMissRate, 0), 9);
    const quiet = lruCdn(world(5000, 0.8, [2, 1, 0.5, 0.2], 0.3), 200, null);
    quiet.regions.forEach((r, j) => expect(r.edgeHitRatio).toBeCloseTo(model.regions[j].edgeHitRatio, 12));
  });

  it("edge cases: an edge that fits the catalog hits everything; capacity 0 hits nothing", () => {
    const regions = world(50, 1, [10, 5], 0);
    expect(lruCdn(regions, 50, 10).edgeHitRatio).toBeCloseTo(1, 12);
    expect(lruCdn(regions, 50, 10).originRate).toBe(0);
    const none = lruCdn(regions, 0, 50);
    expect(none.edgeHitRatio).toBe(0);
    expect(none.shieldHitRatio).toBe(1);
    expect(lruCdn(regions, 0, 0).originRate).toBeCloseTo(15, 9);
  });

  // [zipf s, region rates, edge capacity, shield capacity, locality]
  const cases: [number, number[], number, number, number][] = [
    [0.8, [200, 100, 50, 20], 200, 400, 0],
    [0.8, [200, 100, 50, 20], 200, 800, 0.6],
    [1.1, [100], 100, 500, 0],
    [0.8, [100, 100, 100, 100, 100, 100, 100, 100], 500, 1000, 0],
    [1.0, [300, 30], 50, 2000, 0],
    [0.7, [100, 100], 1000, 300, 0],
  ];

  for (const [s, rates, edge, shield, locality] of cases) {
    it(`shield (renewal miss streams) matches the simulator: s ${s}, ${rates.length} edges of ${edge}, shield ${shield}`, () => {
      const regions = world(5000, s, rates, locality);
      const model = lruCdn(regions, edge, shield);
      const sim = simulateCdn({
        regions,
        edge: { capacity: edge, ttl: INF },
        shield: { capacity: shield, ttl: INF },
        ageFromShield: true,
        warmup: 300_000,
        requests: 1_000_000,
        seed: 9,
      });
      const measured = shieldRatio(sim);
      expect(Math.abs((model.shieldHitRatio ?? 0) - measured)).toBeLessThan(0.03 * measured + 0.002);
      expect(Math.abs(originPerSecond(sim) / model.originRate - 1)).toBeLessThan(0.02);
      // The naive Poisson merge never does better, and is far off when edges have absorbed the reuse.
      expect(poissonShieldHitRatio(regions, edge, shield)).toBeGreaterThan(measured - 0.004);
    });
  }

  it("lesson: a small shield behind big edges is nearly useless, and the Poisson merge hides it", () => {
    const regions = world(5000, 0.7, [100, 100], 0);
    const model = lruCdn(regions, 1000, 300);
    expect(model.shieldHitRatio).toBeCloseTo(0.037, 3);
    expect(poissonShieldHitRatio(regions, 1000, 300)).toBeGreaterThan(1.8 * (model.shieldHitRatio ?? 0));
    // Many small edges in front of a big shield: the shield earns its keep.
    const many = lruCdn(world(5000, 0.8, [100, 100, 100, 100, 100, 100, 100, 100], 0), 500, 1000);
    expect(many.shieldHitRatio).toBeCloseTo(0.278, 3);
  });
});

describe("simulator", () => {
  it("is deterministic per seed, and a shield that does not pass Age on keeps edge copies longer", () => {
    const regions = world(500, 1, [20, 5], 0);
    const spec = { regions, edge: { capacity: INF, ttl: 30 }, shield: { capacity: INF, ttl: 30 }, ageFromShield: true, warmup: 1000, requests: 50_000, seed: 11 };
    expect(simulateCdn(spec)).toEqual(simulateCdn(spec));
    const fresh = simulateCdn({ ...spec, ageFromShield: false });
    const aged = simulateCdn(spec);
    expect(edgeRatio(fresh, 1)).toBeGreaterThan(edgeRatio(aged, 1));
  });
});
