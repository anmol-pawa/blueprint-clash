// A sharded store inside the fluid tick model (ARCH §4, D3b; CUR H6). The placement maths and its
// validation live in lib/sim/sharding.ts and lib/sim/shardingSim.ts (D3a); this file carries the
// per-tick state: which shard owns which key, each shard's share of the load, and a rebalance in
// progress after a shard is added or removed.
//
// Per tick, one component with `sharding` set:
//   - Keys 0..K−1 have Zipf popularity (key 0 the hottest) and are placed on shards by the strategy
//     (hash mod N, a consistent-hash ring with v tokens per shard, or rendezvous) using the same
//     seeded hashes as the D3a simulator. A shard's load share is the summed popularity of its keys,
//     so a hot key makes a hot shard: arrivals × share go to that shard's own queue.
//   - Each shard is one instance of the component's `servers` × `serviceRate` with its own backlog,
//     `queueLimit` and `timeout`. Cluster ρ can look fine while the hottest shard is saturated.
//   - A change (add or remove one shard) computes the new placement and the keys whose owner
//     differs. They are copied at `migrationRate` keys per second, so the rebalance window lasts
//     moved / migrationRate seconds: about N/(N+1) of all keys for mod N, about 1/(N+1) for a ring or
//     rendezvous. Keys move in hash order, which is random with respect to popularity, so after a
//     fraction f of the window the expected load share of every shard is (1 − f)·old + f·new.
//   - Copying a key costs `migrationCost` requests' worth of work on its source and again on its
//     destination. That work takes its share of the shard's capacity before the shard serves
//     requests (the same treatment as the replica apply thread in replicaSet.ts).
//   - A removed shard keeps serving the keys it still owns until the window ends, then leaves.
//     Changes that fall due during a rebalance wait for it to finish (one rebalance at a time).
// Numbers are illustrative model outputs, not measurements of any product.
import { zipfPopularity } from "./cache";
import { Rng } from "./rng";
import type { ShardStrategy } from "./sharding";
import { place, Ring, type Placement } from "./shardingSim";

export const SHARD_STRATEGIES: readonly ShardStrategy[] = [
  "mod",
  "ring",
  "rendezvous",
];
const MAX_SHARDS = 64;
const MAX_KEYS = 100_000;

export interface ShardChange {
  /** Simulated second at which the change is requested. */
  at: number;
  /** Add one shard, or remove the highest-numbered live shard. */
  action: "add" | "remove";
}

export interface ShardingSpec {
  strategy: ShardStrategy;
  /** N: shards at the start, each with the component's `servers` × `serviceRate`. */
  shards: number;
  /** Tokens per shard on the ring (used by "ring" only). */
  vnodes: number;
  /** Keys and Zipf exponent of the key popularity (key 0 is the hottest). */
  keys: number;
  zipf: number;
  /** Seed for token positions and key hashes. */
  seed?: number;
  changes?: ShardChange[];
  /** Keys copied per second across the cluster during a rebalance (the throttle). */
  migrationRate: number;
  /** Requests' worth of work to copy one key, paid on the source and on the destination shard. */
  migrationCost: number;
}

/** Rebalance state of one sharded component in one tick. */
export interface ShardTick {
  /** Shards that own keys or are still handing them over. */
  live: number;
  /** Load share per shard slot (0 for a slot not in use); sums to 1. */
  shares: number[];
  /** Index and share of the hottest shard this tick. */
  hottest: number;
  hottestShare: number;
  /** True while keys are being copied. */
  rebalancing: boolean;
  /** Fraction of the current rebalance done at the start of the tick (1 when idle). */
  progress: number;
  /** Keys copied this tick, and keys still to copy at the end of the tick. */
  movedThisTick: number;
  remaining: number;
  /** Requests' worth of capacity each slot spent copying keys this tick. */
  migrationWork: number[];
}

