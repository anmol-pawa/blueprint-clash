import { describe, expect, it } from "vitest";
import {
  availability,
  binomialAtLeast,
  choose,
  kOfNCdf,
  kOfNLatency,
  missProbability,
  quorumsOverlap,
  staleRead,
  validateQuorum,
  visibilityTime,
  type QuorumSpec,
} from "@/lib/sim/quorum";
import { sampleDistinct, simulateAvailability, simulateQuorum } from "@/lib/sim/quorumSim";
import { sampleMean, sampleQuantile } from "@/lib/sim/replicationSim";
import { Rng } from "@/lib/sim/rng";

const popcount = (m: number): number => {
  let c = 0;
  for (let x = m; x; x &= x - 1) c++;
  return c;
};
/** All subsets of `within` (a bitmask) with exactly k members. */
const subsetsOf = (within: number, k: number): number[] => {
  const out: number[] = [];
  for (let s = within; ; s = (s - 1) & within) {
    if (popcount(s) === k) out.push(s);
    if (s === 0) break;
  }
  return out;
};
/** 4-sigma binomial band plus a little slack. */
const band = (p: number, n: number): number => 4 * Math.sqrt((p * (1 - p)) / n) + 2e-3;

/**
 * Stale probability by brute force over explicit replica sets: every failed set, every W-set
 * the ack could have come from, every set of extra replicas that got the write by t (weighted
 * q^|S|(1 − q)^rest), every R-set the read could ask. Independent of the closed form.
 */
function enumerateStale(n: number, r: number, w: number, f: number, sloppy: boolean, pool: "live" | "all", q: number) {
  const all = (1 << n) - 1;
  let weight = 0;
  let stale = 0;
  let writeFails = 0;
  let readFails = 0;
  for (const down of subsetsOf(all, f)) {
    const live = all & ~down;
    const L = n - f;
    if (L < w && !sloppy) {
      writeFails++;
      continue;
    }
    const readFrom = pool === "all" ? all : live;
    if (popcount(readFrom) < r) {
      readFails++;
      continue;
    }
    const holderSets: { set: number; p: number }[] = [];
    if (L >= w) {
      const acks = subsetsOf(live, w);
      for (const a of acks) {
        const rest = live & ~a;
        for (let s = rest; ; s = (s - 1) & rest) {
          const k = popcount(s);
          holderSets.push({ set: a | s, p: (q ** k * (1 - q) ** (popcount(rest) - k)) / acks.length });
          if (s === 0) break;
        }
      }
    } else {
      holderSets.push({ set: live, p: 1 });
    }
    const reads = subsetsOf(readFrom, r);
    for (const h of holderSets) {
      for (const rd of reads) {
        weight += h.p / reads.length;
        if ((rd & h.set) === 0) stale += h.p / reads.length;
      }
    }
  }
  return { stale: weight > 0 ? stale / weight : NaN, writeFails, readFails };
}

describe("binomial helpers", () => {
  it("choose and the binomial tail", () => {
    expect(choose(5, 2)).toBe(10);
    expect(choose(16, 8)).toBe(12870);
    expect(choose(3, 4)).toBe(0);
    for (let n = 1; n <= 8; n++) {
      let s = 0;
      for (let k = 0; k <= n; k++) s += choose(n, k);
      expect(s).toBe(2 ** n);
      expect(binomialAtLeast(n, 0, 0.3)).toBe(1);
      expect(Math.abs(binomialAtLeast(n, n, 0.3) - 0.3 ** n)).toBeLessThan(1e-12);
    }
    expect(missProbability(3, 1, 1)).toBeCloseTo(2 / 3, 12);
    expect(Number.isNaN(missProbability(2, 1, 3))).toBe(true);
  });

  it("validation", () => {
    expect(validateQuorum({ n: 3, r: 2, w: 2, propagationRate: 10 })).toEqual([]);
    expect(validateQuorum({ n: 3, r: 4, w: 0, failed: 5, propagationRate: 0, t: -1 })).toHaveLength(5);
    expect(() => staleRead({ n: 0, r: 1, w: 1, propagationRate: 1 })).toThrow();
  });
});

