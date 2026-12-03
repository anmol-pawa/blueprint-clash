// Seeded event simulator for leaderless quorums (validation only, ARCH §4, D3c). It plays the
// model in lib/sim/quorum.ts one write and one read at a time with explicit replica sets and
// delays, so the tests can compare the closed forms with counted outcomes.
import type { QuorumSpec } from "./quorum";
import { Rng } from "./rng";

export interface QuorumSimResult {
  trials: number;
  writeFailures: number;
  readFailures: number;
  /** Reads that missed the write, over trials where both the write and the read succeeded. */
  staleReads: number;
  servedReads: number;
  /** Ack time of each successful write (seconds after it was sent). */
  ackTimes: Float64Array;
}

/** k distinct indices drawn uniformly from 0..n-1 (partial Fisher-Yates). */
export function sampleDistinct(n: number, k: number, rng: Rng): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(rng.next() * (n - i));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a.slice(0, k);
}

export function simulateQuorum(spec: QuorumSpec, trials: number, seed: number): QuorumSimResult {
  const rng = new Rng(seed);
  const { n, r, w } = spec;
  const failed = spec.failed ?? 0;
  const sloppy = spec.sloppy ?? false;
  const t = spec.t ?? 0;
  const lambda = spec.propagationRate;
  let writeFailures = 0;
  let readFailures = 0;
  let staleReads = 0;
  let servedReads = 0;
  const acks: number[] = [];
  const arrival = new Float64Array(n);
  for (let trial = 0; trial < trials; trial++) {
    const down = new Set(sampleDistinct(n, failed, rng));
    const live: number[] = [];
    for (let i = 0; i < n; i++) if (!down.has(i)) live.push(i);
    if (live.length < w && !sloppy) {
      writeFailures++;
      continue;
    }
    arrival.fill(Infinity);
    for (const i of live) arrival[i] = rng.exp(lambda);
    let ack: number;
    if (live.length >= w) {
      const sorted = live.map((i) => arrival[i]).sort((a, b) => a - b);
      ack = sorted[w - 1];
    } else {
      // Sloppy: the live homes plus W − L fallbacks; ack when all W targets have it.
      ack = 0;
      for (const i of live) ack = Math.max(ack, arrival[i]);
      for (let j = live.length; j < w; j++) ack = Math.max(ack, rng.exp(lambda));
    }
    acks.push(ack);
    const pool = (spec.readPool ?? "live") === "all" ? Array.from({ length: n }, (_, i) => i) : live;
    if (pool.length < r) {
      readFailures++;
      continue;
    }
    const readAt = ack + t;
    const asked = sampleDistinct(pool.length, r, rng).map((k) => pool[k]);
    servedReads++;
    if (!asked.some((i) => arrival[i] <= readAt)) staleReads++;
  }
  return { trials, writeFailures, readFailures, staleReads, servedReads, ackTimes: Float64Array.from(acks) };
}

export interface AvailabilitySimResult {
  read: number;
  write: number;
  both: number;
}

/** Each of the cluster's nodes is down with probability f; the first n are the key's homes. */
export function simulateAvailability(
  n: number,
  r: number,
  w: number,
  f: number,
  trials: number,
  seed: number,
  opts: { sloppy?: boolean; clusterSize?: number } = {},
): AvailabilitySimResult {
  const rng = new Rng(seed);
  const c = opts.sloppy ? (opts.clusterSize ?? n) : n;
  let read = 0;
  let write = 0;
  let both = 0;
  for (let trial = 0; trial < trials; trial++) {
    let homes = 0;
    let others = 0;
    for (let i = 0; i < c; i++) {
      if (rng.next() >= f) {
        if (i < n) homes++;
        else others++;
      }
    }
    const readOk = homes >= r;
    const writeOk = opts.sloppy ? homes + others >= w : homes >= w;
    if (readOk) read++;
    if (writeOk) write++;
    if (readOk && writeOk) both++;
  }
  return { read: read / trials, write: write / trials, both: both / trials };
}
