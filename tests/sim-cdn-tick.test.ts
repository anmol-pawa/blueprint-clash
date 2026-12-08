// CDN in the tick model (D3e3b): steady states against the pure model, warm-up against the seeded
// simulator, the purge, the wiring into the simulation and the preset's lessons.
import { describe, expect, it } from "vitest";
import { lruCdn, regionalPopularity, ttlCdn } from "../lib/sim/cdn";
import { simulateCdn } from "../lib/sim/cdnSim";
import { CdnTier, validateCdn, type CdnSpec } from "../lib/sim/cdnTier";
import { cloneScenario, presetById } from "../lib/sim/presets";
import { runScenario } from "../lib/sim/run";
import { Simulation } from "../lib/sim/tick";
import { piecewiseRate, topologicalOrder, type Topology } from "../lib/sim/topology";

const REGIONS = [
  { name: "A", share: 0.6 },
  { name: "B", share: 0.3 },
  { name: "C", share: 0.1 },
];

function spec(over: Partial<CdnSpec> = {}): CdnSpec {
  return { regions: REGIONS, keys: 2000, zipf: 0.9, locality: 0.5, policy: "ttl", ttl: 30, edgeCapacity: 200, shield: false, shieldCapacity: 400, shieldLatency: 0.01, purgeAt: [], ...over };
}

function pureRegions(s: CdnSpec, rate: number) {
  const pop = regionalPopularity(s.keys, s.zipf, s.regions.length, s.locality);
  return s.regions.map((r, j) => ({ name: r.name, rate: rate * r.share, popularity: pop[j] }));
}

describe("CdnTier steady state", () => {
  it("TTL tiers equal ttlCdn at every tick's rate, with and without a shield", () => {
    for (const shield of [false, true]) {
      const s = spec({ shield });
      const tier = new CdnTier(s);
      [50, 400, 3000, 120].forEach((rate, t) => {
        const k = tier.tick(t, rate);
        const pure = ttlCdn(pureRegions(s, rate), s.ttl, shield);
        expect(k.warming).toBe(false);
        expect(k.edgeHitRatio).toBeCloseTo(pure.edgeHitRatio, 12);
        expect(k.originRate).toBeCloseTo(pure.originRate, 9);
        k.regions.forEach((r, j) => expect(r.edgeHitRatio).toBeCloseTo(pure.regions[j].edgeHitRatio, 12));
        if (shield) expect(k.shieldHitRatio).toBeCloseTo(pure.shieldHitRatio as number, 12);
        else expect(k.shieldHitRatio).toBeNull();
      });
    }
  });

  it("LRU tiers equal lruCdn and do not depend on the rate", () => {
    for (const shield of [false, true]) {
      const s = spec({ policy: "lru", shield });
      const tier = new CdnTier(s);
      const pure = lruCdn(pureRegions(s, 1), s.edgeCapacity, shield ? s.shieldCapacity : null);
      for (const [t, rate] of [[0, 10], [1, 900], [2, 5000]]) {
        const k = tier.tick(t, rate);
        expect(k.edgeHitRatio).toBeCloseTo(pure.edgeHitRatio, 12);
        expect(k.originShare).toBeCloseTo(pure.originShare, 12);
      }
    }
  });

  it("a shield cuts the origin's load but lowers edge hits (copies expire together)", () => {
    const off = new CdnTier(spec({ ttl: 20 })).tick(0, 500);
    const on = new CdnTier(spec({ ttl: 20, shield: true })).tick(0, 500);
    expect(on.originRate).toBeLessThan(0.6 * off.originRate);
    expect(on.edgeHitRatio).toBeLessThan(off.edgeHitRatio);
  });

  it("no traffic: nothing to the origin", () => {
    const k = new CdnTier(spec()).tick(0, 0);
    expect(k.originRate).toBe(0);
    expect(k.originShare).toBe(0);
  });
});

