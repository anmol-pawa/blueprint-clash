// Primary + read replicas inside the fluid tick model (ARCH §4, D2d2): steady state equals the D2d1
// closed forms, the fluid apply backlog when writes outrun the apply thread, read scaling, primary
// pinning, failover lost writes and outage, conservation, determinism and the preset's lesson.
import { describe, expect, it } from "vitest";
import { zipfPopularity, groupPopularity } from "@/lib/sim/cache";
import { cloneScenario, presetById } from "@/lib/sim/presets";
import { lagAt, staleShareAt, validateReplicaSet, type ReplicaSetSpec } from "@/lib/sim/replicaSet";
import { lagQuantile, lagStats, readScaling, staleReadFraction } from "@/lib/sim/replication";
import { runScenario } from "@/lib/sim/run";
import { Simulation, type TickResult } from "@/lib/sim/tick";
import { componentCapacity, piecewiseRate, topologicalOrder, type RateStep, type Topology } from "@/lib/sim/topology";

const BASE: ReplicaSetSpec = {
  replicas: 3,
  readShare: 0.9,
  primaryReads: 0,
  applyRate: 100,
  shipDelay: 0.05,
  mode: "async",
  keys: 1000,
  zipf: 1,
  detectSeconds: 10,
  promoteSeconds: 5,
};
const db = (r: Partial<ReplicaSetSpec> = {}, servers = 5, serviceRate = 100, queueLimit = 500): Topology => ({
  entry: "db",
  components: [{ id: "db", servers, serviceRate, queueLimit, timeout: 2, replication: { ...BASE, ...r } }],
  edges: [],
});
const run = (t: Topology, steps: RateStep[], seconds: number): TickResult[] => new Simulation(t, piecewiseRate(steps)).run(seconds);
const rep = (x: TickResult) => x.nodes.db.replication!;

describe("validation", () => {
  it("rejects bad specs and incompatible combinations", () => {
    expect(validateReplicaSet(BASE, 5)).toEqual([]);
    expect(validateReplicaSet({ ...BASE, replicas: 0 }, 5)).toHaveLength(1);
    expect(validateReplicaSet({ ...BASE, readShare: 1.2, primaryReads: -0.1 }, 5)).toHaveLength(2);
    expect(validateReplicaSet({ ...BASE, applyRate: 0, keys: 0, zipf: 4 }, 5)).toHaveLength(3);
    expect(validateReplicaSet({ ...BASE, crashAt: [-1] }, 5)).toHaveLength(1);
    expect(validateReplicaSet(BASE, 1)).toHaveLength(1);
    expect(() => topologicalOrder(db({}, 1))).toThrow(/at least 2 servers/);
    const t = db();
    t.components[0].autoscale = { policy: "tracking", min: 1, max: 2, target: 0.6, interval: 15, window: 15, delay: 0, warmup: 0, scaleInWindow: 0 };
    expect(() => topologicalOrder(t)).toThrow(/cannot be combined/);
  });

  it("counts the primary and every replica in the nominal capacity", () => {
    expect(componentCapacity(db().components[0])).toBe(4 * 500);
  });
});

describe("steady state equals the D2d1 closed forms", () => {
  // Write rates below 0.95 μa with no backlog: the tick model must reproduce lag and stale share.
  const cases: Array<{ writes: number; d: number; s: number }> = [];
  for (const writes of [30, 60, 90]) for (const d of [0, 0.05, 0.2]) for (const s of [0.8, 1.2]) cases.push({ writes, d, s });
  it.each(cases)("λw $writes/s, d $d s, Zipf $s", ({ writes, d, s }) => {
    const t = db({ shipDelay: d, zipf: s, readShare: 0.5 }, 8, 100);
    const ticks = run(t, [{ from: 0, rate: 2 * writes }], 5);
    const r = rep(ticks[4]);
    const spec = { writeRate: writes, applyRate: 100, shipDelay: d };
    expect(r.committed).toBeCloseTo(writes, 9);
    expect(r.applyBacklog).toBe(0);
    expect(r.meanLag).toBeCloseTo(lagStats(spec).meanLag, 12);
    expect(r.p95Lag).toBeCloseTo(lagQuantile(spec, 0.95), 12);
    const exact = staleReadFraction(spec, zipfPopularity(1000, s));
    // Grouping keys whose popularity differs by under 0.1 % moves the share by far less than 1e-4.
    expect(Math.abs(r.staleShare - exact)).toBeLessThan(1e-4);
    expect(r.staleReads).toBeCloseTo(r.replicaServed * r.staleShare, 9);
  });

  it("the lag and stale pieces meet continuously at the saturation switch", () => {
    const pop = groupPopularity(zipfPopularity(1000, 1), 0.001);
    const below = 95 - 1e-9;
    expect(lagAt(BASE, below, 0).mean).toBeCloseTo(lagAt(BASE, 120, 0).mean, 6);
    expect(staleShareAt(BASE, pop, below, 0)).toBeCloseTo(staleShareAt(BASE, pop, 95 + 1e-9, 0), 6);
    // Lag and stale share rise with the backlog.
    expect(lagAt(BASE, 80, 200).mean).toBeCloseTo(lagAt(BASE, 80, 0).mean + 2, 12);
    expect(staleShareAt(BASE, pop, 80, 200)).toBeGreaterThan(staleShareAt(BASE, pop, 80, 0));
  });
});

