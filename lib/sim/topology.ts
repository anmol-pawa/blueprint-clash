// Topology and traffic types for the fluid tick model (ARCH §4). Pure data plus validation.
import { BALANCER_ALGORITHMS, validatePool, type BalancerAlgorithm, type InstanceSpec } from "./balancer";
import { validateAutoscale, type AutoscaleSpec } from "./autoscale";
import type { CacheSpec } from "./cache";
import { validateReplicaSet, type ReplicaSetSpec } from "./replicaSet";
import { validateQuorumStore, type QuorumStoreSpec } from "./quorumStore";
import { validateQueue, type QueueSpec } from "./queueBroker";
import { validateMigrationBudget, validateShardSet, type ShardingSpec } from "./shardSet";
import { validateRateLimit, type RateLimitSpec } from "./rateLimitGate";
import { validateCdn, type CdnSpec } from "./cdnTier";

/**
 * A pool of instances behind a load balancer (D2b2). Each instance keeps its own backlog, so one
 * overloaded instance sheds requests while the pool as a whole still looks healthy.
 */
export interface PoolSpec {
  algorithm: BalancerAlgorithm;
  instances: InstanceSpec[];
}

export interface ComponentSpec {
  id: string;
  /** c: parallel servers (workers, cores, instances x concurrency). */
  servers: number;
  /** μ: requests per second one server completes. */
  serviceRate: number;
  /** Most requests allowed to wait. Arrivals beyond it are rejected at once. */
  queueLimit: number;
  /** Seconds a request waits before the caller gives up. */
  timeout: number;
  /**
   * Optional load-balanced pool. When set, the instances define the capacity (`servers` and
   * `serviceRate` describe one instance only when there is no pool; see `poolOf`), and
   * `queueLimit` and `timeout` apply to each instance's own queue.
   */
  balancer?: PoolSpec;
  /**
   * Optional autoscaling (D2c): the component runs a varying number of instances, each of
   * `servers` x `serviceRate`, with ideal balancing between them. Not combined with `balancer`.
   */
  autoscale?: AutoscaleSpec;
  /**
   * Optional primary + read replicas (D2d2): the component is a primary and `replicas` copies, each
   * of `servers` x `serviceRate`, with a read/write split, replication lag, stale reads and primary
   * failover. `queueLimit` and `timeout` apply to each node. Not combined with `balancer` or `autoscale`.
   */
  replication?: ReplicaSetSpec;
  /**
   * Optional sharded store (D3b): the component is `sharding.shards` shards, each of `servers` x
   * `serviceRate` with its own queue, and keys placed by mod N, a consistent-hash ring or
   * rendezvous, so a hot key makes a hot shard. Shards can be added or removed mid-run with a
   * rebalance window. `queueLimit` and `timeout` apply to each shard. Not combined with the others.
   */
  sharding?: ShardingSpec;
  /**
   * Optional leaderless store (D3c2): the component is `quorum.n` nodes, each of `servers` x
   * `serviceRate` with its own queue and every key on every node. Writes go to all live nodes and
   * wait for W acks; reads ask R nodes. Nodes can crash and recover. `queueLimit` and `timeout`
   * apply to each node. Not combined with the others.
   */
  quorum?: QuorumStoreSpec;
  /**
   * Optional message queue (D3d2): the component is a broker whose `servers` are consumers, each
   * finishing `serviceRate` deliveries a second, with retries, backoff, a DLQ and paused consumers.
   * A publish succeeds once stored, so downstream failures become consumer retries instead of
   * producer errors. `queueLimit` caps the messages held; `timeout` does not apply. Not combined
   * with the others.
   */
  queue?: QueueSpec;
  /**
   * Optional rate limiter in front of the component (D3e3a): a token bucket or fixed window that
   * rejects excess arrivals at once (HTTP 429) before they reach the queue. Rejections count as
   * this component's failures, so callers' retries resend them. Combines with any of the above.
   */
  rateLimit?: RateLimitSpec;
  /**
   * Optional CDN (D3e3b): the component is the edge fleet, one edge cache per region plus an optional
   * origin shield. Its outgoing edges are origin fetches, sent only for the share of requests that
   * miss every tier; edge misses pay the edge-to-shield round trip. Combines with a balancer,
   * autoscaling or a rate limiter, not with the stores or a queue.
   */
  cdn?: CdnSpec;
}

