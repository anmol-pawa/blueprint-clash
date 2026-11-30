// Load-balanced pools inside the fluid tick model (ARCH §4, D2b2): per-instance backlog, shares by
// algorithm, and the lesson that one overloaded instance fails while the pool looks healthy.
import { describe, expect, it } from "vitest";
import { estimateBalancer, type BalancerAlgorithm, type InstanceSpec } from "@/lib/sim/balancer";
import { cloneScenario, presetById } from "@/lib/sim/presets";
import { runScenario } from "@/lib/sim/run";
import { Simulation } from "@/lib/sim/tick";
import { componentCapacity, piecewiseRate, poolOf, topologicalOrder, type ComponentSpec, type Topology } from "@/lib/sim/topology";

const flat = (rate: number) => piecewiseRate([{ from: 0, rate }]);
const inst = (servers: number, serviceRate: number, weight = 1): InstanceSpec => ({ servers, serviceRate, weight });
const pooled = (algorithm: BalancerAlgorithm, instances: InstanceSpec[], o: Partial<ComponentSpec> = {}): Topology => ({
  entry: "app",
  components: [{ id: "app", servers: 1, serviceRate: 1, queueLimit: 200, timeout: 2, balancer: { algorithm, instances }, ...o }],
  edges: [],
});
const MIXED = [inst(2, 100), inst(2, 100), inst(2, 100), inst(2, 50)];

const mixedPool = (edit?: (c: ComponentSpec) => void) => {
  const s = cloneScenario(presetById("mixed-pool")!);
  edit?.(s.topology.components[1]);
  return runScenario(s);
};

describe("pool helpers and validation", () => {
  it("a component without a balancer is one instance of c servers", () => {
    const c: ComponentSpec = { id: "x", servers: 3, serviceRate: 40, queueLimit: 0, timeout: 1 };
    expect(poolOf(c)).toEqual([{ servers: 3, serviceRate: 40 }]);
    expect(componentCapacity(c)).toBe(120);
    expect(componentCapacity({ ...c, balancer: { algorithm: "random", instances: MIXED } })).toBe(700);
  });

  it("rejects an empty pool, bad instances and unknown algorithms", () => {
    expect(() => topologicalOrder(pooled("random", []))).toThrow(/app: .*at least one instance/);
    expect(() => topologicalOrder(pooled("random", [inst(0, 10)]))).toThrow(/servers/);
    expect(() => topologicalOrder(pooled("random", [inst(1, 10, 0)]))).toThrow(/weight/);
    expect(() => topologicalOrder(pooled("fastest" as BalancerAlgorithm, [inst(1, 10)]))).toThrow(/algorithm/);
  });
});

describe("pools in the tick model", () => {
  it("a one-instance pool behaves exactly like a plain component", () => {
    const plain: Topology = { entry: "app", components: [{ id: "app", servers: 4, serviceRate: 50, queueLimit: 100, timeout: 1 }], edges: [] };
    const rate = piecewiseRate([
      { from: 0, rate: 150 },
      { from: 10, rate: 260 },
      { from: 30, rate: 100 },
    ]);
    for (const algorithm of ["round-robin", "random", "least-connections", "power-of-two"] as const) {
      const a = new Simulation(plain, rate).run(50);
      const b = new Simulation(pooled(algorithm, [inst(4, 50)], { queueLimit: 100, timeout: 1 }), rate).run(50);
      b.forEach((tick, t) => {
        const { instances, ...node } = tick.nodes.app;
        expect(instances).toHaveLength(1);
        expect(node).toEqual(a[t].nodes.app);
        expect(tick.goodput).toBeCloseTo(a[t].goodput, 9);
      });
    }
  });

  it("splits arrivals by the algorithm's shares", () => {
    const at = (algorithm: BalancerAlgorithm, instances: InstanceSpec[]) =>
      new Simulation(pooled(algorithm, instances), flat(300)).step().nodes.app.instances!.map((i) => i.arrivals);
    expect(at("round-robin", MIXED)).toEqual([75, 75, 75, 75]);
    expect(at("random", MIXED)).toEqual([75, 75, 75, 75]);
    const weighted = at("weighted-round-robin", [inst(2, 100, 2), inst(2, 100, 2), inst(2, 100, 2), inst(2, 50, 1)]);
    weighted.forEach((v, i) => expect(v).toBeCloseTo(i < 3 ? 600 / 7 : 300 / 7, 9));
    for (const dynamic of ["least-connections", "power-of-two"] as const) {
      at(dynamic, MIXED).forEach((v, i) => expect(v).toBeCloseTo(i < 3 ? 300 * (200 / 700) : 300 * (100 / 700), 9));
    }
  });

  it("conserves work per instance every tick", () => {
    const sim = new Simulation(pooled("round-robin", MIXED, { queueLimit: 50, timeout: 0.6 }), flat(640));
    let previous = [0, 0, 0, 0];
    for (let t = 0; t < 40; t++) {
      const node = sim.step().nodes.app;
      node.instances!.forEach((i, k) => {
        expect(previous[k] + i.arrivals).toBeCloseTo(i.served + i.dropped + i.backlog, 9);
        expect(i.backlog).toBeLessThanOrEqual(Math.min(50, 0.6 * MIXED[k].servers * MIXED[k].serviceRate) + 1e-9);
      });
      expect(node.served).toBeCloseTo(node.instances!.reduce((s, i) => s + i.served, 0), 9);
      expect(node.dropped).toBeCloseTo(node.instances!.reduce((s, i) => s + i.dropped, 0), 9);
      previous = node.instances!.map((i) => i.backlog);
    }
  });

  it("below saturation, latency comes from the balancer model", () => {
    const same = [inst(2, 50), inst(2, 50), inst(2, 50), inst(2, 50)];
    for (const algorithm of ["random", "round-robin", "least-connections", "power-of-two"] as const) {
      const node = new Simulation(pooled(algorithm, same), flat(320)).step().nodes.app;
      expect(node.rho).toBeCloseTo(0.8, 12);
      expect(node.meanLatency).toBeCloseTo(estimateBalancer(algorithm, same, 320).meanResponse, 9);
      expect(node.failure).toBe(0);
    }
    // The ordering of D2b1 survives inside the tick model.
    const mean = (a: BalancerAlgorithm) => new Simulation(pooled(a, same), flat(320)).step().nodes.app.meanLatency;
    expect(mean("least-connections")).toBeLessThan(mean("power-of-two"));
    expect(mean("power-of-two")).toBeLessThan(mean("random"));
  });

  it("reports the worst instance's p95 as the pool's (an upper bound on the mixture)", () => {
    const node = new Simulation(pooled("round-robin", [inst(2, 100), inst(2, 60)]), flat(200)).step().nodes.app;
    // 100 req/s each: ρ 0.5 on the fast instance, 0.83 on the slow one, which has the longer tail.
    const slow = new Simulation({ entry: "s", components: [{ id: "s", servers: 2, serviceRate: 60, queueLimit: 200, timeout: 2 }], edges: [] }, flat(100)).step().nodes.s;
    expect(node.p95Latency).toBeCloseTo(slow.p95Latency, 12);
  });
});

