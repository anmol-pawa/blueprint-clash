import { describe, expect, it } from "vitest";
import {
  erlangB,
  fixedWindowPoisson,
  maxAdmittedInSpan,
  slidingLogPoisson,
  tokenBucketBurst,
  tokenBucketPoisson,
  type Limiter,
} from "../lib/sim/rateLimit";
import { Rng } from "../lib/sim/rng";
import { maxInSpan, poissonArrivals, simulateLimiter } from "../lib/sim/rateLimitSim";

const rejectedShare = (admitted: readonly boolean[]) => admitted.filter((a) => !a).length / admitted.length;

/** M/D/1/K blocking by solving the departure chain densely (Gaussian elimination), for cross-checking. */
function mdkBlockingDense(rho: number, k: number): number {
  const pmf = (n: number) => {
    let p = Math.exp(-rho);
    for (let i = 1; i <= n; i++) p *= rho / i;
    return p;
  };
  const tail = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += pmf(i);
    return 1 - s;
  };
  // P[i][j]: departure-chain transitions on {0..k−1}.
  const p: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  for (let i = 0; i < k; i++) {
    const base = Math.max(i - 1, 0);
    for (let j = base; j < k - 1; j++) p[i][j] = pmf(j - base);
    p[i][k - 1] = tail(k - 1 - base);
  }
  // Solve π (P − I) = 0 with Σπ = 1: transpose, replace the last equation by the normalisation.
  const a = Array.from({ length: k }, (_, r) => Array.from({ length: k + 1 }, (_, c) => (c === k ? 0 : p[c][r] - (r === c ? 1 : 0))));
  a[k - 1] = new Array<number>(k + 1).fill(1);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    [a[c], a[piv]] = [a[piv], a[c]];
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      for (let cc = c; cc <= k; cc++) a[r][cc] -= f * a[c][cc];
    }
  }
  const pi0 = a[0][k] / a[0][0];
  return 1 - 1 / (pi0 + rho);
}

describe("validation", () => {
  it("rejects bad parameters", () => {
    expect(() => tokenBucketPoisson(1, 1, 0)).toThrow(/capacity/);
    expect(() => tokenBucketPoisson(1, 1, 2.5)).toThrow(/capacity/);
    expect(() => tokenBucketPoisson(0, 1, 2)).toThrow(/lambda/);
    expect(() => fixedWindowPoisson(1, 0, 1)).toThrow(/limit/);
    expect(() => slidingLogPoisson(1, 5, -1)).toThrow(/window/);
    expect(() => maxAdmittedInSpan({ kind: "slidingLog", limit: 5, window: 1 }, 1)).toThrow(/shorter/);
    expect(() => simulateLimiter({ kind: "fixedWindow", limit: 1, window: 1 }, [2, 1])).toThrow(/sorted/);
  });
});

