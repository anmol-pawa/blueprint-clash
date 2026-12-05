// D3d2: the message queue in the fluid tick model, checked against the D3d1 closed forms.
import { describe, expect, it } from "vitest";
import { attemptOutcomes, brokerSteady, burstAbsorption, poisonBuildUp, type FailureModel, type RetryPolicy } from "@/lib/sim/messageQueue";
import { QueueBroker, validateQueue, type QueueSpec } from "@/lib/sim/queueBroker";
import { cloneScenario, presetById } from "@/lib/sim/presets";
import { runScenario } from "@/lib/sim/run";
import { Simulation } from "@/lib/sim/tick";
import { piecewiseRate, topologicalOrder, type Topology } from "@/lib/sim/topology";

const NONE: FailureModel = { poisonShare: 0, transientFailure: 0 };
const retry = (maxAttempts: number, backoffBase = 1, backoffFactor = 2, backoffCap = 30): RetryPolicy => ({ maxAttempts, backoffBase, backoffFactor, backoffCap });
const spec = (failure: FailureModel, r: RetryPolicy, extra: Partial<QueueSpec> = {}): QueueSpec => ({ failure, retry: r, publishLatency: 0.005, ...extra });

describe("queue validation", () => {
  it("rejects bad specs and combinations", () => {
    expect(validateQueue(spec(NONE, retry(5)))).toEqual([]);
    expect(validateQueue(spec({ poisonShare: 2, transientFailure: 0 }, retry(5))).length).toBe(1);
    expect(validateQueue(spec(NONE, retry(0))).length).toBe(1);
    expect(validateQueue(spec(NONE, retry(65))).length).toBe(1);
    expect(validateQueue(spec(NONE, retry(Infinity))).length).toBe(0);
    expect(validateQueue(spec(NONE, retry(5), { visibilityTimeout: 0 })).length).toBe(1);
    expect(validateQueue(spec(NONE, retry(5), { pauses: [{ at: 10, until: 10 }] })).length).toBe(1);
    const top: Topology = {
      entry: "q",
      components: [{ id: "q", servers: 2, serviceRate: 10, queueLimit: 100, timeout: 1, queue: spec(NONE, retry(3)), balancer: { algorithm: "round-robin", instances: [{ servers: 1, serviceRate: 10 }] } }],
      edges: [],
    };
    expect(() => topologicalOrder(top)).toThrow(/cannot be combined/);
  });
});

describe("steady state equals the D3d1 closed forms", () => {
  const cases: { failure: FailureModel; r: RetryPolicy; lambda: number; c: number; mu: number; v?: number }[] = [
    { failure: NONE, r: retry(3), lambda: 80, c: 4, mu: 25 },
    { failure: { poisonShare: 0.02, transientFailure: 0.1 }, r: retry(5), lambda: 100, c: 8, mu: 20 },
    { failure: { poisonShare: 0, transientFailure: 0.3 }, r: retry(4, 1.5, 2, 3), lambda: 50, c: 3, mu: 40 },
    { failure: { poisonShare: 0.05, transientFailure: 0.05 }, r: retry(3, 2.5, 1, 2.5), lambda: 120, c: 10, mu: 20, v: 0.15 },
    { failure: { poisonShare: 0, transientFailure: 0.2 }, r: retry(Infinity, 1, 1, 1), lambda: 60, c: 4, mu: 30 },
  ];
  it.each(cases)("rates, utilisation and end-to-end time %#", ({ failure, r, lambda, c, mu, v }) => {
    const b = new QueueBroker(spec(failure, r, { visibilityTimeout: v }));
    let last = b.tick(0, lambda, c, mu, 1e9, 0);
    for (let t = 1; t < 600; t++) last = b.tick(t, lambda, c, mu, 1e9, 0);
    const closed = brokerSteady({ arrivalRate: lambda, consumers: c, serviceRate: mu, failure, retry: r, visibilityTimeout: v });
    const o = attemptOutcomes(failure, r);
    expect(last.delivered).toBeCloseTo(closed.attemptRate, 6);
    expect(last.succeeded).toBeCloseTo(closed.successRate, 6);
    expect(last.deadLettered).toBeCloseTo(closed.dlqRate, 6);
    expect(last.rho).toBeCloseTo(closed.rho, 9);
    expect(last.copies).toBeCloseTo(closed.attemptRate * closed.duplicatesPerAttempt, 6);
    expect(last.ready).toBe(0);
    // Whole-second delays keep the end-to-end time exact; fractional ones (≥ 1 s) are split over two
    // ticks with the same mean, so it stays exact too. (Sub-second delays round up to one tick.)
    expect(last.endToEnd).toBeCloseTo(closed.meanEndToEnd, 6);
    expect(o.success + o.dlq).toBeCloseTo(1, 12);
  });
});

