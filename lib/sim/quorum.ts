// Leaderless (Dynamo-style) N/R/W quorums (ARCH §4, D3c). Closed forms for quorum overlap,
// the chance that a read made t seconds after a write was acknowledged misses it, read and
// write availability under failed replicas, and k-of-n response latency.
// lib/sim/quorumSim.ts is the event simulator the tests compare against.
//
// The model, stated once so every formula below can be checked against it:
//   - Each key lives on N home replicas. F of them are down when the write happens (L = N − F
//     are live). The coordinator sends the write to every live home replica; replica i gets it
//     after an independent delay D_i ~ Exp(λ) (network + apply).
//   - Strict quorum: the write is acknowledged when W live replicas have it, i.e. at the W-th
//     smallest D_i. It fails when L < W.
//   - Sloppy quorum (hinted handoff): when L < W the coordinator also writes to W − L fallback
//     nodes outside the home set, which keep a hint for the missing home replicas, and the
//     write is acknowledged when all W targets have it. When L ≥ W it behaves like strict.
//   - A read made t seconds after the acknowledgement asks R distinct replicas chosen uniformly
//     from its pool and returns the newest version it sees. The pool is the live home replicas
//     (the failed ones are still down) or all N (they came back before the read, and no hint
//     handoff, read repair or anti-entropy has reached them yet). It fails when the pool has
//     fewer than R replicas. The read is stale when none of the R has the write.
//   - Holders at the read: strict, or sloppy with L ≥ W: W replicas at the ack, and by the
//     memoryless property each of the other L − W independently has it by t with probability
//     q = 1 − exp(−λ t). Sloppy with L < W: exactly the L live homes (the fallbacks are not
//     home replicas, so reads never ask them).
//   - Given H holders in a pool of P, the read misses them all with probability
//       C(P − H, R) / C(P, R)                                                         (exact)
//     so P(stale) = Σ_b Bin(L − W, q)(b) · C(P − W − b, R) / C(P, R) in the strict case.
//   - R + W > N guarantees overlap: any R replicas and any W replicas of N share one. That holds
//     for strict quorums whatever fails. A sloppy write with L < W lands on only L homes, so
//     after the failed homes return a read can miss it even with R + W > N.
//   - Reads are treated as an instant snapshot at t (the read's own travel time is ignored),
//     which over-counts stale reads slightly: a conservative simplification.
//   - Response latency of a k-of-n wait with Exp(μ) replicas is the k-th order statistic:
//     mean Σ_{i<k} 1 / ((n − i) μ), CDF P(Bin(n, 1 − e^{−μx}) ≥ k).
// Numbers produced from this model are illustrative, not measurements of any product.

export type ReadPool = "live" | "all";

export interface QuorumSpec {
  /** N: home replicas per key (1..16). */
  n: number;
  /** R: replicas a read waits for. */
  r: number;
  /** W: replicas a write waits for. */
  w: number;
  /** F: home replicas down when the write happens. */
  failed?: number;
  /** Sloppy quorum with hinted handoff (default strict). */
  sloppy?: boolean;
  /** Who a read can ask: the live homes (failed ones still down) or all N (they came back). */
  readPool?: ReadPool;
  /** λ: per-replica write propagation rate, 1/s (mean delay 1/λ). */
  propagationRate: number;
  /** t: seconds between the write's acknowledgement and the read. */
  t?: number;
}

export function validateQuorum(spec: QuorumSpec): string[] {
  const errors: string[] = [];
  const int = (x: number) => Number.isInteger(x);
  if (!int(spec.n) || spec.n < 1 || spec.n > 16) errors.push("n must be an integer from 1 to 16");
  if (!int(spec.r) || spec.r < 1 || spec.r > spec.n) errors.push("r must be an integer from 1 to n");
  if (!int(spec.w) || spec.w < 1 || spec.w > spec.n) errors.push("w must be an integer from 1 to n");
  const f = spec.failed ?? 0;
  if (!int(f) || f < 0 || f > spec.n) errors.push("failed must be an integer from 0 to n");
  if (!(spec.propagationRate > 0) || !Number.isFinite(spec.propagationRate)) {
    errors.push("propagationRate must be a finite number > 0");
  }
  const t = spec.t ?? 0;
  if (!(t >= 0) || !Number.isFinite(t)) errors.push("t must be a finite number >= 0");
  return errors;
}

/** Binomial coefficient C(n, k) (0 outside 0 ≤ k ≤ n). Exact for the small n used here. */
export function choose(n: number, k: number): number {
  if (k < 0 || k > n || n < 0) return 0;
  const m = Math.min(k, n - k);
  let c = 1;
  for (let i = 1; i <= m; i++) c = (c * (n - m + i)) / i;
  return Math.round(c);
}

export function binomialPmf(n: number, k: number, p: number): number {
  if (k < 0 || k > n) return 0;
  if (p <= 0) return k === 0 ? 1 : 0;
  if (p >= 1) return k === n ? 1 : 0;
  return choose(n, k) * p ** k * (1 - p) ** (n - k);
}

/** P(X ≥ k) for X ~ Bin(n, p). */
export function binomialAtLeast(n: number, k: number, p: number): number {
  if (k <= 0) return 1;
  let s = 0;
  for (let i = k; i <= n; i++) s += binomialPmf(n, i, p);
  return Math.min(1, s);
}

/** Every R-set of N replicas meets every W-set exactly when R + W > N. */
export function quorumsOverlap(n: number, r: number, w: number): boolean {
  return r + w > n;
}

/** Probability that R replicas drawn without replacement from a pool of P miss all H holders. */
export function missProbability(pool: number, holders: number, r: number): number {
  if (r > pool) return NaN;
  return choose(pool - holders, r) / choose(pool, r);
}

