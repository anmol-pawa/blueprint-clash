import { describe, expect, it } from "vitest";
import { availabilityParallel } from "@/lib/estimation";
import { erlangB, threadPool } from "@/lib/sim/bulkhead";
import { CircuitBreaker, failuresToTrip, validateBreaker, windowTrips } from "@/lib/sim/circuitBreaker";
import { availabilityOf, capacityToSurvive, yearlyDowntime } from "@/lib/sim/failover";
import { attemptsPerCall, attemptsWithBudget, layeredAttempts, safeRate, stormRecovery } from "@/lib/sim/retries";
import { simulateStorm, type StormRun } from "@/lib/sim/retryStorm";
import { Rng } from "@/lib/sim/rng";

const spec = { window: 4, threshold: 0.5, openFor: 5, probes: 2 };

describe("circuit breaker", () => {
  const feed = (b: CircuitBreaker, now: number, ...oks: boolean[]) => oks.forEach((ok) => b.record(now, b.allow(now)!, ok));
  it("opens only when the window is full and bad enough", () => {
    const b = new CircuitBreaker(spec);
    feed(b, 0, false, false, false);
    expect(b.state(0)).toBe("closed"); // three failures, but the window holds four
    feed(b, 0, true);
    expect(b.state(0)).toBe("open");
    expect(b.allow(4.9)).toBeUndefined();
  });
  it("slides: old results leave the window", () => {
    const b = new CircuitBreaker(spec);
    feed(b, 0, false, true, true, true, false);
    expect(b.state(0)).toBe("closed"); // the first failure is gone
    feed(b, 0, false);
    expect(b.state(0)).toBe("open");
  });
  it("lets only the probes through when half-open, then closes or opens again", () => {
    for (const ok of [true, false]) {
      const b = new CircuitBreaker(spec);
      feed(b, 0, false, false, false, false);
      const probes = [b.allow(5)!, b.allow(5)!];
      expect(b.state(5)).toBe("half-open");
      expect(b.allow(5)).toBeUndefined();
      b.record(5.1, probes[0], true);
      expect(b.state(5.1)).toBe("half-open");
      b.record(5.2, probes[1], ok);
      expect(b.state(5.2)).toBe(ok ? "closed" : "open");
      expect(b.state(10.1)).toBe(ok ? "closed" : "open"); // the pause starts again at 5.2
      expect(b.state(10.3)).toBe(ok ? "closed" : "half-open");
      expect(b.trips).toBe(1);
    }
  });
  it("ignores late answers from an earlier state", () => {
    const b = new CircuitBreaker(spec);
    const old = b.allow(0)!;
    feed(b, 0, false, false, false, false);
    const p = b.allow(5)!;
    b.record(5, old, false);
    expect(b.state(5)).toBe("half-open");
    b.record(5, p, true);
    b.record(5, b.allow(5)!, true);
    b.record(5, old, false);
    expect(b.state(5)).toBe("closed");
  });
  it("rejects nonsense settings", () => {
    for (const bad of [{ window: 0 }, { threshold: 0 }, { threshold: 1.1 }, { openFor: 0 }, { probes: 0 }]) expect(() => validateBreaker({ ...spec, ...bad })).toThrow(RangeError);
  });
  it("trips by accident as often as every outcome of a small window says", () => {
    for (const window of [1, 3, 8]) for (const threshold of [0.3, 0.5, 1]) for (const f of [0, 0.05, 0.4, 1]) {
      let p = 0;
      for (let bits = 0; bits < 2 ** window; bits++) {
        const bad = Array.from({ length: window }, (_, i) => (bits >> i) & 1).reduce((a, b) => a + b, 0);
        if (bad / window >= threshold) p += f ** bad * (1 - f) ** (window - bad);
      }
      expect(windowTrips({ window, threshold }, f)).toBeCloseTo(p, 12);
    }
    expect(failuresToTrip({ window: 10, threshold: 0.3 })).toBe(3); // 10 x 0.3 is slightly above 3 in floating point
  });
  it("matches the state machine on random calls", () => {
    const rng = new Rng(5), s = { window: 10, threshold: 0.5, openFor: 1, probes: 1 };
    let trips = 0;
    const rounds = 40_000;
    for (let i = 0; i < rounds; i++) {
      const b = new CircuitBreaker(s);
      for (let k = 0; k < s.window; k++) b.record(0, b.allow(0)!, rng.next() > 0.2);
      trips += b.trips;
    }
    expect(Math.abs(trips / rounds - windowTrips(s, 0.2))).toBeLessThan(0.003);
  });
});

