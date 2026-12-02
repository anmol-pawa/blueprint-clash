import { describe, expect, it } from "vitest";
import { zipfPopularity } from "@/lib/sim/cache";
import { Rng } from "@/lib/sim/rng";
import {
  betaCdf,
  harmonic,
  hotKeyReport,
  hotShardShare,
  logGamma,
  movement,
  ringShareExceeds,
  ringShareStats,
  validateRing,
  vnodesForCv,
} from "@/lib/sim/sharding";
import { Ring, compareOwners, hash32, loadShares, place } from "@/lib/sim/shardingSim";

const rel = (a: number, b: number): number => Math.abs(a - b) / b;
const ids = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/** Mean largest share and the sd of node 0's share over `rings` random rings. */
function ringSample(n: number, v: number, rings: number, seed: number) {
  const rng = new Rng(seed);
  let maxSum = 0;
  let sq = 0;
  const all: number[] = [];
  for (let r = 0; r < rings; r++) {
    const s = Ring.random(n, v, rng).shares(n);
    maxSum += Math.max(...s);
    sq += (s[0] - 1 / n) ** 2;
    all.push(...s);
  }
  return { meanMax: maxSum / rings, sd: Math.sqrt(sq / rings), all };
}

describe("special functions", () => {
  it("logGamma matches factorials and Γ(1/2)", () => {
    let f = 0;
    for (let n = 1; n <= 30; n++) {
      expect(Math.abs(logGamma(n) - f)).toBeLessThan(1e-10 * Math.max(1, f));
      f += Math.log(n);
    }
    expect(Math.abs(logGamma(0.5) - 0.5 * Math.log(Math.PI))).toBeLessThan(1e-12);
  });

  it("betaCdf matches the closed cases and the binomial identity", () => {
    for (const x of [0.01, 0.2, 0.5, 0.9]) {
      for (const b of [1, 3, 40]) expect(Math.abs(betaCdf(x, 1, b) - (1 - Math.pow(1 - x, b)))).toBeLessThan(1e-12);
      for (const a of [1, 3, 40]) expect(Math.abs(betaCdf(x, a, 1) - Math.pow(x, a))).toBeLessThan(1e-12);
      expect(Math.abs(betaCdf(x, 7, 30) - (1 - betaCdf(1 - x, 30, 7)))).toBeLessThan(1e-12);
      // I_x(a, b) = P(Binomial(a + b − 1, x) ≥ a) for integer a, b.
      const a = 5;
      const b = 12;
      const nn = a + b - 1;
      let tail = 0;
      for (let k = a; k <= nn; k++) {
        tail += Math.exp(logGamma(nn + 1) - logGamma(k + 1) - logGamma(nn - k + 1) + k * Math.log(x) + (nn - k) * Math.log1p(-x));
      }
      expect(Math.abs(betaCdf(x, a, b) - tail)).toBeLessThan(1e-12);
    }
  });

  it("harmonic numbers", () => {
    expect(harmonic(1)).toBe(1);
    expect(Math.abs(harmonic(4) - 25 / 12)).toBeLessThan(1e-15);
  });
});

describe("validation", () => {
  it("rejects bad ring specs", () => {
    expect(validateRing({ nodes: 3, vnodes: 8 })).toEqual([]);
    expect(validateRing({ nodes: 0, vnodes: 1.5 })).toHaveLength(2);
    expect(() => ringShareStats({ nodes: 2, vnodes: 0 })).toThrow(/vnodes/);
    expect(() => movement("ring", 1, "remove")).toThrow(/only node/);
  });
});

