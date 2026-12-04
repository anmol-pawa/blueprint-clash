import { describe, expect, it } from "vitest";
import {
  attemptOutcomes,
  backoffDelay,
  brokerSteady,
  burstAbsorption,
  consumersForBurst,
  poisonBuildUp,
  redeliveryProbability,
  type BrokerSpec,
  type RetryPolicy,
} from "../lib/sim/messageQueue";
import { simulateBroker } from "../lib/sim/messageQueueSim";
import { mmc } from "../lib/sim/queueing";

const noRetry: RetryPolicy = { maxAttempts: 1, backoffBase: 0, backoffFactor: 1, backoffCap: 0 };
const healthy = { poisonShare: 0, transientFailure: 0 };

/** Within 4 binomial standard deviations (plus a small floor) of n·p. */
function nearBinomial(count: number, n: number, p: number): void {
  const sd = Math.sqrt(n * p * (1 - p));
  expect(Math.abs(count - n * p)).toBeLessThanOrEqual(4 * sd + 3);
}

describe("retry policy and attempt outcomes", () => {
  it("capped exponential backoff", () => {
    const r: RetryPolicy = { maxAttempts: 6, backoffBase: 0.5, backoffFactor: 2, backoffCap: 3 };
    expect([1, 2, 3, 4, 5].map((i) => backoffDelay(r, i))).toEqual([0.5, 1, 2, 3, 3]);
  });

  it("matches explicit enumeration of every attempt path", () => {
    const failure = { poisonShare: 0.1, transientFailure: 0.3 };
    const retry: RetryPolicy = { maxAttempts: 3, backoffBase: 1, backoffFactor: 2, backoffCap: 3 };
    const o = attemptOutcomes(failure, retry);
    // Healthy: succeed at 1, 2, 3 with 0.7, 0.21, 0.063; DLQ after 3 with 0.027. Poison: 3 attempts.
    const h = [0.7, 0.3 * 0.7, 0.09 * 0.7];
    const hDlq = 0.027;
    expect(o.success).toBeCloseTo(0.9 * (h[0] + h[1] + h[2]), 12);
    expect(o.dlqTransient).toBeCloseTo(0.9 * hDlq, 12);
    expect(o.dlqPoison).toBeCloseTo(0.1, 12);
    expect(o.success + o.dlq).toBeCloseTo(1, 12);
    expect(o.meanAttempts).toBeCloseTo(0.1 * 3 + 0.9 * (h[0] + 2 * h[1] + 3 * h[2] + 3 * hDlq), 12);
    const hs = h[0] + h[1] + h[2];
    expect(o.meanAttemptsGivenSuccess).toBeCloseTo((h[0] + 2 * h[1] + 3 * h[2]) / hs, 12);
    // Backoff before success: 0, 1, 1 + 2.
    expect(o.meanBackoffGivenSuccess).toBeCloseTo((0 * h[0] + 1 * h[1] + 3 * h[2]) / hs, 12);
  });

  it("no DLQ: geometric attempts for healthy messages, infinite with poison", () => {
    const retry: RetryPolicy = { maxAttempts: Infinity, backoffBase: 1, backoffFactor: 1, backoffCap: 1 };
    const o = attemptOutcomes({ poisonShare: 0, transientFailure: 0.25 }, retry);
    expect(o.meanAttempts).toBeCloseTo(1 / 0.75, 12);
    expect(o.success).toBe(1);
    expect(o.meanBackoffGivenSuccess).toBeCloseTo(0.25 / 0.75, 9); // (E[attempts] − 1) × 1 s
    expect(attemptOutcomes({ poisonShare: 0.01, transientFailure: 0 }, retry).meanAttempts).toBe(Infinity);
  });

  it("rejects bad inputs", () => {
    expect(() => attemptOutcomes({ poisonShare: 1.5, transientFailure: 0 }, noRetry)).toThrow();
    expect(() => attemptOutcomes(healthy, { ...noRetry, maxAttempts: 0 })).toThrow();
    expect(() => attemptOutcomes(healthy, { ...noRetry, backoffFactor: 0.5 })).toThrow();
    expect(() => redeliveryProbability(10, 0)).toThrow();
  });
});

