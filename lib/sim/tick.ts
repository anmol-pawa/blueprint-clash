// Fluid tick model (ARCH §4). One tick = one simulated second. Each component is an M/M/c queue
// whose backlog is carried between ticks; retries feed amplified load back into the graph with
// a one-tick lag, so retry storms emerge instead of being scripted. Deterministic (no randomness).
import { Autoscaler, type ScalingTick } from "./autoscale";
import { balancerShares, estimateBalancer, type InstanceSpec } from "./balancer";
import { CacheModel } from "./cache";
import { CdnTier, type CdnTick } from "./cdnTier";
import { mmc, waitQuantile } from "./queueing";
import { QueueBroker, type QueueTick } from "./queueBroker";
import { QuorumStore, readSuccessAt, steadyStaleShare, waitFor, writeSuccessAt, type QuorumTick } from "./quorumStore";
import { lagAt, ReplicaSet, staleShareAt, type ReplicaTick } from "./replicaSet";
import { RateLimitGate, type RateLimitTick } from "./rateLimitGate";
import { ShardSet, type ShardTick } from "./shardSet";
import { poolOf, topologicalOrder, type ComponentSpec, type EdgeSpec, type Topology } from "./topology";

/** Above this utilisation the analytic M/M/c latency is replaced by backlog drain time. */
export const SATURATION_RHO = 0.95;

/** One instance of a load-balanced pool in one tick (D2b2). */
export interface InstanceTick {
  arrivals: number;
  served: number;
  dropped: number;
  backlog: number;
  /** This instance's utilisation: arrivals / its capacity. */
  rho: number;
  meanLatency: number;
}

export interface NodeTick {
  /** Requests that arrived this tick (including retries). */
  arrivals: number;
  served: number;
  /** Rejected (queue full) or abandoned (waited past the timeout) this tick. */
  dropped: number;
  /** Requests still waiting at the end of the tick. */
  backlog: number;
  /** Offered utilisation of the whole component: arrivals / total capacity (pool ρ behind a balancer). */
  rho: number;
  /** Mean time in this component (queue plus service), seconds; request-weighted over instances. */
  meanLatency: number;
  /**
   * 95th-percentile time in this component, seconds. Behind a balancer this is the worst
   * instance's p95, an upper bound on the pool's (a mixture's quantile never exceeds the largest).
   */
  p95Latency: number;
  /** Per instance, for components with a balancer; per shard slot for a sharded store; per node for a quorum store. */
  instances?: InstanceTick[];
  /** Fleet size during this tick, only for autoscaled components. */
  scaling?: ScalingTick;
  /** Read/write split, lag, stale reads and failover, only for replicated components (D2d2). */
  replication?: ReplicaTick;
  /** Shard shares, the hottest shard and any rebalance in progress, only for sharded stores (D3b). */
  sharding?: ShardTick;
  /** Live nodes, quorum success, stale reads and k-of-n latency, only for leaderless stores (D3c2). */
  quorum?: QuorumTick;
  /** Publishes, deliveries, retries, the DLQ and message age, only for message queues (D3d2). */
  queue?: QueueTick;
  /**
   * The rate limiter in front of the component (D3e3a). When set, `arrivals` counts everything that
   * reached the limiter, `dropped` includes its rejections and `rho` is the admitted load's
   * utilisation.
   */
  rateLimit?: RateLimitTick;
  /**
   * Edge hit ratios by region, the shield and the origin share, only for CDNs (D3e3b). `meanLatency`
   * includes the edge-to-shield round trip of edge misses; the origin fetch is on the outgoing edges.
   */
  cdn?: CdnTick;
  /** Probability that a request reaching this component fails, here or further down. */
  failure: number;
}

export interface TickResult {
  t: number;
  /** Client requests per second offered at the entry. */
  offered: number;
  goodput: number;
  errors: number;
  /** Mean end-to-end latency of requests that reach the entry, seconds (retry delay not included). */
  meanLatency: number;
  nodes: Record<string, NodeTick>;
  /** Hit ratio this tick of every cached edge, keyed "from->to". */
  cacheHit: Record<string, number>;
}