export function validateShardSet(s: ShardingSpec): string[] {
  const e: string[] = [];
  if (!SHARD_STRATEGIES.includes(s.strategy)) e.push("unknown shard strategy");
  if (!Number.isInteger(s.shards) || s.shards < 1 || s.shards > MAX_SHARDS)
    e.push(`shards must be an integer in [1, ${MAX_SHARDS}]`);
  if (!Number.isInteger(s.vnodes) || s.vnodes < 1 || s.vnodes > 1024)
    e.push("vnodes must be an integer in [1, 1024]");
  if (!Number.isInteger(s.keys) || s.keys < 1 || s.keys > MAX_KEYS)
    e.push(`keys must be an integer in [1, ${MAX_KEYS}]`);
  if (!(s.zipf >= 0 && s.zipf <= 3)) e.push("zipf must be in [0, 3]");
  if (!(s.migrationRate > 0) || !Number.isFinite(s.migrationRate))
    e.push("migrationRate must be a finite number > 0");
  if (!(s.migrationCost >= 0) || !Number.isFinite(s.migrationCost))
    e.push("migrationCost must be a finite number >= 0");
  let n = s.shards;
  let slots = s.shards;
  for (const c of [...(s.changes ?? [])].sort((a, b) => a.at - b.at)) {
    if (!Number.isFinite(c.at) || c.at < 0)
      e.push("change times must be non-negative");
    if (c.action === "add") {
      n += 1;
      slots += 1;
    } else if (c.action === "remove") n -= 1;
    else e.push("unknown change action");
    if (n < 1) e.push("cannot remove the last shard");
  }
  if (slots > MAX_SHARDS)
    e.push(`at most ${MAX_SHARDS} shard slots over the run`);
  return e;
}

/**
 * Validation that needs the shard's capacity: copying must leave a shard at least half its capacity
 * even when one shard sends or receives every moved key (a ring add or any remove).
 */
export function validateMigrationBudget(
  s: ShardingSpec,
  shardCapacity: number,
): string[] {
  return s.migrationRate * s.migrationCost > 0.5 * shardCapacity
    ? [
        "migrationRate × migrationCost must be at most half of one shard's capacity",
      ]
    : [];
}

/** Total slots a spec needs: the initial shards plus one per add. */
export function shardSlots(s: ShardingSpec): number {
  return s.shards + (s.changes ?? []).filter((c) => c.action === "add").length;
}

interface Rebalance {
  start: number;
  moved: number;
  copied: number;
  oldLoad: number[];
  newLoad: number[];
  /** Per slot: fraction of the moved keys it sends and receives. */
  outShare: number[];
  inShare: number[];
  /** Slot leaving the cluster when the window ends, or −1. */
  leaving: number;
}

/** Per-component sharding state across ticks. */
export class ShardSet {
  readonly popularity: number[];
  readonly slots: number;
  private readonly rng: Rng;
  private readonly seed: number;
  private ids: number[];
  private nextId: number;
  private ring: Ring | undefined;
  private placement: Placement;
  private load: number[];
  private rebalance: Rebalance | null = null;
  private readonly pending: ShardChange[];

  constructor(readonly spec: ShardingSpec) {
    this.popularity = zipfPopularity(spec.keys, spec.zipf);
    this.slots = shardSlots(spec);
    this.seed = spec.seed ?? 1;
    this.rng = new Rng(this.seed);
    this.ids = Array.from({ length: spec.shards }, (_, i) => i);
    this.nextId = spec.shards;
    if (spec.strategy === "ring")
      this.ring = Ring.random(spec.shards, spec.vnodes, this.rng);
    this.placement = this.placeOn(this.ids, this.ring);
    this.load = this.loadOf(this.placement);
    this.pending = [...(spec.changes ?? [])].sort((a, b) => a.at - b.at);
  }

  private placeOn(ids: number[], ring: Ring | undefined): Placement {
    return place(this.spec.strategy, this.spec.keys, ids, {
      seed: this.seed,
      ring,
    });
  }

  private loadOf(p: Placement): number[] {
    const load = new Array<number>(this.slots).fill(0);
    for (let k = 0; k < this.popularity.length; k++)
      load[p.owner[k]] += this.popularity[k];
    return load;
  }

