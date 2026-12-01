// Primary + read replicas (ARCH §4, D2d). Closed forms for replication lag, stale reads,
// read-your-writes misses, read scaling and failover under asynchronous (or semi-synchronous)
// replication. lib/sim/replicationSim.ts is the event simulator the tests compare against.
//
// The model, stated once so every formula below can be checked against it:
//   - Writes commit on the primary as a Poisson stream of rate λw. Each write touches one key,
//     drawn independently from the write popularity p (Zipf by default).
//   - The primary ships each write to every replica; it arrives `shipDelay` = d seconds later
//     (network + log flush, constant).
//   - Each replica applies writes one at a time in commit order (a single apply thread, as in
//     classic MySQL or a Postgres startup process), exponential apply time of rate μa. So the
//     apply queue is M/M/1 (a Poisson stream delayed by a constant is still Poisson).
//   - Lag of a write = time from commit on the primary to visible on the replica
//     = d + sojourn in M/M/1 = d + Exp(μa − λw) when ρ = λw / μa < 1 (exact).
//   - A replica read of key k is stale when the latest write to k has committed on the primary
//     but is not yet visible on the replica. Because the replica applies a prefix of the commit
//     order, the read is fresh exactly when no write to k is in flight (last d seconds, Poisson)
//     and none is in the apply queue (geometric count by PASTA, keys independent):
//       P(fresh_k) = exp(−λw p_k d) · (1 − ρ) / (1 − ρ (1 − p_k))                     (exact)
//     The same number falls out of "stale iff k was written within one lag window":
//       E[exp(−λw p_k L)] with L = d + Exp(μa − λw)  →  exp(−λw p_k d) (μa − λw) / (μa − λw + λw p_k)
//     The tests pin that the two agree, which is why the lag-window rule of thumb is exact here.
//   - Failover (async): the writes committed but not yet shipped (the last d seconds) are lost:
//     Poisson with mean λw d. Shipped but unapplied writes are not lost; the promoted replica
//     must apply them first, which takes the M/M/1 remaining work, mean ρ / (μa − λw).
//   - Semi-sync: a commit waits until one replica has received the write, so no acknowledged
//     write is lost on failover, at the cost of a round trip (2d) on every commit.
// Numbers produced from this model are illustrative, not measurements of any product.

export type ReplicationMode = "async" | "semi-sync";

export interface ReplicationSpec {
  /** λw: writes per second committed on the primary. */
  writeRate: number;
  /** μa: writes per second one replica's apply thread completes. */
  applyRate: number;
  /** d: seconds from commit on the primary to arrival at a replica. */
  shipDelay: number;
  mode?: ReplicationMode;
}

export interface LagStats {
  /** False when λw ≥ μa: the apply queue grows without bound. */
  stable: boolean;
  meanLag: number;
  p50: number;
  p95: number;
  p99: number;
  /** When unstable: seconds of extra lag accumulated per second of wall time, (λw − μa) / μa. */
  lagGrowthPerSecond: number;
}

export function validateReplication(spec: ReplicationSpec): string[] {
  const errors: string[] = [];
  if (!(spec.writeRate >= 0) || !Number.isFinite(spec.writeRate)) errors.push("writeRate must be a finite number >= 0");
  if (!(spec.applyRate > 0) || !Number.isFinite(spec.applyRate)) errors.push("applyRate must be a finite number > 0");
  if (!(spec.shipDelay >= 0) || !Number.isFinite(spec.shipDelay)) errors.push("shipDelay must be a finite number >= 0");
  return errors;
}

function assertValid(spec: ReplicationSpec): void {
  const errors = validateReplication(spec);
  if (errors.length > 0) throw new Error(`invalid replication spec: ${errors.join("; ")}`);
}

/** ρ = λw / μa, the replica apply thread's utilisation. */
export function applyUtilisation(spec: ReplicationSpec): number {
  return spec.writeRate / spec.applyRate;
}

