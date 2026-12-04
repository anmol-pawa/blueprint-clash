// Runs a scenario through the fluid tick model and flattens the result into chart series plus a
// summary. Pure: the playground calls it inside a Web Worker, tests call it directly.
import type { Scenario } from "./presets";
import { Simulation, edgeKey } from "./tick";
import { shardSlots } from "./shardSet";
import { piecewiseRate } from "./topology";

/** Errors below this share of the offered load in a tick count as "healthy" for the summary. */
export const HEALTHY_ERROR_SHARE = 0.01;

export interface ScenarioSeries {
  t: number[];
  offered: number[];
  goodput: number[];
  errors: number[];
  /** Sum of every component's backlog at the end of the tick. */
  backlog: number[];
  /** Mean end-to-end latency, milliseconds. */
  latencyMs: number[];
  /** Per component: utilisation ρ (offered / capacity) and backlog. */
  nodes: Record<string, { rho: number[]; backlog: number[] }>;
  /** Per cached edge ("from->to"): hit ratio per tick. */
  cacheHit: Record<string, number[]>;
  /** Per load-balanced component: each instance's utilisation per tick (instanceRho[id][i][t]). */
  instanceRho: Record<string, number[][]>;
  /**
   * Per autoscaled component: instances paid for (booting included), capacity in warm-instance
   * units, and the instances the offered load needs at the target utilisation (arrivals / (one
   * instance's capacity x target)), which shows the scaler's lag.
   */
  scaling: Record<string, { instances: number[]; effective: number[]; needed: number[] }>;
  /**
   * Per replicated component (D2d2): mean and p95 replication lag (ms), the stale share of replica
   * reads, the apply backlog (writes shipped but not applied) and the replicas serving reads.
   */
  replication: Record<string, { lagMs: number[]; p95LagMs: number[]; staleShare: number[]; applyBacklog: number[]; serving: number[] }>;
  /**
   * Per sharded component (D3b): the hottest shard's load share against a fair share (1 / live
   * shards), the live shard count and the keys still to copy in a rebalance. Per-shard utilisation
   * goes in `instanceRho` (one line per shard slot).
   */
  sharding: Record<string, { hottestShare: number[]; fairShare: number[]; live: number[]; remaining: number[] }>;
  /**
   * Per leaderless store (D3c2): live nodes, the stale share of successful reads, mean read and write
   * latency (ms, the k-of-n wait) and failed reads and writes per second. Per-node utilisation goes
   * in `instanceRho`.
   */
  quorum: Record<string, { live: number[]; staleShare: number[]; readMs: number[]; writeMs: number[]; failedReads: number[]; failedWrites: number[] }>;
}

/** Totals over every leaderless store, or null without one. */
export interface QuorumSummary {
  /** Expected stale reads, and their share of successful reads. */
  staleReads: number;
  staleShare: number;
  readsServed: number;
  failedReads: number;
  failedWrites: number;
  /** Seconds with fewer than R (W) live nodes: every read (write) fails. */
  readOutageSeconds: number;
  writeOutageSeconds: number;
  /** Request-weighted mean read and write latency (ms), and the worst write p95 seen. */
  meanReadMs: number;
  meanWriteMs: number;
  peakWriteP95Ms: number;
}

/** Totals over every sharded component, or null without one. */
export interface ShardingSummary {
  /** Largest hottest-shard share × live shards seen (1 = perfectly even). */
  peakImbalance: number;
  /** Seconds spent rebalancing, and keys copied. */
  rebalanceSeconds: number;
  keysMoved: number;
}

/** Totals over every replicated component, or null without one. */
export interface ReplicationSummary {
  /** Expected stale replica reads, and their share of all replica reads served. */
  staleReads: number;
  staleShare: number;
  replicaReads: number;
  /** Expected acknowledged writes lost to primary crashes (async replication). */
  lostWrites: number;
  /** Seconds with no writable primary, and the writes and pinned reads failed during them. */
  writeOutageSeconds: number;
  outageFailures: number;
  peakLagMs: number;
}

export interface ScenarioSummary {
  offered: number;
  goodput: number;
  /** goodput / offered over the whole run (1 when nothing was offered). */
  successRatio: number;
  peakBacklog: number;
  peakLatencyMs: number;
  /** Component with the highest peak utilisation (pool ρ behind a balancer), and that peak. */
  hottest: { id: string; rho: number };
  /** Instance with the highest peak utilisation across every balancer, or null without one. */
  hottestInstance: { id: string; index: number; rho: number } | null;
  /** Instance-seconds paid for across every autoscaled component (the cost side), or null without one. */
  instanceSeconds: number | null;
  replication: ReplicationSummary | null;
  sharding: ShardingSummary | null;
  quorum: QuorumSummary | null;
  /** Ticks in which more than HEALTHY_ERROR_SHARE of the offered load failed. */
  unhealthyTicks: number;
  /** Last unhealthy tick, or null when every tick was healthy. */
  lastUnhealthy: number | null;
}