export interface StaleReport {
  /** The write is acknowledged (strict needs L ≥ W). */
  writeOk: boolean;
  /** The read can find R replicas in its pool. */
  readOk: boolean;
  /** P(the read misses the write), given both succeed; NaN otherwise. */
  stale: number;
  /** Expected home replicas holding the write at the read. */
  meanHolders: number;
  /** Replicas the read can ask. */
  pool: number;
  /** True when the overlap guarantee applies (R + W > N and the write landed on W homes). */
  guaranteed: boolean;
}

/** The chance a read made t seconds after the write's ack misses it (see the model above). */
export function staleRead(spec: QuorumSpec): StaleReport {
  const errors = validateQuorum(spec);
  if (errors.length > 0) throw new Error(errors.join("; "));
  const { n, r, w } = spec;
  const f = spec.failed ?? 0;
  const live = n - f;
  const sloppy = spec.sloppy ?? false;
  const pool = (spec.readPool ?? "live") === "all" ? n : live;
  const writeOk = live >= w || sloppy;
  const readOk = pool >= r;
  const onHomesOnly = live < w; // sloppy with fallbacks: exactly the L live homes hold it
  const guaranteed = writeOk && !onHomesOnly && quorumsOverlap(n, r, w);
  if (!writeOk || !readOk) {
    return { writeOk, readOk, stale: NaN, meanHolders: NaN, pool, guaranteed: false };
  }
  if (onHomesOnly) {
    return { writeOk, readOk, stale: missProbability(pool, live, r), meanHolders: live, pool, guaranteed };
  }
  const q = 1 - Math.exp(-spec.propagationRate * (spec.t ?? 0));
  const others = live - w;
  let stale = 0;
  for (let b = 0; b <= others; b++) stale += binomialPmf(others, b, q) * missProbability(pool, w + b, r);
  return { writeOk, readOk, stale, meanHolders: w + others * q, pool, guaranteed };
}

/**
 * The smallest t at which P(stale) ≤ target: how long after an ack a read is "consistent
 * enough". Infinity when even full propagation to the live homes leaves more than target
 * (recovered replicas that never got the write); NaN when the write or read fails.
 */
export function visibilityTime(spec: QuorumSpec, target: number): number {
  const at = (t: number) => staleRead({ ...spec, t });
  const now = at(0);
  if (!now.writeOk || !now.readOk) return NaN;
  if (now.stale <= target) return 0;
  // Limit t → ∞: every live home holds it (or exactly L in the sloppy-fallback case).
  const n = spec.n;
  const live = n - (spec.failed ?? 0);
  const limit = missProbability(now.pool, live, spec.r);
  if (limit > target) return Infinity;
  let lo = 0;
  let hi = 1 / spec.propagationRate;
  while (at(hi).stale > target) hi *= 2;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid).stale > target) lo = mid;
    else hi = mid;
  }
  return hi;
}

export interface Availability {
  read: number;
  write: number;
  /** Both a read and a write at the same moment (same failures). */
  both: number;
}

/**
 * Availability with each home replica independently down with probability f.
 * Sloppy writes succeed when W nodes anywhere in a cluster of `clusterSize` (≥ N) are up.
 */
export function availability(
  n: number,
  r: number,
  w: number,
  f: number,
  opts: { sloppy?: boolean; clusterSize?: number } = {},
): Availability {
  const up = 1 - f;
  const read = binomialAtLeast(n, r, up);
  if (!opts.sloppy) {
    return { read, write: binomialAtLeast(n, w, up), both: binomialAtLeast(n, Math.max(r, w), up) };
  }
  const c = opts.clusterSize ?? n;
  if (c < n) throw new Error("clusterSize must be at least n");
  // Homes live = h ~ Bin(n, up); others live ~ Bin(c − n, up), independent.
  let write = 0;
  let both = 0;
  for (let h = 0; h <= n; h++) {
    const ph = binomialPmf(n, h, up);
    const ok = binomialAtLeast(c - n, w - h, up);
    write += ph * ok;
    if (h >= r) both += ph * ok;
  }
  return { read, write: Math.min(1, write), both: Math.min(1, both) };
}

export interface KOfNLatency {
  mean: number;
  p50: number;
  p99: number;
}

/** P(the k-th fastest of n Exp(rate) responses arrives by x). */
export function kOfNCdf(n: number, k: number, rate: number, x: number): number {
  if (x <= 0) return 0;
  return binomialAtLeast(n, k, 1 - Math.exp(-rate * x));
}

/** Mean of the k-th fastest of n Exp(rate) responses: Σ_{i<k} 1 / ((n − i) rate). */
export function kOfNMean(n: number, k: number, rate: number): number {
  if (!Number.isInteger(k) || k < 1 || k > n) throw new Error("k must be an integer from 1 to n");
  let mean = 0;
  for (let i = 0; i < k; i++) mean += 1 / ((n - i) * rate);
  return mean;
}

/** The p-quantile of the k-th fastest of n Exp(rate) responses (bisection on the CDF). */
export function kOfNQuantile(n: number, k: number, rate: number, p: number): number {
  let lo = 0;
  let hi = kOfNMean(n, k, rate);
  while (kOfNCdf(n, k, rate, hi) < p) hi *= 2;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (kOfNCdf(n, k, rate, mid) < p) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Time until k of n replicas (each Exp(rate)) have answered: the k-th order statistic. */
export function kOfNLatency(n: number, k: number, rate: number): KOfNLatency {
  return { mean: kOfNMean(n, k, rate), p50: kOfNQuantile(n, k, rate, 0.5), p99: kOfNQuantile(n, k, rate, 0.99) };
}
