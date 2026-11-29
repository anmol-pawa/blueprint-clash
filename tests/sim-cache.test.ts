import { describe, expect, it } from "vitest";
import {
  CacheModel,
  groupPopularity,
  cheCharacteristicTime,
  lfuHitRatio,
  lruHitRatio,
  lruWarmupHitRatio,
  lruWarmupMeanHitRatio,
  ttlHitRatio,
  ttlOccupancy,
  zipfPopularity,
} from "@/lib/sim/cache";
import { KeySampler, simulateLru, simulateLruWindows, simulateTtlWindows } from "@/lib/sim/cacheSim";
import { Rng } from "@/lib/sim/rng";

describe("Zipf popularity and sampling", () => {
  it("sums to 1 and follows 1/i^s", () => {
    const p = zipfPopularity(1000, 0.9);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(p[0] / p[9]).toBeCloseTo(Math.pow(10, 0.9), 10);
    expect(zipfPopularity(4, 0)).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it("the sampler reproduces the probabilities", () => {
    const p = zipfPopularity(50, 1);
    const sampler = new KeySampler(p);
    const rng = new Rng(7);
    const counts = new Array<number>(50).fill(0);
    const n = 200_000;
    for (let i = 0; i < n; i++) counts[sampler.sample(rng)] += 1;
    for (const i of [0, 1, 4, 49]) expect(Math.abs(counts[i] / n - p[i])).toBeLessThan(0.004);
  });
});

describe("Che approximation for LRU", () => {
  it("T solves sum(1 - e^(-p_i T)) = C, with the edge cases", () => {
    const p = zipfPopularity(2000, 1);
    const t = cheCharacteristicTime(p, 100);
    expect(p.reduce((s, pi) => s - Math.expm1(-pi * t), 0)).toBeCloseTo(100, 6);
    expect(cheCharacteristicTime(p, 0)).toBe(0);
    expect(cheCharacteristicTime(p, 2000)).toBe(Infinity);
    expect(lruHitRatio(p, 0)).toBe(0);
    expect(lruHitRatio(p, 2000)).toBe(1);
  });

  it("uniform popularity gives exactly C / N", () => {
    const p = zipfPopularity(500, 0);
    for (const c of [1, 50, 250, 499]) expect(lruHitRatio(p, c)).toBeCloseTo(c / 500, 9);
  });

  it("matches an exact LRU simulation within 0.015 for Zipf 0.8 to 1.2", () => {
    const keys = 5000;
    for (const s of [0.8, 1.0, 1.2]) {
      const p = zipfPopularity(keys, s);
      for (const capacity of [50, 250, 1000]) {
        const sim = simulateLru(p, capacity, 300_000, 11 + capacity, 50_000);
        const che = lruHitRatio(p, capacity);
        expect(Math.abs(sim.hits / sim.requests - che), `s=${s} C=${capacity}`).toBeLessThan(0.015);
      }
    }
  });

  it("is monotone in capacity and in skew, and never beats static LFU", () => {
    let prev = 0;
    const p = zipfPopularity(3000, 0.9);
    for (const c of [10, 100, 500, 1500]) {
      const h = lruHitRatio(p, c);
      expect(h).toBeGreaterThan(prev);
      expect(h).toBeLessThanOrEqual(lfuHitRatio(p, c) + 1e-12);
      prev = h;
    }
    expect(lruHitRatio(zipfPopularity(3000, 1.2), 100)).toBeGreaterThan(lruHitRatio(zipfPopularity(3000, 0.8), 100));
  });

  it("warm-up after a flush tracks an exact cold-start simulation", () => {
    const p = zipfPopularity(5000, 1);
    const capacity = 500;
    const window = 2000;
    const runs = 6;
    const avg = new Array<number>(20).fill(0);
    for (let r = 0; r < runs; r++) {
      simulateLruWindows(p, capacity, 20 * window, window, 100 + r).forEach((h, i) => (avg[i] += h / runs));
    }
    for (let i = 0; i < 20; i++) {
      const model = lruWarmupMeanHitRatio(p, capacity, i * window, (i + 1) * window);
      expect(Math.abs(avg[i] - model), `window ${i}`).toBeLessThan(0.02);
    }
    expect(lruWarmupHitRatio(p, capacity, 0)).toBe(0);
    expect(lruWarmupHitRatio(p, capacity, 1e9)).toBeCloseTo(lruHitRatio(p, capacity), 12);
  });
});

describe("grouped popularity (the tick model's fast path)", () => {
  it("keeps the mass and the key count, and shrinks 10^5 keys to about 10^3 groups", () => {
    const p = zipfPopularity(100_000, 0.9);
    const g = groupPopularity(p);
    expect(g.keys).toBe(100_000);
    expect(g.n.reduce((a, b) => a + b, 0)).toBe(100_000);
    expect(g.q.reduce((a, q, i) => a + q * g.n[i], 0)).toBeCloseTo(1, 12);
    expect(g.q.length).toBeLessThan(1500);
  });

  it("moves every hit ratio by less than 1e-4", () => {
    for (const s of [0.6, 1.0, 1.2]) {
      const p = zipfPopularity(20_000, s);
      const g = groupPopularity(p);
      for (const c of [100, 2000, 10_000]) {
        expect(Math.abs(lruHitRatio(g, c) - lruHitRatio(p, c))).toBeLessThan(1e-4);
        expect(Math.abs(lruWarmupMeanHitRatio(g, c, 500, 3000) - lruWarmupMeanHitRatio(p, c, 500, 3000))).toBeLessThan(1e-4);
      }
      expect(Math.abs(ttlHitRatio(g, 1000, 5) - ttlHitRatio(p, 1000, 5))).toBeLessThan(1e-4);
    }
  });
});

describe("TTL cache (expire-after-write)", () => {
  it("one key: hit ratio is λT / (1 + λT)", () => {
    expect(ttlHitRatio([1], 4, 0.5)).toBeCloseTo(2 / 3, 12);
    expect(ttlOccupancy([1], 4, 0.5)).toBeCloseTo(2 / 3, 12);
    expect(ttlHitRatio([1], 4, 0)).toBe(0);
  });

  it("matches an exact Poisson simulation in steady state", () => {
    const p = zipfPopularity(2000, 0.9);
    for (const [rate, ttl] of [[500, 2], [2000, 10], [200, 30]] as const) {
      // Ten windows of 4 TTLs; the first three (the cold start) are skipped.
      const tail = simulateTtlWindows(p, rate, ttl, 40 * ttl, 4 * ttl, 9).slice(3);
      const simTail = tail.reduce((a, b) => a + b, 0) / tail.length;
      expect(Math.abs(simTail - ttlHitRatio(p, rate, ttl)), `rate=${rate} ttl=${ttl}`).toBeLessThan(0.01);
    }
  });

  it("before one TTL has passed, a key is cached iff it was requested since the start", () => {
    const p = zipfPopularity(2000, 0.9);
    const rate = 400;
    const ttl = 20;
    const runs = 5;
    const avg = new Array<number>(10).fill(0);
    for (let r = 0; r < runs; r++) {
      simulateTtlWindows(p, rate, ttl, ttl, 2, 40 + r).forEach((h, i) => (avg[i] += h / runs));
    }
    const model = new CacheModel({ keys: 2000, zipf: 0.9, policy: "ttl", capacity: 0, ttl, flushAt: [] });
    for (let i = 0; i < 10; i++) {
      // Two one-second ticks per two-second window.
      const h = (model.tick(2 * i, rate) + model.tick(2 * i + 1, rate)) / 2;
      expect(Math.abs(avg[i] - h), `window ${i}`).toBeLessThan(0.02);
    }
    // After one TTL the model switches to the steady-state renewal formula.
    for (let t = 20; t < 30; t++) {
      expect(model.tick(t, rate)).toBeCloseTo(ttlHitRatio(groupPopularity(p), rate, ttl), 12);
    }
  });
});

describe("CacheModel in the tick model", () => {
  const spec = { keys: 10_000, zipf: 1, policy: "lru" as const, capacity: 1000, ttl: 0, flushAt: [30] };

  it("warms from empty, holds the Che steady state, and drops to cold on a flush", () => {
    const model = new CacheModel(spec);
    const steady = lruHitRatio(groupPopularity(zipfPopularity(10_000, 1)), 1000);
    const hits = Array.from({ length: 40 }, (_, t) => model.tick(t, 1000));
    expect(hits[0]).toBeLessThan(steady);
    expect(hits[25]).toBeCloseTo(steady, 12);
    expect(hits[30]).toBeLessThan(hits[29] - 0.1);
    expect(hits[39]).toBeCloseTo(steady, 12);
    for (let t = 1; t < 30; t++) expect(hits[t]).toBeGreaterThanOrEqual(hits[t - 1]);
  });

  it("is deterministic and warm-up depends on requests, not seconds", () => {
    const a = new CacheModel(spec);
    const b = new CacheModel(spec);
    for (let t = 0; t < 10; t++) expect(a.tick(t, 500)).toBe(b.tick(t, 500));
    const slow = new CacheModel({ ...spec, flushAt: [] });
    const fast = new CacheModel({ ...spec, flushAt: [] });
    const first = slow.tick(0, 1000);
    const second = slow.tick(1, 1000);
    const both = fast.tick(0, 2000);
    expect((first + second) / 2).toBeCloseTo(both, 12);
  });
});