/** P(lag > t) for one write. Lag = d + Exp(μa − λw). */
export function lagExceeds(spec: ReplicationSpec, t: number): number {
  assertValid(spec);
  if (spec.writeRate >= spec.applyRate) return 1;
  if (t < spec.shipDelay) return 1;
  return Math.exp(-(spec.applyRate - spec.writeRate) * (t - spec.shipDelay));
}

/** The q-quantile of the lag distribution (q in [0, 1)). Infinite when unstable. */
export function lagQuantile(spec: ReplicationSpec, q: number): number {
  assertValid(spec);
  if (!(q >= 0 && q < 1)) throw new Error("q must be in [0, 1)");
  if (spec.writeRate >= spec.applyRate) return Infinity;
  return spec.shipDelay - Math.log(1 - q) / (spec.applyRate - spec.writeRate);
}

export function lagStats(spec: ReplicationSpec): LagStats {
  assertValid(spec);
  const stable = spec.writeRate < spec.applyRate;
  if (!stable) {
    return {
      stable,
      meanLag: Infinity,
      p50: Infinity,
      p95: Infinity,
      p99: Infinity,
      lagGrowthPerSecond: (spec.writeRate - spec.applyRate) / spec.applyRate,
    };
  }
  return {
    stable,
    meanLag: spec.shipDelay + 1 / (spec.applyRate - spec.writeRate),
    p50: lagQuantile(spec, 0.5),
    p95: lagQuantile(spec, 0.95),
    p99: lagQuantile(spec, 0.99),
    lagGrowthPerSecond: 0,
  };
}

/**
 * P(a replica read of a key with write share pk is stale), by the queue-content argument (exact in
 * steady state). When ρ ≥ 1 there is no steady state; it returns 1, the limit as the lag grows.
 */
export function staleProbability(spec: ReplicationSpec, pk: number): number {
  assertValid(spec);
  if (pk <= 0) return 0;
  const rho = applyUtilisation(spec);
  if (rho >= 1) return 1;
  const inFlightFresh = Math.exp(-spec.writeRate * pk * spec.shipDelay);
  const queuedFresh = (1 - rho) / (1 - rho * (1 - pk));
  return 1 - inFlightFresh * queuedFresh;
}

/** The same probability by the lag-window rule: 1 − E[exp(−λw pk L)] (agrees with staleProbability). */
export function staleProbabilityByLagWindow(spec: ReplicationSpec, pk: number): number {
  assertValid(spec);
  if (pk <= 0) return 0;
  if (spec.writeRate >= spec.applyRate) return 1;
  const s = spec.writeRate * pk;
  const r = spec.applyRate - spec.writeRate; // rate of the exponential part of L
  return 1 - Math.exp(-s * spec.shipDelay) * (r / (r + s));
}

/**
 * Fraction of replica reads that are stale. `writeShares` is the write popularity per key;
 * `readShares` (default: the same) is where reads land. Both are normalised here.
 */
export function staleReadFraction(spec: ReplicationSpec, writeShares: readonly number[], readShares?: readonly number[]): number {
  const p = normalise(writeShares);
  const q = readShares ? normalise(readShares) : p;
  if (q.length !== p.length) throw new Error("readShares and writeShares must cover the same keys");
  let stale = 0;
  for (let k = 0; k < p.length; k++) if (q[k] > 0) stale += q[k] * staleProbability(spec, p[k]);
  return stale;
}

/**
 * Read-your-writes: a client writes, then reads the same key from a replica `thinkTime` seconds
 * later. It misses its own write exactly when that write's lag exceeds the think time.
 */
export function readYourWritesMiss(spec: ReplicationSpec, thinkTime: number): number {
  return lagExceeds(spec, thinkTime);
}

/**
 * The common fix: send a client's reads to the primary for `window` seconds after its own write.
 * Returns the window that keeps the miss probability at or under `target` (the (1 − target) lag
 * quantile), or Infinity when the replica cannot keep up.
 */
