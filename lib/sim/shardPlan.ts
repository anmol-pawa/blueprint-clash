// Planning arithmetic for a sharded store (ARCH §4, E6a; CUR H6), on top of the placement model in sharding.ts.
//
//   - Resizing hash mod N from a to b nodes: a key stays only if h mod a = h mod b. Over one period lcm(a, b) of a
//     uniform hash that happens for exactly min(a, b) values (one for each residue below both), so the moved share is
//     1 − min(a, b) / lcm(a, b). Adding one node gives N / (N + 1); doubling gives 1/2.
//   - The least any balanced scheme can move is 1 − min(a, b) / max(a, b): what the new nodes must own, or what the
//     leaving nodes held. Consistent hashing, rendezvous and fixed partitions reach it on average.
//   - Hot key: the shard that holds a key with share p₁, split into s pieces on s different shards, carries on
//     average p₁/s + (1 − p₁)/N of the load. This ignores the luck of placement and every other uneven key.
//   - Scatter-gather: a query that knows the partition key costs one operation on one of N shards. One that does not
//     costs an operation on every shard. With a share f of the second kind, each query puts (1 − f)/N + f operations
//     on a shard, so N shards of capacity C serve C / ((1 − f)/N + f) queries per second, and never more than C / f.
//     This counts a shard's part of a fan-out as a full operation: the usual case of an index lookup on each shard.

const positiveInt = (name: string, v: number) => {
  if (!Number.isInteger(v) || v < 1) throw new RangeError(`${name} must be an integer >= 1`);
};

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** Share of keys that change node when `hash mod from` becomes `hash mod to`. */
export function modResizeMoved(from: number, to: number): number {
  positiveInt("from", from);
  positiveInt("to", to);
  return 1 - Math.min(from, to) / ((from / gcd(from, to)) * to);
}

/** The least share of keys any balanced placement can move for the same change. */
export function minimalResizeMoved(from: number, to: number): number {
  positiveInt("from", from);
  positiveInt("to", to);
  return 1 - Math.min(from, to) / Math.max(from, to);
}

export interface HotLoad {
  /** Operations per second over the whole store. */
  total: number;
  /** Share of them that go to the hottest key. */
  hottest: number;
  /** Pieces the hot key is split into, each on its own shard. 1 = not split. */
  salt?: number;
}

/** Expected load of the shard that holds the hot key (or one piece of it). */
export function hotShardLoad({ total, hottest, salt = 1 }: HotLoad, shards: number): number {
  positiveInt("shards", shards);
  positiveInt("salt", salt);
  if (!(total > 0)) throw new RangeError("total must be > 0");
  if (!(hottest >= 0 && hottest <= 1)) throw new RangeError("hottest must be a probability");
  return total * (hottest / Math.min(salt, shards) + (1 - hottest) / shards);
}

/** Fewest shards that keep that shard at or below `limit`; Infinity when the hot piece alone exceeds it. */
export function shardsForHotKey(load: HotLoad, limit: number): number {
  const salt = load.salt ?? 1;
  hotShardLoad(load, salt); // validates
  const room = limit - (load.total * load.hottest) / salt;
  const rest = load.total * (1 - load.hottest);
  if (room < 0 || (room === 0 && rest > 0)) return Infinity;
  return Math.max(salt, rest === 0 ? 1 : Math.ceil(rest / room - 1e-9));
}

/** Queries per second that `shards` shards serve when a share `fanOut` of the queries must ask every shard. */
export function scatterCapacity(perShard: number, shards: number, fanOut: number): number {
  positiveInt("shards", shards);
  if (!(perShard > 0)) throw new RangeError("perShard must be > 0");
  if (!(fanOut >= 0 && fanOut <= 1)) throw new RangeError("fanOut must be a share");
  return perShard / ((1 - fanOut) / shards + fanOut);
}
