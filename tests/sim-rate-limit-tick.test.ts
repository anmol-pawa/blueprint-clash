import { describe, expect, it } from "vitest";
import { fixedWindowPoisson, tokenBucketBurst, tokenBucketPoisson } from "@/lib/sim/rateLimit";
import { RateLimitGate, validateRateLimit, type RateLimitSpec, type TickLimiter } from "@/lib/sim/rateLimitGate";
import { Simulation } from "@/lib/sim/tick";
import { piecewiseRate, topologicalOrder, type Topology } from "@/lib/sim/topology";
import { cloneScenario, presetById } from "@/lib/sim/presets";
import { runScenario } from "@/lib/sim/run";

const bucket = (capacity: number, refillRate: number): TickLimiter => ({ kind: "tokenBucket", capacity, refillRate });
const windowed = (limit: number, window: number): TickLimiter => ({ kind: "fixedWindow", limit, window });

function feed(spec: RateLimitSpec, rate: number, ticks: number) {
  const gate = new RateLimitGate(spec);
  return Array.from({ length: ticks }, (_, t) => gate.tick(t, rate));
}

describe("rate limiter gate: steady state equals the exact Poisson model", () => {
  it.each([
    [90, 100, 10],
    [100, 100, 10],
    [100, 100, 100],
    [60, 100, 3],
    [150, 100, 20],
    [400, 100, 50],
  ])("token bucket at λ = %d, r = %d, b = %d", (lambda, r, b) => {
    const ticks = feed({ limiter: bucket(b, r) }, lambda, 30);
    const exact = tokenBucketPoisson(lambda, r, b).admittedRate;
    // From a full bucket: below r it never drains, above r it is dry after b / (λ − r) seconds.
    expect(ticks[29].admitted).toBeCloseTo(exact, 9);
    expect(ticks[29].rejected).toBeCloseTo(lambda - exact, 9);
  });

  it.each([
    [90, 100, 1],
    [100, 100, 1],
    [80, 100, 2],
    [50, 120, 3],
  ])("fixed window at λ = %d, L = %d per %d s: the mean over whole windows", (lambda, limit, w) => {
    const ticks = feed({ limiter: windowed(limit, w) }, lambda, 12 * w);
    const mean = ticks.reduce((sum, x) => sum + x.admitted, 0) / ticks.length;
    expect(mean).toBeCloseTo(fixedWindowPoisson(lambda, limit, w).admittedRate, 9);
  });

  it("efficiency is 1 when there is nothing to lose and falls as arrivals clump against a small bucket", () => {
    const gate = new RateLimitGate({ limiter: bucket(10, 100) });
    expect(gate.efficiency(0)).toBe(1);
    expect(gate.efficiency(90)).toBeCloseTo(1 - 0.0166, 3);
    const deep = new RateLimitGate({ limiter: bucket(1000, 100) });
    expect(deep.efficiency(90)).toBeGreaterThan(0.999999);
    // Far above r the bucket is always dry and admits r exactly, as fluid does.
    expect(gate.efficiency(100_000)).toBeCloseTo(1, 9);
  });
});

describe("rate limiter gate: bursts and windows", () => {
  it("a burst far above r into a full bucket matches the fluid burst", () => {
    const b = 500;
    const r = 100;
    const ticks = feed({ limiter: bucket(b, r) }, 3000, 3);
    const admitted = ticks.reduce((sum, x) => sum + x.admitted, 0);
    const fluid = tokenBucketBurst(b, r, 3000, 3).admitted;
    expect(Math.abs(admitted - fluid) / fluid).toBeLessThan(1e-6);
    expect(ticks[0].remaining).toBe(0);
  });

  it("an empty bucket admits r from the first second and refills while traffic is below r", () => {
    const ticks = feed({ limiter: bucket(50, 100), startEmpty: true }, 400, 2);
    expect(ticks[0].admitted).toBeCloseTo(tokenBucketPoisson(400, 100, 50).admittedRate, 9);
    const gate = new RateLimitGate({ limiter: bucket(50, 100), startEmpty: true });
    gate.tick(0, 80);
    expect(gate.tick(1, 80).remaining).toBe(40);
    expect(gate.tick(2, 80).remaining).toBe(50);
  });

  it("a fixed window spends its quota at the start of each window (fluid), aligned at multiples of W", () => {
    const ticks = feed({ limiter: windowed(100, 2) }, 80, 6);
    const k = ticks[0].efficiency;
    expect(ticks.map((x) => x.admitted / k)).toEqual([80, 20, 80, 20, 80, 20]);
    expect(ticks.map((x) => x.remaining)).toEqual([20, 0, 20, 0, 20, 0]);
  });

  it("the fluid state advances by the unscaled amount, so the efficiency never feeds back", () => {
    // λ = r: fluid never drains a full bucket, whatever share the efficiency removes.
    const ticks = feed({ limiter: bucket(10, 100) }, 100, 20);
    expect(ticks.every((x) => x.remaining === 10)).toBe(true);
  });
});