describe("quorum read-after-write logic, exhaustive on every N/R/W up to N = 5", () => {
  it("R + W > N is exactly the condition for every read set to meet every write set", () => {
    for (let n = 1; n <= 5; n++) {
      const all = (1 << n) - 1;
      for (let r = 1; r <= n; r++) {
        for (let w = 1; w <= n; w++) {
          let disjoint = 0;
          let pairs = 0;
          for (const ws of subsetsOf(all, w)) {
            for (const rs of subsetsOf(all, r)) {
              pairs++;
              if ((ws & rs) === 0) disjoint++;
            }
          }
          expect(disjoint === 0).toBe(quorumsOverlap(n, r, w));
          expect(staleRead({ n, r, w, propagationRate: 1 }).stale).toBeCloseTo(disjoint / pairs, 12);
          expect(staleRead({ n, r, w, propagationRate: 1 }).guaranteed).toBe(r + w > n);
        }
      }
    }
  });

  it("matches brute force for every failure count, strict and sloppy, both read pools, at t = 0 and t > 0", () => {
    let cases = 0;
    for (let n = 1; n <= 5; n++) {
      for (let r = 1; r <= n; r++) {
        for (let w = 1; w <= n; w++) {
          for (let f = 0; f <= n; f++) {
            for (const sloppy of [false, true]) {
              for (const pool of ["live", "all"] as const) {
                for (const t of [0, 0.05]) {
                  const spec: QuorumSpec = { n, r, w, failed: f, sloppy, readPool: pool, propagationRate: 10, t };
                  const q = 1 - Math.exp(-10 * t);
                  const brute = enumerateStale(n, r, w, f, sloppy, pool, q);
                  const model = staleRead(spec);
                  expect(model.writeOk).toBe(brute.writeFails === 0);
                  if (model.writeOk) expect(model.readOk).toBe(brute.readFails === 0);
                  if (model.writeOk && model.readOk) {
                    expect(Math.abs(model.stale - brute.stale)).toBeLessThan(1e-12);
                    if (model.guaranteed) expect(model.stale).toBe(0);
                  }
                  cases++;
                }
              }
            }
          }
        }
      }
    }
    expect(cases).toBe(2240); // Σ n²(n + 1) over n ≤ 5, × 2 modes × 2 pools × 2 times
  });

  it("states the zero-staleness conditions: strict R + W > pool, sloppy-with-fallbacks R + L > pool", () => {
    for (let n = 1; n <= 5; n++) {
      for (let r = 1; r <= n; r++) {
        for (let w = 1; w <= n; w++) {
          for (let f = 0; f <= n; f++) {
            const L = n - f;
            for (const pool of ["live", "all"] as const) {
              const P = pool === "all" ? n : L;
              const strict = staleRead({ n, r, w, failed: f, readPool: pool, propagationRate: 1 });
              if (strict.writeOk && strict.readOk) expect(strict.stale === 0).toBe(r + w > P);
              const sloppy = staleRead({ n, r, w, failed: f, sloppy: true, readPool: pool, propagationRate: 1 });
              if (sloppy.readOk && L < w) expect(sloppy.stale === 0).toBe(r + L > P);
            }
          }
        }
      }
    }
  });

  it("a sloppy quorum can miss a write even with R + W > N; strict never does", () => {
    // N = 3, R = W = 2, two homes down for the write, back before the read, hints not handed off.
    const sloppy = staleRead({ n: 3, r: 2, w: 2, failed: 2, sloppy: true, readPool: "all", propagationRate: 10 });
    expect(sloppy.writeOk).toBe(true);
    expect(sloppy.stale).toBeCloseTo(1 / 3, 12);
    const strict = staleRead({ n: 3, r: 2, w: 2, failed: 2, readPool: "all", propagationRate: 10 });
    expect(strict.writeOk).toBe(false);
    for (let f = 0; f <= 1; f++) {
      expect(staleRead({ n: 3, r: 2, w: 2, failed: f, readPool: "all", propagationRate: 10 }).stale).toBe(0);
    }
  });
});

describe("staleness over time", () => {
  it("decays to the live-replica limit and visibilityTime inverts it", () => {
    const spec: QuorumSpec = { n: 3, r: 1, w: 1, propagationRate: 10 };
    const s0 = staleRead(spec).stale;
    expect(s0).toBeCloseTo(2 / 3, 12);
    let prev = s0;
    for (const t of [0.01, 0.05, 0.1, 0.2, 0.5]) {
      const s = staleRead({ ...spec, t }).stale;
      expect(s).toBeLessThan(prev);
      // Closed form for R = W = 1: (2/3) e^{−λt}.
      expect(s).toBeCloseTo((2 / 3) * Math.exp(-10 * t), 12);
      prev = s;
    }
    const tv = visibilityTime(spec, 0.01);
    expect(tv).toBeCloseTo(Math.log(66.6666666667) / 10, 6);
    expect(staleRead({ ...spec, t: tv }).stale).toBeLessThanOrEqual(0.01 + 1e-12);
    expect(staleRead({ ...spec, t: tv * 0.99 }).stale).toBeGreaterThan(0.01);
    expect(visibilityTime({ n: 3, r: 2, w: 2, propagationRate: 10 }, 0.01)).toBe(0);
    // Recovered replicas that never got the write keep reads stale forever (until repair).
    expect(visibilityTime({ n: 3, r: 1, w: 1, failed: 1, readPool: "all", propagationRate: 10 }, 0.2)).toBe(Infinity);
    expect(Number.isNaN(visibilityTime({ n: 3, r: 1, w: 3, failed: 1, propagationRate: 10 }, 0.01))).toBe(true);
  });
});