describe("token bucket under Poisson (exact, M/D/1/b)", () => {
  it("b = 1 is a renewal cycle: P(reject) = ρ / (1 + ρ); b = 2 is 1 − 1 / (e^−ρ + ρ)", () => {
    for (const rho of [0.1, 0.5, 1, 3]) {
      expect(tokenBucketPoisson(rho * 10, 10, 1).rejectProbability).toBeCloseTo(rho / (1 + rho), 12);
      expect(tokenBucketPoisson(rho * 10, 10, 2).rejectProbability).toBeCloseTo(1 - 1 / (Math.exp(-rho) + rho), 12);
    }
  });

  it("the cut-equation solver equals a dense solve of the departure chain", () => {
    for (const rho of [0.3, 0.9, 1, 1.4, 4]) {
      for (const k of [1, 3, 7, 15]) {
        expect(tokenBucketPoisson(rho * 50, 50, k).rejectProbability).toBeCloseTo(mdkBlockingDense(rho, k), 10);
      }
    }
  });

  it("limits: a deep bucket admits min(λ, r); at λ = r about 1/(2b) is rejected; λ ≫ r admits exactly r", () => {
    expect(tokenBucketPoisson(90, 100, 400).rejectProbability).toBeLessThan(1e-15);
    expect(tokenBucketPoisson(150, 100, 400).admittedRate).toBeCloseTo(100, 9);
    for (const b of [10, 50, 100, 200]) expect(tokenBucketPoisson(100, 100, b).rejectProbability * 2 * b).toBeCloseTo(1, 1);
    const flood = tokenBucketPoisson(80_000, 100, 20);
    expect(flood.admittedRate).toBeCloseTo(100, 6);
    expect(flood.fullProbability).toBe(0);
    // A deep bucket below the refill rate is full a share 1 − λ/r of the time (the unused refill).
    const r = tokenBucketPoisson(90, 100, 300);
    expect(r.fullProbability).toBeCloseTo(0.1, 9);
  });

  it("matches the simulator: rejected share and time spent full", () => {
    const cases: [number, number, number][] = [
      [90, 100, 10],
      [100, 100, 10],
      [100, 100, 100],
      [150, 100, 20],
      [5, 1, 1],
      [0.5, 1, 3],
    ];
    for (const [lambda, r, b] of cases) {
      const model = tokenBucketPoisson(lambda, r, b);
      let rejected = 0;
      let full = 0;
      const seeds = [3, 4, 5];
      for (const seed of seeds) {
        const arrivals = poissonArrivals(lambda, 200_000 / lambda, seed);
        const sim = simulateLimiter({ kind: "tokenBucket", capacity: b, refillRate: r }, arrivals);
        rejected += rejectedShare(sim.admitted);
        full += sim.fullSeconds / arrivals[arrivals.length - 1];
      }
      expect(Math.abs(rejected / seeds.length - model.rejectProbability)).toBeLessThan(0.002 + 0.08 * model.rejectProbability);
      expect(Math.abs(full / seeds.length - model.fullProbability)).toBeLessThan(0.004 + 0.03 * model.fullProbability);
    }
  });

  it("burst: the fluid bound is within one request of the discrete bucket", () => {
    for (const [b, r, rate, d] of [
      [100, 100, 300, 2],
      [20, 10, 50, 3],
      [5, 10, 8, 4],
      [50, 5, 1000, 0.03],
    ] as const) {
      const fluid = tokenBucketBurst(b, r, rate, d);
      const arrivals = Array.from({ length: Math.round(rate * d) }, (_, i) => i / rate);
      const sim = simulateLimiter({ kind: "tokenBucket", capacity: b, refillRate: r }, arrivals);
      expect(Math.abs(sim.admittedTimes.length - fluid.admitted)).toBeLessThanOrEqual(1);
    }
    expect(tokenBucketBurst(100, 100, 300, 2)).toEqual({ emptyAfter: 0.5, admitted: 300, rejected: 300 });
  });
});

describe("window limiters under Poisson", () => {
  it("Erlang B recursion matches the textbook form for small cases", () => {
    const direct = (c: number, a: number) => {
      let num = 1;
      let den = 1;
      let term = 1;
      for (let k = 1; k <= c; k++) {
        term *= a / k;
        den += term;
      }
      num = term;
      return num / den;
    };
    for (const c of [1, 2, 5, 12]) for (const a of [0.5, 3, 12]) expect(erlangB(c, a)).toBeCloseTo(direct(c, a), 12);
  });

  it("fixed window: E[(N − L)⁺]/(λW) matches simulation; sliding log: Erlang B(L, λW) does", () => {
    for (const [lambda, limit, window] of [
      [90, 100, 1],
      [100, 100, 1],
      [120, 100, 1],
      [5, 10, 2],
    ] as const) {
      const arrivals = poissonArrivals(lambda, 300_000 / lambda, 11);
      const fixed = rejectedShare(simulateLimiter({ kind: "fixedWindow", limit, window }, arrivals).admitted);
      const log = rejectedShare(simulateLimiter({ kind: "slidingLog", limit, window }, arrivals).admitted);
      const fixedModel = fixedWindowPoisson(lambda, limit, window).rejectProbability;
      const logModel = slidingLogPoisson(lambda, limit, window).rejectProbability;
      expect(Math.abs(fixed - fixedModel)).toBeLessThan(0.0015 + 0.03 * fixedModel);
      expect(Math.abs(log - logModel)).toBeLessThan(0.0015 + 0.03 * logModel);
    }
  });

  it("the sliding counter (measured) rejects more than a fixed window and less than the exact log", () => {
    for (const [lambda, limit, window] of [
      [90, 100, 1],
      [100, 100, 1],
      [120, 100, 1],
      [5, 10, 2],
    ] as const) {
      const arrivals = poissonArrivals(lambda, 300_000 / lambda, 12);
      const sim = simulateLimiter({ kind: "slidingCounter", limit, window }, arrivals);
      const counter = rejectedShare(sim.admitted);
      expect(counter).toBeGreaterThan(fixedWindowPoisson(lambda, limit, window).rejectProbability + 0.003);
      expect(counter).toBeLessThan(slidingLogPoisson(lambda, limit, window).rejectProbability - 0.003);
      // It disagrees with the exact count on a real share of decisions, both ways.
      expect(sim.overAdmits).toBeGreaterThan(0);
      expect(sim.underAdmits).toBeGreaterThan(0);
    }
  });
});