describe("CdnTier warm-up against the seeded simulator", () => {
  // Cold tiers, 25 s at 400 req/s, counted from the first request; TTL longer than the horizon.
  const rate = 400;
  const seconds = 25;
  const cases: [string, Partial<CdnSpec>, boolean][] = [
    ["TTL edges, no shield", { policy: "ttl", ttl: 1e6 }, false],
    ["TTL edges and shield", { policy: "ttl", ttl: 1e6, shield: true }, true],
    ["LRU edges, no shield", { policy: "lru" }, false],
  ];
  for (const [name, over, shield] of cases) {
    it(name, () => {
      const s = spec({ ...over, startCold: true });
      const tier = new CdnTier(s);
      const hits = [0, 0, 0];
      let origin = 0;
      for (let t = 0; t < seconds; t++) {
        const k = tier.tick(t, rate);
        if (t === 0 || s.policy === "ttl") expect(k.warming).toBe(true);
        k.regions.forEach((r, j) => (hits[j] += r.rate * r.edgeHitRatio));
        origin += k.originRate;
      }
      const regions = pureRegions(s, rate);
      const simHits = [0, 0, 0];
      let simOrigin = 0;
      const runs = 30;
      for (let seed = 1; seed <= runs; seed++) {
        const sim = simulateCdn({
          regions,
          edge: { capacity: s.policy === "lru" ? s.edgeCapacity : Infinity, ttl: Infinity },
          shield: shield ? { capacity: Infinity, ttl: Infinity } : null,
          ageFromShield: true,
          warmup: 0,
          requests: rate * seconds,
          seed,
        });
        sim.regions.forEach((r, j) => (simHits[j] += r.edgeHits / runs));
        simOrigin += sim.originFetches / runs;
      }
      hits.forEach((h, j) => expect(Math.abs(h - simHits[j]) / simHits[j]).toBeLessThan(0.02));
      expect(Math.abs(origin - simOrigin) / simOrigin).toBeLessThan(0.02);
    });
  }

  it("the first instant after a purge sends everything to the origin; warm-up ends after one TTL", () => {
    const s = spec({ shield: true, ttl: 10, purgeAt: [5] });
    const tier = new CdnTier(s);
    const ticks = Array.from({ length: 20 }, (_, t) => tier.tick(t, 1e-6 + (t === 5 ? 1e-9 : 300)));
    expect(ticks[4].warming).toBe(false);
    expect(ticks[5].warming).toBe(true);
    expect(ticks[5].originShare).toBeCloseTo(1, 6);
    expect(ticks[14].warming).toBe(true);
    expect(ticks[15].warming).toBe(false);
    for (let t = 6; t < 14; t++) expect(ticks[t + 1].originShare).toBeLessThan(ticks[t].originShare);
    expect(ticks[15].originRate).toBeCloseTo(ttlCdn(pureRegions(s, 300 + 1e-6), 10, true).originRate, 6);
  });

  it("warm-up is counted in requests, so a slower ramp warms the same per request", () => {
    // Two cold runs that send the same 6,000 requests, as 600 x 10 s or 300 x 20 s, see the same origin fetches.
    const fetched = (rate: number, secs: number) => {
      const tier = new CdnTier(spec({ ttl: 1e6, startCold: true }));
      let o = 0;
      for (let t = 0; t < secs; t++) o += tier.tick(t, rate).originRate;
      return o;
    };
    expect(fetched(600, 10)).toBeCloseTo(fetched(300, 20), 0);
  });

  it("a tick straddling the end of warm-up blends both", () => {
    const s = spec({ ttl: 2.5, startCold: true });
    const tier = new CdnTier(s);
    tier.tick(0, 200);
    tier.tick(1, 200);
    const k = tier.tick(2, 200);
    const steady = ttlCdn(pureRegions(s, 200), 2.5, false);
    // Independent check: integrate the warm origin rate Σ λ_ri·e^(−p_ri·(N_r + λ_r·u)) over the first
    // half of the tick numerically (midpoint rule), then blend with the steady state for the second half.
    const regions = pureRegions(s, 200);
    let warmOrigin = 0;
    const steps = 400;
    for (let k = 0; k < steps; k++) {
      const u = ((k + 0.5) / steps) * 0.5;
      for (const r of regions) for (const p of r.popularity) warmOrigin += (r.rate * p * Math.exp(-p * r.rate * (2 + u))) / steps;
    }
    expect(k.warming).toBe(true);
    expect(k.originRate).toBeCloseTo(0.5 * warmOrigin + 0.5 * steady.originRate, 4);
    expect(tier.tick(3, 200).originRate).toBeCloseTo(steady.originRate, 9);
  });
});

describe("validation", () => {
  it("rejects bad specs", () => {
    expect(validateCdn(spec())).toEqual([]);
    expect(validateCdn(spec({ regions: [{ name: "A", share: 0.5 }] }))).toContain("region shares must sum to 1");
    expect(validateCdn(spec({ keys: 0 })).length).toBe(1);
    expect(validateCdn(spec({ ttl: 0 })).length).toBe(1);
    expect(validateCdn(spec({ policy: "lru", shield: true, purgeAt: [3] })).length).toBe(1);
    expect(validateCdn(spec({ policy: "lru", shield: true, startCold: true })).length).toBe(1);
    expect(validateCdn(spec({ policy: "lru", purgeAt: [3] }))).toEqual([]);
    expect(() => new CdnTier(spec({ zipf: -1 }))).toThrow(RangeError);
  });

  it("a CDN cannot be a store or a queue", () => {
    const topology: Topology = {
      entry: "edge",
      components: [{ id: "edge", servers: 1, serviceRate: 10, queueLimit: 0, timeout: 1, cdn: spec(), queue: { maxAttempts: 3, backoff: 1, maxBackoff: 1, poisonShare: 0, publishLatency: 0, pausedAt: [] } as never }],
      edges: [],
    };
    expect(() => topologicalOrder(topology)).toThrow(/CDN cannot be combined/);
  });
});

