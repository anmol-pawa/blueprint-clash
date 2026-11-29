import { describe, expect, it } from "vitest";
import {
  balancerShares,
  erlangArrivalsResponse,
  estimateBalancer,
  meanFieldResponse,
  powerOfTwoClosedForm,
  type BalancerAlgorithm,
  type InstanceSpec,
} from "@/lib/sim/balancer";
import { Dispatcher, simulateBalancer } from "@/lib/sim/balancerSim";
import { mmc } from "@/lib/sim/queueing";
import { Rng } from "@/lib/sim/rng";

const pool = (n: number, servers = 1, serviceRate = 1): InstanceSpec[] => Array.from({ length: n }, () => ({ servers, serviceRate }));
const rel = (a: number, b: number): number => Math.abs(a - b) / b;
/** Three full-speed instances and one at half speed (an older machine type in the same pool). */
const MIXED: InstanceSpec[] = [
  { servers: 1, serviceRate: 1 },
  { servers: 1, serviceRate: 1 },
  { servers: 1, serviceRate: 1 },
  { servers: 1, serviceRate: 0.5, weight: 0.5 },
];

describe("closed forms", () => {
  it("mean-field with d = 1 is exactly M/M/k (random splitting)", () => {
    for (const [k, rho] of [[1, 0.5], [1, 0.95], [4, 0.9], [8, 0.7]] as const) {
      const lambda = rho * k * 2;
      expect(rel(meanFieldResponse(1, k, lambda, 2), mmc(k, lambda, 2).meanResponse)).toBeLessThan(1e-9);
    }
  });

  it("mean-field with d = 2, k = 1 matches the doubly exponential closed form", () => {
    for (const rho of [0.3, 0.7, 0.9, 0.99]) {
      expect(rel(meanFieldResponse(2, 1, rho * 3, 3), powerOfTwoClosedForm(rho * 3, 3))).toBeLessThan(1e-9);
    }
    // At ρ = 0.9 two choices cut the mean response from 10/μ (random) to about 2.61/μ.
    expect(powerOfTwoClosedForm(0.9, 1)).toBeCloseTo(2.614, 3);
    expect(meanFieldResponse(1, 1, 0.9, 1)).toBeCloseTo(10, 9);
  });

  it("more choices or more workers never wait longer, and overload is infinite", () => {
    expect(meanFieldResponse(3, 1, 0.9, 1)).toBeLessThan(meanFieldResponse(2, 1, 0.9, 1));
    expect(meanFieldResponse(2, 4, 3.6, 1)).toBeLessThan(meanFieldResponse(1, 4, 3.6, 1));
    expect(meanFieldResponse(2, 1, 1, 1)).toBe(Infinity);
    expect(meanFieldResponse(2, 1, 0, 4)).toBe(0.25);
  });

  it("E_n/M/1 is M/M/1 at n = 1, falls with n and approaches D/M/1", () => {
    expect(erlangArrivalsResponse(1, 0.8, 1)).toBeCloseTo(mmc(1, 0.8, 1).meanResponse, 9);
    let prev = Infinity;
    for (const n of [1, 2, 4, 10, 50]) {
      const w = erlangArrivalsResponse(n, 0.8, 1);
      expect(w).toBeLessThan(prev);
      prev = w;
    }
    // D/M/1: σ = exp(-(1-σ)/ρ), W = 1/(μ(1-σ)).
    let sigma = 0;
    for (let i = 0; i < 10_000; i++) sigma = Math.exp(-(1 - sigma) / 0.8);
    expect(rel(erlangArrivalsResponse(2000, 0.8, 1), 1 / (1 - sigma))).toBeLessThan(0.002);
  });
});

