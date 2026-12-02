// Primary + read replicas inside the fluid tick model (ARCH §4, D2d2). The closed forms come from
// lib/sim/replication.ts (validated against an event simulator in D2d1); this file carries the
// per-tick state the closed forms cannot: the apply backlog when writes outrun the replica's apply
// thread, and the primary failover (detect, drain, promote) with its lost writes.
//
// Per tick, one component with `replication` set:
//   - Arrivals split into reads (readShare) and writes. Writes and the pinned share of reads
//     (`primaryReads`, the read-your-writes fix) go to the primary; the other reads are spread
//     evenly over the replicas that are serving.
//   - Every write the primary commits is shipped to every replica (constant delay d) and applied by
//     one apply thread of rate μa. The fluid apply backlog B carries over ticks; the thread keeps
//     one server busy for applied/μa of the second, which that replica cannot spend on reads.
//   - Lag = d + B/μa + Exp(r), r = μa − min(λw, 0.95 μa). With B = 0 below saturation this is the
//     exact D2d1 distribution d + Exp(μa − λw); above it the fluid backlog takes over (the same
//     switch the queues make at SATURATION_RHO), and the two pieces meet continuously.
//   - A replica read of key k is stale iff k was written within one lag window:
//     1 − exp(−λw p_k (d + B/μa)) · r / (r + λw p_k). With B = 0 below saturation this equals the
//     exact `staleProbability` (D2d1 pinned the identity), so the steady state matches the closed form.
//   - Crash of the primary at t: async replication loses the writes committed but not yet shipped,
//     λw·d on average (semi-sync loses none and adds 2d to every commit). Writes and pinned reads fail
//     until the failure is detected (`detectSeconds`), the chosen replica has applied its backlog
//     (drain, B/μa), and promotion finishes (`promoteSeconds`). The promoted replica stops serving
//     reads from the drain on and is the new primary afterwards, so one replica fewer serves reads
//     for the rest of the run (no replacement is provisioned in this model).
// Numbers are illustrative model outputs, not measurements of any product.
import { groupPopularity, zipfPopularity, type Popularity } from "./cache";
import type { ReplicationMode } from "./replication";

export interface ReplicaSetSpec {
  /** Read replicas, each with the component's `servers` x `serviceRate`, like the primary. */
  replicas: number;
  /** Share of arrivals that are reads (the rest are writes). */
  readShare: number;
  /** Share of reads sent to the primary (read-your-writes pinning), 0..1. */
  primaryReads: number;
  /** μa: writes per second one replica's single apply thread completes. */
  applyRate: number;
  /** d: seconds from commit on the primary to arrival at a replica. */
  shipDelay: number;
  mode?: ReplicationMode;
  /** Keys and Zipf exponent of the popularity (reads and writes share it). */
  keys: number;
  zipf: number;
  /** Simulated seconds at which the primary crashes. */
  crashAt?: number[];
  /** Seconds to declare the primary dead. */
  detectSeconds: number;
  /** Seconds to promote and repoint clients once the chosen replica has caught up. */
  promoteSeconds: number;
}

export type ReplicaPhase = "ok" | "detecting" | "draining" | "promoting";

/** Replication state of one component in one tick. */
export interface ReplicaTick {
  phase: ReplicaPhase;
  /** Replicas serving reads this tick. */
  serving: number;
  /** Requests per second by kind. */
  reads: number;
  writes: number;
  /** Reads offered to the primary (pinned) and to the replicas. */
  primaryReads: number;
  replicaReads: number;
  /** Replica reads completed this tick, and the expected stale share of them. */
  replicaServed: number;
  staleShare: number;
  staleReads: number;
  /** Writes committed on the primary this tick (they enter the replication stream). */
  committed: number;
  /** Writes shipped but not yet applied on a replica at the end of the tick. */
  applyBacklog: number;
  /** Utilisation of the apply thread: committed / μa. */
  applyRho: number;
  /** Mean and 95th-percentile replication lag, seconds. */
  meanLag: number;
  p95Lag: number;
  /** Acknowledged writes lost this tick (a crash under async replication). */
  lostWrites: number;
  /** Writes and pinned reads failed because there was no writable primary. */
  outageFailures: number;
}

/** Above this apply utilisation the closed form gives way to the fluid backlog (as SATURATION_RHO). */
const APPLY_SATURATION = 0.95;
const MAX_KEYS = 100_000;