export const edgeKey = (e: Pick<EdgeSpec, "from" | "to">): string => `${e.from}->${e.to}`;

/** Attempts per call when each attempt fails with probability f and up to r retries follow. */
export function attemptsPerCall(f: number, retries: number): number {
  let sum = 0;
  let p = 1;
  for (let k = 0; k <= retries; k++) {
    sum += p;
    p *= f;
  }
  return sum;
}

export class Simulation {
  private readonly order: string[];
  private readonly spec = new Map<string, ComponentSpec>();
  private readonly outgoing = new Map<string, EdgeSpec[]>();
  /** Per component, the backlog of each instance (one entry without a balancer). */
  private readonly backlog = new Map<string, number[]>();
  private readonly lastFailure = new Map<string, number>();
  private readonly caches = new Map<EdgeSpec, CacheModel>();
  private readonly scalers = new Map<string, Autoscaler>();
  private readonly replicaSets = new Map<string, ReplicaSet>();
  private readonly shardSets = new Map<string, ShardSet>();
  private readonly quorumStores = new Map<string, QuorumStore>();
  private readonly brokers = new Map<string, QueueBroker>();
  private readonly limiters = new Map<string, RateLimitGate>();
  private readonly cdns = new Map<string, CdnTier>();
  private time = 0;

  constructor(
    private readonly topology: Topology,
    private readonly rate: (t: number) => number,
  ) {
    this.order = topologicalOrder(topology);
    for (const c of topology.components) {
      this.spec.set(c.id, c);
      this.outgoing.set(c.id, []);
      this.backlog.set(c.id, poolOf(c).map(() => 0));
      this.lastFailure.set(c.id, 0);
      if (c.autoscale) this.scalers.set(c.id, new Autoscaler(c.autoscale));
      if (c.replication) this.replicaSets.set(c.id, new ReplicaSet(c.replication));
      if (c.quorum) this.quorumStores.set(c.id, new QuorumStore(c.quorum));
      if (c.queue) this.brokers.set(c.id, new QueueBroker(c.queue));
      if (c.rateLimit) this.limiters.set(c.id, new RateLimitGate(c.rateLimit));
      if (c.cdn) this.cdns.set(c.id, new CdnTier(c.cdn));
      if (c.sharding) {
        const set = new ShardSet(c.sharding);
        this.shardSets.set(c.id, set);
        this.backlog.set(c.id, new Array<number>(set.slots).fill(0));
      }
    }
    for (const e of topology.edges) {
      this.outgoing.get(e.from)?.push(e);
      if (e.cache) this.caches.set(e, new CacheModel(e.cache));
    }
  }