describe("dispatcher orders", () => {
  it("round robin cycles and smooth weighted round robin interleaves", () => {
    const rr = new Dispatcher("round-robin", pool(3), new Rng(1));
    expect(Array.from({ length: 7 }, () => rr.pick([0, 0, 0]))).toEqual([0, 1, 2, 0, 1, 2, 0]);
    const weighted = new Dispatcher("weighted-round-robin", [{ servers: 1, serviceRate: 1, weight: 5 }, { servers: 1, serviceRate: 1 }, { servers: 1, serviceRate: 1 }], new Rng(1));
    expect(Array.from({ length: 7 }, () => weighted.pick([0, 0, 0]))).toEqual([0, 0, 1, 0, 2, 0, 0]);
  });

  it("least connections takes the emptiest; two choices never takes the fuller of its pair", () => {
    const lc = new Dispatcher("least-connections", pool(4), new Rng(3));
    expect(lc.pick([3, 1, 2, 5])).toBe(1);
    const p2 = new Dispatcher("power-of-two", pool(3), new Rng(9));
    // With loads [0, 5, 9] it can sample {0,1}, {0,2} or {1,2}: instance 2 (the fullest) is never picked.
    for (let i = 0; i < 500; i++) expect(p2.pick([0, 5, 9])).not.toBe(2);
  });
});

describe("estimates against the event simulator", () => {
  const N = 150_000;

  it("random and single-worker round robin are exact (within sampling noise)", () => {
    for (const [n, k, rho] of [[10, 1, 0.8], [4, 1, 0.7], [10, 4, 0.9]] as const) {
      const lambda = rho * n * k;
      const est = estimateBalancer("random", pool(n, k), lambda);
      expect(est.method).toBe("exact");
      expect(rel(simulateBalancer("random", pool(n, k), lambda, N, 11).meanResponse, est.meanResponse)).toBeLessThan(0.05);
    }
    for (const [n, rho] of [[10, 0.8], [4, 0.7]] as const) {
      const est = estimateBalancer("round-robin", pool(n), rho * n);
      expect(est.method).toBe("exact");
      expect(rel(simulateBalancer("round-robin", pool(n), rho * n, N, 12).meanResponse, est.meanResponse)).toBeLessThan(0.04);
    }
  });

  it("round robin with several workers stays under its M/M/k upper bound", () => {
    const est = estimateBalancer("round-robin", pool(10, 4), 36);
    expect(est.method).toBe("upper-bound");
    expect(simulateBalancer("round-robin", pool(10, 4), 36, N, 13).meanResponse).toBeLessThan(est.meanResponse);
  });

  it("power of two matches its mean-field limit at N = 100 and is worse, not better, at N = 10", () => {
    const big = estimateBalancer("power-of-two", pool(100), 90);
    expect(big.method).toBe("mean-field");
    const simBig = simulateBalancer("power-of-two", pool(100), 90, 200_000, 14).meanResponse;
    expect(rel(simBig, big.meanResponse)).toBeLessThan(0.06);
    for (const [n, k, rho] of [[10, 1, 0.8], [10, 4, 0.9]] as const) {
      const lambda = rho * n * k;
      const sim = simulateBalancer("power-of-two", pool(n, k), lambda, N, 15).meanResponse;
      expect(sim).toBeGreaterThan(estimateBalancer("power-of-two", pool(n, k), lambda).meanResponse);
    }
  });

  it("least connections sits between the pooled queue and power of two", () => {
    for (const [n, k, rho] of [[10, 1, 0.8], [4, 1, 0.7], [10, 4, 0.9]] as const) {
      const lambda = rho * n * k;
      const est = estimateBalancer("least-connections", pool(n, k), lambda);
      expect(est.method).toBe("lower-bound");
      const lc = simulateBalancer("least-connections", pool(n, k), lambda, N, 16).meanResponse;
      const p2 = simulateBalancer("power-of-two", pool(n, k), lambda, N, 16).meanResponse;
      expect(lc).toBeGreaterThan(est.meanResponse);
      expect(lc).toBeLessThan(p2);
    }
  });

  it("orders the algorithms the way the lesson claims: least-conn < two choices < round robin < random", () => {
    const lambda = 8;
    const sims = (["least-connections", "power-of-two", "round-robin", "random"] as BalancerAlgorithm[]).map(
      (a) => simulateBalancer(a, pool(10), lambda, N, 17).meanResponse,
    );
    for (let i = 1; i < sims.length; i++) expect(sims[i]).toBeGreaterThan(sims[i - 1]);
  });

  it("measured shares and utilisation match the modelled ones for static algorithms", () => {
    for (const a of ["round-robin", "random"] as BalancerAlgorithm[]) {
      const est = estimateBalancer(a, pool(5), 3.5);
      const sim = simulateBalancer(a, pool(5), 3.5, N, 18);
      sim.shares.forEach((s, i) => expect(Math.abs(s - est.instances[i].share)).toBeLessThan(0.01));
      sim.rho.forEach((r, i) => expect(Math.abs(r - est.instances[i].rho)).toBeLessThan(0.02));
    }
  });

  it("is deterministic for a seed", () => {
    expect(simulateBalancer("power-of-two", pool(8), 6, 20_000, 5)).toEqual(simulateBalancer("power-of-two", pool(8), 6, 20_000, 5));
  });
});

