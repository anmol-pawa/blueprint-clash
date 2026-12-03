// A sharded store inside the fluid tick model (ARCH §4, D3b): steady-state shares equal the D3a
// placement simulator, movement on add/remove matches the D3a closed forms, shares move linearly over
// the rebalance window, copy work, removal, queued changes, conservation, the hot-key ceiling,
// determinism and both presets' lessons.
import { describe, expect, it } from "vitest";
import { zipfPopularity } from "@/lib/sim/cache";
import { cloneScenario, presetById } from "@/lib/sim/presets";
import { runScenario } from "@/lib/sim/run";
import { movement } from "@/lib/sim/sharding";
import { compareOwners, loadShares, place, Ring } from "@/lib/sim/shardingSim";
import {
  ShardSet,
  validateMigrationBudget,
  validateShardSet,
  type ShardingSpec,
} from "@/lib/sim/shardSet";
import { Rng } from "@/lib/sim/rng";
import { Simulation, type TickResult } from "@/lib/sim/tick";
import {
  piecewiseRate,
  topologicalOrder,
  type RateStep,
  type Topology,
} from "@/lib/sim/topology";

const BASE: ShardingSpec = {
  strategy: "ring",
  shards: 4,
  vnodes: 64,
  keys: 20000,
  zipf: 0.8,
  seed: 7,
  migrationRate: 400,
  migrationCost: 0.5,
};
const db = (
  s: Partial<ShardingSpec> = {},
  servers = 2,
  serviceRate = 250,
  queueLimit = 500,
): Topology => ({
  entry: "db",
  components: [
    {
      id: "db",
      servers,
      serviceRate,
      queueLimit,
      timeout: 2,
      sharding: { ...BASE, ...s },
    },
  ],
  edges: [],
});
const run = (t: Topology, steps: RateStep[], seconds: number): TickResult[] =>
  new Simulation(t, piecewiseRate(steps)).run(seconds);
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe("validation", () => {
  it("rejects bad specs and combinations", () => {
    expect(validateShardSet(BASE)).toEqual([]);
    expect(validateShardSet({ ...BASE, strategy: "range" as never })).toContain(
      "unknown shard strategy",
    );
    expect(validateShardSet({ ...BASE, shards: 0 }).join()).toMatch(/shards/);
    expect(
      validateShardSet({
        ...BASE,
        shards: 1,
        changes: [{ at: 5, action: "remove" }],
      }),
    ).toContain("cannot remove the last shard");
    expect(validateShardSet({ ...BASE, migrationRate: 0 }).join()).toMatch(
      /migrationRate/,
    );
    expect(
      validateShardSet({
        ...BASE,
        shards: 64,
        changes: [{ at: 1, action: "add" }],
      }).join(),
    ).toMatch(/slots/);
    expect(validateMigrationBudget(BASE, 400)).toEqual([]);
    expect(validateMigrationBudget(BASE, 399)).toHaveLength(1);
    expect(() => topologicalOrder(db({ migrationRate: 1000 }))).toThrow(
      /half of one shard/,
    );
    const t = db();
    Object.assign(t.components[0], {
      balancer: {
        algorithm: "round-robin",
        instances: [{ servers: 1, serviceRate: 10, weight: 1 }],
      },
    });
    expect(() => topologicalOrder(t)).toThrow(/cannot be combined/);
  });
});

