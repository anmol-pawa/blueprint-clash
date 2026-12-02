// Sharding and consistent hashing (ARCH §4, D3a; CUR H6). Closed forms for how evenly keys spread
// over shards, how many keys move when a node joins or leaves, and how a hot key makes a hot shard.
// lib/sim/shardingSim.ts builds real rings and hashes real keys; the tests compare the two.
//
// The model, stated once so every formula below can be checked against it:
//   - Keys hash to independent uniform points (a good hash; the simulator uses a murmur finaliser).
//   - Hash mod N: key → h mod N. Each node owns exactly 1/N of the hash space.
//   - Consistent hashing: each of N nodes places v tokens ("virtual nodes") at independent uniform
//     points on a unit ring; a key belongs to the first token clockwise. With M = N·v tokens the M
//     arcs are the spacings of M uniform points on a circle, jointly Dirichlet(1, …, 1), so a
//     node's share (the sum of its v arcs) is exactly Beta(v, M − v):
//       mean 1/N, variance v(M − v) / (M²(M + 1)), coefficient of variation ≈ 1/√v.
//     For v = 1 the largest share has an exact mean, H_N / N (H_N the harmonic number).
//     For v > 1 the expected largest share uses the independent-Beta approximation
//       E[max] ≈ ∫ 1 − I_x(v, M − v)^N dx
//     (the shares are dependent because they sum to 1; against the simulator it comes out about
//     1 to 3 % low for N ≥ 10 and up to about 5 % low at N = 4, which the tests pin).
//   - Rendezvous (highest random weight): each key goes to the node with the largest hash(key, node).
//     Every node owns exactly 1/N in expectation with no token variance (only per-key noise).
//   - Movement when going from N to N + 1 nodes (or back), as a fraction of all keys:
//       mod N:        N / (N + 1) on add, (N − 1) / N on remove   (exact, by the Chinese remainder
//                     theorem: residues mod N and mod N + 1 are independent and uniform)
//       consistent:   the new node's share, Beta(v, M) with mean 1/(N + 1), and every moved key
//                     moves to the new node; on remove the leaving node's share, mean 1/N
//       rendezvous:   exactly the minimum in expectation, 1/(N + 1) on add and 1/N on remove.
//   - Hot keys: with key popularity p (Zipf), the shard holding the hottest key carries at least p₁
//     of the load however many shards there are. Under uniform placement of the other keys its
//     expected load is p₁ + (1 − p₁)/N, so adding shards stops helping once N ≈ 1/p₁. Salting the
//     hot key into s sub-keys divides its write load by s at the price of an s-way read fan-out.
// Numbers produced from this model are illustrative, not measurements of any product.

export type ShardStrategy = "mod" | "ring" | "rendezvous";

/** Lanczos approximation of ln Γ(x) for x > 0 (relative error below 1e-13 in this range). */
export function logGamma(x: number): number {
  if (!(x > 0)) throw new RangeError("logGamma needs x > 0");
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let a = c[0];
  const t = z + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (z + i);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Continued fraction for the incomplete beta function (modified Lentz). */
function betaContinuedFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 10_000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) return h;
  }
  return h;
}

/** Regularised incomplete beta I_x(a, b) = P(Beta(a, b) ≤ x). */
export function betaCdf(x: number, a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) throw new RangeError("beta parameters must be > 0");
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  if (x < (a + 1) / (a + b + 2)) return (front * betaContinuedFraction(x, a, b)) / a;
  return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

export interface RingSpec {
  /** N: physical nodes. */
  nodes: number;
  /** v: tokens (virtual nodes) per physical node. */
  vnodes: number;
}

export function validateRing(spec: RingSpec): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(spec.nodes) || spec.nodes < 1) errors.push("nodes must be an integer >= 1");
  if (!Number.isInteger(spec.vnodes) || spec.vnodes < 1) errors.push("vnodes must be an integer >= 1");
  return errors;
}

function assertRing(spec: RingSpec): void {
  const errors = validateRing(spec);
  if (errors.length > 0) throw new Error(`invalid ring spec: ${errors.join("; ")}`);
}

export interface ShareStats {
  /** Expected share of one node, always 1/N. */
  mean: number;
  /** Standard deviation of one node's share. */
  sd: number;
  /** sd / mean: how uneven a typical node is. */
  cv: number;
  /** Expected largest share over the N nodes. */
  expectedMax: number;
  /** expectedMax × N: the hottest node's load relative to a perfectly even split. */
  expectedImbalance: number;
  /** How expectedMax was obtained. */
  maxMethod: "exact" | "independent-beta approximation";
}

/** Harmonic number H_n. */
export function harmonic(n: number): number {
  let h = 0;
  for (let i = 1; i <= n; i++) h += 1 / i;
  return h;
}

/** Share statistics of one node on a ring of N nodes with v tokens each (Beta(v, M − v)). */
export function ringShareStats(spec: RingSpec): ShareStats {
  assertRing(spec);
  const { nodes: n, vnodes: v } = spec;
  const m = n * v;
  const mean = 1 / n;
  if (n === 1) return { mean: 1, sd: 0, cv: 0, expectedMax: 1, expectedImbalance: 1, maxMethod: "exact" };
  const variance = (v * (m - v)) / (m * m * (m + 1));
  const sd = Math.sqrt(variance);
  let expectedMax: number;
  let maxMethod: ShareStats["maxMethod"];
  if (v === 1) {
    expectedMax = harmonic(n) / n;
    maxMethod = "exact";
  } else {
    expectedMax = expectedMaxIndependent(v, m - v, n, mean, sd);
    maxMethod = "independent-beta approximation";
  }
  return { mean, sd, cv: sd / mean, expectedMax, expectedImbalance: expectedMax * n, maxMethod };
}

