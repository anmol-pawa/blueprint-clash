// App-tier autoscaling inside the fluid tick model (ARCH §4, D2c): boot delay, warm-up, min/max,
// the saturation cap on growth (scale-out lag), overshoot and oscillation, and the stabilisation
// window that stops flapping.
import { describe, expect, it } from "vitest";
import { Autoscaler, validateAutoscale, warmFactor, type AutoscaleSpec } from "@/lib/sim/autoscale";
import { cloneScenario, presetById } from "@/lib/sim/presets";
import { runScenario } from "@/lib/sim/run";
import { Simulation, type TickResult } from "@/lib/sim/tick";
import { componentCapacity, piecewiseRate, topologicalOrder, type RateStep, type Topology } from "@/lib/sim/topology";

/** One instance = 2 servers x 50 req/s = 100 req/s. */
const INSTANCE = 100;
const BASE: AutoscaleSpec = { policy: "tracking", min: 2, max: 40, target: 0.6, interval: 15, window: 15, delay: 0, warmup: 0, scaleInWindow: 0 };
const scaled = (a: Partial<AutoscaleSpec> = {}, queueLimit = 100_000): Topology => ({
  entry: "app",
  components: [{ id: "app", servers: 2, serviceRate: 50, queueLimit, timeout: 1000, autoscale: { ...BASE, ...a } }],
  edges: [],
});
const run = (a: Partial<AutoscaleSpec>, steps: RateStep[], seconds: number, queueLimit?: number): TickResult[] =>
  new Simulation(scaled(a, queueLimit), piecewiseRate(steps)).run(seconds);
const fleet = (r: TickResult[]) => r.map((x) => x.nodes.app.scaling!);
/** Times at which the paid instance count changes direction (up then down, or down then up). */
function turns(counts: number[]): number {
  let dir = 0;
  let n = 0;
  for (let i = 1; i < counts.length; i++) {
    const d = Math.sign(counts[i] - counts[i - 1]);
    if (d !== 0 && dir !== 0 && d !== dir) n += 1;
    if (d !== 0) dir = d;
  }
  return n;
}
/** Evaluations a saturated fleet needs to grow from n0 to `need` when each one can reach ceil(n / target). */
function minEvaluations(n0: number, need: number, target: number): number {
  let n = n0;
  let k = 0;
  while (n < need) {
    n = Math.ceil(n / target - 1e-9);
    k += 1;
  }
  return k;
}
const preset = (a: Partial<AutoscaleSpec> = {}) => {
  const s = cloneScenario(presetById("autoscale-spike")!);
  Object.assign(s.topology.components[1].autoscale!, a);
  return runScenario(s);
};

describe("autoscale spec and helpers", () => {
  it("validates every field and rejects a balancer alongside autoscaling", () => {
    expect(() => validateAutoscale(BASE)).not.toThrow();
    const bad: Partial<AutoscaleSpec>[] = [
      { min: 0 },
      { min: 1.5 },
      { max: 1 },
      { max: 1001 },
      { initial: 41 },
      { target: 0 },
      { target: 1.2 },
      { interval: 0 },
      { window: 0 },
      { delay: -1 },
      { warmup: 2.5 },
      { scaleInWindow: -1 },
      { tolerance: 0.5 },
      { policy: "step" as never },
    ];
    for (const b of bad) expect(() => validateAutoscale({ ...BASE, ...b }), JSON.stringify(b)).toThrow(RangeError);
    const t = scaled();
    t.components[0].balancer = { algorithm: "random", instances: [{ servers: 1, serviceRate: 1 }] };
    expect(() => topologicalOrder(t)).toThrow(/cannot be combined/);
    expect(() => topologicalOrder(scaled({ max: 1 }))).toThrow(/app: autoscale max/);
  });

  it("capacity starts at the initial size and warm-up ramps linearly to full", () => {
    expect(componentCapacity(scaled({ initial: 5 }).components[0])).toBe(500);
    expect(componentCapacity(scaled().components[0])).toBe(200);
    expect(warmFactor(9, 10, 3)).toBe(0);
    expect([10, 11, 12, 13, 14].map((t) => warmFactor(t, 10, 3))).toEqual([0.25, 0.5, 0.75, 1, 1]);
    expect(warmFactor(10, 10, 0)).toBe(1);
  });

  it("clamps every decision to [min, max]", () => {
    const low = fleet(run({ min: 3 }, [{ from: 0, rate: 10 }], 120));
    expect(low.every((f) => f.instances === 3)).toBe(true);
    const high = fleet(run({ max: 6 }, [{ from: 0, rate: 5000 }], 600));
    expect(Math.max(...high.map((f) => f.instances))).toBe(6);
    expect(high.at(-1)?.instances).toBe(6);
  });
});