describe("CDN in the simulation", () => {
  const topology = (cdn: CdnSpec): Topology => ({
    entry: "edge",
    components: [
      { id: "edge", servers: 32, serviceRate: 500, queueLimit: 100, timeout: 1, cdn },
      { id: "origin", servers: 100, serviceRate: 100, queueLimit: 100, timeout: 1 },
    ],
    edges: [{ from: "edge", to: "origin", weight: 1, latency: 0.05, retries: 0 }],
  });

  it("the origin receives only what misses every tier, and misses pay the shield round trip", () => {
    const cdn = spec({ shield: true, shieldLatency: 0.02 });
    const ticks = new Simulation(topology(cdn), () => 1000).run(3);
    const t = ticks[2];
    const k = t.nodes.edge.cdn!;
    expect(t.nodes.origin.arrivals).toBeCloseTo(t.nodes.edge.served * k.originShare, 9);
    const plain = new Simulation(topology({ ...cdn, shieldLatency: 0 }), () => 1000).run(3)[2];
    expect(t.nodes.edge.meanLatency - plain.nodes.edge.meanLatency).toBeCloseTo((1 - k.edgeHitRatio) * 0.04, 12);
    expect(t.meanLatency - plain.meanLatency).toBeCloseTo((1 - k.edgeHitRatio) * 0.04, 12);
  });

  it("is deterministic", () => {
    const s = presetById("cdn")!;
    expect(runScenario(s)).toEqual(runScenario(cloneScenario(s)));
  });
});

describe("preset cdn: the lessons", () => {
  const variant = (edit: (c: CdnSpec) => void) => {
    const s = cloneScenario(presetById("cdn")!);
    edit(s.topology.components.find((c) => c.cdn)!.cdn!);
    return { run: runScenario(s), ticks: new Simulation(s.topology, piecewiseRate(s.traffic)).run(s.seconds) };
  };
  const base = variant(() => {});
  const noShield = variant((c) => (c.shield = false));

  it("steady state: quiet regions miss more; the shield keeps the origin at ρ 0.39", () => {
    const k = base.ticks[80].nodes.edge.cdn!;
    expect(k.regions.map((r) => r.edgeHitRatio)).toEqual([expect.closeTo(0.916, 3), expect.closeTo(0.876, 3), expect.closeTo(0.822, 3), expect.closeTo(0.586, 3)]);
    expect(k.shieldHitRatio).toBeCloseTo(0.707, 3);
    expect(k.originRate).toBeCloseTo(154.2, 1);
    expect(base.run.series.nodes.origin.rho[80]).toBeCloseTo(0.385, 3);
    expect(base.run.series.latencyMs[80]).toBeCloseTo(32.3, 1);
  });

  it("no shield: edges hit a little more, the origin is overloaded all run", () => {
    const k = noShield.ticks[80].nodes.edge.cdn!;
    expect(k.edgeHitRatio).toBeCloseTo(0.885, 3);
    expect(base.ticks[80].nodes.edge.cdn!.edgeHitRatio).toBeCloseTo(0.868, 3);
    expect(k.originRate).toBeCloseTo(460, 0);
    expect(noShield.run.series.nodes.origin.rho[80]).toBeCloseTo(1.15, 2);
    expect(noShield.run.summary.successRatio).toBeCloseTo(0.969, 3);
    expect(noShield.run.series.latencyMs[80]).toBeCloseTo(96.6, 1);
  });

  it("the purge at 90 s: six times the origin's capacity, about 12 % failures for 10 s", () => {
    const k = base.ticks[90].nodes.edge.cdn!;
    expect(k.warming).toBe(true);
    expect(k.originRate).toBeCloseTo(2424, 0);
    expect(base.run.series.nodes.origin.rho[90]).toBeCloseTo(6.06, 2);
    const failed = (ticks: typeof base.ticks) => 1 - ticks.slice(90, 100).reduce((a, t) => a + t.goodput / t.offered, 0) / 10;
    expect(failed(base.ticks)).toBeCloseTo(0.117, 3);
    expect(failed(noShield.ticks)).toBeCloseTo(0.307, 3);
    expect(base.ticks[95].nodes.edge.cdn!.edgeHitRatio).toBeCloseTo(0.652, 3);
    expect(base.ticks[150].nodes.edge.cdn!.warming).toBe(false);
  });

  it("a longer TTL lowers the steady origin load, not the purge herd", () => {
    const long = variant((c) => (c.ttl = 300));
    expect(long.run.series.nodes.origin.rho[80]).toBeCloseTo(0.082, 3);
    expect(long.run.series.nodes.origin.rho[90]).toBeCloseTo(base.run.series.nodes.origin.rho[90], 9);
  });
});