describe("availability", () => {
  it("matches an exhaustive sum over every failure pattern (N ≤ 5, strict)", () => {
    for (const f of [0.01, 0.1, 0.3]) {
      for (let n = 1; n <= 5; n++) {
        for (let r = 1; r <= n; r++) {
          for (let w = 1; w <= n; w++) {
            let read = 0;
            let write = 0;
            let both = 0;
            for (let up = 0; up < 1 << n; up++) {
              const k = popcount(up);
              const p = (1 - f) ** k * f ** (n - k);
              if (k >= r) read += p;
              if (k >= w) write += p;
              if (k >= r && k >= w) both += p;
            }
            const a = availability(n, r, w, f);
            expect(Math.abs(a.read - read)).toBeLessThan(1e-12);
            expect(Math.abs(a.write - write)).toBeLessThan(1e-12);
            expect(Math.abs(a.both - both)).toBeLessThan(1e-12);
          }
        }
      }
    }
  });

  it("sloppy writes match an exhaustive sum over a 7-node cluster", () => {
    const n = 3;
    const c = 7;
    const f = 0.3;
    for (let r = 1; r <= n; r++) {
      for (let w = 1; w <= n; w++) {
        let write = 0;
        let both = 0;
        for (let up = 0; up < 1 << c; up++) {
          const k = popcount(up);
          const homes = popcount(up & ((1 << n) - 1));
          const p = (1 - f) ** k * f ** (c - k);
          if (k >= w) write += p;
          if (k >= w && homes >= r) both += p;
        }
        const a = availability(n, r, w, f, { sloppy: true, clusterSize: c });
        expect(Math.abs(a.write - write)).toBeLessThan(1e-12);
        expect(Math.abs(a.both - both)).toBeLessThan(1e-12);
        expect(a.write).toBeGreaterThanOrEqual(availability(n, r, w, f).write);
      }
    }
  });

  it("agrees with simulation and pins the trade-off for N = 3 at 10 % replica downtime", () => {
    const strict = availability(3, 2, 2, 0.1);
    const sim = simulateAvailability(3, 2, 2, 0.1, 100_000, 5);
    expect(Math.abs(sim.write - strict.write)).toBeLessThan(band(strict.write, 100_000));
    expect(Math.abs(sim.both - strict.both)).toBeLessThan(band(strict.both, 100_000));
    expect(strict.write).toBeCloseTo(0.972, 12);
    // W = 3 buys read-after-write with R = 1 but writes fail whenever any home is down.
    expect(availability(3, 1, 3, 0.1).write).toBeCloseTo(0.729, 12);
    expect(availability(3, 1, 3, 0.1).read).toBeCloseTo(0.999, 12);
    const sloppy = availability(3, 2, 2, 0.1, { sloppy: true, clusterSize: 10 });
    const simS = simulateAvailability(3, 2, 2, 0.1, 100_000, 6, { sloppy: true, clusterSize: 10 });
    expect(Math.abs(simS.write - sloppy.write)).toBeLessThan(band(sloppy.write, 100_000));
    expect(sloppy.write).toBeGreaterThan(0.9999);
  });
});

describe("k-of-n latency", () => {
  it("closed cases: one replica is exponential, the mean is a harmonic tail", () => {
    const one = kOfNLatency(1, 1, 4);
    expect(one.mean).toBeCloseTo(0.25, 12);
    expect(one.p50).toBeCloseTo(Math.log(2) / 4, 9);
    expect(one.p99).toBeCloseTo(Math.log(100) / 4, 9);
    expect(kOfNLatency(3, 3, 1).mean).toBeCloseTo(1 / 3 + 1 / 2 + 1, 12);
    expect(kOfNLatency(3, 1, 1).mean).toBeCloseTo(1 / 3, 12);
    // Max of n Exp(1): CDF (1 − e^{−x})^n.
    expect(kOfNCdf(3, 3, 1, 1.2)).toBeCloseTo((1 - Math.exp(-1.2)) ** 3, 12);
    expect(() => kOfNLatency(3, 4, 1)).toThrow();
  });

  it("matches the simulated ack times", () => {
    for (const [n, w] of [
      [3, 1],
      [3, 2],
      [3, 3],
      [5, 3],
    ] as const) {
      const sim = simulateQuorum({ n, r: 1, w, propagationRate: 20 }, 60_000, 11 + n * w);
      const model = kOfNLatency(n, w, 20);
      expect(Math.abs(sampleMean(sim.ackTimes) - model.mean) / model.mean).toBeLessThan(0.02);
      expect(Math.abs(sampleQuantile(sim.ackTimes, 0.5) - model.p50) / model.p50).toBeLessThan(0.03);
      expect(Math.abs(sampleQuantile(sim.ackTimes, 0.99) - model.p99) / model.p99).toBeLessThan(0.05);
    }
  });
});