/** The instances a component runs on: its balancer pool, or one instance of c servers at μ. */
export function poolOf(c: ComponentSpec): InstanceSpec[] {
  if (c.balancer) return c.balancer.instances;
  if (c.quorum) return Array.from({ length: c.quorum.n }, () => ({ servers: c.servers, serviceRate: c.serviceRate }));
  if (c.sharding) return Array.from({ length: c.sharding.shards }, () => ({ servers: c.servers, serviceRate: c.serviceRate }));
  if (c.replication) return Array.from({ length: 1 + c.replication.replicas }, () => ({ servers: c.servers, serviceRate: c.serviceRate }));
  const n = c.autoscale ? (c.autoscale.initial ?? c.autoscale.min) : 1;
  return [{ servers: c.servers * n, serviceRate: c.serviceRate }];
}

/**
 * Total requests per second a component can complete (at its initial size when autoscaled; for a
 * replica set, primary plus replicas before the apply thread takes its share; for a sharded store,
 * the initial shards; for a leaderless store, all N nodes, though every write costs work on each).
 */
export function componentCapacity(c: ComponentSpec): number {
  return poolOf(c).reduce((sum, i) => sum + i.servers * i.serviceRate, 0);
}

export interface EdgeSpec {
  from: string;
  to: string;
  /** Probability that a request served at `from` calls `to` (1 = always, 0.2 = a 20 % cache miss). */
  weight: number;
  /** One-way network latency in seconds. */
  latency: number;
  /** Extra attempts after a failed call (0 = no retry). */
  retries: number;
  /**
   * Cache-aside in front of `to`: the caller looks up a cache first and calls `to` only on a miss,
   * so the effective weight each tick is weight x (1 - hit ratio from the cache model).
   */
  cache?: CacheSpec;
}

export interface Topology {
  /** Component that receives the client traffic. */
  entry: string;
  components: ComponentSpec[];
  edges: EdgeSpec[];
}

export interface RateStep {
  /** Simulated second from which this rate applies. */
  from: number;
  /** Requests per second. */
  rate: number;
}

/** Piecewise-constant λ(t). Steps may be given in any order; the rate before the first step is 0. */
export function piecewiseRate(steps: readonly RateStep[]): (t: number) => number {
  const sorted = [...steps].sort((a, b) => a.from - b.from);
  return (t) => {
    let rate = 0;
    for (const s of sorted) {
      if (s.from <= t) rate = s.rate;
      else break;
    }
    return rate;
  };
}