describe("mixed-pool preset: one slow instance fails while the pool looks healthy", () => {
  it("round robin overloads the slow instance at pool ρ 0.8", () => {
    const { series, summary } = mixedPool();
    expect(summary.hottest).toEqual({ id: "app", rho: 0.8 });
    expect(summary.hottestInstance).toEqual({ id: "app", index: 3, rho: 1.4 });
    expect(series.instanceRho.app.map((r) => r[60])).toEqual([0.7, 0.7, 0.7, 1.4]);
    // Healthy at 350 req/s (slow instance at 0.875); at 560 it queues 40/s until 200 wait, then sheds 40/s.
    expect(series.errors[20]).toBe(0);
    expect(series.nodes.app.backlog[31] - series.nodes.app.backlog[30]).toBeCloseTo(40, 9);
    expect(series.nodes.app.backlog[60]).toBeCloseTo(200, 9);
    expect(series.errors[60]).toBeCloseTo(40, 9);
    expect(series.errors[60] / series.offered[60]).toBeCloseTo(1 / 14, 9);
    // When traffic falls back, the slow instance drains 12.5 req/s and recovers.
    expect(series.errors[95]).toBe(0);
    expect(series.nodes.app.backlog[90] - series.nodes.app.backlog[91]).toBeCloseTo(12.5, 9);
    expect(series.nodes.app.backlog[120]).toBe(0);
    expect(summary.unhealthyTicks).toBeGreaterThan(50);
    expect(summary.lastUnhealthy).toBe(89);
  });

  it("random fails the same way: the shares are equal whatever each instance can do", () => {
    const rr = mixedPool();
    const random = mixedPool((c) => (c.balancer!.algorithm = "random"));
    expect(random.summary.unhealthyTicks).toBe(rr.summary.unhealthyTicks);
    expect(random.summary.successRatio).toBeCloseTo(rr.summary.successRatio, 12);
  });

  it("dynamic pickers and capacity weights fix it with no new hardware", () => {
    for (const algorithm of ["least-connections", "power-of-two"] as const) {
      const { summary, series } = mixedPool((c) => (c.balancer!.algorithm = algorithm));
      expect(summary.unhealthyTicks).toBe(0);
      expect(summary.successRatio).toBe(1);
      series.instanceRho.app.forEach((r) => expect(r[60]).toBeCloseTo(0.8, 12));
    }
    const weighted = mixedPool((c) => {
      c.balancer!.algorithm = "weighted-round-robin";
      c.balancer!.instances.forEach((i, k) => (i.weight = k < 3 ? 2 : 1));
    });
    expect(weighted.summary.unhealthyTicks).toBe(0);
    expect(weighted.summary.hottestInstance!.rho).toBeCloseTo(0.8, 12);
    // Equal weights are plain round robin, failure included.
    const unweighted = mixedPool((c) => (c.balancer!.algorithm = "weighted-round-robin"));
    expect(unweighted.summary.unhealthyTicks).toBe(mixedPool().summary.unhealthyTicks);
  });

  it("least connections has the lowest latency once the pool is balanced", () => {
    const lc = mixedPool((c) => (c.balancer!.algorithm = "least-connections"));
    const p2 = mixedPool((c) => (c.balancer!.algorithm = "power-of-two"));
    expect(lc.series.latencyMs[60]).toBeLessThan(p2.series.latencyMs[60]);
    expect(lc.series.latencyMs[60]).toBeLessThan(mixedPool().series.latencyMs[60]);
  });
});
