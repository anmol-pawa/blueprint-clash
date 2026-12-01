// Event simulator for one primary and one asynchronous replica, used only to validate the closed
// forms in `replication.ts` (ARCH §4 validation tests). Same model: Poisson commits with keys drawn
// from the write popularity, constant ship delay, FIFO single-thread apply with exponential times.
// Seeded, so results are reproducible.
import { KeySampler } from "./cacheSim";
import type { ReplicationSpec } from "./replication";
import { Rng } from "./rng";

export interface ReplicationSimResult {
  /** Lag (commit to visible) of every measured write, in commit order. */
  lags: Float64Array;
  /** Replica reads measured and how many were stale. */
  reads: number;
  staleReads: number;
  /** Failover probes: crashes at random instants. */
  failovers: number;
  /** Total acknowledged writes lost over all probes (committed, not yet shipped). */
  lostWrites: number;
  /** Probes that lost at least one write. */
  failoversWithLoss: number;
  /** Sum over probes of the seconds the replica needed to apply what it had received. */
  drainSeconds: number;
}

export interface ReplicationSimOptions {
  /** Writes to simulate after warm-up. */
  writes: number;
  /** Writes discarded before measuring, so the apply queue reaches steady state. */
  warmupWrites: number;
  /** Replica reads per second (Poisson), keys from `readShares`. */
  readRate: number;
  /** Crash probes per simulated second (Poisson). They do not disturb the run. */
  failoverProbeRate: number;
  seed: number;
}

/**
 * Runs the replica model. Writes are generated in commit order; departure (visible) times follow
 * Lindley's recursion, so they are non-decreasing. A read at time t of key k is stale exactly when
 * the latest write to k committed at or before t becomes visible after t.
 */
export function simulateReplication(
  spec: ReplicationSpec,
  writeShares: readonly number[],
  opts: ReplicationSimOptions,
  readShares: readonly number[] = writeShares,
): ReplicationSimResult {
  const rng = new Rng(opts.seed);
  const writeKeys = new KeySampler(writeShares);
  const readKeys = new KeySampler(readShares);
  const total = opts.warmupWrites + opts.writes;
  const commit = new Float64Array(total);
  const visible = new Float64Array(total);
  const key = new Int32Array(total);
  let t = 0;
  let lastVisible = 0;
  for (let i = 0; i < total; i++) {
    t += rng.exp(spec.writeRate);
    commit[i] = t;
    key[i] = writeKeys.sample(rng);
    const start = Math.max(t + spec.shipDelay, lastVisible);
    lastVisible = start + rng.exp(spec.applyRate);
    visible[i] = lastVisible;
  }

  const lags = new Float64Array(opts.writes);
  for (let i = 0; i < opts.writes; i++) lags[i] = visible[opts.warmupWrites + i] - commit[opts.warmupWrites + i];

  // Reads over the measured interval, merged with the commit stream.
  const from = commit[opts.warmupWrites];
  const to = commit[total - 1];
  const latestVisible = new Map<number, number>();
  let next = 0;
  const advanceTo = (time: number): void => {
    while (next < total && commit[next] <= time) {
      latestVisible.set(key[next], visible[next]);
      next++;
    }
  };
  let reads = 0;
  let staleReads = 0;
  if (opts.readRate > 0) {
    for (let r = from + rng.exp(opts.readRate); r < to; r += rng.exp(opts.readRate)) {
      advanceTo(r);
      const k = readKeys.sample(rng);
      reads++;
      if ((latestVisible.get(k) ?? -Infinity) > r) staleReads++;
    }
  }

  // Failover probes: crash at time T. Writes committed in (T − d, T] never left the primary.
  // The replica holds every write committed by T − d; it is caught up at the visible time of the
  // last of them.
  let failovers = 0;
  let lostWrites = 0;
  let failoversWithLoss = 0;
  let drainSeconds = 0;
  if (opts.failoverProbeRate > 0) {
    let received = 0; // first write not yet received at T − d
    let committed = 0; // first write committed after T
    for (let crash = from + rng.exp(opts.failoverProbeRate); crash < to; crash += rng.exp(opts.failoverProbeRate)) {
      while (committed < total && commit[committed] <= crash) committed++;
      while (received < total && commit[received] <= crash - spec.shipDelay) received++;
      const lost = committed - received;
      failovers++;
      lostWrites += lost;
      if (lost > 0) failoversWithLoss++;
      if (received > 0) drainSeconds += Math.max(0, visible[received - 1] - crash);
    }
  }

  return { lags, reads, staleReads, failovers, lostWrites, failoversWithLoss, drainSeconds };
}

/** The q-quantile of a sample (sorts a copy). */
export function sampleQuantile(sample: Float64Array, q: number): number {
  const sorted = Float64Array.from(sample).sort();
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[idx];
}

export function sampleMean(sample: Float64Array): number {
  let sum = 0;
  for (const x of sample) sum += x;
  return sum / sample.length;
}