describe("writes faster than the apply thread", () => {
  it("grows the backlog by λw − μa a second and the lag by (λw − μa)/μa", () => {
    const ticks = run(db(), [{ from: 0, rate: 1200 }], 30); // 120 writes/s against μa = 100
    for (let i = 1; i < ticks.length; i++) {
      expect(rep(ticks[i]).applyBacklog - rep(ticks[i - 1]).applyBacklog).toBeCloseTo(20, 9);
      expect(rep(ticks[i]).meanLag - rep(ticks[i - 1]).meanLag).toBeCloseTo(lagStats({ writeRate: 120, applyRate: 100, shipDelay: 0.05 }).lagGrowthPerSecond, 9);
    }
    // Every read still succeeds while staleness climbs: lag is invisible to an error-rate dashboard.
    expect(ticks.every((x) => x.errors < 1e-9)).toBe(true);
    // About 6 s behind, three in four replica reads are stale (cold Zipf keys are rarely written).
    expect(rep(ticks[29]).staleShare).toBeGreaterThan(0.75);
  });

  it("drains at μa − λw once writes fall back", () => {
    const ticks = run(db(), [{ from: 0, rate: 1200 }, { from: 20, rate: 600 }], 40);
    const peak = rep(ticks[19]).applyBacklog;
    expect(peak).toBeCloseTo(400, 9);
    expect(rep(ticks[25]).applyBacklog).toBeCloseTo(peak - 6 * 40, 9);
    expect(rep(ticks[30]).applyBacklog).toBe(0);
  });
});

describe("read/write split", () => {
  it("each replica spends λw/μa of a server applying writes (readScaling with applyCost μ/μa)", () => {
    // 20 replicas' worth of reads so each replica saturates; the reads it completes are its read capacity.
    for (const writes of [20, 50, 80]) {
      const reads = 3000;
      const ticks = run(db({ readShare: reads / (reads + writes) }, 3, 100, 0), [{ from: 0, rate: reads + writes }], 3);
      const perReplica = rep(ticks[2]).replicaServed / 3;
      const model = readScaling({ readRate: reads, writeRate: writes, capacity: 300, applyCost: 100 / 100, replicas: 3 });
      expect(perReplica).toBeCloseTo(model.readCapacityPerReplica, 9);
    }
  });

  it("replicas scale reads, not writes: a write-bound primary fails the same with 1 or 8 replicas", () => {
    // 600 writes/s against a 500/s primary (μa high so the apply thread is not the limit).
    const errs = [1, 8].map((replicas) => {
      const ticks = run(db({ replicas, readShare: 0.4, applyRate: 10_000 }, 5, 100, 0), [{ from: 0, rate: 1000 }], 10);
      return ticks[9].errors;
    });
    expect(errs[0]).toBeCloseTo(100, 6);
    expect(errs[1]).toBeCloseTo(errs[0], 9);
  });

  it("pinning reads to the primary removes their staleness, not the replicas', and loads the primary", () => {
    const pinned = (p: number) => rep(run(db({ primaryReads: p }), [{ from: 0, rate: 800 }], 3)[2]);
    expect(pinned(1).staleReads).toBe(0);
    expect(pinned(1).primaryReads).toBeCloseTo(720, 9);
    expect(pinned(0.2).staleShare).toBeCloseTo(pinned(0).staleShare, 12);
    expect(pinned(0.2).staleReads).toBeCloseTo(0.8 * pinned(0).staleReads, 9);
    // All 720 reads plus 80 writes on a 500/s primary: 300 req/s shed once its queue is full.
    const ticks = run(db({ primaryReads: 1 }), [{ from: 0, rate: 800 }], 10);
    expect(ticks[9].errors).toBeCloseTo(300, 6);
  });
});