  step(): TickResult {
    const offered = Math.max(0, this.rate(this.time));
    const arrivals = new Map<string, number>(this.order.map((id) => [id, 0]));
    arrivals.set(this.topology.entry, offered);
    const nodes: Record<string, NodeTick> = {};
    const response = new Map<string, number>();
    const weight = new Map<EdgeSpec, number>();
    const cacheHit: Record<string, number> = {};

    // Forward pass: load flows from callers to callees.
    for (const id of this.order) {
      const c = this.spec.get(id) as ComponentSpec;
      const arrive = arrivals.get(id) ?? 0;
      const gate = this.limiters.get(id)?.tick(this.time, arrive);
      const { node, served } = this.serve(c, gate ? gate.admitted : arrive);
      if (gate) applyGate(node, gate);
      const cdn = this.cdns.get(id);
      if (cdn) {
        node.cdn = cdn.tick(this.time, served);
        // Edge misses go to the shield and back before anything else happens.
        if (cdn.spec.shield) {
          const missRoundTrip = (1 - node.cdn.edgeHitRatio) * 2 * cdn.spec.shieldLatency;
          node.meanLatency += missRoundTrip;
          // Once more than 5 % of requests miss the edge, the 95th percentile request is a miss.
          node.p95Latency += node.cdn.edgeHitRatio < 0.95 ? 2 * cdn.spec.shieldLatency : 0;
        }
      }
      response.set(id, node.meanLatency);
      nodes[id] = node;
      for (const e of this.outgoing.get(id) ?? []) {
        const cache = this.caches.get(e);
        let w = e.weight;
        if (node.cdn) w *= node.cdn.originShare;
        if (cache) {
          const hit = cache.tick(this.time, served * e.weight);
          cacheHit[edgeKey(e)] = hit;
          w *= 1 - hit;
        }
        weight.set(e, w);
        const attempts = attemptsPerCall(this.lastFailure.get(e.to) ?? 0, e.retries);
        arrivals.set(e.to, (arrivals.get(e.to) ?? 0) + served * w * attempts);
      }
    }

    // Backward pass: a request succeeds if this component and every call it makes succeed.
    const success = new Map<string, number>();
    const latency = new Map<string, number>();
    for (const id of [...this.order].reverse()) {
      const node = nodes[id];
      let s = 1 - node.failure;
      let l = response.get(id) ?? 0;
      // A queue answers its producer once the message is stored: its consumers' calls neither fail
      // nor slow the publish (their failures come back as consumer retries next tick instead).
      const decoupled = this.brokers.has(id);
      for (const e of decoupled ? [] : (this.outgoing.get(id) ?? [])) {
        const child = success.get(e.to) ?? 1;
        const callSuccess = 1 - Math.pow(1 - child, e.retries + 1);
        const w = weight.get(e) ?? e.weight;
        s *= 1 - w + w * callSuccess;
        l += w * (2 * e.latency + (latency.get(e.to) ?? 0));
      }
      success.set(id, s);
      latency.set(id, l);
      node.failure = 1 - s;
    }
    for (const id of this.order) this.lastFailure.set(id, nodes[id].failure);

    const entry = this.topology.entry;
    const goodput = offered * (success.get(entry) ?? 1);
    const result: TickResult = {
      t: this.time,
      offered,
      goodput,
      errors: offered - goodput,
      meanLatency: latency.get(entry) ?? 0,
      nodes,
      cacheHit,
    };
    this.time += 1;
    return result;
  }

  /**
   * Serves one tick of arrivals at a component. Each instance is its own M/M/k queue with a
   * carried backlog; a balancer splits arrivals by fixed shares (round robin, weighted, random) or
   * in proportion to capacity (least connections and power of two, which steer work to whoever
   * drains fastest; an approximation that is slightly kind to a slow instance, see ARCH §4).
   */
  private serve(c: ComponentSpec, arrive: number): { node: NodeTick; served: number } {
    const replicaSet = this.replicaSets.get(c.id);
    if (replicaSet) return this.serveReplicated(c, replicaSet, arrive);
    const shardSet = this.shardSets.get(c.id);
    if (shardSet) return this.serveSharded(c, shardSet, arrive);
    const quorum = this.quorumStores.get(c.id);
    if (quorum) return this.serveQuorum(c, quorum, arrive);
    const broker = this.brokers.get(c.id);
    if (broker) return this.serveQueue(c, broker, arrive);
    const scaler = this.scalers.get(c.id);
    // An autoscaled fleet is one ideally balanced queue whose capacity is the warm-instance
    // equivalent this tick (warming instances count fractionally), spread over every serving server.
    let pool = poolOf(c);
    if (scaler) {
      const serving = Math.max(1, scaler.serving(this.time));
      const effective = scaler.effective(this.time);
      pool = [{ servers: c.servers * serving, serviceRate: (c.serviceRate * effective) / serving }];
    }
    const backlogs = this.backlog.get(c.id) as number[];
    const shares = c.balancer ? balancerShares(c.balancer.algorithm, pool) : [1];
    // Latency below saturation: the balancer model when there is a pool, plain M/M/c otherwise.
    const estimate = c.balancer && pool.length > 1 && arrive > 0 ? estimateBalancer(c.balancer.algorithm, pool, arrive) : null;
    const instances: InstanceTick[] = [];
    let served = 0;
    let dropped = 0;
    let backlog = 0;
    let capacity = 0;
    let meanLatency = 0;
    let p95 = 0;
    pool.forEach((inst: InstanceSpec, i) => {
      const a = arrive * shares[i];
      const out = serveInstance(c, inst, a, backlogs, i, estimate?.instances[i].meanResponse);
      instances.push(out.tick);
      served += out.tick.served;
      dropped += out.tick.dropped;
      backlog += out.tick.backlog;
      capacity += inst.servers * inst.serviceRate;
      meanLatency += shares[i] * out.tick.meanLatency;
      if (shares[i] > 0) p95 = Math.max(p95, out.p95);
    });
    const ownFailure = arrive > 0 ? Math.min(1, dropped / arrive) : dropped > 0 ? 1 : 0;
    const node: NodeTick = { arrivals: arrive, served, dropped, backlog, rho: arrive / capacity, meanLatency, p95Latency: p95, failure: ownFailure };
    if (c.balancer) node.instances = instances;
    if (scaler) node.scaling = scaler.observe(this.time, served, c.servers * c.serviceRate);
    return { node, served };
  }