describe("steady state", () => {
  it("one shard behaves exactly like the plain component", () => {
    const plain: Topology = {
      entry: "db",
      components: [
        { id: "db", servers: 2, serviceRate: 250, queueLimit: 500, timeout: 2 },
      ],
      edges: [],
    };
    const steps = [
      { from: 0, rate: 300 },
      { from: 10, rate: 700 },
      { from: 30, rate: 200 },
    ];
    for (const strategy of ["mod", "ring", "rendezvous"] as const) {
      const a = run(plain, steps, 60);
      const b = run(db({ strategy, shards: 1 }), steps, 60);
      for (let t = 0; t < 60; t++) {
        for (const k of [
          "arrivals",
          "served",
          "dropped",
          "backlog",
          "rho",
          "meanLatency",
          "p95Latency",
        ] as const) {
          expect(b[t].nodes.db[k]).toBeCloseTo(a[t].nodes.db[k], 9);
        }
        expect(b[t].goodput).toBeCloseTo(a[t].goodput, 9);
      }
    }
  });

  it("each shard's share is the summed popularity of the keys the D3a placement gives it", () => {
    const pop = zipfPopularity(BASE.keys, BASE.zipf);
    for (const strategy of ["mod", "ring", "rendezvous"] as const) {
      const ids = [0, 1, 2, 3];
      const ring =
        strategy === "ring"
          ? Ring.random(4, BASE.vnodes, new Rng(7))
          : undefined;
      const expected = loadShares(
        place(strategy, BASE.keys, ids, { seed: 7, ring }),
        pop,
      );
      const [tick] = run(db({ strategy }), [{ from: 0, rate: 1000 }], 1);
      const st = tick.nodes.db.sharding!;
      expect(sum(st.shares)).toBeCloseTo(1, 12);
      expect(st.live).toBe(4);
      expect(st.rebalancing).toBe(false);
      st.shares.forEach((s, i) => {
        expect(s).toBeCloseTo(expected[i], 12);
        expect(tick.nodes.db.instances![i].arrivals).toBeCloseTo(1000 * s, 9);
      });
      expect(st.hottestShare).toBeCloseTo(Math.max(...expected), 12);
    }
  });

  it("uniform popularity over many keys spreads evenly; Zipf makes a hottest shard holding at least the top key", () => {
    const [even] = run(
      db({ strategy: "rendezvous", zipf: 0, keys: 100_000, shards: 8 }),
      [{ from: 0, rate: 1000 }],
      1,
    );
    for (const s of even.nodes.db.sharding!.shares)
      expect(Math.abs(s - 1 / 8)).toBeLessThan(0.004);
    const p1 = zipfPopularity(20000, 1.2)[0];
    for (const strategy of ["mod", "ring", "rendezvous"] as const) {
      const [hot] = run(
        db({ strategy, zipf: 1.2, shards: 16 }),
        [{ from: 0, rate: 1000 }],
        1,
      );
      expect(hot.nodes.db.sharding!.hottestShare).toBeGreaterThan(p1);
    }
  });

  it("the hottest shard caps the cluster at shard capacity / hottest share, whatever the cluster ρ", () => {
    for (const strategy of ["mod", "ring", "rendezvous"] as const) {
      const t = db({ strategy, zipf: 1.2, shards: 8 });
      const [probe] = run(t, [{ from: 0, rate: 1 }], 1);
      const ceiling = 500 / probe.nodes.db.sharding!.hottestShare;
      const below = run(t, [{ from: 0, rate: 0.97 * ceiling }], 60);
      const above = run(t, [{ from: 0, rate: 1.05 * ceiling }], 60);
      expect(sum(below.map((x) => x.errors))).toBe(0);
      // The hottest shard is offered 1.05 x its capacity; once its queue is full it sheds the excess.
      expect(above[59].errors).toBeCloseTo(0.05 * 500, 6);
      expect(above[59].nodes.db.rho).toBeLessThan(0.75);
    }
  });
});