describe("closed form vs simulation", () => {
  const cases: QuorumSpec[] = [
    { n: 3, r: 1, w: 1, propagationRate: 10, t: 0.05 },
    { n: 5, r: 2, w: 2, propagationRate: 10, t: 0.02 },
    { n: 5, r: 1, w: 3, failed: 1, readPool: "all", propagationRate: 10, t: 0.1 },
    { n: 3, r: 2, w: 2, failed: 2, sloppy: true, readPool: "all", propagationRate: 10 },
    { n: 5, r: 2, w: 1, failed: 2, readPool: "live", propagationRate: 5, t: 0.1 },
    { n: 4, r: 1, w: 2, failed: 1, readPool: "all", propagationRate: 10, t: 0.3 },
  ];
  for (const spec of cases) {
    it(`N=${spec.n} R=${spec.r} W=${spec.w} F=${spec.failed ?? 0} ${spec.sloppy ? "sloppy" : "strict"} pool=${spec.readPool ?? "live"} t=${spec.t ?? 0}`, () => {
      const model = staleRead(spec);
      const sim = simulateQuorum(spec, 80_000, 101);
      expect(sim.writeFailures).toBe(0);
      expect(sim.readFailures).toBe(0);
      const p = sim.staleReads / sim.servedReads;
      expect(Math.abs(p - model.stale)).toBeLessThan(band(model.stale, sim.servedReads));
    });
  }

  it("counts failed writes and reads exactly as the model says", () => {
    const sim = simulateQuorum({ n: 3, r: 1, w: 3, failed: 1, propagationRate: 10 }, 1000, 3);
    expect(sim.writeFailures).toBe(1000);
    const sim2 = simulateQuorum({ n: 3, r: 3, w: 1, failed: 1, propagationRate: 10 }, 1000, 3);
    expect(sim2.readFailures).toBe(1000);
  });

  it("is deterministic and samples distinct replicas", () => {
    const spec: QuorumSpec = { n: 5, r: 2, w: 2, failed: 1, readPool: "all", propagationRate: 10, t: 0.05 };
    const a = simulateQuorum(spec, 5000, 9);
    const b = simulateQuorum(spec, 5000, 9);
    expect(a.staleReads).toBe(b.staleReads);
    expect(Array.from(a.ackTimes)).toEqual(Array.from(b.ackTimes));
    const rng = new Rng(4);
    for (let i = 0; i < 200; i++) {
      const s = sampleDistinct(5, 3, rng);
      expect(new Set(s).size).toBe(3);
      for (const x of s) expect(x >= 0 && x < 5).toBe(true);
    }
  });
});

describe("lessons pinned for the Siege", () => {
  it("N = 3 at 100 ms mean propagation: R = W = 1 is fast but stale; R = W = 2 is consistent and slower", () => {
    const fast = staleRead({ n: 3, r: 1, w: 1, propagationRate: 10 });
    expect(fast.stale).toBeCloseTo(2 / 3, 12);
    // Reads are 99 % fresh about 0.42 s after the ack.
    expect(visibilityTime({ n: 3, r: 1, w: 1, propagationRate: 10 }, 0.01)).toBeCloseTo(0.42, 2);
    expect(staleRead({ n: 3, r: 2, w: 2, propagationRate: 10 }).stale).toBe(0);
    const w1 = kOfNLatency(3, 1, 10);
    const w2 = kOfNLatency(3, 2, 10);
    const w3 = kOfNLatency(3, 3, 10);
    expect(w1.mean).toBeCloseTo(1 / 30, 12);
    expect(w2.mean).toBeCloseTo(1 / 30 + 1 / 20, 12);
    expect(w3.mean).toBeCloseTo(1 / 30 + 1 / 20 + 1 / 10, 12);
    // Waiting for every replica makes the tail follow the slowest one.
    expect(w3.p99 / w2.p99).toBeGreaterThan(1.4);
  });
});