  /**
   * A primary and its read replicas (D2d2, see lib/sim/replicaSet.ts). Writes and pinned reads go to
   * the primary; the primary's committed writes feed the replicas' apply thread, which takes its share
   * of each replica's capacity before the replica serves reads. During a failover there is no
   * writable primary: writes and pinned reads fail, and the requests queued on the dead primary are lost.
   */
  private serveReplicated(c: ComponentSpec, set: ReplicaSet, arrive: number): { node: NodeTick; served: number } {
    const spec = set.spec;
    const backlogs = this.backlog.get(c.id) as number[];
    const reads = arrive * spec.readShare;
    const writes = arrive - reads;
    const { lost } = set.begin(this.time, writes);
    const writable = set.writable;
    const serving = set.serving;
    // Reads with no replica to go to fall back to the primary; pinned reads need the primary.
    let pinned = reads * spec.primaryReads;
    let toReplicas = reads - pinned;
    if (serving === 0) {
      pinned += toReplicas;
      toReplicas = 0;
    }
    let dropped = 0;
    let outageFailures = 0;
    let served = 0;
    let backlog = 0;
    let weightedLatency = 0;
    let p95 = 0;
    let capacity = 0;
    const node = (inst: InstanceSpec, a: number, index: number) => {
      const out = serveInstance(c, inst, a, backlogs, index);
      served += out.tick.served;
      dropped += out.tick.dropped;
      backlog += out.tick.backlog;
      capacity += inst.servers * inst.serviceRate;
      weightedLatency += a * out.tick.meanLatency;
      if (a > 0) p95 = Math.max(p95, out.p95);
      return out.tick;
    };

    // Primary.
    let committed = 0;
    const nominal: InstanceSpec = { servers: c.servers, serviceRate: c.serviceRate };
    if (writable) {
      const primaryLoad = writes + pinned;
      const tick = node(nominal, primaryLoad, 0);
      committed = primaryLoad > 0 ? tick.served * (writes / primaryLoad) : 0;
    } else {
      outageFailures = writes + pinned + backlogs[0];
      dropped += outageFailures;
      backlogs[0] = 0;
    }

    // Replication stream: the apply thread keeps one server busy applied/μa of the second.
    const applied = set.apply(committed);
    const busy = applied / spec.applyRate;
    const replicaInst: InstanceSpec = { servers: c.servers, serviceRate: c.serviceRate * (1 - busy / c.servers) };
    let replicaServed = 0;
    for (let k = 0; k < spec.replicas; k++) {
      const index = 1 + k;
      if (k < serving) replicaServed += node(replicaInst, toReplicas / serving, index).served;
      else {
        // Promoted or promoting: its queued reads are dropped and it serves no reads here.
        dropped += backlogs[index];
        backlogs[index] = 0;
      }
    }
    if (!writable && serving === 0) {
      outageFailures += toReplicas;
      dropped += toReplicas;
    }

    const lag = lagAt(spec, committed, set.backlog);
    const staleShare = staleShareAt(spec, set.popularity, committed, set.backlog);
    const semiSync = (spec.mode ?? "async") === "semi-sync";
    // Semi-sync: each commit waits one round trip for a replica to acknowledge receipt.
    if (semiSync && writable) weightedLatency += writes * 2 * spec.shipDelay;
    const replication: ReplicaTick = {
      phase: set.currentPhase,
      serving,
      reads,
      writes,
      primaryReads: pinned,
      replicaReads: toReplicas,
      replicaServed,
      staleShare,
      staleReads: replicaServed * staleShare,
      committed,
      applyBacklog: set.backlog,
      applyRho: committed / spec.applyRate,
      meanLag: lag.mean,
      p95Lag: lag.p95,
      lostWrites: lost,
      outageFailures,
    };
    const ownFailure = arrive > 0 ? Math.min(1, dropped / arrive) : dropped > 0 ? 1 : 0;
    return {
      node: {
        arrivals: arrive,
        served,
        dropped,
        backlog,
        rho: capacity > 0 ? arrive / capacity : arrive > 0 ? Infinity : 0,
        meanLatency: arrive > 0 ? weightedLatency / arrive : 1 / c.serviceRate,
        p95Latency: p95 + (semiSync ? 2 * spec.shipDelay : 0),
        replication,
        failure: ownFailure,
      },
      served,
    };
  }