export function validateReplicaSet(r: ReplicaSetSpec, servers: number): string[] {
  const e: string[] = [];
  if (!Number.isInteger(r.replicas) || r.replicas < 1 || r.replicas > 16) e.push("replicas must be an integer in [1, 16]");
  if (!(r.readShare >= 0 && r.readShare <= 1)) e.push("readShare must be in [0, 1]");
  if (!(r.primaryReads >= 0 && r.primaryReads <= 1)) e.push("primaryReads must be in [0, 1]");
  if (!(r.applyRate > 0) || !Number.isFinite(r.applyRate)) e.push("applyRate must be a finite number > 0");
  if (!(r.shipDelay >= 0) || !Number.isFinite(r.shipDelay)) e.push("shipDelay must be a finite number >= 0");
  if (r.mode !== undefined && r.mode !== "async" && r.mode !== "semi-sync") e.push("unknown replication mode");
  if (!Number.isInteger(r.keys) || r.keys < 1 || r.keys > MAX_KEYS) e.push(`keys must be an integer in [1, ${MAX_KEYS}]`);
  if (!(r.zipf >= 0 && r.zipf <= 3)) e.push("zipf must be in [0, 3]");
  if (!(r.detectSeconds >= 0) || !(r.promoteSeconds >= 0)) e.push("detectSeconds and promoteSeconds must be non-negative");
  if (!(r.crashAt ?? []).every((t) => Number.isFinite(t) && t >= 0)) e.push("crash times must be non-negative");
  // The apply thread can occupy a whole server; a one-server node would have nothing left for reads.
  if (servers < 2) e.push("a replicated component needs at least 2 servers (one can be busy applying writes)");
  return e;
}

/** Stale share of replica reads for write rate λw with apply backlog B (see the header). */
export function staleShareAt(spec: ReplicaSetSpec, pop: Popularity, writeRate: number, backlog: number): number {
  if (writeRate <= 0 && backlog <= 0) return 0;
  const window = spec.shipDelay + backlog / spec.applyRate;
  const r = spec.applyRate - Math.min(writeRate, APPLY_SATURATION * spec.applyRate);
  let stale = 0;
  for (let g = 0; g < pop.q.length; g++) {
    const s = writeRate * pop.q[g];
    stale += pop.n[g] * pop.q[g] * (1 - Math.exp(-s * window) * (r / (r + s)));
  }
  return Math.min(1, Math.max(0, stale));
}

/** Mean and p95 lag for write rate λw with apply backlog B. */
export function lagAt(spec: ReplicaSetSpec, writeRate: number, backlog: number): { mean: number; p95: number } {
  const r = spec.applyRate - Math.min(writeRate, APPLY_SATURATION * spec.applyRate);
  const base = spec.shipDelay + backlog / spec.applyRate;
  return { mean: base + 1 / r, p95: base + Math.log(20) / r };
}

/** Per-component replication state across ticks. */
export class ReplicaSet {
  readonly popularity: Popularity;
  private applyBacklog = 0;
  private live: number;
  private phase: ReplicaPhase = "ok";
  private phaseEnd = 0;
  private readonly crashes: number[];

  constructor(readonly spec: ReplicaSetSpec) {
    this.popularity = groupPopularity(zipfPopularity(spec.keys, spec.zipf), 0.001);
    this.live = spec.replicas;
    this.crashes = [...(spec.crashAt ?? [])].sort((a, b) => a - b);
  }

  get replicasLive(): number {
    return this.live;
  }

  /**
   * Advances the failover state machine to the start of tick t and returns the writes lost by a
   * crash at t (async: the unshipped writes, λw·d at this tick's write rate).
   */
  begin(t: number, writeRate: number): { lost: number; crashed: boolean } {
    let lost = 0;
    let crashed = false;
    while (this.crashes.length > 0 && this.crashes[0] <= t) {
      this.crashes.shift();
      if (this.phase !== "ok") continue; // already failing over
      crashed = true;
      if ((this.spec.mode ?? "async") === "async") lost += writeRate * this.spec.shipDelay;
      this.phase = "detecting";
      this.phaseEnd = t + this.spec.detectSeconds;
    }
    for (let guard = 0; guard < 3; guard++) {
      if (this.phase === "detecting" && t >= this.phaseEnd) this.phase = "draining";
      if (this.phase === "draining" && this.applyBacklog <= 1e-9) {
        this.applyBacklog = 0;
        this.phase = "promoting";
        this.phaseEnd = t + this.spec.promoteSeconds;
      }
      if (this.phase === "promoting" && t >= this.phaseEnd) {
        this.phase = "ok";
        this.live = Math.max(0, this.live - 1);
      }
    }
    return { lost, crashed };
  }

  get currentPhase(): ReplicaPhase {
    return this.phase;
  }

  /** True while there is a primary that accepts writes. */
  get writable(): boolean {
    return this.phase === "ok";
  }

  /** Replicas serving reads: the promotion candidate stops once it starts draining. */
  get serving(): number {
    return this.phase === "draining" || this.phase === "promoting" ? Math.max(0, this.live - 1) : this.live;
  }

  /** Feeds this tick's committed writes to the apply thread; returns the applied count. */
  apply(committed: number): number {
    const demand = this.applyBacklog + committed;
    const applied = Math.min(demand, this.spec.applyRate);
    this.applyBacklog = demand - applied;
    return applied;
  }

  get backlog(): number {
    return this.applyBacklog;
  }
}