/** Validates the topology and returns component ids in topological order (callers before callees). */
export function topologicalOrder(topology: Topology): string[] {
  const ids = new Set<string>();
  for (const c of topology.components) {
    if (ids.has(c.id)) throw new Error(`duplicate component ${c.id}`);
    ids.add(c.id);
    if (!Number.isInteger(c.servers) || c.servers < 1) throw new RangeError(`${c.id}: servers must be a positive integer`);
    if (!(c.serviceRate > 0)) throw new RangeError(`${c.id}: serviceRate must be positive`);
    if (!(c.queueLimit >= 0)) throw new RangeError(`${c.id}: queueLimit must be non-negative`);
    if (!(c.timeout > 0)) throw new RangeError(`${c.id}: timeout must be positive`);
    if (c.cdn) {
      if (c.replication || c.sharding || c.quorum || c.queue) throw new RangeError(`${c.id}: a CDN cannot be combined with replication, sharding, a quorum store or a queue`);
      const errors = validateCdn(c.cdn);
      if (errors.length > 0) throw new RangeError(`${c.id}: cdn: ${errors.join("; ")}`);
    }
    if (c.balancer) {
      if (!BALANCER_ALGORITHMS.includes(c.balancer.algorithm)) throw new RangeError(`${c.id}: unknown balancer algorithm`);
      try {
        validatePool(c.balancer.instances);
      } catch (err) {
        throw new RangeError(`${c.id}: ${(err as Error).message}`);
      }
    }
    if (c.autoscale) {
      if (c.balancer) throw new RangeError(`${c.id}: autoscale and balancer cannot be combined`);
      try {
        validateAutoscale(c.autoscale);
      } catch (err) {
        throw new RangeError(`${c.id}: ${(err as Error).message}`);
      }
    }
    if (c.replication) {
      if (c.balancer || c.autoscale) throw new RangeError(`${c.id}: replication cannot be combined with a balancer or autoscaling`);
      const errors = validateReplicaSet(c.replication, c.servers);
      if (errors.length > 0) throw new RangeError(`${c.id}: ${errors.join("; ")}`);
    }
    if (c.sharding) {
      if (c.balancer || c.autoscale || c.replication) throw new RangeError(`${c.id}: sharding cannot be combined with a balancer, autoscaling or replication`);
      const errors = [...validateShardSet(c.sharding), ...validateMigrationBudget(c.sharding, c.servers * c.serviceRate)];
      if (errors.length > 0) throw new RangeError(`${c.id}: ${errors.join("; ")}`);
    }
    if (c.quorum) {
      if (c.balancer || c.autoscale || c.replication || c.sharding) throw new RangeError(`${c.id}: a quorum store cannot be combined with a balancer, autoscaling, replication or sharding`);
      const errors = validateQuorumStore(c.quorum);
      if (errors.length > 0) throw new RangeError(`${c.id}: ${errors.join("; ")}`);
    }
    if (c.queue) {
      if (c.balancer || c.autoscale || c.replication || c.sharding || c.quorum) throw new RangeError(`${c.id}: a queue cannot be combined with a balancer, autoscaling, replication, sharding or a quorum store`);
      const errors = validateQueue(c.queue);
      if (errors.length > 0) throw new RangeError(`${c.id}: ${errors.join("; ")}`);
    }
    if (c.rateLimit) {
      const errors = validateRateLimit(c.rateLimit);
      if (errors.length > 0) throw new RangeError(`${c.id}: rate limit: ${errors.join("; ")}`);
    }
  }
  if (!ids.has(topology.entry)) throw new Error(`unknown entry ${topology.entry}`);
  const indegree = new Map<string, number>([...ids].map((id) => [id, 0]));
  for (const e of topology.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) throw new Error(`edge ${e.from}->${e.to} names an unknown component`);
    if (!(e.weight >= 0 && e.weight <= 1)) throw new RangeError(`edge ${e.from}->${e.to}: weight must be in [0, 1]`);
    if (!(e.latency >= 0)) throw new RangeError(`edge ${e.from}->${e.to}: latency must be non-negative`);
    if (!Number.isInteger(e.retries) || e.retries < 0) throw new RangeError(`edge ${e.from}->${e.to}: retries must be a non-negative integer`);
    if (e.cache) validateCache(`edge ${e.from}->${e.to}`, e.cache);
    indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
  }
  const order: string[] = [];
  const ready = [...ids].filter((id) => indegree.get(id) === 0);
  while (ready.length > 0) {
    const id = ready.shift() as string;
    order.push(id);
    for (const e of topology.edges) {
      if (e.from !== id) continue;
      const left = (indegree.get(e.to) ?? 0) - 1;
      indegree.set(e.to, left);
      if (left === 0) ready.push(e.to);
    }
  }
  if (order.length !== ids.size) throw new Error("topology has a cycle");
  return order;
}

function validateCache(where: string, c: CacheSpec): void {
  if (!Number.isInteger(c.keys) || c.keys < 1 || c.keys > 1_000_000) throw new RangeError(`${where}: cache keys must be an integer in [1, 1e6]`);
  if (!(c.zipf >= 0 && c.zipf <= 3)) throw new RangeError(`${where}: zipf must be in [0, 3]`);
  if (c.policy !== "lru" && c.policy !== "ttl") throw new RangeError(`${where}: unknown cache policy`);
  if (!(c.capacity >= 0) || !(c.ttl >= 0)) throw new RangeError(`${where}: capacity and ttl must be non-negative`);
  if (!c.flushAt.every((t) => Number.isFinite(t) && t >= 0)) throw new RangeError(`${where}: flush times must be non-negative`);
}
