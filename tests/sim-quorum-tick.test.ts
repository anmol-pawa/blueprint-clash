// Leaderless store in the fluid tick model (ARCH §4, D3c2): the steady-state stale share against
// numerical integration of the D3c1 one-write formula and against a full Poisson-write simulation,
// node load (writes + R/L of reads), k-of-n latency from the nodes' queues, quorum loss under node
// outages, reply drops under overload, conservation, determinism and the preset's lesson.
import { describe, expect, it } from "vitest";
import { groupPopularity, zipfPopularity } from "@/lib/sim/cache";
import { cloneScenario, presetById } from "@/lib/sim/presets";
import { mmc } from "@/lib/sim/queueing";
import { binomialAtLeast, kOfNMean, staleRead } from "@/lib/sim/quorum";
import {
  keyStaleProbability,
  lateHoldersPmf,
  steadyStaleShare,
  validateQuorumStore,
  type QuorumStoreSpec,
} from "@/lib/sim/quorumStore";
import { Rng } from "@/lib/sim/rng";
import { runScenario } from "@/lib/sim/run";
import { Simulation, type TickResult } from "@/lib/sim/tick";
import { piecewiseRate, topologicalOrder, type RateStep, type Topology } from "@/lib/sim/topology";

const BASE: QuorumStoreSpec = { n: 3, r: 1, w: 1, readShare: 0.8, networkDelay: 0.02, keys: 2000, zipf: 1, outages: [] };
const db = (q: Partial<QuorumStoreSpec> = {}, servers = 4, serviceRate = 300, queueLimit = 2000): Topology => ({
  entry: "db",
  components: [{ id: "db", servers, serviceRate, queueLimit, timeout: 1, quorum: { ...BASE, ...q } }],
  edges: [],
});
const run = (t: Topology, steps: RateStep[], seconds: number): TickResult[] => new Simulation(t, piecewiseRate(steps)).run(seconds);
const qt = (x: TickResult) => x.nodes.db.quorum!;

describe("validation", () => {
  it("rejects bad specs and combinations", () => {
    expect(validateQuorumStore(BASE)).toEqual([]);
    expect(validateQuorumStore({ ...BASE, n: 0 })).not.toEqual([]);
    expect(validateQuorumStore({ ...BASE, r: 4, w: 0 })).toHaveLength(2);
    expect(validateQuorumStore({ ...BASE, readShare: 2, networkDelay: -1 })).toHaveLength(2);
    expect(validateQuorumStore({ ...BASE, keys: 0, zipf: 5 })).toHaveLength(2);
    expect(validateQuorumStore({ ...BASE, outages: [{ node: 3, at: 1 }] })).toHaveLength(1);
    expect(validateQuorumStore({ ...BASE, outages: [{ node: 0, at: 10, recoverAt: 5 }] })).toHaveLength(1);
    const t = db();
    t.components[0].sharding = { strategy: "mod", shards: 2, vnodes: 1, keys: 10, zipf: 0, migrationRate: 1, migrationCost: 0 };
    expect(() => topologicalOrder(t)).toThrow(/quorum store cannot be combined/);
  });
});

