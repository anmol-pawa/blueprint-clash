// A leaderless (Dynamo-style) store inside the fluid tick model (ARCH §4, D3c2). The one-write
// closed forms come from lib/sim/quorum.ts (validated exhaustively and by simulation in D3c1);
// this file adds what a running store needs: a stream of writes over many keys, node load, node
// crashes and recoveries, and latency that comes from the nodes' own queues.
//
// Per tick, one component with `quorum` set (N nodes, every key on all N, strict quorums):
//   - Arrivals split into reads (readShare) and writes. L nodes are live. Every write goes to all
//     L live nodes; every read goes to R live nodes chosen at random. So each live node is offered
//     writes + reads × R / L requests per second: a larger R costs read capacity, a larger N
//     costs write capacity.
//   - Each node is an M/M/c queue with a carried backlog (as every other component). Its mean
//     response time m this tick, plus a one-way network delay d, is the per-replica delay of the
//     quorum model, approximated as Exp(1 / (m + d)) (exact for d = 0 and one server: the M/M/1
//     response time is exponential). So an overloaded store also propagates writes slowly.
//   - Writes fail when L < W and reads when L < R (strict quorums: no hinted handoff here). A node
//     that drops a share δ of its requests (queue full or timeout) fails a write when fewer than W
//     of L answer, probability P(Bin(L, 1 − δ) < W), and a read when any of its R fails.
//   - Stale reads in steady state: the acks on key k arrive at rate s_k = λw p_k, so the time T
//     since the last ack is taken as Exp(s_k) (an approximation: it ignores reordering of
//     overlapping writes, which tests bound). The L − W replicas outside the ack each have the
//     write by T with probability 1 − e^{−λT}; with U = e^{−λT} ~ Beta(a, 1), a = s_k / λ, the
//     count of late holders is Beta-Binomial(L − W, 1, a):
//       P(b) = C(L − W, b) · a · B(b + 1, L − W − b + a)                              (exact)
//     and the read misses W + b holders with probability C(L − W − b, R) / C(L, R).
//     R + W > L makes it zero, as in D3c1.
//   - Latency: a write waits for the W-th of L replies, a read for the R-th of R (all of them):
//     the k-of-n order statistic with rate 1 / (m + d). Mean and p95 come from lib/sim/quorum.ts.
//   - Crash of node i at t: its queue is lost and L drops by one until it recovers. A recovered node
//     is treated as caught up at once (hinted handoff and anti-entropy finish instantly here), a
//     documented simplification: D3c1's `readPool: "all"` covers the window before they finish.
// Numbers are illustrative model outputs, not measurements of any product.
import { groupPopularity, zipfPopularity, type Popularity } from "./cache";
import { binomialAtLeast, choose, kOfNMean, kOfNQuantile } from "./quorum";

export interface NodeOutage {
  /** Node index, 0..n-1. */
  node: number;
  /** Simulated second the node crashes. */
  at: number;
  /** Simulated second it is back (omit: down for the rest of the run). */
  recoverAt?: number;
}

export interface QuorumStoreSpec {
  /** N: nodes, each holding every key, each of the component's `servers` x `serviceRate`. */
  n: number;
  /** R: replies a read waits for (it asks exactly R nodes). */
  r: number;
  /** W: acks a write waits for (it is sent to every live node). */
  w: number;
  /** Share of arrivals that are reads. */
  readShare: number;
  /** d: one-way network delay to a replica, seconds. */
  networkDelay: number;
  /** Keys and Zipf exponent of the popularity (reads and writes share it). */
  keys: number;
  zipf: number;
  outages?: NodeOutage[];
}

/** Quorum state of one component in one tick. */
export interface QuorumTick {
  /** Live nodes this tick. */
  live: number;
  reads: number;
  writes: number;
  /** Requests offered to each live node: writes + reads × R / L. */
  perNode: number;
  /** Per-replica delay used for propagation and replies, seconds (node response + network). */
  replicaDelay: number;
  /** Probability a read (write) is answered by enough replicas. */
  readSuccess: number;
  writeSuccess: number;
  /** Reads and writes failed this tick. */
  failedReads: number;
  failedWrites: number;
  /** Successful reads, and the expected stale share of them. */
  readsServed: number;
  staleShare: number;
  staleReads: number;
  /** Mean and p95 operation latency, seconds. */
  readLatency: number;
  writeLatency: number;
  readP95: number;
  writeP95: number;
  /** R + W > L: every read overlaps every write's ack set this tick. */
  overlap: boolean;
  /**
   * Node requests queued on nodes that crashed this tick, lost with them. Reported only: the
   * operations they belonged to are not re-counted as failures (a write still succeeds when W others
   * ack; a read waiting on the crashed node would retry elsewhere), a small optimism.
   */
  lostQueued: number;
}

const MAX_KEYS = 100_000;
const MAX_N = 9;

