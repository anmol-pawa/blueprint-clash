import { describe, expect, it } from "vitest";
import { cloneScenario, PRESETS, presetById } from "@/lib/sim/presets";
import { runScenario } from "@/lib/sim/run";
import { topologicalOrder } from "@/lib/sim/topology";

const run = (id: string, edit?: (s: ReturnType<typeof cloneScenario>) => void) => {
  const s = cloneScenario(presetById(id)!);
  edit?.(s);
  return runScenario(s);
};

describe("playground presets", () => {
  it("every preset is a valid topology with a unique id", () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const p of PRESETS) expect(() => topologicalOrder(p.topology)).not.toThrow();
  });

  it("cloneScenario does not share state with the constant", () => {
    const c = cloneScenario(PRESETS[0]);
    c.topology.components[0].servers = 99;
    expect(PRESETS[0].topology.components[0].servers).not.toBe(99);
  });

  it("runs are deterministic and series have one point per second", () => {
    for (const p of PRESETS) {
      const a = runScenario(p);
      expect(runScenario(p)).toEqual(a);
      expect(a.series.t).toHaveLength(p.seconds);
      for (const id of Object.keys(a.series.nodes)) expect(a.series.nodes[id].rho).toHaveLength(p.seconds);
    }
  });

  it("goodput plus errors equals offered every tick", () => {
    for (const p of PRESETS) {
      const { series } = runScenario(p);
      series.t.forEach((_, i) => expect(series.goodput[i] + series.errors[i]).toBeCloseTo(series.offered[i], 6));
    }
  });
});

describe("preset lessons hold in the model", () => {
  it("single: backlog grows by (λ − cμ) per second above capacity and drains after", () => {
    const { series, summary } = run("single");
    // 215 rps against 4 × 50 = 200: 15 more queued each second from t = 40 to 59
    expect(series.backlog[45] - series.backlog[44]).toBeCloseTo(15, 6);
    expect(summary.peakBacklog).toBeCloseTo(300, 6);
    expect(series.backlog[70]).toBe(0);
    expect(summary.unhealthyTicks).toBe(0);
  });

  it("web-db: the database is the hottest tier and caps goodput", () => {
    const { series, summary } = run("web-db");
    expect(summary.hottest.id).toBe("db");
    expect(series.goodput[50]).toBeCloseTo(480, 6);
    const more = run("web-db", (s) => (s.topology.components[0].servers = 32));
    expect(more.series.goodput[50]).toBeCloseTo(480, 6);
  });

  it("cache-aside: healthy at a 0.1 miss ratio, overloaded at 0.3", () => {
    expect(run("cache-aside").summary.unhealthyTicks).toBe(0);
    const worse = run("cache-aside", (s) => (s.topology.edges.find((e) => e.to === "db")!.weight = 0.3));
    expect(worse.summary.hottest.id).toBe("db");
    expect(worse.summary.hottest.rho).toBeGreaterThan(2);
    expect(worse.summary.successRatio).toBeLessThan(0.95);
  });

  it("retry-storm: three retries amplify the spike to about 4× capacity, goodput stays capped", () => {
    const three = run("retry-storm");
    const none = run("retry-storm", (s) => (s.topology.edges[0].retries = 0));
    expect(none.summary.hottest.rho).toBeCloseTo(1.5, 6);
    expect(three.summary.hottest.rho).toBeGreaterThan(3.5);
    expect(three.summary.hottest.rho).toBeLessThan(4.5);
    for (const r of [none, three]) expect(Math.max(...r.series.goodput.slice(22, 30))).toBeLessThanOrEqual(600);
    expect(three.series.goodput[29]).toBeCloseTo(400, 0);
    // retry load lingers: at t = 30 offered is back to 300 (ρ 0.75) but orders still sees more
    expect(three.series.nodes.orders.rho[30]).toBeGreaterThan(1.5);
    expect(none.series.nodes.orders.rho[30]).toBeCloseTo(0.75, 6);
    expect(three.series.nodes.orders.rho[40]).toBeCloseTo(0.75, 6);
  });

  it("cache-flush: healthy before the flush, sheds load while refilling, a bigger cache does not shorten it", () => {
    const base = run("cache-flush");
    const hits = base.series.cacheHit["api->db"];
    expect(hits).toHaveLength(120);
    expect(hits[59]).toBeGreaterThan(0.7);
    expect(hits[60]).toBeLessThan(0.5);
    expect(base.series.nodes.db.rho[59]).toBeLessThan(0.9);
    expect(base.series.nodes.db.rho[60]).toBeGreaterThan(1.5);
    expect(base.summary.unhealthyTicks).toBeGreaterThan(0);
    expect(base.summary.lastUnhealthy).toBeGreaterThanOrEqual(60);
    expect(base.summary.lastUnhealthy).toBeLessThan(70);
    expect(base.series.errors.slice(0, 60).every((e) => e === 0)).toBe(true);

    const bigger = run("cache-flush", (s) => (s.topology.edges[1].cache!.capacity = 10_000));
    expect(bigger.series.cacheHit["api->db"][59]).toBeGreaterThan(hits[59] + 0.05);
    // While refilling, both caches hold every key requested since the flush, so the misses match.
    for (let t = 60; t < 64; t++) expect(bigger.series.cacheHit["api->db"][t]).toBeCloseTo(hits[t], 9);
    expect(bigger.summary.unhealthyTicks).toBe(base.summary.unhealthyTicks);

    const headroom = run("cache-flush", (s) => (s.topology.components[2].servers = 9));
    expect(headroom.summary.unhealthyTicks).toBe(0);
    const coldStart = run("cache-flush", (s) => (s.topology.edges[1].cache!.startWarm = false));
    expect(coldStart.series.errors[0]).toBeGreaterThan(0);
  });
});

