// Concrete shard placement: validates lib/sim/sharding.ts in tests and places keys for the sharded store (shardSet.ts).
// Builds real rings from seeded token positions, hashes real integer keys with a murmur3
// finaliser, and measures shares, key counts and movement on node add/remove.

import { Rng } from "./rng";
import type { ShardStrategy } from "./sharding";

/** murmur3 fmix32 of a seeded key: a well-mixed 32-bit hash. */
export function hash32(key: number, seed: number): number {
  let h = (Math.imul(key >>> 0, 0x9e3779b1) ^ Math.imul(seed >>> 0, 0x85ebca77)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Hash as a point in [0, 1). */
export function unitHash(key: number, seed: number): number {
  return hash32(key, seed) / 4294967296;
}

/** A consistent-hash ring: sorted token positions in [0, 1) and the node owning each. */
export class Ring {
  private readonly positions: number[] = [];
  private readonly owners: number[] = [];

  constructor(tokens: readonly { position: number; node: number }[]) {
    const sorted = [...tokens].sort((a, b) => a.position - b.position);
    for (const t of sorted) {
      this.positions.push(t.position);
      this.owners.push(t.node);
    }
  }

  /** N nodes numbered 0..N−1, v tokens each at seeded uniform positions. */
  static random(nodes: number, vnodes: number, rng: Rng): Ring {
    const tokens: { position: number; node: number }[] = [];
    for (let n = 0; n < nodes; n++) for (let i = 0; i < vnodes; i++) tokens.push({ position: rng.next(), node: n });
    return new Ring(tokens);
  }

  /** This ring plus one node (id `node`) with v fresh tokens; existing tokens stay put. */
  withNode(node: number, vnodes: number, rng: Rng): Ring {
    const tokens = this.tokens();
    for (let i = 0; i < vnodes; i++) tokens.push({ position: rng.next(), node });
    return new Ring(tokens);
  }

  /** This ring without node `node`'s tokens. */
  withoutNode(node: number): Ring {
    return new Ring(this.tokens().filter((t) => t.node !== node));
  }

  tokens(): { position: number; node: number }[] {
    return this.positions.map((position, i) => ({ position, node: this.owners[i] }));
  }

  /** The node owning point x: the first token at or after x, wrapping around. */
  owner(x: number): number {
    let lo = 0;
    let hi = this.positions.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.positions[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return this.owners[lo === this.positions.length ? 0 : lo];
  }

  /** Exact share of the ring each node owns (arc lengths ending at its tokens). */
  shares(nodes: number): number[] {
    const s = new Array<number>(nodes).fill(0);
    const k = this.positions.length;
    for (let i = 0; i < k; i++) {
      const prev = i === 0 ? this.positions[k - 1] - 1 : this.positions[i - 1];
      s[this.owners[i]] += this.positions[i] - prev;
    }
    return s;
  }
}

/** Rendezvous (highest random weight) owner of a key among the given node ids. */
export function rendezvousOwner(key: number, nodeIds: readonly number[], seed: number): number {
  let best = -1;
  let bestScore = -1;
  for (const n of nodeIds) {
    const score = hash32(key ^ Math.imul(n + 1, 0x27d4eb2f), seed);
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best;
}

export interface Placement {
  /** owner[k] for keys 0..K−1. */
  owner: Int32Array;
  /** Keys per node. */
  counts: number[];
}

/** Places keys 0..K−1 on nodes 0..N−1 (or the given ids) with a strategy. */
export function place(
  strategy: ShardStrategy,
  keys: number,
  nodeIds: readonly number[],
  opts: { seed: number; ring?: Ring },
): Placement {
  const owner = new Int32Array(keys);
  const maxId = Math.max(...nodeIds);
  const counts = new Array<number>(maxId + 1).fill(0);
  for (let k = 0; k < keys; k++) {
    let o: number;
    if (strategy === "mod") o = nodeIds[hash32(k, opts.seed) % nodeIds.length];
    else if (strategy === "rendezvous") o = rendezvousOwner(k, nodeIds, opts.seed);
    else {
      if (!opts.ring) throw new Error("ring strategy needs a ring");
      o = opts.ring.owner(unitHash(k, opts.seed));
    }
    owner[k] = o;
    counts[o]++;
  }
  return { owner, counts };
}

export interface MoveMeasurement {
  /** Fraction of keys whose owner changed. */
  moved: number;
  /** Fraction of moved keys that went to (add) or came from (remove) the changed node. */
  viaChangedNode: number;
}

export function compareOwners(before: Int32Array, after: Int32Array, changedNode: number): MoveMeasurement {
  let moved = 0;
  let via = 0;
  for (let k = 0; k < before.length; k++) {
    if (before[k] !== after[k]) {
      moved++;
      if (after[k] === changedNode || before[k] === changedNode) via++;
    }
  }
  return { moved: moved / before.length, viaChangedNode: moved === 0 ? 1 : via / moved };
}

/** Load share of each node when key k carries weight popularity[k]. */
export function loadShares(placement: Placement, popularity: readonly number[]): number[] {
  const load = new Array<number>(placement.counts.length).fill(0);
  for (let k = 0; k < popularity.length; k++) load[placement.owner[k]] += popularity[k];
  return load;
}