describe("steady broker vs simulation", () => {
  const spec: BrokerSpec = {
    arrivalRate: 30,
    consumers: 4,
    serviceRate: 12,
    failure: { poisonShare: 0.02, transientFailure: 0.2 },
    retry: { maxAttempts: 4, backoffBase: 0.5, backoffFactor: 2, backoffCap: 4 },
  };

  it("with no failures it is plain M/M/c", () => {
    const s = brokerSteady({ ...spec, failure: healthy, retry: noRetry });
    const q = mmc(4, 30, 12);
    expect(s.rho).toBeCloseTo(q.rho, 12);
    expect(s.meanWait).toBeCloseTo(q.meanWait, 12);
    expect(s.meanEndToEnd).toBeCloseTo(q.meanResponse, 12);
    expect(s.method).toBe("exact");
  });

  it("retries load the consumers, waits are M/M/c at the delivery rate (BCMP), DLQ rates match", () => {
    const s = brokerSteady(spec);
    expect(s.stable).toBe(true);
    expect(s.rho).toBeGreaterThan(0.75);
    const duration = 5000;
    const sim = simulateBroker(
      { rates: [{ at: 0, rate: spec.arrivalRate }], consumers: 4, serviceRate: 12, failure: spec.failure, retry: spec.retry, duration, warmup: 200, measureUntil: duration - 60 },
      11,
    );
    expect(Math.abs(sim.utilisation - s.rho)).toBeLessThan(0.015);
    expect(Math.abs(sim.meanWait / s.meanWait - 1)).toBeLessThan(0.08);
    expect(Math.abs(sim.meanEndToEnd / s.meanEndToEnd - 1)).toBeLessThan(0.05);
    const o = attemptOutcomes(spec.failure, spec.retry);
    const resolved = sim.succeeded + sim.dlqPoison + sim.dlqTransient;
    nearBinomial(sim.dlqPoison, resolved, o.dlqPoison);
    nearBinomial(sim.dlqTransient, resolved, o.dlqTransient);
    expect(s.maxArrivalRate).toBeCloseTo(48 / o.meanAttempts, 9);
  });

  it("a short visibility timeout causes duplicate deliveries (copies are extra load)", () => {
    const v: BrokerSpec = { arrivalRate: 20, consumers: 4, serviceRate: 10, failure: healthy, retry: noRetry, visibilityTimeout: 0.3 };
    const s = brokerSteady(v);
    const p = Math.exp(-3);
    expect(redeliveryProbability(10, 0.3)).toBeCloseTo(p, 12);
    expect(s.duplicatesPerAttempt).toBeCloseTo(p / (1 - p), 12);
    expect(s.method).toBe("approximation");
    const sim = simulateBroker({ rates: [{ at: 0, rate: 20 }], consumers: 4, serviceRate: 10, failure: healthy, retry: noRetry, visibilityTimeout: 0.3, duration: 4000, warmup: 100 }, 5);
    const originals = sim.deliveries - sim.copies;
    expect(Math.abs(sim.copies / originals - s.duplicatesPerAttempt)).toBeLessThan(0.006);
    expect(Math.abs(sim.utilisation - s.rho)).toBeLessThan(0.015);
    // Copies are spawned while consumers are busy, so they arrive in clumps: M/M/c at the total
    // rate is optimistic here (the simulator waits about 15 % longer at p ≈ 5 %).
    expect(sim.meanWait / s.meanWait).toBeGreaterThan(1);
    expect(sim.meanWait / s.meanWait).toBeLessThan(1.25);
    const longer = { ...v, visibilityTimeout: 0.5 };
    const simLonger = simulateBroker({ rates: [{ at: 0, rate: 20 }], consumers: 4, serviceRate: 10, failure: healthy, retry: noRetry, visibilityTimeout: 0.5, duration: 4000, warmup: 100 }, 5);
    expect(Math.abs(simLonger.meanWait / brokerSteady(longer).meanWait - 1)).toBeLessThan(0.08);
    // A timeout well above the service time makes copies vanishingly rare.
    expect(brokerSteady({ ...v, visibilityTimeout: 3 }).duplicatesPerAttempt).toBeLessThan(1e-12);
  });

  it("is unstable when retries push the delivery rate past capacity", () => {
    const s = brokerSteady({ ...spec, arrivalRate: 40 });
    expect(s.rho).toBeGreaterThan(1);
    expect(s.stable).toBe(false);
    expect(s.meanEndToEnd).toBe(Infinity);
    expect(40).toBeGreaterThan(s.maxArrivalRate);
  });
});