describe("consistent-hash ring balance vs simulation", () => {
  it("one token per node: exact Beta(1, N − 1) sd and exact E[max] = H_N / N", () => {
    for (const n of [2, 4, 10, 50]) {
      const st = ringShareStats({ nodes: n, vnodes: 1 });
      expect(st.maxMethod).toBe("exact");
      const sim = ringSample(n, 1, 4000, 100 + n);
      expect(rel(sim.meanMax, st.expectedMax)).toBeLessThan(0.02);
      expect(rel(sim.sd, st.sd)).toBeLessThan(0.05);
    }
    // The classic lesson: with one token each, the hottest of 10 nodes holds about 2.9× its share.
    expect(ringShareStats({ nodes: 10, vnodes: 1 }).expectedImbalance).toBeCloseTo(2.929, 3);
  });

  it("virtual nodes shrink the sd like 1/√v, and the max approximation is a few % low (worst at small N)", () => {
    for (const [n, v] of [
      [4, 8],
      [10, 8],
      [10, 64],
      [50, 16],
      [4, 256],
    ]) {
      const st = ringShareStats({ nodes: n, vnodes: v });
      expect(st.maxMethod).toBe("independent-beta approximation");
      const sim = ringSample(n, v, 2500, 7 * n + v);
      expect(rel(sim.sd, st.sd)).toBeLessThan(0.06);
      expect(st.expectedMax).toBeLessThan(sim.meanMax * 1.005);
      expect(st.expectedMax).toBeGreaterThan(sim.meanMax * (n < 10 ? 0.94 : 0.97));
      // CV² = (M − v) / (v (M + 1)), close to 1/v.
      expect(rel(st.cv, 1 / Math.sqrt(v))).toBeLessThan(Math.sqrt(1 / n) + 0.01);
    }
  });

  it("the Beta tail predicts how often a node is more than 25 % over its fair share", () => {
    for (const [n, v] of [
      [10, 16],
      [8, 4],
    ]) {
      const p = ringShareExceeds({ nodes: n, vnodes: v }, 1.25 / n);
      const sim = ringSample(n, v, 3000, 5 + v);
      const freq = sim.all.filter((s) => s > 1.25 / n).length / sim.all.length;
      expect(Math.abs(freq - p)).toBeLessThan(0.012);
    }
  });

  it("vnodesForCv finds the smallest v meeting the target", () => {
    for (const [n, cv] of [
      [10, 0.1],
      [100, 0.05],
      [3, 0.2],
    ]) {
      const v = vnodesForCv(n, cv);
      expect(ringShareStats({ nodes: n, vnodes: v }).cv).toBeLessThanOrEqual(cv);
      if (v > 1) expect(ringShareStats({ nodes: n, vnodes: v - 1 }).cv).toBeGreaterThan(cv);
    }
    // About 1/cv² tokens per node: 10 % spread needs roughly 90 to 100 tokens on 10 nodes.
    expect(vnodesForCv(10, 0.1)).toBe(90);
  });
});

describe("movement on node add and remove vs simulation", () => {
  const KEYS = 60_000;

  it("hash mod N moves N/(N + 1) of keys on add and (N − 1)/N on remove, mostly between old nodes", () => {
    for (const n of [2, 5, 10]) {
      const a = place("mod", KEYS, ids(n), { seed: n });
      const up = place("mod", KEYS, ids(n + 1), { seed: n });
      const add = compareOwners(a.owner, up.owner, n);
      expect(Math.abs(add.moved - movement("mod", n, "add").expected)).toBeLessThan(0.01);
      // Only about 1/(N + 1) of the moved keys land on the new node; the rest shuffle between old ones.
      expect(Math.abs(add.viaChangedNode - 1 / n)).toBeLessThan(0.02);
      const down = place("mod", KEYS, ids(n - 1 || 1), { seed: n });
      if (n > 1) {
        const rem = compareOwners(a.owner, down.owner, n - 1);
        expect(Math.abs(rem.moved - movement("mod", n, "remove").expected)).toBeLessThan(0.01);
      }
    }
  });

  it("the ring moves exactly the new node's share, mean 1/(N + 1), all to the new node", () => {
    for (const [n, v] of [
      [4, 1],
      [10, 16],
      [20, 64],
    ]) {
      const rng = new Rng(9 * n + v);
      const runs = 150;
      const moves: number[] = [];
      for (let r = 0; r < runs; r++) {
        const ring = Ring.random(n, v, rng);
        const bigger = ring.withNode(n, v, rng);
        const before = place("ring", 8000, ids(n), { seed: r, ring });
        const after = place("ring", 8000, ids(n + 1), { seed: r, ring: bigger });
        const m = compareOwners(before.owner, after.owner, n);
        expect(m.viaChangedNode).toBe(1);
        // Up to key-sampling noise, the moved fraction is the new node's arc share.
        expect(Math.abs(m.moved - bigger.shares(n + 1)[n])).toBeLessThan(0.02);
        moves.push(m.moved);
      }
      const st = movement("ring", n, "add", v);
      const mean = moves.reduce((s, x) => s + x, 0) / runs;
      const sd = Math.sqrt(moves.reduce((s, x) => s + (x - mean) ** 2, 0) / runs);
      expect(Math.abs(mean - st.expected)).toBeLessThan(3 * (st.sd / Math.sqrt(runs)) + 0.004);
      expect(rel(sd, Math.hypot(st.sd, Math.sqrt(st.expected / 8000)))).toBeLessThan(0.2);
    }
  });

  it("removing a ring node moves only its keys, mean 1/N", () => {
    const n = 8;
    const v = 32;
    const rng = new Rng(77);
    let total = 0;
    const runs = 100;
    for (let r = 0; r < runs; r++) {
      const ring = Ring.random(n, v, rng);
      const before = place("ring", 8000, ids(n), { seed: r, ring });
      const after = place("ring", 8000, ids(n - 1), { seed: r, ring: ring.withoutNode(n - 1) });
      const m = compareOwners(before.owner, after.owner, n - 1);
      expect(m.viaChangedNode).toBe(1);
      total += m.moved;
    }
    expect(Math.abs(total / runs - movement("ring", n, "remove", v).expected)).toBeLessThan(0.006);
  });

  it("rendezvous hashing moves the minimum and balances like mod N", () => {
    for (const n of [3, 10]) {
      const a = place("rendezvous", KEYS, ids(n), { seed: 5 });
      const b = place("rendezvous", KEYS, ids(n + 1), { seed: 5 });
      const m = compareOwners(a.owner, b.owner, n);
      expect(m.viaChangedNode).toBe(1);
      expect(Math.abs(m.moved - movement("rendezvous", n, "add").expected)).toBeLessThan(0.01);
      // Key counts vary only by binomial noise: sd √(K p (1 − p)).
      const sd = Math.sqrt((KEYS / n) * (1 - 1 / n));
      for (const c of a.counts) expect(Math.abs(c - KEYS / n)).toBeLessThan(4.5 * sd);
    }
  });

  it("every strategy's minimum is the same, and only mod N exceeds it", () => {
    for (const n of [3, 9, 40]) {
      for (const change of ["add", "remove"] as const) {
        const mod = movement("mod", n, change);
        expect(mod.expected).toBeGreaterThan(mod.minimum);
        expect(movement("ring", n, change, 8).expected).toBe(mod.minimum);
        expect(movement("rendezvous", n, change).expected).toBe(mod.minimum);
      }
    }
  });
});