describe("retry amplification", () => {
  it("matches independent failures drawn one by one", () => {
    const rng = new Rng(9);
    for (const [f, r] of [[0.1, 3], [0.5, 2], [0.9, 4]]) {
      let sent = 0;
      const n = 200_000;
      for (let i = 0; i < n; i++) for (let k = 0; k <= r; k++) {
        sent += 1;
        if (rng.next() >= f) break;
      }
      expect(Math.abs(sent / n / attemptsPerCall(f, r) - 1)).toBeLessThan(0.01);
      expect(attemptsPerCall(f, r)).toBeCloseTo((1 - f ** (r + 1)) / (1 - f), 12);
    }
  });
  it("is capped by a budget, and multiplies over layers", () => {
    expect(attemptsWithBudget(1, 3, 0.1)).toBe(1.1);
    expect(attemptsWithBudget(0.01, 3, 0.1)).toBe(attemptsPerCall(0.01, 3));
    const call = (layers: number): number => (layers === 0 ? 1 : 3 * call(layers - 1));
    for (const l of [1, 2, 3]) expect(layeredAttempts(3, l)).toBe(call(l));
  });
});

describe("retry storm", () => {
  const base: StormRun = { rate: 600, capacity: 1_000, timeout: 1, retries: 0, outage: 10, outageAt: 10, duration: 90 };
  const recovery = (s: StormRun) => simulateStorm(s).lastFailure - s.outageAt - s.outage;
  it("recovers when the formula says so", () => {
    expect(stormRecovery(base)).toBeCloseTo(12.5, 9); // (6,000 - 1,000) / 400
    for (const s of [base, { ...base, rate: 800 }, { ...base, rate: 300, retries: 1 }, { ...base, rate: 200, retries: 3 }, { ...base, retries: 3, budget: 0.1 }, { ...base, retries: 2, budget: 0.5 }, { ...base, timeout: 2, outage: 20, rate: 400, retries: 1 }]) {
      const expected = stormRecovery(s);
      expect(expected).toBeGreaterThan(0);
      expect(Math.abs(recovery({ ...s, duration: 200 }) - expected), JSON.stringify(s)).toBeLessThan(0.01 * expected + 0.05);
    }
  });
  it("never recovers above the safe rate, and always below it", () => {
    for (const retries of [1, 2, 3]) {
      const edge = safeRate(1_000, retries);
      expect(edge).toBeCloseTo(1_000 / (retries + 1), 9);
      const above = { ...base, retries, rate: edge * 1.05, duration: 300 }, below = { ...above, rate: edge * 0.8 };
      expect(stormRecovery(above)).toBe(Infinity);
      const stuck = simulateStorm(above);
      expect(stuck.answered.slice(60).reduce((a, b) => a + b, 0)).toBe(0);
      expect(stuck.lastFailure).toBeGreaterThan(290);
      const fine = simulateStorm(below);
      expect(fine.answered.slice(200)).toEqual(fine.calls.slice(200));
    }
    expect(() => stormRecovery({ ...base, retries: 3, outage: 2 })).toThrow(RangeError);
  });
  it("needs a cause: the same retries do nothing while the service is well", () => {
    const r = simulateStorm({ ...base, retries: 3, outage: 0 });
    expect(r.wasted).toBe(0);
    expect(r.answered).toEqual(r.calls);
    expect(r.attempts).toEqual(r.calls);
  });
  it("gives the same picture with random arrivals", () => {
    const stuck = simulateStorm({ ...base, retries: 2, rng: new Rng(3) });
    expect(stuck.answered.slice(30).reduce((a, b) => a + b, 0)).toBe(0);
    const budget = { ...base, retries: 2, budget: 0.1 };
    expect(Math.abs(recovery({ ...budget, rng: new Rng(4) }) - stormRecovery(budget))).toBeLessThan(2);
  });
  it("a short queue or a breaker ends the storm quickly", () => {
    const shed = simulateStorm({ ...base, retries: 2, queueSeconds: 0.5 });
    expect(shed.wasted).toBe(0);
    expect(shed.answered.slice(40)).toEqual(shed.calls.slice(40));
    const breaker = simulateStorm({ ...base, retries: 2, breaker: { window: 100, threshold: 0.5, openFor: 5, probes: 10 } });
    expect(breaker.trips).toBeGreaterThan(0);
    expect(breaker.answered.slice(40)).toEqual(breaker.calls.slice(40));
  });
});