describe("failover", () => {
  it("async loses λw·d writes; semi-sync none, for 2d more per commit", () => {
    const steps = [{ from: 0, rate: 800 }];
    const lost = (mode: "async" | "semi-sync") => run(db({ mode, crashAt: [20] }), steps, 40).reduce((a, x) => a + rep(x).lostWrites, 0);
    expect(lost("async")).toBeCloseTo(80 * 0.05, 12);
    expect(lost("semi-sync")).toBe(0);
    const latency = (mode: "async" | "semi-sync") => run(db({ mode }), steps, 3)[2].nodes.db.meanLatency;
    expect(latency("semi-sync") - latency("async")).toBeCloseTo(0.1 * 2 * 0.05, 12);
  });

  it("fails writes and pinned reads for detect + promote seconds, then serves with one replica fewer", () => {
    const ticks = run(db({ crashAt: [20], primaryReads: 0.1 }), [{ from: 0, rate: 800 }], 60);
    const outage = ticks.filter((x) => rep(x).phase !== "ok").map((x) => x.t);
    expect(outage[0]).toBe(20);
    expect(outage).toHaveLength(15);
    expect(outage.at(-1)).toBe(34);
    // 80 writes + 72 pinned reads a second fail; the replicas keep serving the other reads.
    expect(rep(ticks[25]).outageFailures).toBeCloseTo(152, 9);
    expect(ticks[25].errors).toBeCloseTo(152, 9);
    expect(rep(ticks[19]).serving).toBe(3);
    expect(rep(ticks[29]).serving).toBe(3); // still detecting: the candidate serves reads
    expect(rep(ticks[31]).serving).toBe(2); // promoting
    expect(rep(ticks[40]).serving).toBe(2);
    expect(ticks[40].errors).toBeCloseTo(0, 9);
  });

  it("a backlog still unapplied after detection adds its drain time to the outage", () => {
    // 120 writes/s from 0 to 30 s builds a 600-write backlog; crash at 30, detect 2 s: 400 left, 4 s to drain.
    const ticks = run(db({ crashAt: [30], detectSeconds: 2 }), [{ from: 0, rate: 1200 }, { from: 30, rate: 800 }], 60);
    expect(rep(ticks[29]).applyBacklog).toBeCloseTo(600, 9);
    const phases = ticks.filter((x) => rep(x).phase !== "ok").map((x) => rep(x).phase);
    expect(phases.filter((p) => p === "detecting")).toHaveLength(2);
    expect(phases.filter((p) => p === "draining")).toHaveLength(4);
    expect(phases.filter((p) => p === "promoting")).toHaveLength(5);
  });

  it("with one replica the promoted node leaves none, so reads fall back to the new primary", () => {
    const ticks = run(db({ replicas: 1, crashAt: [5], detectSeconds: 0, promoteSeconds: 0 }), [{ from: 0, rate: 400 }], 10);
    expect(rep(ticks[9]).serving).toBe(0);
    expect(rep(ticks[9]).primaryReads).toBeCloseTo(360, 9);
    expect(ticks[9].errors).toBeCloseTo(0, 9);
  });
});

describe("bookkeeping", () => {
  it("conserves requests every tick, through a spike and a crash", () => {
    const t = db({ crashAt: [40], primaryReads: 0.3 }, 3, 100, 200);
    const ticks = run(t, [{ from: 0, rate: 900 }, { from: 20, rate: 1400 }, { from: 50, rate: 700 }], 80);
    let prev = 0;
    for (const x of ticks) {
      const n = x.nodes.db;
      expect(prev + n.arrivals).toBeCloseTo(n.served + n.dropped + n.backlog, 6);
      prev = n.backlog;
    }
  });

  it("is deterministic", () => {
    const t = db({ crashAt: [40] });
    const steps = [{ from: 0, rate: 900 }, { from: 20, rate: 1400 }];
    expect(run(t, steps, 60)).toEqual(run(t, steps, 60));
  });
});

describe("replica-lag preset", () => {
  const preset = presetById("replica-lag")!;
  const variant = (f: (r: ReplicaSetSpec) => void) => {
    const s = cloneScenario(preset);
    f(s.topology.components[1].replication!);
    return runScenario(s);
  };

  it("pins the lesson's numbers", () => {
    const { series, summary } = runScenario(preset);
    const r = series.replication.db;
    // Steady state: 80 writes/s on a 100/s apply thread, d = 50 ms.
    expect(r.lagMs[30]).toBeCloseTo(100, 6);
    expect(r.staleShare[30]).toBeGreaterThan(0.155);
    expect(r.staleShare[30]).toBeLessThan(0.165);
    // 110 writes/s from 60 s: +10 writes/s of backlog, lag about 4.3 s and 70 % stale at 99 s, no errors.
    expect(r.applyBacklog[99]).toBeCloseTo(400, 6);
    expect(r.lagMs[99]).toBeCloseTo(4250, 3);
    expect(r.staleShare[99]).toBeGreaterThan(0.69);
    expect(series.errors.slice(0, 150).every((e) => e < 1e-9)).toBe(true);
    // Drains at 20 writes/s after 100 s.
    expect(r.applyBacklog[119]).toBe(0);
    // Crash at 150: about 4 writes lost, 15 s with no writable primary, 80 writes/s failed meanwhile.
    expect(summary.replication!.lostWrites).toBeCloseTo(4, 9);
    expect(summary.replication!.writeOutageSeconds).toBe(15);
    expect(summary.replication!.outageFailures).toBeCloseTo(1200, 6);
    expect(summary.unhealthyTicks).toBe(15);
    expect(r.serving[149]).toBe(3);
    expect(r.serving[200]).toBe(2);
    expect(summary.replication!.peakLagMs).toBeCloseTo(4250, 3);
  });

  it("semi-sync loses nothing; pinning every read drowns the primary", () => {
    expect(variant((r) => (r.mode = "semi-sync")).summary.replication!.lostWrites).toBe(0);
    const pinAll = variant((r) => (r.primaryReads = 1)).summary;
    expect(pinAll.replication!.staleReads).toBe(0);
    expect(pinAll.successRatio).toBeLessThan(0.6);
  });
});