describe("imbalance on a mixed pool (the lesson)", () => {
  const lambda = 2.8; // pool utilisation 0.8
  const N = 150_000;

  it("round robin overloads the slow instance while the pool is only 80 % busy", () => {
    for (const a of ["round-robin", "random"] as BalancerAlgorithm[]) {
      const est = estimateBalancer(a, MIXED, lambda);
      expect(est.poolRho).toBeCloseTo(0.8, 12);
      expect(est.maxRho).toBeCloseTo(1.4, 12);
      expect(est.imbalance).toBeCloseTo(1.75, 12);
      expect(est.meanResponse).toBe(Infinity);
      const sim = simulateBalancer(a, MIXED, lambda, N, 21);
      expect(sim.rho[3]).toBeGreaterThan(1.3); // offered work: the backlog only grows
      expect(sim.instanceResponse[3]).toBeGreaterThan(100 * sim.instanceResponse[0]);
    }
  });

  it("weights proportional to capacity balance it; the estimate holds and is conservative", () => {
    const est = estimateBalancer("weighted-round-robin", MIXED, lambda);
    expect(est.imbalance).toBeCloseTo(1, 12);
    const sim = simulateBalancer("weighted-round-robin", MIXED, lambda, N, 22);
    sim.rho.forEach((r) => expect(Math.abs(r - 0.8)).toBeLessThan(0.02));
    expect(sim.meanResponse).toBeLessThan(est.meanResponse);
  });

  it("dynamic algorithms balance it without being told the weights", () => {
    const unweighted = MIXED.map(({ servers, serviceRate }) => ({ servers, serviceRate }));
    for (const a of ["least-connections", "power-of-two"] as BalancerAlgorithm[]) {
      const sim = simulateBalancer(a, unweighted, lambda, N, 23);
      // The slow instance runs a little hotter than the pool (about 0.91 against 0.8) but stays stable.
      sim.rho.forEach((r) => expect(r).toBeLessThan(0.95));
      expect(Number.isFinite(sim.meanResponse)).toBe(true);
      expect(sim.meanResponse).toBeLessThan(simulateBalancer("weighted-round-robin", MIXED, lambda, N, 23).meanResponse);
      expect(estimateBalancer(a, unweighted, lambda).method).toBe("approximation");
    }
  });

  it("dynamic shares are capacity-proportional in the model", () => {
    expect(balancerShares("least-connections", MIXED)).toEqual([2 / 7, 2 / 7, 2 / 7, 1 / 7]);
  });
});

describe("validation", () => {
  it("rejects bad pools", () => {
    expect(() => estimateBalancer("random", [], 1)).toThrow();
    expect(() => estimateBalancer("random", [{ servers: 0, serviceRate: 1 }], 1)).toThrow();
    expect(() => estimateBalancer("random", [{ servers: 1, serviceRate: 1, weight: 0 }], 1)).toThrow();
    expect(() => estimateBalancer("random", pool(2), -1)).toThrow();
  });
});