/** ∫₀¹ 1 − F(x)^n dx for F = Beta(a, b), by Simpson's rule over the region where it matters. */
function expectedMaxIndependent(a: number, b: number, n: number, mean: number, sd: number): number {
  const lo = Math.max(0, mean - 3 * sd);
  const hi = Math.min(1, mean + 14 * sd);
  const steps = 800;
  const h = (hi - lo) / steps;
  const f = (x: number): number => 1 - Math.pow(betaCdf(x, a, b), n);
  let sum = f(lo) + f(hi);
  for (let i = 1; i < steps; i++) sum += (i % 2 === 1 ? 4 : 2) * f(lo + i * h);
  // Below lo the integrand is 1 to within 1 − F(lo)^n ≈ 1 (F(lo) is tiny); above hi it is ~0.
  return lo + (sum * h) / 3;
}

/** P(one node's share > x) on the ring: the Beta(v, M − v) tail. */
export function ringShareExceeds(spec: RingSpec, x: number): number {
  assertRing(spec);
  const m = spec.nodes * spec.vnodes;
  if (spec.nodes === 1) return x < 1 ? 1 : 0;
  return 1 - betaCdf(x, spec.vnodes, m - spec.vnodes);
}

/** Smallest v whose share coefficient of variation is at most `cv` (CV² = (M − v)/(v(M + 1))). */
export function vnodesForCv(nodes: number, cv: number): number {
  if (!Number.isInteger(nodes) || nodes < 2) throw new RangeError("nodes must be an integer >= 2");
  if (!(cv > 0)) throw new RangeError("cv must be > 0");
  for (let v = 1; v <= 1 << 20; v++) {
    if (ringShareStats({ nodes, vnodes: v }).cv <= cv) return v;
  }
  throw new RangeError("cv target needs more than 2^20 vnodes");
}

export interface MovementStats {
  /** Expected fraction of all keys that change node. */
  expected: number;
  /** The least any scheme can move: the keys the new node must own, or the leaving node's keys. */
  minimum: number;
  /** Standard deviation of the moved fraction across random token draws (0 when fixed). */
  sd: number;
  /** True when every moved key goes to (add) or comes from (remove) the changed node. */
  onlyChangedNode: boolean;
}

/** Fraction of keys that move when the cluster goes from N to N + 1 nodes ("add") or N to N − 1. */
export function movement(strategy: ShardStrategy, nodes: number, change: "add" | "remove", vnodes = 1): MovementStats {
  assertRing({ nodes, vnodes });
  if (change === "remove" && nodes < 2) throw new RangeError("cannot remove the only node");
  const minimum = change === "add" ? 1 / (nodes + 1) : 1 / nodes;
  switch (strategy) {
    case "mod":
      return {
        expected: change === "add" ? nodes / (nodes + 1) : (nodes - 1) / nodes,
        minimum,
        sd: 0,
        onlyChangedNode: false,
      };
    case "rendezvous":
      return { expected: minimum, minimum, sd: 0, onlyChangedNode: true };
    case "ring": {
      // The changed node's share: Beta(v, M − v) with M the token count of the larger cluster.
      const big = change === "add" ? nodes + 1 : nodes;
      const m = big * vnodes;
      const sd = Math.sqrt((vnodes * (m - vnodes)) / (m * m * (m + 1)));
      return { expected: minimum, minimum, sd, onlyChangedNode: true };
    }
  }
}

/** Expected load share of the shard that holds the hottest key, under uniform placement. */
export function hotShardShare(hottest: number, shards: number): number {
  if (!(hottest >= 0 && hottest <= 1)) throw new RangeError("hottest must be a probability");
  if (!Number.isInteger(shards) || shards < 1) throw new RangeError("shards must be an integer >= 1");
  return hottest + (1 - hottest) / shards;
}

export interface HotKeyReport {
  /** Expected load share of the hot key's shard. */
  hotShare: number;
  /** hotShare × shards: its load relative to a perfectly even split. */
  imbalance: number;
  /** Cluster throughput, in units of one shard's capacity, before the hot shard saturates. */
  capacity: number;
  /** Ideal throughput with a perfectly even split (= shards). */
  idealCapacity: number;
  /** Largest useful shard count for this key distribution: beyond ≈ 1/p₁ the hot shard caps it. */
  ceiling: number;
}

/**
 * The hot-key story for a popularity vector (most popular first) over `shards` shards, optionally
 * with the hottest key salted into `salt` sub-keys spread over different shards (writes divide by
 * `salt`; reads would fan out to all of them, which this load model does not count). Once salted,
 * the second key may become the hottest; call again with the popularity re-sorted to check.
 */
export function hotKeyReport(popularity: readonly number[], shards: number, salt = 1): HotKeyReport {
  if (popularity.length === 0) throw new RangeError("popularity must not be empty");
  if (!Number.isInteger(salt) || salt < 1) throw new RangeError("salt must be an integer >= 1");
  const ways = Math.min(salt, shards);
  const piece = popularity[0] / ways;
  // One salted piece plus a uniform 1/N of every other key's load.
  const hotShare = piece + (1 - popularity[0]) / shards;
  return {
    hotShare,
    imbalance: hotShare * shards,
    capacity: 1 / hotShare,
    idealCapacity: shards,
    ceiling: piece > 0 ? 1 / piece : Infinity,
  };
}