describe("autoscaling in the tick model", () => {
  it("settles at ceil(λ / (instance capacity x target)) under constant load and stays there", () => {
    for (const rate of [90, 150, 300, 610, 1000]) {
      const want = Math.ceil(rate / (INSTANCE * 0.6));
      const f = fleet(run({}, [{ from: 0, rate }], 600));
      const tail = f.slice(300);
      expect(tail.every((x) => x.instances === Math.max(2, want)), `λ ${rate}`).toBe(true);
    }
  });

  it("conserves requests every tick (old backlog + arrivals = served + dropped + backlog) and is deterministic", () => {
    const steps = [
      { from: 0, rate: 150 },
      { from: 60, rate: 900 },
      { from: 300, rate: 100 },
    ];
    const a = run({ delay: 30, warmup: 20, window: 45 }, steps, 500, 500);
    let prev = 0;
    for (const x of a) {
      const n = x.nodes.app;
      expect(prev + n.arrivals).toBeCloseTo(n.served + n.dropped + n.backlog, 6);
      expect(n.served).toBeLessThanOrEqual(n.scaling!.effective * INSTANCE + 1e-9);
      prev = n.backlog;
    }
    expect(run({ delay: 30, warmup: 20, window: 45 }, steps, 500, 500)).toEqual(a);
  });

  it("new capacity appears exactly delay seconds after the first evaluation that sees the spike, then warms up", () => {
    const delay = 40;
    const warmup = 9;
    const f = fleet(run({ delay, warmup }, [{ from: 0, rate: 100 }, { from: 50, rate: 600 }], 200));
    // Evaluations end at t = 14, 29, 44, 59...: the first one whose window holds the spike is t = 59.
    const decided = 59;
    expect(f[decided].instances).toBe(2);
    expect(f[decided + 1].instances).toBeGreaterThan(2);
    const firstServing = decided + 1 + delay;
    expect(f[firstServing - 1].serving).toBe(2);
    expect(f[firstServing].serving).toBeGreaterThan(2);
    const added = f[firstServing].serving - 2;
    expect(f[firstServing].effective).toBeCloseTo(2 + added / (warmup + 1), 9);
    expect(f[firstServing + warmup].effective).toBeCloseTo(2 + added, 9);
  });

  it("a saturated fleet grows to at most ceil(n / target) per evaluation, so catching up takes at least the iterated-ceil number of evaluations", () => {
    for (const target of [0.5, 0.6, 0.8]) {
      for (const policy of ["tracking", "ratio"] as const) {
        const r = run({ policy, target, max: 200 }, [{ from: 0, rate: 4000 }], 300);
        const f = fleet(r);
        // Decisions take effect at t = 15k (one tick after the evaluation at 15k - 1).
        const sizes = [2, ...Array.from({ length: 19 }, (_, k) => f[15 * (k + 1)].instances)];
        const need = Math.ceil(4000 / (INSTANCE * target));
        for (let k = 1; k < sizes.length; k++) {
          if (sizes[k - 1] < need) expect(sizes[k], `${policy} ${target} step ${k}`).toBeLessThanOrEqual(Math.ceil(sizes[k - 1] / target - 1e-9));
        }
        const evals = sizes.findIndex((n) => n >= need);
        expect(evals, `${policy} ${target}`).toBeGreaterThanOrEqual(minEvaluations(2, need, target));
      }
    }
  });

  it("with no boot delay, tracking reaches the need in exactly that minimum number of evaluations", () => {
    // 3 instances serving 150 req/s, then 600 req/s: 3 -> 5 -> 9 -> 15. The last step overshoots the
    // 10 needed because the fleet is still draining the backlog, which also reads as busy.
    const f = fleet(run({}, [{ from: 0, rate: 150 }, { from: 60, rate: 600 }], 300));
    expect([f[59].instances, f[75].instances, f[90].instances, f[105].instances]).toEqual([3, 5, 9, 15]);
    expect(minEvaluations(3, 10, 0.6)).toBe(3);
    expect(f[299].instances).toBe(10);
  });

  it("the ratio policy oscillates under constant load with no stabilisation window; tracking settles", () => {
    const steps = [{ from: 0, rate: 600 }];
    const opts = { delay: 45, warmup: 30, window: 60 };
    const ratio = fleet(run({ ...opts, policy: "ratio" }, steps, 1800)).map((x) => x.instances);
    const late = ratio.slice(900);
    expect(turns(late)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...late) - Math.min(...late)).toBeGreaterThanOrEqual(10);
    const tracking = fleet(run({ ...opts, policy: "tracking" }, steps, 1800)).map((x) => x.instances);
    expect(new Set(tracking.slice(900))).toEqual(new Set([10]));
  });

  it("a scale-in stabilisation window holds the fleet at least that long after the load falls", () => {
    const steps = [
      { from: 0, rate: 600 },
      { from: 600, rate: 100 },
    ];
    for (const scaleInWindow of [0, 120, 300]) {
      const f = fleet(run({ scaleInWindow }, steps, 1200)).map((x) => x.instances);
      expect(f[599]).toBe(10);
      const firstDrop = f.findIndex((n, t) => t > 600 && n < 10);
      expect(firstDrop, `window ${scaleInWindow}`).toBeGreaterThanOrEqual(600 + scaleInWindow);
      expect(f.at(-1)).toBe(2);
    }
  });

  it("an Autoscaler used directly reports the fleet as it was during the tick it observed", () => {
    const a = new Autoscaler({ ...BASE, interval: 1, window: 1, delay: 3 });
    expect(a.observe(0, 200, INSTANCE)).toEqual({ instances: 2, serving: 2, effective: 2, desired: 2 });
    // Saturated at 200 req/s: desired ceil(2 / 0.6) = 4, two instances booting until t = 4.
    expect(a.observe(1, 200, INSTANCE)).toEqual({ instances: 4, serving: 2, effective: 2, desired: 4 });
    expect(a.serving(3)).toBe(2);
    expect(a.serving(4)).toBe(4);
  });
});