describe("burst absorption", () => {
  const base = { baseRate: 50, burstRate: 200, burstSeconds: 60 };

  it("fluid closed form", () => {
    const b = burstAbsorption({ ...base, drainRate: 100 });
    expect(b.peakBacklog).toBe(6000);
    expect(b.rejected).toBe(0);
    expect(b.drainSeconds).toBe(120);
    expect(b.maxAge).toBe(60);
    expect(b.syncShed).toBe(6000);
    const capped = burstAbsorption({ ...base, drainRate: 100, queueLimit: 2000 });
    expect(capped.peakBacklog).toBe(2000);
    expect(capped.rejected).toBe(4000);
    expect(capped.maxAge).toBe(20);
    expect(burstAbsorption({ ...base, drainRate: 250 }).peakBacklog).toBe(0);
    expect(burstAbsorption({ ...base, drainRate: 40 }).drainSeconds).toBe(Infinity);
  });

  it("matches the simulated backlog, drain time and head age", () => {
    const rates = [
      { at: 0, rate: 50 },
      { at: 100, rate: 200 },
      { at: 160, rate: 50 },
    ];
    const sim = simulateBroker({ rates, consumers: 10, serviceRate: 10, failure: healthy, retry: noRetry, duration: 400 }, 3);
    const fluid = burstAbsorption({ ...base, drainRate: 100 });
    const atPeak = sim.backlog[159]; // sample at t = 160
    expect(Math.abs(atPeak / fluid.peakBacklog - 1)).toBeLessThan(0.04);
    expect(Math.abs(Math.max(...sim.headAge) / fluid.maxAge - 1)).toBeLessThan(0.05);
    const emptyAt = sim.backlog.findIndex((b, i) => i >= 160 && b < 20) + 1;
    expect(Math.abs(emptyAt - 160 - fluid.drainSeconds)).toBeLessThan(0.1 * fluid.drainSeconds);

    const capped = simulateBroker({ rates, consumers: 10, serviceRate: 10, failure: healthy, retry: noRetry, duration: 400, queueLimit: 2000 }, 3);
    expect(capped.peakBacklog).toBe(2000);
    expect(Math.abs(capped.rejected / 4000 - 1)).toBeLessThan(0.06);
  });

  it("consumersForBurst is the fewest consumers meeting the age target", () => {
    const c = consumersForBurst(base, 10, 15);
    expect(burstAbsorption({ ...base, drainRate: c * 10 }).maxAge).toBeLessThanOrEqual(15);
    expect(burstAbsorption({ ...base, drainRate: (c - 1) * 10 }).maxAge).toBeGreaterThan(15);
    expect(c).toBe(16); // 60 (200 − D)/D ≤ 15 ⇔ D ≥ 160
  });
});

describe("poison messages with no DLQ", () => {
  const constant: RetryPolicy = { maxAttempts: Infinity, backoffBase: 2, backoffFactor: 1, backoffCap: 2 };

  it("delivery count grows quadratically, as the closed form says", () => {
    // Many poison messages so the count is tight (relative sd ≈ 2/√(3 λq t) ≈ 1.2 % per run).
    const failure = { poisonShare: 0.5, transientFailure: 0 };
    const spec: BrokerSpec = { arrivalRate: 100, consumers: 40, serviceRate: 200, failure, retry: constant };
    const t = 200;
    const model = poisonBuildUp(spec, t);
    expect(model.poisonAlive).toBeCloseTo(10000, 9);
    expect(model.cycleSeconds).toBeCloseTo(2.005, 12);
    let total = 0;
    const seeds = [1, 2];
    for (const seed of seeds) {
      total += simulateBroker({ rates: [{ at: 0, rate: 100 }], consumers: 40, serviceRate: 200, failure, retry: constant, duration: t }, seed).poisonDeliveries;
    }
    expect(Math.abs(total / seeds.length / model.poisonDeliveries - 1)).toBeLessThan(0.03);
    expect(model.poisonDeliveries).toBeGreaterThan(40 * model.poisonAlive); // each one is delivered ~t/(2·cycle) times on average
    expect(() => poisonBuildUp({ ...spec, retry: { ...constant, maxAttempts: 5 } }, t)).toThrow();
  });

  it("eventually saturates the consumers; a DLQ after 5 attempts keeps them healthy", () => {
    const failure = { poisonShare: 0.02, transientFailure: 0 };
    const spec: BrokerSpec = { arrivalRate: 100, consumers: 4, serviceRate: 50, failure, retry: constant };
    const tStar = poisonBuildUp(spec, 0).saturationSeconds;
    expect(tStar).toBeGreaterThan(90);
    expect(tStar).toBeLessThan(120);
    const run = (retry: RetryPolicy) => simulateBroker({ rates: [{ at: 0, rate: 100 }], consumers: 4, serviceRate: 50, failure, retry, duration: 300 }, 9);
    const noDlq = run(constant);
    // Quiet until about t*, then the backlog keeps growing (queue waits stretch each poison
    // message's cycle, which slows the growth but never stops it).
    expect(noDlq.backlog[Math.floor(tStar * 0.7)]).toBeLessThan(50);
    expect(noDlq.backlog[Math.floor(tStar * 2)]).toBeGreaterThan(200);
    expect(noDlq.backlog[299]).toBeGreaterThan(2 * noDlq.backlog[Math.floor(tStar * 2)]);
    const dlq = run({ ...constant, maxAttempts: 5 });
    expect(Math.max(...dlq.backlog)).toBeLessThan(100);
    expect(dlq.dlqPoison).toBeGreaterThan(0);
  });
});

describe("simulator", () => {
  it("is deterministic per seed", () => {
    const s = { rates: [{ at: 0, rate: 30 }], consumers: 3, serviceRate: 12, failure: { poisonShare: 0.05, transientFailure: 0.1 }, retry: { maxAttempts: 3, backoffBase: 1, backoffFactor: 2, backoffCap: 4 }, duration: 200 };
    expect(simulateBroker(s, 7)).toEqual(simulateBroker(s, 7));
    expect(simulateBroker(s, 7).published).not.toBe(simulateBroker(s, 8).published);
  });
});
