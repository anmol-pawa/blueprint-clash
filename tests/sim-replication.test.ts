import { describe, expect, it } from "vitest";
import { zipfPopularity } from "@/lib/sim/cache";
import {
  applyUtilisation,
  failoverEstimate,
  lagExceeds,
  lagQuantile,
  lagStats,
  primaryPinWindow,
  readScaling,
  readYourWritesMiss,
  staleProbability,
  staleProbabilityByLagWindow,
  staleReadFraction,
  validateReplication,
  type ReplicationSpec,
} from "@/lib/sim/replication";
import { sampleMean, sampleQuantile, simulateReplication } from "@/lib/sim/replicationSim";

const rel = (a: number, b: number): number => Math.abs(a - b) / b;
const ZIPF = zipfPopularity(1000, 1.0);
const BASE: ReplicationSpec = { writeRate: 80, applyRate: 100, shipDelay: 0.05 };
const OPTS = { writes: 200_000, warmupWrites: 5_000, readRate: 200, failoverProbeRate: 2, seed: 7 };

describe("validation", () => {
  it("rejects bad specs", () => {
    expect(validateReplication(BASE)).toEqual([]);
    expect(validateReplication({ writeRate: -1, applyRate: 0, shipDelay: Number.NaN })).toHaveLength(3);
    expect(() => lagStats({ writeRate: 1, applyRate: 0, shipDelay: 0 })).toThrow(/applyRate/);
  });
});

describe("closed forms", () => {
  it("the queue-content and lag-window derivations of the stale probability agree exactly", () => {
    for (const rho of [0, 0.3, 0.8, 0.99]) {
      for (const d of [0, 0.01, 0.2, 2]) {
        for (const pk of [1e-6, 0.001, 0.05, 0.5, 1]) {
          const spec = { writeRate: rho * 50, applyRate: 50, shipDelay: d };
          expect(Math.abs(staleProbability(spec, pk) - staleProbabilityByLagWindow(spec, pk))).toBeLessThan(1e-12);
        }
      }
    }
  });

  it("limits: one key with no ship delay is stale exactly when the apply queue is busy (ρ)", () => {
    for (const rho of [0.1, 0.5, 0.9]) {
      const spec = { writeRate: rho * 10, applyRate: 10, shipDelay: 0 };
      expect(staleProbability(spec, 1)).toBeCloseTo(rho, 12);
      expect(staleReadFraction(spec, [1])).toBeCloseTo(rho, 12);
    }
    expect(staleProbability(BASE, 0)).toBe(0);
  });

  it("lag is d + Exp(μa − λw): mean, quantiles and tail", () => {
    const stats = lagStats(BASE);
    expect(stats.stable).toBe(true);
    expect(stats.meanLag).toBeCloseTo(0.05 + 1 / 20, 12);
    expect(stats.p50).toBeCloseTo(0.05 + Math.LN2 / 20, 12);
    expect(lagExceeds(BASE, stats.p99)).toBeCloseTo(0.01, 12);
    expect(lagExceeds(BASE, 0.01)).toBe(1); // nothing is visible before the ship delay
    expect(applyUtilisation(BASE)).toBeCloseTo(0.8, 12);
  });

  it("an apply thread slower than the write rate means unbounded lag", () => {
    const over = { writeRate: 120, applyRate: 100, shipDelay: 0.05 };
    const stats = lagStats(over);
    expect(stats.stable).toBe(false);
    expect(stats.p99).toBe(Infinity);
    expect(stats.lagGrowthPerSecond).toBeCloseTo(0.2, 12);
    expect(staleProbability(over, 0.001)).toBe(1);
  });

  it("pinning reads to the primary for the (1 − target) lag quantile meets the read-your-writes target", () => {
    for (const target of [0.1, 0.01, 0.001]) {
      const w = primaryPinWindow(BASE, target);
      expect(readYourWritesMiss(BASE, w)).toBeCloseTo(target, 12);
      expect(lagQuantile(BASE, 1 - target)).toBe(w);
    }
  });
});