describe("worst-case bursts over a span (exact bounds)", () => {
  const limiters: Limiter[] = [
    { kind: "tokenBucket", capacity: 6, refillRate: 4 },
    { kind: "fixedWindow", limit: 6, window: 1 },
    { kind: "slidingLog", limit: 6, window: 1 },
    { kind: "slidingCounter", limit: 6, window: 1 },
  ];

  it("the adversarial schedule reaches each bound", () => {
    const span = 0.3;
    // Token bucket: hammer from t = 0. Windows: a quiet window, then flood just before and after the boundary at t = 2.
    const dense = (from: number, to: number, step: number) => {
      const out: number[] = [];
      for (let t = from; t <= to + 1e-12; t += step) out.push(t);
      return out;
    };
    for (const limiter of limiters) {
      const arrivals = limiter.kind === "tokenBucket" ? dense(0, span, 0.001) : dense(1.995, 1.995 + span, 0.001);
      const sim = simulateLimiter(limiter, arrivals);
      expect(maxInSpan(sim.admittedTimes, span)).toBe(maxAdmittedInSpan(limiter, span));
    }
    expect(limiters.map((l) => maxAdmittedInSpan(l, span))).toEqual([7, 12, 6, 8]);
  });

  it("no random schedule beats a bound (5,000 schedules per limiter)", () => {
    const rng = new Rng(99);
    for (const limiter of limiters) {
      for (let trial = 0; trial < 5000; trial++) {
        const n = 5 + Math.floor(rng.next() * 40);
        const horizon = 0.5 + rng.next() * 4;
        // Clumped arrivals: a few centres with tight jitter, so boundaries and bursts are hit often.
        const centres = Array.from({ length: 1 + Math.floor(rng.next() * 4) }, () => rng.next() * horizon);
        const arrivals = Array.from({ length: n }, () => Math.max(0, centres[Math.floor(rng.next() * centres.length)] + (rng.next() - 0.5) * 0.4)).sort(
          (a, b) => a - b,
        );
        const sim = simulateLimiter(limiter, arrivals);
        for (const span of [0.05, 0.3, 0.7, 0.95]) {
          expect(maxInSpan(sim.admittedTimes, span)).toBeLessThanOrEqual(maxAdmittedInSpan(limiter, span));
        }
      }
    }
  });
});

describe("lessons the numbers carry", () => {
  it("100 req/s limits fed 90 to 100 req/s of Poisson traffic", () => {
    // Token bucket: depth decides how much jitter passes.
    expect(tokenBucketPoisson(90, 100, 10).rejectProbability).toBeCloseTo(0.0166, 4);
    expect(tokenBucketPoisson(90, 100, 100).rejectProbability).toBeLessThan(1e-9);
    expect(tokenBucketPoisson(100, 100, 10).rejectProbability).toBeCloseTo(0.0508, 4);
    expect(tokenBucketPoisson(100, 100, 100).rejectProbability).toBeCloseTo(0.0050, 4);
    // Windows of 100 per second: the exact log is the strictest, the fixed window the most lenient.
    expect(fixedWindowPoisson(90, 100, 1).rejectProbability).toBeCloseTo(0.0083, 4);
    expect(slidingLogPoisson(90, 100, 1).rejectProbability).toBeCloseTo(0.0270, 4);
    expect(fixedWindowPoisson(100, 100, 1).rejectProbability).toBeCloseTo(0.0399, 4);
    expect(slidingLogPoisson(100, 100, 1).rejectProbability).toBeCloseTo(0.0757, 4);
    // A 300 req/s burst for 2 s into a full 100-token bucket: dry after 0.5 s, half the burst rejected.
    expect(tokenBucketBurst(100, 100, 300, 2).rejected).toBe(300);
  });

  it("simulation is deterministic per seed", () => {
    const a = simulateLimiter({ kind: "slidingCounter", limit: 10, window: 1 }, poissonArrivals(12, 50, 7));
    const b = simulateLimiter({ kind: "slidingCounter", limit: 10, window: 1 }, poissonArrivals(12, 50, 7));
    expect(a).toEqual(b);
  });
});