describe("bursts, limits and pauses", () => {
  it("a burst with no failures follows the fluid burst model", () => {
    const [base, burst, T, c, mu] = [60, 250, 40, 5, 30];
    const D = c * mu;
    const closed = burstAbsorption({ baseRate: base, burstRate: burst, burstSeconds: T, drainRate: D });
    const b = new QueueBroker(spec(NONE, retry(3)));
    const ticks = Array.from({ length: 200 }, (_, t) => b.tick(t, t >= 10 && t < 10 + T ? burst : base, c, mu, 1e9, 0));
    const peak = Math.max(...ticks.map((q) => q.ready));
    expect(peak).toBeCloseTo(closed.peakBacklog, 9);
    const emptyAt = ticks.findIndex((q, t) => t >= 10 + T && q.ready === 0);
    expect(Math.abs(emptyAt - (10 + T - 1 + closed.drainSeconds))).toBeLessThanOrEqual(1);
    const maxWait = Math.max(...ticks.map((q) => q.maxWait));
    expect(Math.abs(maxWait - closed.maxAge)).toBeLessThanOrEqual(1);
    expect(ticks.every((q) => q.rejected === 0)).toBe(true);
  });

  it("with retries the drain rate is c μ / E[attempts] (within 2 %)", () => {
    const failure = { poisonShare: 0.01, transientFailure: 0.1 };
    const r = retry(4);
    const D = (10 * 20) / attemptOutcomes(failure, r).meanAttempts;
    const closed = burstAbsorption({ baseRate: 100, burstRate: 400, burstSeconds: 30, drainRate: D });
    const b = new QueueBroker(spec(failure, r));
    const ticks = Array.from({ length: 300 }, (_, t) => b.tick(t, t >= 50 && t < 80 ? 400 : 100, 10, 20, 1e9, 0));
    expect(Math.max(...ticks.map((q) => q.ready)) / closed.peakBacklog).toBeGreaterThan(0.98);
    expect(Math.max(...ticks.map((q) => q.ready)) / closed.peakBacklog).toBeLessThan(1.02);
  });

  it("a queue limit rejects exactly the excess beyond it", () => {
    const b = new QueueBroker(spec(NONE, retry(3)));
    const K = 2000;
    const ticks = Array.from({ length: 120 }, (_, t) => b.tick(t, t < 30 ? 300 : 50, 2, 50, K, 0));
    const closed = burstAbsorption({ baseRate: 50, burstRate: 300, burstSeconds: 30, drainRate: 100, queueLimit: K });
    expect(Math.max(...ticks.map((q) => q.ready))).toBeCloseTo(K, 9);
    expect(ticks.reduce((s, q) => s + q.rejected, 0)).toBeCloseTo(closed.rejected, 9);
  });

  it("paused consumers: the backlog grows by λ a second, then drains at c μ − λ", () => {
    const b = new QueueBroker(spec(NONE, retry(3), { pauses: [{ at: 20, until: 50 }] }));
    const ticks = Array.from({ length: 150 }, (_, t) => b.tick(t, 70, 4, 25, 1e9, 0));
    expect(ticks[20].paused && ticks[49].paused && !ticks[50].paused).toBe(true);
    expect(ticks.slice(20, 50).every((q) => q.delivered === 0)).toBe(true);
    expect(ticks[49].ready).toBeCloseTo(70 * 30, 9);
    expect(ticks[49].oldestAge).toBe(30);
    // 2100 waiting, drained at 100 − 70 = 30 a second: empty 70 s after the pause.
    const emptyAt = ticks.findIndex((q, t) => t >= 50 && q.ready === 0);
    expect(emptyAt).toBe(50 + 70 - 1);
  });
});

describe("poison messages", () => {
  it("without a DLQ, poison deliveries follow the quadratic build-up", () => {
    const failure = { poisonShare: 0.02, transientFailure: 0 };
    const r = retry(Infinity, 5, 1, 5);
    const c = 8;
    const mu = 25;
    const lambda = 100;
    const b = new QueueBroker(spec(failure, r));
    let poisonDeliveries = 0;
    for (let t = 0; t < 120; t++) {
      const q = b.tick(t, lambda, c, mu, 1e9, 0);
      poisonDeliveries += q.failedAttempts;
    }
    const closed = poisonBuildUp({ arrivalRate: lambda, consumers: c, serviceRate: mu, failure, retry: r }, 120);
    // Ticks round the cycle 5 + 1/μ s up to 5 s, so the tick model redelivers slightly more often.
    expect(poisonDeliveries / closed.poisonDeliveries).toBeGreaterThan(1);
    expect(poisonDeliveries / closed.poisonDeliveries).toBeLessThan(1.03);
  });

  it("with a DLQ after k attempts every poison message leaves after exactly k deliveries", () => {
    const b = new QueueBroker(spec({ poisonShare: 0.1, transientFailure: 0 }, retry(4, 1, 1, 1)));
    let failed = 0;
    for (let t = 0; t < 100; t++) failed += b.tick(t, t < 50 ? 100 : 0, 10, 50, 1e9, 0).failedAttempts;
    expect(b.deadLettered).toBeCloseTo(50 * 100 * 0.1, 9);
    expect(failed).toBeCloseTo(50 * 100 * 0.1 * 4, 9);
  });
});