describe("hot keys make hot shards", () => {
  const POP = zipfPopularity(10_000, 1.0);

  it("the hot key's shard carries p₁ + (1 − p₁)/N on average (simulation over hash seeds)", () => {
    for (const n of [4, 16, 64]) {
      let sum = 0;
      const seeds = 120;
      for (let seed = 0; seed < seeds; seed++) {
        const pl = place("mod", POP.length, ids(n), { seed });
        sum += loadShares(pl, POP)[pl.owner[0]];
      }
      expect(rel(sum / seeds, hotShardShare(POP[0], n))).toBeLessThan(0.02);
    }
  });

  it("adding shards stops helping near 1/p₁: Zipf(1) over 10k keys caps a cluster at about 10 shards' worth", () => {
    const p1 = POP[0];
    expect(rel(p1, 1 / harmonic(10_000))).toBeLessThan(1e-12);
    const r8 = hotKeyReport(POP, 8);
    const r64 = hotKeyReport(POP, 64);
    const r1024 = hotKeyReport(POP, 1024);
    expect(r64.capacity).toBeLessThan(r8.capacity * 2);
    expect(r1024.capacity).toBeLessThan(r1024.ceiling);
    expect(r1024.ceiling).toBeCloseTo(9.79, 2);
    expect(r1024.imbalance).toBeGreaterThan(100);
  });

  it("salting the hot key across s shards divides its piece by s (simulated with consecutive shards)", () => {
    const n = 32;
    for (const s of [1, 4, 8]) {
      const report = hotKeyReport(POP, n, s);
      let sum = 0;
      const seeds = 100;
      for (let seed = 0; seed < seeds; seed++) {
        // Other keys hash as usual; the hot key's s pieces go to shards h, h + 1, …, h + s − 1.
        const pl = place("mod", POP.length, ids(n), { seed });
        const load = loadShares(pl, POP);
        const home = pl.owner[0];
        load[home] -= POP[0];
        for (let j = 0; j < s; j++) load[(home + j) % n] += POP[0] / s;
        sum += load[home];
      }
      expect(rel(sum / seeds, report.hotShare)).toBeLessThan(0.03);
      expect(report.ceiling).toBeCloseTo(s / POP[0], 6);
    }
  });
});

describe("determinism", () => {
  it("same seed, same ring and placement", () => {
    const a = Ring.random(6, 10, new Rng(42));
    const b = Ring.random(6, 10, new Rng(42));
    expect(a.shares(6)).toEqual(b.shares(6));
    expect(Array.from(place("ring", 500, ids(6), { seed: 1, ring: a }).owner)).toEqual(
      Array.from(place("ring", 500, ids(6), { seed: 1, ring: b }).owner),
    );
    expect(hash32(12345, 9)).toBe(hash32(12345, 9));
    expect(hash32(12345, 9)).not.toBe(hash32(12345, 10));
  });
});