export function validateQuorumStore(q: QuorumStoreSpec): string[] {
  const e: string[] = [];
  const int = Number.isInteger;
  if (!int(q.n) || q.n < 1 || q.n > MAX_N) e.push(`n must be an integer in [1, ${MAX_N}]`);
  if (!int(q.r) || q.r < 1 || q.r > q.n) e.push("r must be an integer from 1 to n");
  if (!int(q.w) || q.w < 1 || q.w > q.n) e.push("w must be an integer from 1 to n");
  if (!(q.readShare >= 0 && q.readShare <= 1)) e.push("readShare must be in [0, 1]");
  if (!(q.networkDelay >= 0) || !Number.isFinite(q.networkDelay)) e.push("networkDelay must be a finite number >= 0");
  if (!int(q.keys) || q.keys < 1 || q.keys > MAX_KEYS) e.push(`keys must be an integer in [1, ${MAX_KEYS}]`);
  if (!(q.zipf >= 0 && q.zipf <= 3)) e.push("zipf must be in [0, 3]");
  for (const o of q.outages ?? []) {
    if (!int(o.node) || o.node < 0 || o.node >= q.n) e.push("outage node must be an index from 0 to n-1");
    if (!(Number.isFinite(o.at) && o.at >= 0)) e.push("outage times must be non-negative");
    if (o.recoverAt !== undefined && !(Number.isFinite(o.recoverAt) && o.recoverAt > o.at)) e.push("recoverAt must be after at");
  }
  return e;
}

/**
 * P(b of the L − W replicas outside the ack hold the write) when the time since the ack is
 * Exp(s) and each replica's delay is Exp(λ): Beta-Binomial(L − W, 1, s / λ). a = s / λ > 0.
 */
export function lateHoldersPmf(others: number, a: number): number[] {
  if (others === 0) return [1];
  const out: number[] = [];
  for (let b = 0; b <= others; b++) {
    // B(b + 1, x) = b! / (x (x + 1) … (x + b)) for integer b, x = L − W − b + a: a short product,
    // stable for any a (a log-gamma difference loses digits when a is large).
    const x = others - b + a;
    let beta = 1;
    for (let j = 0; j <= b; j++) beta *= (j === 0 ? 1 : j) / (x + j);
    out.push(choose(others, b) * a * beta);
  }
  return out;
}

/**
 * Steady-state probability that a read of one key misses its latest acknowledged write, with acks on
 * that key at rate s and per-replica delay rate λ (strict quorum, L live, both read and write possible).
 */
export function keyStaleProbability(live: number, r: number, w: number, s: number, lambda: number): number {
  if (r + w > live || s <= 0) return 0;
  if (!Number.isFinite(lambda) || lambda <= 0) return choose(live - w, r) / choose(live, r);
  const others = live - w;
  const pmf = lateHoldersPmf(others, s / lambda);
  const all = choose(live, r);
  let stale = 0;
  for (let b = 0; b <= others; b++) stale += pmf[b] * (choose(live - w - b, r) / all);
  return Math.min(1, Math.max(0, stale));
}

/** Stale share of all reads: Σ_k p_k · P(stale on k), with acks at λw p_k (see the header). */
export function steadyStaleShare(pop: Popularity, live: number, r: number, w: number, ackRate: number, lambda: number): number {
  if (r + w > live || ackRate <= 0) return 0;
  let stale = 0;
  for (let g = 0; g < pop.q.length; g++) stale += pop.n[g] * pop.q[g] * keyStaleProbability(live, r, w, ackRate * pop.q[g], lambda);
  return Math.min(1, Math.max(0, stale));
}

/** Write success with per-node drop share δ: at least W of L answer. */
export function writeSuccessAt(live: number, w: number, drop: number): number {
  if (live < w) return 0;
  return binomialAtLeast(live, w, 1 - drop);
}

/** Read success with per-node drop share δ: all R asked nodes answer. */
export function readSuccessAt(live: number, r: number, drop: number): number {
  if (live < r) return 0;
  return (1 - drop) ** r;
}

/** Mean and p95 of waiting for k of n replies with per-replica mean delay `delay`. */
export function waitFor(n: number, k: number, delay: number): { mean: number; p95: number } {
  if (k > n || n < 1) return { mean: 0, p95: 0 };
  const rate = 1 / delay;
  return { mean: kOfNMean(n, k, rate), p95: kOfNQuantile(n, k, rate, 0.95) };
}

/** Node up/down state across ticks. */
export class QuorumStore {
  readonly popularity: Popularity;
  private readonly down: boolean[];

  constructor(readonly spec: QuorumStoreSpec) {
    this.popularity = groupPopularity(zipfPopularity(spec.keys, spec.zipf), 0.001);
    this.down = new Array<boolean>(spec.n).fill(false);
  }

  /** Applies crashes and recoveries due by second t; returns the nodes that crashed at this tick. */
  begin(t: number): number[] {
    const crashed: number[] = [];
    for (let i = 0; i < this.spec.n; i++) {
      const wasDown = this.down[i];
      const isDown = (this.spec.outages ?? []).some((o) => o.node === i && o.at <= t && (o.recoverAt === undefined || t < o.recoverAt));
      this.down[i] = isDown;
      if (isDown && !wasDown) crashed.push(i);
    }
    return crashed;
  }

  isLive(i: number): boolean {
    return !this.down[i];
  }

  get live(): number {
    return this.down.filter((d) => !d).length;
  }
}