describe("rebalance", () => {
  it("moves the D3a fraction of keys on add and remove; ring and rendezvous move only keys of the changed shard", () => {
    const keys = 40_000;
    for (const strategy of ["mod", "ring", "rendezvous"] as const) {
      for (const action of ["add", "remove"] as const) {
        const spec: ShardingSpec = {
          ...BASE,
          strategy,
          keys,
          shards: 5,
          vnodes: 256,
          changes: [{ at: 0, action }],
        };
        const before = new ShardSet({ ...spec, changes: [] }).owners;
        const set = new ShardSet(spec);
        set.begin(0);
        const after = set.owners;
        const changed = action === "add" ? 5 : 4;
        const m = compareOwners(before, after, changed);
        const closed = movement(strategy, 5, action, 256);
        // Ring: the changed node's arc is random (sd from the Beta share), plus key-sampling noise.
        const tol = 4 * closed.sd + 0.01;
        expect(Math.abs(m.moved - closed.expected)).toBeLessThan(tol);
        if (strategy !== "mod") expect(m.viaChangedNode).toBe(1);
      }
    }
  });

  it("the window lasts moved / migrationRate seconds and shares move linearly from the old placement to the new", () => {
    for (const strategy of ["mod", "ring", "rendezvous"] as const) {
      const set = new ShardSet({
        ...BASE,
        strategy,
        changes: [{ at: 10, action: "add" }],
      });
      const before = set.begin(0).shares;
      set.finish();
      for (let t = 1; t < 10; t++) {
        set.begin(t);
        set.finish();
      }
      const first = set.begin(10);
      set.finish();
      const moved = first.movedThisTick + first.remaining;
      expect(first.rebalancing).toBe(true);
      expect(first.progress).toBe(0);
      first.shares.forEach((s, i) => expect(s).toBeCloseTo(before[i], 12));
      let t = 11;
      let last = first;
      const seen: number[] = [];
      while (true) {
        const st = set.begin(t);
        set.finish();
        if (!st.rebalancing) {
          last = st;
          break;
        }
        expect(st.progress).toBeCloseTo(
          Math.min(1, ((t - 10) * BASE.migrationRate) / moved),
          12,
        );
        seen.push(st.progress);
        t++;
      }
      expect(t - 10).toBe(Math.ceil(moved / BASE.migrationRate));
      // After the window the shares are the new placement's, and in between a convex mix.
      const target = last.shares;
      expect(sum(target)).toBeCloseTo(1, 12);
      expect(target[4]).toBeGreaterThan(0);
      expect(seen.every((p, i) => i === 0 || p > seen[i - 1])).toBe(true);
    }
  });

  it("copying costs migrationCost on the source and on the destination, taken from shard capacity", () => {
    const ticks = run(
      db({ strategy: "mod", changes: [{ at: 5, action: "add" }] }),
      [{ from: 0, rate: 0 }],
      60,
    );
    const st = ticks[5].nodes.db.sharding!;
    expect(sum(st.migrationWork)).toBeCloseTo(
      2 * BASE.migrationRate * BASE.migrationCost,
      9,
    );
    // With no traffic the reported ρ is the copy work alone.
    st.migrationWork.forEach((w, i) =>
      expect(ticks[5].nodes.db.instances![i].rho).toBeCloseTo(w / 500, 12),
    );
    expect(Math.max(...st.migrationWork)).toBeLessThanOrEqual(0.5 * 500);
    // Ring add: every moved key lands on the new shard, so it receives all of the copy traffic.
    const ring = run(
      db({ changes: [{ at: 5, action: "add" }] }),
      [{ from: 0, rate: 0 }],
      10,
    )[5].nodes.db.sharding!;
    expect(ring.migrationWork[4]).toBeCloseTo(
      BASE.migrationRate * BASE.migrationCost,
      9,
    );
  });

  it("a removed shard hands its keys over, then leaves; queued changes wait for the running rebalance", () => {
    const spec = {
      changes: [
        { at: 10, action: "remove" as const },
        { at: 12, action: "add" as const },
      ],
    };
    const ticks = run(db(spec), [{ from: 0, rate: 1000 }], 40);
    const sh = ticks.map((x) => x.nodes.db.sharding!);
    // During the remove window the leaving shard (slot 3) is still live and still serves its keys.
    expect(sh[10].rebalancing).toBe(true);
    expect(sh[11].live).toBe(4);
    expect(sh[11].shares[3]).toBeGreaterThan(0);
    let lastHanding = 10;
    while (sh[lastHanding + 1].shares[3] > 0) lastHanding++;
    const moved = sh[10].movedThisTick + sh[10].remaining;
    expect(lastHanding - 10 + 1).toBe(Math.ceil(moved / BASE.migrationRate));
    expect(lastHanding).toBeGreaterThan(12);
    // The add was due at 12 but starts on the first tick after the remove ends, from progress 0.
    const next = sh[lastHanding + 1];
    expect(next.rebalancing).toBe(true);
    expect(next.progress).toBe(0);
    expect(next.shares[4]).toBe(0);
    expect(next.live).toBe(4);
    expect(sh[39].rebalancing).toBe(false);
    expect(sh[39].live).toBe(4);
    expect(sh[39].shares[3]).toBe(0);
    expect(sh[39].shares[4]).toBeGreaterThan(0);
  });

  it("conserves requests per shard every tick, through rebalances", () => {
    for (const strategy of ["mod", "ring", "rendezvous"] as const) {
      const ticks = run(
        db(
          {
            strategy,
            zipf: 1.1,
            changes: [
              { at: 20, action: "add" },
              { at: 70, action: "remove" },
              { at: 75, action: "remove" },
            ],
          },
          2,
          250,
          300,
        ),
        [
          { from: 0, rate: 1500 },
          { from: 30, rate: 2200 },
          { from: 90, rate: 600 },
        ],
        160,
      );
      const prev = new Array<number>(6).fill(0);
      for (const tick of ticks) {
        const n = tick.nodes.db;
        expect(sum(n.instances!.map((i) => i.arrivals))).toBeCloseTo(
          n.arrivals,
          6,
        );
        n.instances!.forEach((inst, i) => {
          expect(prev[i] + inst.arrivals).toBeCloseTo(
            inst.served + inst.dropped + inst.backlog,
            6,
          );
          prev[i] = inst.backlog;
        });
        const before = tick.t === 0 ? 0 : ticks[tick.t - 1].nodes.db.backlog;
        expect(n.served + n.dropped + n.backlog).toBeCloseTo(
          n.arrivals + before,
          6,
        );
      }
    }
  });

  it("is deterministic", () => {
    const a = runScenario(presetById("shard-rebalance")!);
    const b = runScenario(presetById("shard-rebalance")!);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("presets", () => {
  const withStrategy = (id: string, strategy: ShardingSpec["strategy"]) => {
    const s = cloneScenario(presetById(id)!);
    s.topology.components[0].sharding!.strategy = strategy;
    return runScenario(s);
  };

  it("shard-rebalance: mod N copies about 4/5 of the keys and suffers for 41 s; ring and rendezvous copy about 1/5 in 10 s", () => {
    const mod = withStrategy("shard-rebalance", "mod");
    const ring = withStrategy("shard-rebalance", "ring");
    const hrw = withStrategy("shard-rebalance", "rendezvous");
    // Before the add: cluster ρ 0.75 at 1500 req/s, 1.0 at 2000 req/s; the hottest shard is over 1 from 40 s.
    expect(mod.series.nodes.db.rho[0]).toBeCloseTo(0.75, 12);
    expect(mod.series.nodes.db.rho[50]).toBeCloseTo(1, 12);
    for (const r of [mod, ring, hrw]) {
      expect(r.series.sharding.db.hottestShare[0]).toBeGreaterThan(0.26);
      expect(r.series.sharding.db.hottestShare[0]).toBeLessThan(0.28);
    }
    expect(mod.summary.sharding!.keysMoved).toBe(16088);
    expect(mod.summary.sharding!.keysMoved / 20000).toBeCloseTo(0.8, 1);
    expect(mod.summary.sharding!.rebalanceSeconds).toBe(41);
    expect(mod.summary.lastUnhealthy).toBe(99);
    for (const r of [ring, hrw]) {
      expect(r.summary.sharding!.keysMoved / 20000).toBeGreaterThan(0.17);
      expect(r.summary.sharding!.keysMoved / 20000).toBeLessThan(0.21);
      expect(r.summary.sharding!.rebalanceSeconds).toBe(10);
      expect(r.summary.lastUnhealthy).toBe(68);
      expect(r.summary.successRatio).toBeGreaterThan(mod.summary.successRatio);
      expect(r.summary.unhealthyTicks).toBeLessThan(
        mod.summary.unhealthyTicks / 2,
      );
    }
    expect(mod.summary.successRatio).toBeCloseTo(0.9814, 3);
    // After the rebalance every strategy is healthy at 2000 req/s on five shards.
    for (const r of [mod, ring, hrw])
      expect(r.series.errors.slice(100).every((e) => e === 0)).toBe(true);
  });

  it("hot-key: two more shards barely move the hottest share, and the cluster never recovers", () => {
    const p1 = zipfPopularity(20000, 1.2)[0];
    expect(p1).toBeGreaterThan(0.2);
    expect(p1).toBeLessThan(0.21);
    const ring = withStrategy("hot-key", "ring");
    const sh = ring.series.sharding.db;
    expect(sh.hottestShare[0]).toBeCloseTo(0.263, 3);
    expect(sh.hottestShare.at(-1)).toBeCloseTo(0.238, 3);
    expect(sh.live.at(-1)).toBe(10);
    expect(ring.series.nodes.db.rho[50]).toBeCloseTo(0.6, 12);
    expect(ring.series.nodes.db.rho.at(-1)).toBeCloseTo(0.48, 12);
    // Still failing at the end: 2400 x 0.238 > 500, and no placement beats 500 / p1 ≈ 2450 req/s.
    expect(ring.summary.lastUnhealthy).toBe(159);
    expect(500 / p1).toBeGreaterThan(2400);
    expect(500 / p1).toBeLessThan(2500);
    for (const st of ["mod", "rendezvous"] as const)
      expect(withStrategy("hot-key", st).summary.lastUnhealthy).toBe(159);
  });
});