export function primaryPinWindow(spec: ReplicationSpec, target: number): number {
  if (!(target > 0 && target <= 1)) throw new Error("target must be in (0, 1]");
  return lagQuantile(spec, 1 - target);
}

export interface FailoverEstimate {
  mode: ReplicationMode;
  /** Expected acknowledged writes lost on promotion (async: committed but not yet shipped). */
  expectedLostWrites: number;
  /** P(at least one acknowledged write is lost). */
  pAnyLost: number;
  /** Expected seconds the promoted replica spends applying the writes it had received (M/M/1 remaining work). */
  meanDrainSeconds: number;
  /** Expected seconds with no writable primary: detection + drain + promotion. */
  meanWriteOutageSeconds: number;
  /** Extra commit latency the mode adds to every write (semi-sync: one round trip, 2d). */
  extraCommitLatency: number;
}

export interface FailoverTiming {
  /** Seconds to declare the primary dead (heartbeat timeout). */
  detectSeconds: number;
  /** Seconds to promote and repoint clients once the replica has caught up. */
  promoteSeconds: number;
}

export function failoverEstimate(spec: ReplicationSpec, timing: FailoverTiming): FailoverEstimate {
  assertValid(spec);
  const mode = spec.mode ?? "async";
  const rho = applyUtilisation(spec);
  const meanDrainSeconds = rho >= 1 ? Infinity : rho / (spec.applyRate - spec.writeRate);
  const expectedLostWrites = mode === "async" ? spec.writeRate * spec.shipDelay : 0;
  return {
    mode,
    expectedLostWrites,
    pAnyLost: 1 - Math.exp(-expectedLostWrites),
    meanDrainSeconds,
    meanWriteOutageSeconds: timing.detectSeconds + meanDrainSeconds + timing.promoteSeconds,
    extraCommitLatency: mode === "semi-sync" ? 2 * spec.shipDelay : 0,
  };
}

export interface ReadScaling {
  /** Read capacity one node has left after applying every write (reads per second, ≥ 0). */
  readCapacityPerReplica: number;
  /** Total read capacity of the replicas, plus whatever the primary keeps for reads. */
  totalReadCapacity: number;
  /** Replicas needed so reads sit at or under `targetUtilisation` (Infinity if applying writes eats each node). */
  replicasNeeded: number;
}

/**
 * Read/write split: every replica applies every write, so each spends λw × `applyCost` (in read
 * units) of its `capacity` before serving a single read. Replicas scale reads, never writes:
 * once λw × applyCost reaches the capacity, adding replicas adds nothing.
 */
export function readScaling(opts: {
  readRate: number;
  writeRate: number;
  /** Reads per second one node serves when it does nothing else. */
  capacity: number;
  /** Cost of applying one write, in reads. */
  applyCost: number;
  replicas: number;
  /** Read share the primary keeps (read-your-writes pinning), 0..1. Default 0. */
  primaryReadShare?: number;
  targetUtilisation?: number;
}): ReadScaling {
  const target = opts.targetUtilisation ?? 1;
  const primaryShare = opts.primaryReadShare ?? 0;
  const perReplica = Math.max(0, opts.capacity - opts.writeRate * opts.applyCost);
  const primaryLeft = Math.max(0, opts.capacity - opts.writeRate * opts.applyCost);
  const replicaReads = opts.readRate * (1 - primaryShare);
  const replicasNeeded = replicaReads <= 0 ? 0 : perReplica <= 0 ? Infinity : Math.ceil(replicaReads / (perReplica * target) - 1e-9);
  return {
    readCapacityPerReplica: perReplica,
    totalReadCapacity: perReplica * opts.replicas + primaryLeft,
    replicasNeeded,
  };
}

function normalise(v: readonly number[]): number[] {
  const total = v.reduce((a, b) => a + b, 0);
  if (!(total > 0)) throw new Error("shares must sum to a positive number");
  return v.map((x) => x / total);
}