  /** Current placement (the target placement during a rebalance). */
  get owners(): Int32Array {
    return this.placement.owner;
  }

  /** Shard ids that own keys (after the current rebalance, if one is running). */
  get members(): readonly number[] {
    return this.ids;
  }

  /** Starts any change that is due. Call once at the start of each tick. */
  private startDue(t: number): void {
    if (this.rebalance || this.pending.length === 0 || this.pending[0].at > t)
      return;
    const change = this.pending.shift() as ShardChange;
    const before = this.placement;
    let ids: number[];
    let ring = this.ring;
    let leaving = -1;
    if (change.action === "add") {
      const id = this.nextId++;
      ids = [...this.ids, id];
      if (ring) ring = ring.withNode(id, this.spec.vnodes, this.rng);
    } else {
      leaving = Math.max(...this.ids);
      ids = this.ids.filter((i) => i !== leaving);
      if (ring) ring = ring.withoutNode(leaving);
    }
    const after = this.placeOn(ids, ring);
    const out = new Array<number>(this.slots).fill(0);
    const inn = new Array<number>(this.slots).fill(0);
    let moved = 0;
    for (let k = 0; k < before.owner.length; k++) {
      if (before.owner[k] === after.owner[k]) continue;
      moved++;
      out[before.owner[k]]++;
      inn[after.owner[k]]++;
    }
    this.ids = ids;
    this.ring = ring;
    this.placement = after;
    const newLoad = this.loadOf(after);
    if (moved === 0) {
      this.load = newLoad;
      return;
    }
    this.rebalance = {
      start: t,
      moved,
      copied: 0,
      oldLoad: this.load,
      newLoad,
      outShare: out.map((x) => x / moved),
      inShare: inn.map((x) => x / moved),
      leaving,
    };
  }

  /**
   * Begins tick t: starts a due change, then returns each slot's load share and the requests' worth
   * of capacity each slot spends copying keys this tick. Call `finish(t)` after serving.
   */
  begin(t: number): ShardTick {
    this.startDue(t);
    const r = this.rebalance;
    if (!r) {
      const shares = [...this.load];
      return this.describe(
        shares,
        false,
        1,
        0,
        0,
        new Array<number>(this.slots).fill(0),
      );
    }
    const progress = r.copied / r.moved;
    const shares = r.oldLoad.map(
      (o, i) => (1 - progress) * o + progress * r.newLoad[i],
    );
    const copy = Math.min(this.spec.migrationRate, r.moved - r.copied);
    const work = r.outShare.map(
      (o, i) => (o + r.inShare[i]) * copy * this.spec.migrationCost,
    );
    r.copied += copy;
    return this.describe(
      shares,
      true,
      progress,
      copy,
      r.moved - r.copied,
      work,
    );
  }

  /** Ends tick t: closes the rebalance once every moved key is copied. Returns a slot that left, or −1. */
  finish(): number {
    const r = this.rebalance;
    if (!r || r.copied < r.moved - 1e-9) return -1;
    this.load = r.newLoad;
    this.rebalance = null;
    return r.leaving;
  }

  /** True when slot i owns keys or is still handing them over. */
  isLive(i: number): boolean {
    return (
      this.ids.includes(i) ||
      (this.rebalance !== null && this.rebalance.leaving === i)
    );
  }

  private describe(
    shares: number[],
    rebalancing: boolean,
    progress: number,
    moved: number,
    remaining: number,
    work: number[],
  ): ShardTick {
    let hottest = 0;
    for (let i = 1; i < shares.length; i++)
      if (shares[i] > shares[hottest]) hottest = i;
    let live = 0;
    for (let i = 0; i < this.slots; i++) if (this.isLive(i)) live++;
    return {
      live,
      shares,
      hottest,
      hottestShare: shares[hottest],
      rebalancing,
      progress,
      movedThisTick: moved,
      remaining,
      migrationWork: work,
    };
  }
}