describe("cached edges in the tick model", () => {
  it("call load is weight × miss ratio, and a cache holding every key sends nothing once warm", () => {
    const scenario = cloneScenario(presetById("cache-flush")!);
    const { series } = runScenario(scenario);
    for (const t of [10, 60, 90]) {
      expect(series.nodes.db.rho[t] * 500).toBeCloseTo(1500 * (1 - series.cacheHit["api->db"][t]), 6);
    }
    scenario.topology.edges[1].cache!.capacity = 50_000;
    const all = runScenario(scenario);
    expect(all.series.cacheHit["api->db"][30]).toBe(1);
    expect(all.series.nodes.db.rho[30]).toBe(0);
  });

  it("rejects a malformed cache", () => {
    const scenario = cloneScenario(presetById("cache-flush")!);
    scenario.topology.edges[1].cache!.zipf = -1;
    expect(() => topologicalOrder(scenario.topology)).toThrow(/zipf/);
  });
});

describe("performance budget (ARCH §4)", () => {
  it("a 10-minute wave over 20 components runs well inside 2 s", () => {
    const components = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, servers: 4, serviceRate: 100, queueLimit: 500, timeout: 2 }));
    const edges = components.slice(1).map((c, i) => ({ from: components[i].id, to: c.id, weight: 0.9, latency: 0.001, retries: 2 }));
    // Two cached edges over 100k keys, flushed every minute, so the warm-up maths runs often.
    for (const e of [edges[3], edges[10]]) {
      Object.assign(e, { cache: { keys: 100_000, zipf: 0.9, policy: "lru", capacity: 10_000, ttl: 0, flushAt: [60, 120, 180, 240, 300, 360, 420, 480, 540] } });
    }
    // Four balanced pools, including power of two (mean-field solve every tick) and a mixed pool.
    const inst = (serviceRate: number) => ({ servers: 2, serviceRate, weight: 1 });
    Object.assign(components[2], { balancer: { algorithm: "power-of-two", instances: [inst(50), inst(50), inst(50), inst(50)] } });
    Object.assign(components[6], { balancer: { algorithm: "round-robin", instances: [inst(50), inst(50), inst(50), inst(25)] } });
    Object.assign(components[12], { balancer: { algorithm: "least-connections", instances: [inst(50), inst(50), inst(50), inst(50)] } });
    Object.assign(components[17], { balancer: { algorithm: "random", instances: [inst(100), inst(100)] } });
    // Two autoscaled tiers with long windows, so the metric averaging and warm-up maths run every tick.
    const scale = { policy: "ratio", min: 1, max: 200, target: 0.6, interval: 5, window: 300, delay: 30, warmup: 60, scaleInWindow: 600 };
    Object.assign(components[8], { autoscale: scale });
    Object.assign(components[14], { autoscale: { ...scale, policy: "tracking" } });
    // Two replica sets over 100k keys (the stale-share sum runs every tick), one crashing mid-run.
    const replication = { replicas: 3, readShare: 0.9, primaryReads: 0.1, applyRate: 100, shipDelay: 0.05, keys: 100_000, zipf: 0.9, detectSeconds: 10, promoteSeconds: 5 };
    Object.assign(components[4], { replication });
    Object.assign(components[10], { replication: { ...replication, crashAt: [250] } });
    // Two sharded stores over 100k keys that add and remove shards, so placements are rebuilt mid-run.
    const sharding = { strategy: "ring", shards: 16, vnodes: 256, keys: 100_000, zipf: 1, migrationRate: 2000, migrationCost: 0.05, changes: [{ at: 100, action: "add" }, { at: 300, action: "remove" }] };
    Object.assign(components[15], { sharding });
    Object.assign(components[18], { sharding: { ...sharding, strategy: "rendezvous" } });
    const scenario = { id: "perf", name: "perf", lesson: "", seconds: 600, topology: { entry: "c0", components, edges }, traffic: [{ from: 0, rate: 300 }, { from: 200, rate: 500 }, { from: 300, rate: 300 }] };
    const started = performance.now();
    const { series } = runScenario(scenario);
    expect(series.t).toHaveLength(600);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