describe("autoscale-spike preset lesson", () => {
  it("tracking lags: capacity reaches the need about 255 s after the spike and about 12 % of requests fail", () => {
    const r = preset();
    const s = r.series.scaling.app;
    const full = s.effective.findIndex((e, t) => t > 60 && e >= 10 - 1e-9);
    expect(full).toBe(315);
    expect(r.summary.successRatio).toBeGreaterThan(0.875);
    expect(r.summary.successRatio).toBeLessThan(0.885);
    expect(Math.max(...s.instances)).toBe(11);
    expect(r.summary.instanceSeconds).toBe(7035);
  });

  it("ratio reaches capacity sooner and fails less, but overshoots to the cap and flaps without a scale-in window", () => {
    const tracking = preset();
    const ratio = preset({ policy: "ratio" });
    const full = ratio.series.scaling.app.effective.findIndex((e, t) => t > 60 && e >= 10 - 1e-9);
    expect(full).toBe(140);
    expect(ratio.summary.successRatio).toBeGreaterThan(0.955);
    expect(ratio.summary.successRatio).toBeLessThan(0.965);
    expect(Math.max(...ratio.series.scaling.app.instances)).toBe(30);
    expect(ratio.summary.instanceSeconds).toBeGreaterThan(2 * (tracking.summary.instanceSeconds ?? 0));

    const flapping = preset({ policy: "ratio", scaleInWindow: 0 }).series.scaling.app.instances;
    const steady = flapping.slice(200, 420);
    expect(Math.min(...steady)).toBe(6);
    expect(Math.max(...steady)).toBe(30);
    expect(turns(steady)).toBeGreaterThanOrEqual(2);
    // The flapping keeps going after traffic falls back to 150 req/s.
    expect(turns(flapping.slice(600))).toBeGreaterThanOrEqual(3);
  });

  it("pre-scaling to the known peak removes every error for about 28 % more instance-seconds than tracking", () => {
    const tracking = preset();
    const pre = preset({ min: 10, initial: 10 });
    expect(pre.summary.successRatio).toBe(1);
    expect(pre.summary.unhealthyTicks).toBe(0);
    expect(pre.summary.instanceSeconds).toBe(9000);
    expect((pre.summary.instanceSeconds ?? 0) / (tracking.summary.instanceSeconds ?? 1)).toBeCloseTo(1.28, 2);
  });

  it("the needed series is arrivals / (instance capacity x target)", () => {
    const r = preset();
    expect(r.series.scaling.app.needed[30]).toBeCloseTo(150 / 60, 9);
    expect(r.series.scaling.app.needed[200]).toBeCloseTo(600 / 60, 9);
  });
});