describe("rate limiter in the tick model", () => {
  const topology = (limiter: TickLimiter | null, serviceRate = 1000): Topology => ({
    entry: "api",
    components: [{ id: "api", servers: 1, serviceRate, queueLimit: 100, timeout: 1, ...(limiter ? { rateLimit: { limiter } } : {}) }],
    edges: [],
  });

  it("rejections are the component's failures and goodput is what passed", () => {
    const sim = new Simulation(topology(bucket(20, 100)), () => 300);
    const ticks = sim.run(10);
    const last = ticks[9];
    const exact = tokenBucketPoisson(300, 100, 20).admittedRate;
    expect(last.goodput).toBeCloseTo(exact, 9);
    expect(last.nodes.api.arrivals).toBe(300);
    expect(last.nodes.api.dropped).toBeCloseTo(300 - exact, 9);
    expect(last.nodes.api.failure).toBeCloseTo(1 - exact / 300, 9);
    expect(last.nodes.api.rho).toBeCloseTo(exact / 1000, 9);
  });

  it("a caller's retries resend rejected requests, but admitted work stays capped near r", () => {
    const top: Topology = {
      entry: "client",
      components: [
        { id: "client", servers: 10, serviceRate: 1000, queueLimit: 0, timeout: 1 },
        { id: "api", servers: 4, serviceRate: 1000, queueLimit: 100, timeout: 1, rateLimit: { limiter: bucket(50, 100) } },
      ],
      edges: [{ from: "client", to: "api", weight: 1, latency: 0, retries: 2 }],
    };
    const ticks = new Simulation(top, () => 200).run(20);
    const last = ticks[19];
    expect(last.nodes.api.arrivals).toBeGreaterThan(300);
    expect(last.nodes.api.rateLimit!.admitted).toBeLessThanOrEqual(100);
    expect(last.goodput).toBeLessThanOrEqual(100 + 1e-9);
  });

  it("validation rejects what the tick model cannot run", () => {
    expect(validateRateLimit({ limiter: bucket(5000, 100) })).toHaveLength(1);
    expect(validateRateLimit({ limiter: windowed(100, 1.5) })).toHaveLength(1);
    expect(validateRateLimit({ limiter: windowed(100, 1), startEmpty: true })).toHaveLength(1);
    expect(validateRateLimit({ limiter: { kind: "slidingLog", limit: 10, window: 1 } as unknown as TickLimiter })).toHaveLength(1);
    expect(validateRateLimit({ limiter: bucket(0, 100) }).length).toBeGreaterThan(0);
    expect(() => topologicalOrder(topology(bucket(10, -1)))).toThrow(/rate limit/);
    expect(validateRateLimit({ limiter: bucket(200, 360) })).toEqual([]);
  });

  it("is deterministic", () => {
    const a = new Simulation(topology(windowed(80, 3), 90), piecewiseRate([{ from: 0, rate: 50 }, { from: 5, rate: 200 }])).run(20);
    const b = new Simulation(topology(windowed(80, 3), 90), piecewiseRate([{ from: 0, rate: 50 }, { from: 5, rate: 200 }])).run(20);
    expect(a).toEqual(b);
  });
});

describe("rate-limit preset (the numbers its lesson quotes)", () => {
  const preset = presetById("rate-limit")!;
  const variant = (f: (s: ReturnType<typeof cloneScenario>) => void) => {
    const s = cloneScenario(preset);
    f(s);
    return runScenario(s);
  };
  const base = runScenario(cloneScenario(preset));

  it("keeps orders at 90 % with fast admitted requests through the surge", () => {
    expect(preset).toBeDefined();
    expect(base.series.nodes.orders.rho[75]).toBeCloseTo(0.9, 9);
    expect(base.series.latencyMs[75]).toBeGreaterThan(75);
    expect(base.series.latencyMs[75]).toBeLessThan(80);
    expect(base.summary.successRatio).toBeCloseTo(0.825, 3);
    // The burst drains 200 tokens at 140 extra per second: dry after 1.43 s.
    expect(base.series.rateLimit.gateway.admitted[30]).toBeCloseTo(500 * tokenBucketPoisson(500, 360, 200).admittedRate / 360, 6);
    expect(base.series.rateLimit.gateway.remaining[31]).toBe(0);
  });

  it("without the limiter orders' queue fills: about a second of latency, slightly more success", () => {
    const r = variant((s) => (s.topology.components[1].rateLimit = undefined));
    expect(r.summary.rateLimit).toBeNull();
    expect(r.series.latencyMs[75]).toBeGreaterThan(1000);
    expect(r.series.latencyMs[75]).toBeLessThan(1100);
    expect(r.summary.successRatio).toBeCloseTo(0.864, 3);
  });

  it("a 2,000-token bucket passes the surge's first 8 s in full", () => {
    const r = variant((s) => (s.topology.components[1].rateLimit!.limiter = bucket(2000, 360)));
    const admitted = r.series.rateLimit.gateway.admitted;
    expect(admitted.slice(60, 68).every((a) => a === 600)).toBe(true);
    expect(admitted[69]).toBeCloseTo(360, 6);
    expect(r.summary.peakLatencyMs).toBeGreaterThan(1000);
  });

  it("two client retries on a 429: about 52 % more requests for about 1.3 points of success", () => {
    const r = variant((s) => (s.topology.edges[0].retries = 2));
    const more = r.summary.rateLimit!.offered / base.summary.rateLimit!.offered - 1;
    expect(more).toBeGreaterThan(0.51);
    expect(more).toBeLessThan(0.53);
    const gain = (r.summary.successRatio - base.summary.successRatio) * 100;
    expect(gain).toBeGreaterThan(1.2);
    expect(gain).toBeLessThan(1.4);
  });
});