describe("in the tick model", () => {
  const topology = (dbServers: number, retries = 0): Topology => ({
    entry: "api",
    components: [
      { id: "api", servers: 8, serviceRate: 200, queueLimit: 4000, timeout: 5 },
      { id: "queue", servers: 10, serviceRate: 30, queueLimit: 1e6, timeout: 1, queue: spec({ poisonShare: 0, transientFailure: 0.05 }, retry(6)) },
      { id: "db", servers: dbServers, serviceRate: 50, queueLimit: 50, timeout: 0.5 },
    ],
    edges: [
      { from: "api", to: "queue", weight: 1, latency: 0.001, retries: 0 },
      { from: "queue", to: "db", weight: 1, latency: 0.001, retries },
    ],
  });

  it("a failing downstream becomes consumer retries, never producer errors", () => {
    const sim = new Simulation(topology(4), () => 250);
    const ticks = sim.run(120);
    expect(ticks.every((t) => Math.abs(t.goodput - t.offered) < 1e-9)).toBe(true);
    for (let i = 1; i < ticks.length; i++) {
      const dbFail = ticks[i - 1].nodes.db.failure;
      expect(ticks[i].nodes.queue.queue?.attemptFailure).toBeCloseTo(1 - 0.95 * (1 - dbFail), 12);
    }
    // The db is offered the consumers' attempts, never more than c μ = 300 a second.
    expect(Math.max(...ticks.map((t) => t.nodes.db.arrivals))).toBeLessThanOrEqual(300 + 1e-9);
    expect(ticks.at(-1)?.nodes.db.failure).toBeGreaterThan(0);
    // Producer latency is the publish only.
    expect(ticks.at(-1)?.meanLatency).toBeCloseTo(ticks.at(-1)!.nodes.api.meanLatency + 0.002 + 0.005, 9);
  });

  it("conserves messages every tick: accepted = succeeded + dead-lettered + ready + delayed", () => {
    const sim = new Simulation(topology(4, 1), piecewiseRate([{ from: 0, rate: 150 }, { from: 20, rate: 500 }, { from: 40, rate: 100 }]));
    let accepted = 0;
    let done = 0;
    for (const t of sim.run(200)) {
      const q = t.nodes.queue.queue!;
      accepted += q.accepted;
      done += q.succeeded + q.deadLettered;
      expect(accepted).toBeCloseTo(done + q.ready + q.delayed, 6);
    }
  });

  it("is deterministic", () => {
    const run = () => JSON.stringify(new Simulation(topology(3), piecewiseRate([{ from: 0, rate: 200 }, { from: 30, rate: 450 }])).run(90));
    expect(run()).toBe(run());
  });
});

describe("queue-burst preset", () => {
  const preset = presetById("queue-burst");
  it("absorbs the burst and keeps the database under capacity", () => {
    expect(preset).toBeDefined();
    const r = runScenario(cloneScenario(preset!));
    const q = r.summary.queue!;
    expect(r.summary.successRatio).toBe(1);
    expect(q.rejected).toBe(0);
    expect(q.peakReady).toBeGreaterThan(6100);
    expect(q.peakReady).toBeLessThan(6300);
    expect(q.peakAge).toBe(31);
    expect(q.pausedSeconds).toBe(30);
    expect(Math.round(q.deadLettered)).toBe(213);
    expect(Math.max(...r.series.nodes.db.rho)).toBeCloseTo(200 / 240, 9);
  });

  it("without the queue the same burst overloads the database", () => {
    const s = cloneScenario(preset!);
    const broker = s.topology.components[1];
    broker.queue = undefined;
    broker.servers = 100;
    broker.serviceRate = 100;
    const r = runScenario(s);
    expect(Math.max(...r.series.nodes.db.rho)).toBeCloseTo(400 / 240, 9);
    expect(r.summary.successRatio).toBeLessThan(0.91);
  });

  it("twice the consumers move the overload to the database: retries and dead letters, still no producer errors", () => {
    const s = cloneScenario(preset!);
    s.topology.components[1].servers = 20;
    const r = runScenario(s);
    const base = runScenario(cloneScenario(preset!)).summary.queue!;
    expect(r.summary.successRatio).toBe(1);
    expect(r.summary.queue!.retried).toBeGreaterThan(5 * base.retried);
    expect(r.summary.queue!.deadLettered).toBeGreaterThan(base.deadLettered);
  });

  it("a 2000-message limit turns delay back into rejected publishes", () => {
    const s = cloneScenario(preset!);
    s.topology.components[1].queueLimit = 2000;
    const r = runScenario(s);
    expect(r.summary.queue!.rejected).toBeGreaterThan(5000);
    expect(r.summary.successRatio).toBeLessThan(0.9);
  });
});