describe("simulation agrees with the closed forms", () => {
  const sim = simulateReplication(BASE, ZIPF, OPTS);

  it("lag mean and percentiles within 3 %", () => {
    const stats = lagStats(BASE);
    expect(rel(sampleMean(sim.lags), stats.meanLag)).toBeLessThan(0.03);
    expect(rel(sampleQuantile(sim.lags, 0.5), stats.p50)).toBeLessThan(0.03);
    expect(rel(sampleQuantile(sim.lags, 0.95), stats.p95)).toBeLessThan(0.03);
    expect(rel(sampleQuantile(sim.lags, 0.99), stats.p99)).toBeLessThan(0.05);
  });

  it("read-your-writes miss rate matches P(lag > think time)", () => {
    for (const think of [0.05, 0.1, 0.2]) {
      let late = 0;
      for (const lag of sim.lags) if (lag > think) late++;
      expect(Math.abs(late / sim.lags.length - readYourWritesMiss(BASE, think))).toBeLessThan(0.01);
    }
  });

  it("stale-read fraction within 4 % across utilisation, ship delay and skew", () => {
    const cases: [ReplicationSpec, number][] = [
      [BASE, 1.0],
      [{ writeRate: 30, applyRate: 100, shipDelay: 0.01 }, 1.0],
      [{ writeRate: 95, applyRate: 100, shipDelay: 0.2 }, 0.8],
      [{ writeRate: 50, applyRate: 100, shipDelay: 0.5 }, 1.2],
    ];
    for (const [spec, s] of cases) {
      const p = zipfPopularity(1000, s);
      const r = simulateReplication(spec, p, { ...OPTS, writes: 150_000, failoverProbeRate: 0, seed: 11 });
      const expected = staleReadFraction(spec, p);
      expect(rel(r.staleReads / r.reads, expected)).toBeLessThan(0.04);
    }
  });

  it("reads spread evenly over the keys are rarely stale even when writes are skewed", () => {
    const uniform = new Array(1000).fill(1);
    const r = simulateReplication(BASE, ZIPF, { ...OPTS, failoverProbeRate: 0, seed: 3 }, uniform);
    const expected = staleReadFraction(BASE, ZIPF, uniform);
    expect(rel(r.staleReads / r.reads, expected)).toBeLessThan(0.05);
    expect(expected).toBeLessThan(staleReadFraction(BASE, ZIPF) / 5);
  });

  it("async failover loses λw·d writes on average and drains ρ / (μa − λw) seconds", () => {
    const est = failoverEstimate(BASE, { detectSeconds: 10, promoteSeconds: 5 });
    expect(est.expectedLostWrites).toBeCloseTo(4, 12);
    expect(rel(sim.lostWrites / sim.failovers, est.expectedLostWrites)).toBeLessThan(0.05);
    expect(Math.abs(sim.failoversWithLoss / sim.failovers - est.pAnyLost)).toBeLessThan(0.02);
    expect(rel(sim.drainSeconds / sim.failovers, est.meanDrainSeconds)).toBeLessThan(0.08);
    expect(est.meanWriteOutageSeconds).toBeCloseTo(15 + 0.04, 12);
  });

  it("is deterministic for a seed", () => {
    const a = simulateReplication(BASE, ZIPF, { ...OPTS, writes: 5000, seed: 99 });
    const b = simulateReplication(BASE, ZIPF, { ...OPTS, writes: 5000, seed: 99 });
    expect(a).toEqual(b);
  });

  it("an overloaded replica falls further behind every second", () => {
    const over = { writeRate: 120, applyRate: 100, shipDelay: 0.05 };
    const r = simulateReplication(over, ZIPF, { ...OPTS, writes: 24_000, warmupWrites: 0, failoverProbeRate: 0 });
    const n = r.lags.length;
    const late = r.lags[n - 1];
    // 24 000 writes at 120/s is 200 s; growth 0.2 s per s gives about 40 s of lag at the end.
    expect(rel(late, 200 * lagStats(over).lagGrowthPerSecond)).toBeLessThan(0.1);
    // The closed form says 1 in the limit; over 200 s the never-written cold keys still read fresh.
    expect(staleProbability(over, 0.001)).toBe(1);
    expect(r.staleReads / r.reads).toBeGreaterThan(4 * staleReadFraction(BASE, ZIPF));
  });
});

describe("lessons", () => {
  it("semi-sync loses no acknowledged write and pays a round trip per commit", () => {
    const semi = failoverEstimate({ ...BASE, mode: "semi-sync" }, { detectSeconds: 10, promoteSeconds: 5 });
    expect(semi.expectedLostWrites).toBe(0);
    expect(semi.pAnyLost).toBe(0);
    expect(semi.extraCommitLatency).toBeCloseTo(0.1, 12);
    const async = failoverEstimate(BASE, { detectSeconds: 10, promoteSeconds: 5 });
    expect(async.pAnyLost).toBeGreaterThan(0.98); // 4 writes expected: a crash almost always loses some
  });

  it("the hot key dominates staleness: the top key alone is stale far more often than the average read", () => {
    expect(staleProbability(BASE, ZIPF[0])).toBeGreaterThan(0.5);
    expect(staleReadFraction(BASE, ZIPF)).toBeLessThan(0.2);
  });

  it("replicas scale reads, not writes", () => {
    const base = { readRate: 20_000, capacity: 5_000, applyCost: 1, replicas: 4 };
    const light = readScaling({ ...base, writeRate: 500 });
    expect(light.readCapacityPerReplica).toBe(4500);
    expect(light.replicasNeeded).toBe(5);
    const heavy = readScaling({ ...base, writeRate: 4_000 });
    expect(heavy.replicasNeeded).toBe(20); // each replica keeps 1000 reads/s
    const saturated = readScaling({ ...base, writeRate: 5_000 });
    expect(saturated.readCapacityPerReplica).toBe(0);
    expect(saturated.replicasNeeded).toBe(Infinity);
    expect(saturated.totalReadCapacity).toBe(0);
    const pinned = readScaling({ ...base, writeRate: 500, primaryReadShare: 0.1, targetUtilisation: 0.7 });
    expect(pinned.replicasNeeded).toBe(Math.ceil(18_000 / (4500 * 0.7)));
  });
});