  /**
   * A sharded store (D3b, see lib/sim/shardSet.ts). Each live shard is its own M/M/c queue that
   * receives arrivals x its load share, so the shard holding a hot key saturates first. During a
   * rebalance the shares move linearly from the old placement to the new one and copying keys takes
   * its share of the sending and receiving shards' capacity. When a removed shard leaves, anything
   * still queued on it is dropped.
   */
  private serveSharded(c: ComponentSpec, set: ShardSet, arrive: number): { node: NodeTick; served: number } {
    const backlogs = this.backlog.get(c.id) as number[];
    const sharding = set.begin(this.time);
    const nominal = c.servers * c.serviceRate;
    const instances: InstanceTick[] = [];
    let served = 0;
    let dropped = 0;
    let backlog = 0;
    let capacity = 0;
    let meanLatency = 0;
    let p95 = 0;
    for (let i = 0; i < set.slots; i++) {
      if (!set.isLive(i)) {
        instances.push({ arrivals: 0, served: 0, dropped: 0, backlog: 0, rho: 0, meanLatency: 0 });
        continue;
      }
      const share = sharding.shares[i];
      const free = Math.max(0, 1 - sharding.migrationWork[i] / nominal);
      const inst: InstanceSpec = { servers: c.servers, serviceRate: c.serviceRate * free };
      const out = serveInstance(c, inst, arrive * share, backlogs, i);
      // Utilisation against the shard's nominal capacity, so copying work shows as lost headroom.
      out.tick.rho = (arrive * share + sharding.migrationWork[i]) / nominal;
      instances.push(out.tick);
      served += out.tick.served;
      dropped += out.tick.dropped;
      backlog += out.tick.backlog;
      capacity += nominal;
      meanLatency += share * out.tick.meanLatency;
      if (share > 0 && arrive > 0) p95 = Math.max(p95, out.p95);
    }
    const left = set.finish();
    if (left >= 0) {
      dropped += backlogs[left];
      backlog -= backlogs[left];
      instances[left].dropped += backlogs[left];
      instances[left].backlog = 0;
      backlogs[left] = 0;
    }
    const ownFailure = arrive > 0 ? Math.min(1, dropped / arrive) : dropped > 0 ? 1 : 0;
    return {
      node: {
        arrivals: arrive,
        served,
        dropped,
        backlog,
        rho: capacity > 0 ? arrive / capacity : 0,
        meanLatency: arrive > 0 ? meanLatency : 1 / c.serviceRate,
        p95Latency: p95,
        instances,
        sharding,
        failure: ownFailure,
      },
      served,
    };
  }