describe("steady-state stale share", () => {
  it("late holders are Beta-Binomial: a pmf that sums to 1 and has the right mean", () => {
    for (const m of [1, 2, 4, 7]) {
      for (const a of [0.01, 0.3, 1, 5]) {
        const pmf = lateHoldersPmf(m, a);
        expect(pmf.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 12);
        // E[b] = m · E[1 − U], U ~ Beta(a, 1): E[U] = a / (a + 1).
        const mean = pmf.reduce((acc, p, b) => acc + p * b, 0);
        expect(mean).toBeCloseTo(m / (a + 1), 12);
      }
    }
  });

  it("equals the D3c1 one-write formula averaged over an Exp(s) time since the ack (all N ≤ 5)", () => {
    // E[f(T)], T ~ Exp(s), equals ∫_0^1 f(−ln x / s) dx: a bounded integrand, midpoint rule.
    const steps = 40_000;
    let cases = 0;
    for (let n = 1; n <= 5; n++) {
      for (let r = 1; r <= n; r++) {
        for (let w = 1; w <= n; w++) {
          for (const [s, lambda] of [
            [1, 50],
            [10, 20],
            [30, 10],
          ]) {
            let integral = 0;
            for (let i = 0; i < steps; i++) {
              const x = (i + 0.5) / steps;
              integral += staleRead({ n, r, w, propagationRate: lambda, t: -Math.log(x) / s }).stale;
            }
            integral /= steps;
            expect(keyStaleProbability(n, r, w, s, lambda)).toBeCloseTo(integral, 6);
            cases++;
          }
        }
      }
    }
    expect(cases).toBe(165);
  });

  it("is zero when R + W > L, and tends to the at-ack value when writes are much faster than propagation", () => {
    expect(keyStaleProbability(3, 2, 2, 50, 10)).toBe(0);
    expect(keyStaleProbability(5, 3, 3, 50, 10)).toBe(0);
    expect(keyStaleProbability(3, 1, 1, 1e12, 1)).toBeCloseTo(staleRead({ n: 3, r: 1, w: 1, propagationRate: 1, t: 0 }).stale, 6);
    expect(keyStaleProbability(3, 1, 1, 1e-9, 1)).toBeCloseTo(0, 6);
  });

  it("is close to a full simulation of Poisson writes with reordering (the Exp(s) approximation)", () => {
    // One key, writes Poisson(s), each replica gets each write after Exp(λ); a write is acked at
    // its W-th arrival. A read at a random time asks R of L replicas and returns the newest version
    // they hold; it is stale when that is older than the newest acked write.
    const check = (live: number, r: number, w: number, s: number, lambda: number, seed: number) => {
      const rng = new Rng(seed);
      const horizon = 4000 / s;
      const writes: { t: number; arrive: number[]; ack: number }[] = [];
      for (let t = rng.exp(s); t < horizon; t += rng.exp(s)) {
        const arrive = Array.from({ length: live }, () => t + rng.exp(lambda));
        const ack = [...arrive].sort((a, b) => a - b)[w - 1];
        writes.push({ t, arrive, ack });
      }
      let reads = 0;
      let stale = 0;
      for (let k = 0; k < 60_000; k++) {
        const at = horizon * (0.05 + 0.95 * rng.next());
        let newestAcked = -1;
        for (let v = 0; v < writes.length && writes[v].t <= at; v++) if (writes[v].ack <= at) newestAcked = v;
        if (newestAcked < 0) continue;
        const pool = Array.from({ length: live }, (_, i) => i);
        for (let i = 0; i < r; i++) {
          const j = i + Math.floor(rng.next() * (live - i));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        let seen = -1;
        for (const rep of pool.slice(0, r)) {
          for (let v = writes.length - 1; v > seen; v--) {
            if (writes[v].arrive[rep] <= at) {
              seen = v;
              break;
            }
          }
        }
        reads++;
        if (seen < newestAcked) stale++;
      }
      return { observed: stale / reads, model: keyStaleProbability(live, r, w, s, lambda), reads };
    };
    for (const [live, r, w, s, lambda] of [
      [3, 1, 1, 2, 20],
      [3, 1, 1, 5, 10],
      [5, 2, 2, 5, 20],
      [5, 1, 3, 3, 10],
    ]) {
      const { observed, model, reads } = check(live, r, w, s, lambda, 11);
      const sd = Math.sqrt((model * (1 - model)) / reads);
      // Reordered writes make the model slightly pessimistic; the gap stays within 4σ + 8 % of the value.
      expect(Math.abs(observed - model)).toBeLessThan(4 * sd + 0.08 * model);
    }
  });
});

describe("in the tick model", () => {
  it("offers each live node writes + R/L of reads, and latency is the k-of-n wait on the node's response", () => {
    for (const [r, w] of [
      [1, 1],
      [2, 2],
      [1, 3],
      [3, 1],
    ]) {
      const ticks = run(db({ r, w }), [{ from: 0, rate: 1000 }], 5);
      const q = qt(ticks[4]);
      expect(q.perNode).toBeCloseTo(200 + (800 * r) / 3, 9);
      const response = mmc(4, q.perNode, 300).meanResponse;
      expect(q.replicaDelay).toBeCloseTo(response + 0.02, 12);
      expect(q.readLatency).toBeCloseTo(kOfNMean(r, r, 1 / q.replicaDelay), 12);
      expect(q.writeLatency).toBeCloseTo(kOfNMean(3, w, 1 / q.replicaDelay), 12);
      expect(ticks[4].nodes.db.rho).toBeCloseTo(q.perNode / 1200, 12);
      expect(q.readSuccess).toBe(1);
      expect(q.writeSuccess).toBe(1);
    }
  });

  it("stale share equals the closed form at this tick's ack rate and replica delay, and is zero when R + W > N", () => {
    const pop = groupPopularity(zipfPopularity(BASE.keys, BASE.zipf), 0.001);
    const q = qt(run(db(), [{ from: 0, rate: 1000 }], 3)[2]);
    expect(q.staleShare).toBeGreaterThan(0.01);
    expect(q.staleShare).toBeCloseTo(steadyStaleShare(pop, 3, 1, 1, 200, 1 / q.replicaDelay), 12);
    expect(q.staleReads).toBeCloseTo(q.readsServed * q.staleShare, 9);
    for (const [r, w] of [
      [2, 2],
      [1, 3],
      [3, 1],
    ]) {
      for (const tick of run(db({ r, w }), [{ from: 0, rate: 1000 }], 3)) expect(qt(tick).staleShare).toBe(0);
    }
    // A longer network delay leaves writes outside the ack set longer: more stale reads.
    const far = qt(run(db({ networkDelay: 0.1 }), [{ from: 0, rate: 1000 }], 3)[2]);
    expect(far.staleShare).toBeGreaterThan(2 * q.staleShare);
  });

  it("fails writes below W live nodes and reads below R, and recovers when nodes return", () => {
    const outages = [
      { node: 0, at: 10, recoverAt: 20 },
      { node: 1, at: 15, recoverAt: 18 },
    ];
    const strictWrite = run(db({ r: 1, w: 3, outages }), [{ from: 0, rate: 600 }], 25);
    for (const tick of strictWrite) {
      const q = qt(tick);
      const down = tick.t >= 10 && tick.t < 20;
      expect(q.live).toBe(tick.t >= 15 && tick.t < 18 ? 1 : down ? 2 : 3);
      expect(q.writeSuccess).toBe(down ? 0 : 1);
      expect(q.readSuccess).toBe(1);
      expect(q.failedWrites).toBeCloseTo(down ? 120 : 0, 9);
    }
    const majority = run(db({ r: 2, w: 2, outages }), [{ from: 0, rate: 600 }], 25);
    for (const tick of majority) {
      const q = qt(tick);
      const lost = tick.t >= 15 && tick.t < 18;
      expect(q.readSuccess).toBe(lost ? 0 : 1);
      expect(q.writeSuccess).toBe(lost ? 0 : 1);
      // With one node down the other two carry every write and every read twice over two nodes.
      if (tick.t >= 10 && tick.t < 15) expect(q.perNode).toBeCloseTo(120 + 480, 9);
      // No quorum: the coordinator rejects at once, so the last node carries nothing.
      if (lost) expect(q.perNode).toBe(0);
    }
  });

  it("an overloaded node fails a write when fewer than W reply and a read when any of R fails", () => {
    // 3 nodes of 100 req/s; R = W = 1 at 400 req/s offers each node 80 + 320/3 ≈ 187: overloaded.
    for (const [r, w] of [
      [1, 1],
      [1, 3],
      [3, 1],
    ]) {
      const ticks = run(db({ r, w }, 1, 100, 0), [{ from: 0, rate: 400 }], 4);
      const tick = ticks[3];
      const q = qt(tick);
      const node = tick.nodes.db.instances![0];
      const drop = node.dropped / node.arrivals;
      expect(drop).toBeGreaterThan(0.2);
      expect(q.writeSuccess).toBeCloseTo(binomialAtLeast(3, w, 1 - drop), 12);
      expect(q.readSuccess).toBeCloseTo((1 - drop) ** r, 12);
    }
    const one = qt(run(db({ r: 1, w: 1 }, 1, 100, 0), [{ from: 0, rate: 400 }], 4)[3]);
    const all = qt(run(db({ r: 1, w: 3 }, 1, 100, 0), [{ from: 0, rate: 400 }], 4)[3]);
    expect(one.writeSuccess).toBeGreaterThan(0.85);
    expect(all.writeSuccess).toBeLessThan(0.25);
  });

  it("conserves operations every tick and is deterministic", () => {
    const outages = [{ node: 2, at: 5, recoverAt: 12 }];
    const a = run(db({ r: 2, w: 2, outages }, 2, 150, 100), [{ from: 0, rate: 500 }, { from: 8, rate: 900 }], 20);
    const b = run(db({ r: 2, w: 2, outages }, 2, 150, 100), [{ from: 0, rate: 500 }, { from: 8, rate: 900 }], 20);
    expect(b).toEqual(a);
    for (const tick of a) {
      const n = tick.nodes.db;
      const q = n.quorum!;
      expect(n.served + n.dropped).toBeCloseTo(n.arrivals, 9);
      expect(q.reads + q.writes).toBeCloseTo(n.arrivals, 9);
      expect(q.failedReads + q.failedWrites).toBeCloseTo(n.dropped, 9);
      expect(tick.goodput + tick.errors).toBeCloseTo(tick.offered, 9);
    }
  });
});

describe("the quorum preset", () => {
  const variant = (r: number, w: number) => {
    const s = cloneScenario(presetById("quorum")!);
    const q = s.topology.components.find((c) => c.quorum)!.quorum!;
    q.r = r;
    q.w = w;
    return runScenario(s).summary;
  };

  it("R = W = 2: never stale, 15 s with no quorum when two of three are down", () => {
    const s = variant(2, 2);
    expect(s.quorum!.staleShare).toBe(0);
    expect(s.quorum!.readOutageSeconds).toBe(15);
    expect(s.quorum!.writeOutageSeconds).toBe(15);
    expect(s.successRatio).toBeCloseTo(1 - 15 / 180, 9);
    expect(s.quorum!.meanReadMs).toBeCloseTo(37.5, 0);
    expect(s.quorum!.meanWriteMs).toBeCloseTo(27.8, 0);
  });

  it("R = W = 1: nothing fails, faster reads, about 6 % stale", () => {
    const s = variant(1, 1);
    expect(s.successRatio).toBeCloseTo(1, 9);
    expect(s.quorum!.staleShare).toBeGreaterThan(0.055);
    expect(s.quorum!.staleShare).toBeLessThan(0.065);
    expect(s.quorum!.meanReadMs).toBeCloseTo(23.8, 0);
  });

  it("R = 1, W = 3 fails writes for the whole outage; R = 3, W = 1 fails reads instead", () => {
    const fresh = variant(1, 3);
    expect(fresh.quorum!.writeOutageSeconds).toBe(80);
    expect(fresh.quorum!.readOutageSeconds).toBe(0);
    expect(fresh.quorum!.staleShare).toBe(0);
    const reads = variant(3, 1);
    expect(reads.quorum!.readOutageSeconds).toBe(80);
    expect(reads.quorum!.writeOutageSeconds).toBe(0);
  });
});