describe("thread pools", () => {
  it("Erlang B matches the textbook series", () => {
    for (const [n, a] of [[1, 0.5], [5, 3], [20, 25]]) {
      let term = 1, sum = 1;
      for (let k = 1; k <= n; k++) sum += term *= a / k;
      expect(erlangB(n, a)).toBeCloseTo(term / sum, 12);
    }
  });
  it("matches a pool played request by request, with fixed holding times", () => {
    const p = { threads: 60, dependentRate: 60, dependentSeconds: 1, otherRate: 240, otherSeconds: 0.05 };
    for (const limit of [undefined, 30]) {
      const rng = new Rng(21);
      const pools = limit === undefined ? [new Array(60).fill(0)] : [new Array(limit).fill(0), new Array(60 - limit).fill(0)];
      const seen = [0, 0], served = [0, 0];
      let t = 0;
      for (let i = 0; i < 400_000; i++) {
        t += rng.exp(300);
        const dependent = rng.next() < 0.2, kind = dependent ? 0 : 1, pool = pools[limit === undefined ? 0 : kind];
        seen[kind] += 1;
        const free = pool.findIndex((until) => until <= t);
        if (free < 0) continue;
        pool[free] = t + (dependent ? p.dependentSeconds : p.otherSeconds);
        served[kind] += 1;
      }
      const r = threadPool(p, limit);
      expect(Math.abs(served[0] / seen[0] - r.dependentServed)).toBeLessThan(0.015);
      expect(Math.abs(served[1] / seen[1] - r.otherServed)).toBeLessThan(0.015);
    }
    expect(() => threadPool(p, 61)).toThrow(RangeError);
  });
});

describe("failover", () => {
  it("adds up downtime by cause", () => {
    const d = yearlyDowntime({ failures: 4, repair: 3_600, switchOver: 60, switchFails: 0.25, shared: 0.5 });
    expect(d).toEqual({ switching: 180, failedSwitch: 3_600, shared: 1_800, total: 5_580 });
    expect(yearlyDowntime({ failures: 4, repair: 3_600 }).total).toBe(14_400);
    expect(() => yearlyDowntime({ failures: 1, repair: 1, switchOver: 1, switchFails: 2 })).toThrow(RangeError);
  });
  it("agrees with years played out one failure at a time", () => {
    const s = { failures: 6, repair: 7_200, switchOver: 120, switchFails: 0.1, shared: 0.5 }, rng = new Rng(8);
    const years = 40_000;
    let down = 0;
    for (let t = rng.exp(s.failures); t < years; t += rng.exp(s.failures)) down += rng.next() < s.switchFails ? s.repair : s.switchOver;
    for (let t = rng.exp(s.shared); t < years; t += rng.exp(s.shared)) down += s.repair;
    expect(Math.abs(down / years / yearlyDowntime(s).total - 1)).toBeLessThan(0.02);
  });
  it("shows how optimistic the parallel formula is", () => {
    const one = availabilityOf(yearlyDowntime({ failures: 4, repair: 7_200 }).total);
    const pair = availabilityOf(yearlyDowntime({ failures: 4, repair: 7_200, switchOver: 60, switchFails: 0.05, shared: 0.25 }).total);
    expect(pair).toBeGreaterThan(one);
    expect(pair).toBeLessThan(availabilityParallel([one, one]));
  });
  it("capacity: what is left after losing a zone still carries the peak", () => {
    expect([2, 3, 4].map((z) => capacityToSurvive(z))).toEqual([2, 1.5, 4 / 3]);
    for (const [z, lost] of [[3, 1], [5, 2]]) expect((capacityToSurvive(z, lost) / z) * (z - lost)).toBeCloseTo(1, 12);
    expect(() => capacityToSurvive(1)).toThrow(RangeError);
  });
});