  /**
   * A leaderless store (D3c2, see lib/sim/quorumStore.ts). Every live node is offered every write
   * plus its R / L share of reads and serves them from its own queue; the nodes' response time sets
   * the replica delay, which drives both the k-of-n latency and how long a write takes to reach the
   * replicas outside its ack set. Writes fail below W live nodes and reads below R; a node that
   * drops requests fails the operations that needed its reply.
   */
  private serveQuorum(c: ComponentSpec, store: QuorumStore, arrive: number): { node: NodeTick; served: number } {
    const spec = store.spec;
    const backlogs = this.backlog.get(c.id) as number[];
    let lostQueued = 0;
    for (const i of store.begin(this.time)) {
      lostQueued += backlogs[i];
      backlogs[i] = 0;
    }
    const live = store.live;
    const reads = arrive * spec.readShare;
    const writes = arrive - reads;
    const readable = live >= spec.r;
    const writable = live >= spec.w;
    // A coordinator rejects at once what cannot reach its quorum, so those requests load no node.
    const perNode = live > 0 ? (writable ? writes : 0) + (readable ? (reads * spec.r) / live : 0) : 0;
    const nominal: InstanceSpec = { servers: c.servers, serviceRate: c.serviceRate };
    const instances: InstanceTick[] = [];
    let nodeArrivals = 0;
    let nodeDropped = 0;
    let backlog = 0;
    let response = 0;
    for (let i = 0; i < spec.n; i++) {
      if (!store.isLive(i)) {
        instances.push({ arrivals: 0, served: 0, dropped: 0, backlog: 0, rho: 0, meanLatency: 0 });
        continue;
      }
      const out = serveInstance(c, nominal, perNode, backlogs, i);
      instances.push(out.tick);
      nodeArrivals += perNode;
      nodeDropped += out.tick.dropped;
      backlog += out.tick.backlog;
      response += out.tick.meanLatency / live;
    }
    if (live === 0) response = 1 / c.serviceRate;
    const drop = nodeArrivals > 0 ? Math.min(1, nodeDropped / nodeArrivals) : 0;
    const replicaDelay = response + spec.networkDelay;
    const readSuccess = readSuccessAt(live, spec.r, drop);
    const writeSuccess = writeSuccessAt(live, spec.w, drop);
    const readWait = waitFor(spec.r, spec.r, replicaDelay);
    const writeWait = waitFor(live, spec.w, replicaDelay);
    const readsServed = reads * readSuccess;
    const acked = writes * writeSuccess;
    const staleShare = readable ? steadyStaleShare(store.popularity, live, spec.r, spec.w, acked, 1 / replicaDelay) : 0;
    const failedReads = reads - readsServed;
    const failedWrites = writes - acked;
    const quorum: QuorumTick = {
      live,
      reads,
      writes,
      perNode,
      replicaDelay,
      readSuccess,
      writeSuccess,
      failedReads,
      failedWrites,
      readsServed,
      staleShare,
      staleReads: readsServed * staleShare,
      readLatency: readable ? readWait.mean : 0,
      writeLatency: writable ? writeWait.mean : 0,
      readP95: readable ? readWait.p95 : 0,
      writeP95: writable ? writeWait.p95 : 0,
      overlap: spec.r + spec.w > live,
      lostQueued,
    };
    const served = readsServed + acked;
    const dropped = failedReads + failedWrites;
    const meanLatency = arrive > 0 ? (reads * quorum.readLatency + writes * quorum.writeLatency) / arrive : replicaDelay;
    const p95 = Math.max(reads > 0 ? quorum.readP95 : 0, writes > 0 ? quorum.writeP95 : 0);
    return {
      node: {
        arrivals: arrive,
        served,
        dropped,
        backlog,
        rho: perNode / (c.servers * c.serviceRate),
        meanLatency,
        p95Latency: p95,
        instances,
        quorum,
        failure: arrive > 0 ? Math.min(1, dropped / arrive) : 0,
      },
      served,
    };
  }