export interface ScenarioRun {
  series: ScenarioSeries;
  summary: ScenarioSummary;
}

export function runScenario(scenario: Scenario): ScenarioRun {
  const sim = new Simulation(scenario.topology, piecewiseRate(scenario.traffic));
  const ids = scenario.topology.components.map((c) => c.id);
  const series: ScenarioSeries = {
    t: [],
    offered: [],
    goodput: [],
    errors: [],
    backlog: [],
    latencyMs: [],
    nodes: Object.fromEntries(ids.map((id) => [id, { rho: [], backlog: [] }])),
    cacheHit: Object.fromEntries(scenario.topology.edges.filter((e) => e.cache).map((e) => [edgeKey(e), []])),
    instanceRho: Object.fromEntries([
      ...scenario.topology.components.filter((c) => c.balancer).map((c) => [c.id, (c.balancer?.instances ?? []).map(() => [] as number[])]),
      ...scenario.topology.components.filter((c) => c.sharding).map((c) => [c.id, Array.from({ length: c.sharding ? shardSlots(c.sharding) : 0 }, () => [] as number[])]),
      ...scenario.topology.components.filter((c) => c.quorum).map((c) => [c.id, Array.from({ length: c.quorum?.n ?? 0 }, () => [] as number[])]),
    ]),
    scaling: Object.fromEntries(
      scenario.topology.components.filter((c) => c.autoscale).map((c) => [c.id, { instances: [], effective: [], needed: [] }]),
    ),
    replication: Object.fromEntries(
      scenario.topology.components
        .filter((c) => c.replication)
        .map((c) => [c.id, { lagMs: [], p95LagMs: [], staleShare: [], applyBacklog: [], serving: [] }]),
    ),
    sharding: Object.fromEntries(
      scenario.topology.components.filter((c) => c.sharding).map((c) => [c.id, { hottestShare: [], fairShare: [], live: [], remaining: [] }]),
    ),
    quorum: Object.fromEntries(
      scenario.topology.components
        .filter((c) => c.quorum)
        .map((c) => [c.id, { live: [], staleShare: [], readMs: [], writeMs: [], failedReads: [], failedWrites: [] }]),
    ),
  };
  const quorumStores = scenario.topology.components.filter((c) => c.quorum);
  const quorum: QuorumSummary | null =
    quorumStores.length > 0
      ? { staleReads: 0, staleShare: 0, readsServed: 0, failedReads: 0, failedWrites: 0, readOutageSeconds: 0, writeOutageSeconds: 0, meanReadMs: 0, meanWriteMs: 0, peakWriteP95Ms: 0 }
      : null;
  let readWeight = 0;
  let writeWeight = 0;
  const sharded = scenario.topology.components.filter((c) => c.sharding);
  const sharding: ShardingSummary | null = sharded.length > 0 ? { peakImbalance: 0, rebalanceSeconds: 0, keysMoved: 0 } : null;
  const replicated = scenario.topology.components.filter((c) => c.replication);
  const replication: ReplicationSummary | null =
    replicated.length > 0
      ? { staleReads: 0, staleShare: 0, replicaReads: 0, lostWrites: 0, writeOutageSeconds: 0, outageFailures: 0, peakLagMs: 0 }
      : null;
  const scaled = scenario.topology.components.filter((c) => c.autoscale);
  let instanceSeconds: number | null = scaled.length > 0 ? 0 : null;
  let hottestInstance: ScenarioSummary["hottestInstance"] = null;
  let offered = 0;
  let goodput = 0;
  let peakBacklog = 0;
  let peakLatencyMs = 0;
  let unhealthyTicks = 0;
  let lastUnhealthy: number | null = null;
  const hottest = { id: ids[0] ?? "", rho: 0 };

  for (const tick of sim.run(scenario.seconds)) {
    let backlog = 0;
    for (const id of ids) {
      const n = tick.nodes[id];
      backlog += n.backlog;
      series.nodes[id].rho.push(n.rho);
      series.nodes[id].backlog.push(n.backlog);
      if (n.rho > hottest.rho) Object.assign(hottest, { id, rho: n.rho });
    }
    for (const [key, hits] of Object.entries(series.cacheHit)) hits.push(tick.cacheHit[key] ?? 0);
    for (const [id, perInstance] of Object.entries(series.instanceRho)) {
      (tick.nodes[id].instances ?? []).forEach((inst, index) => {
        perInstance[index].push(inst.rho);
        if (!hottestInstance || inst.rho > hottestInstance.rho) hottestInstance = { id, index, rho: inst.rho };
      });
    }
    for (const c of scaled) {
      const node = tick.nodes[c.id];
      const fleet = node.scaling;
      const out = series.scaling[c.id];
      out.instances.push(fleet?.instances ?? 0);
      out.effective.push(fleet?.effective ?? 0);
      out.needed.push(node.arrivals / (c.servers * c.serviceRate * (c.autoscale?.target ?? 1)));
      instanceSeconds = (instanceSeconds ?? 0) + (fleet?.instances ?? 0);
    }
    for (const c of replicated) {
      const r = tick.nodes[c.id].replication;
      const out = series.replication[c.id];
      if (!r || !replication) continue;
      out.lagMs.push(r.meanLag * 1000);
      out.p95LagMs.push(r.p95Lag * 1000);
      out.staleShare.push(r.staleShare);
      out.applyBacklog.push(r.applyBacklog);
      out.serving.push(r.serving);
      replication.staleReads += r.staleReads;
      replication.replicaReads += r.replicaServed;
      replication.lostWrites += r.lostWrites;
      replication.outageFailures += r.outageFailures;
      if (r.phase !== "ok") replication.writeOutageSeconds += 1;
      replication.peakLagMs = Math.max(replication.peakLagMs, r.meanLag * 1000);
    }
    for (const c of sharded) {
      const st = tick.nodes[c.id].sharding;
      const out = series.sharding[c.id];
      if (!st || !sharding) continue;
      out.hottestShare.push(st.hottestShare);
      out.fairShare.push(1 / st.live);
      out.live.push(st.live);
      out.remaining.push(st.remaining);
      sharding.peakImbalance = Math.max(sharding.peakImbalance, st.hottestShare * st.live);
      if (st.rebalancing) sharding.rebalanceSeconds += 1;
      sharding.keysMoved += st.movedThisTick;
    }
    for (const c of quorumStores) {
      const q = tick.nodes[c.id].quorum;
      const out = series.quorum[c.id];
      if (!q || !quorum || !c.quorum) continue;
      out.live.push(q.live);
      out.staleShare.push(q.staleShare);
      out.readMs.push(q.readLatency * 1000);
      out.writeMs.push(q.writeLatency * 1000);
      out.failedReads.push(q.failedReads);
      out.failedWrites.push(q.failedWrites);
      quorum.staleReads += q.staleReads;
      quorum.readsServed += q.readsServed;
      quorum.failedReads += q.failedReads;
      quorum.failedWrites += q.failedWrites;
      if (q.live < c.quorum.r) quorum.readOutageSeconds += 1;
      if (q.live < c.quorum.w) quorum.writeOutageSeconds += 1;
      quorum.meanReadMs += q.readsServed * q.readLatency * 1000;
      readWeight += q.readsServed;
      const acked = q.writes - q.failedWrites;
      quorum.meanWriteMs += acked * q.writeLatency * 1000;
      writeWeight += acked;
      if (q.writes > 0) quorum.peakWriteP95Ms = Math.max(quorum.peakWriteP95Ms, q.writeP95 * 1000);
    }
    const latencyMs = tick.meanLatency * 1000;
    series.t.push(tick.t);
    series.offered.push(tick.offered);
    series.goodput.push(tick.goodput);
    series.errors.push(tick.errors);
    series.backlog.push(backlog);
    series.latencyMs.push(latencyMs);
    offered += tick.offered;
    goodput += tick.goodput;
    peakBacklog = Math.max(peakBacklog, backlog);
    peakLatencyMs = Math.max(peakLatencyMs, latencyMs);
    if (tick.errors > HEALTHY_ERROR_SHARE * tick.offered) {
      unhealthyTicks += 1;
      lastUnhealthy = tick.t;
    }
  }
  return {
    series,
    summary: {
      offered,
      goodput,
      successRatio: offered > 0 ? goodput / offered : 1,
      peakBacklog,
      peakLatencyMs,
      hottest,
      hottestInstance,
      instanceSeconds,
      replication: replication && { ...replication, staleShare: replication.replicaReads > 0 ? replication.staleReads / replication.replicaReads : 0 },
      sharding,
      quorum: quorum && {
        ...quorum,
        staleShare: quorum.readsServed > 0 ? quorum.staleReads / quorum.readsServed : 0,
        meanReadMs: readWeight > 0 ? quorum.meanReadMs / readWeight : 0,
        meanWriteMs: writeWeight > 0 ? quorum.meanWriteMs / writeWeight : 0,
      },
      unhealthyTicks,
      lastUnhealthy,
    },
  };
}