  /**
   * A message queue (D3d2, see lib/sim/queueBroker.ts). The producer's request is the publish; the
   * consumers' attempts are what flows on to the callees, and the callees' last-tick failure (after
   * edge retries) is added to the consumers' per-attempt failure.
   */
  private serveQueue(c: ComponentSpec, broker: QueueBroker, arrive: number): { node: NodeTick; served: number } {
    let downstreamSuccess = 1;
    for (const e of this.outgoing.get(c.id) ?? []) {
      const childFailure = this.lastFailure.get(e.to) ?? 0;
      downstreamSuccess *= 1 - e.weight + e.weight * (1 - Math.pow(childFailure, e.retries + 1));
    }
    const q = broker.tick(this.time, arrive, c.servers, c.serviceRate, c.queueLimit, 1 - downstreamSuccess);
    const latency = broker.spec.publishLatency;
    return {
      node: {
        arrivals: arrive,
        served: q.accepted,
        dropped: q.rejected,
        backlog: q.ready + q.delayed,
        rho: q.rho,
        meanLatency: latency,
        p95Latency: latency,
        queue: q,
        failure: arrive > 0 ? q.rejected / arrive : 0,
      },
      served: q.delivered,
    };
  }

  run(seconds: number): TickResult[] {
    const out: TickResult[] = [];
    for (let i = 0; i < seconds; i++) out.push(this.step());
    return out;
  }
}

/**
 * Folds a rate limiter's tick into the component's: rejected requests never reach the queue and fail
 * at once, so a request reaching the limiter succeeds only if admitted and then served.
 */
function applyGate(node: NodeTick, gate: RateLimitTick): void {
  const passed = gate.offered > 0 ? gate.admitted / gate.offered : 1;
  node.arrivals = gate.offered;
  node.dropped += gate.rejected;
  node.failure = gate.offered > 0 ? 1 - passed * (1 - node.failure) : node.failure;
  node.rateLimit = gate;
}

/**
 * One tick of one instance: an M/M/k queue with a carried backlog (`backlogs[index]`), a queue limit
 * and a timeout. Below saturation the latency is analytic (or `modelledMean` from the balancer
 * model); at saturation it is the backlog's drain time.
 */
function serveInstance(
  c: ComponentSpec,
  inst: InstanceSpec,
  a: number,
  backlogs: number[],
  index: number,
  modelledMean?: number,
): { tick: InstanceTick; p95: number } {
  const cap = inst.servers * inst.serviceRate;
  const demand = backlogs[index] + a;
  const done = Math.min(demand, cap);
  const rest = demand - done;
  const keep = Math.min(rest, c.queueLimit, c.timeout * cap);
  backlogs[index] = keep;
  const rho = a / cap;
  let mean: number;
  let q95: number;
  if (rho < SATURATION_RHO && keep === 0) {
    mean = modelledMean !== undefined && Number.isFinite(modelledMean) ? modelledMean : mmc(inst.servers, a, inst.serviceRate).meanResponse;
    q95 = waitQuantile(inst.servers, a, inst.serviceRate, 0.95) + 1 / inst.serviceRate;
  } else {
    mean = keep / cap + 1 / inst.serviceRate;
    q95 = mean;
  }
  return { tick: { arrivals: a, served: done, dropped: rest - keep, backlog: keep, rho, meanLatency: mean }, p95: q95 };
}
