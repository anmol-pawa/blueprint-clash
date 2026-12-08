// Preset scenarios for the /dev/sim playground (ARCH §4). Pure data: a topology plus a
// piecewise traffic profile. Every number is illustrative (a teaching model, not a benchmark).
import type { RateStep, Topology } from "./topology";

export interface Scenario {
  id: string;
  name: string;
  /** One line on what the preset shows. */
  lesson: string;
  topology: Topology;
  traffic: RateStep[];
  /** Simulated seconds to run. */
  seconds: number;
}

export const PRESETS: readonly Scenario[] = [
  {
    id: "single",
    name: "One server, rising load",
    lesson: "Latency stays flat until utilisation nears 1, then the queue grows every second the load stays above capacity.",
    topology: {
      entry: "api",
      components: [{ id: "api", servers: 4, serviceRate: 50, queueLimit: 2000, timeout: 5 }],
      edges: [],
    },
    traffic: [
      { from: 0, rate: 120 },
      { from: 20, rate: 180 },
      { from: 40, rate: 215 },
      { from: 60, rate: 120 },
    ],
    seconds: 100,
  },
  {
    id: "web-db",
    name: "Web tier and a database",
    lesson: "The slowest tier sets the ceiling: adding web servers does nothing once the database is saturated.",
    topology: {
      entry: "web",
      components: [
        { id: "web", servers: 8, serviceRate: 100, queueLimit: 4000, timeout: 3 },
        { id: "db", servers: 4, serviceRate: 120, queueLimit: 1000, timeout: 2 },
      ],
      edges: [{ from: "web", to: "db", weight: 1, latency: 0.001, retries: 0 }],
    },
    traffic: [
      { from: 0, rate: 300 },
      { from: 30, rate: 550 },
      { from: 70, rate: 300 },
    ],
    seconds: 110,
  },
  {
    id: "cache-aside",
    name: "Cache in front of the database",
    lesson: "With a 90 % hit ratio only 10 % of reads reach the database. Raise the api→db weight (the miss ratio) from 0.1 to 0.3 and the same traffic overloads it.",
    topology: {
      entry: "api",
      components: [
        { id: "api", servers: 8, serviceRate: 200, queueLimit: 4000, timeout: 3 },
        { id: "cache", servers: 4, serviceRate: 2000, queueLimit: 4000, timeout: 1 },
        { id: "db", servers: 2, serviceRate: 100, queueLimit: 400, timeout: 2 },
      ],
      edges: [
        { from: "api", to: "cache", weight: 1, latency: 0.0005, retries: 0 },
        { from: "api", to: "db", weight: 0.1, latency: 0.001, retries: 0 },
      ],
    },
    traffic: [
      { from: 0, rate: 800 },
      { from: 40, rate: 1400 },
      { from: 80, rate: 800 },
    ],
    seconds: 120,
  },
  {
    id: "cache-flush",
    name: "Cache flush stampede",
    lesson: "At second 60 the cache is flushed and every read misses at once: the database gets twice its steady load and sheds requests for a few seconds while the cache refills. Doubling the cache capacity raises the steady hit ratio but leaves the stampede unchanged, because a refilling cache misses the same keys whatever its size; headroom, warming before cutover or coalescing misses is what helps.",
    topology: {
      entry: "api",
      components: [
        { id: "api", servers: 10, serviceRate: 200, queueLimit: 4000, timeout: 3 },
        { id: "cache", servers: 4, serviceRate: 2000, queueLimit: 4000, timeout: 1 },
        { id: "db", servers: 5, serviceRate: 100, queueLimit: 150, timeout: 2 },
      ],
      edges: [
        { from: "api", to: "cache", weight: 1, latency: 0.0005, retries: 0 },
        {
          from: "api",
          to: "db",
          weight: 1,
          latency: 0.001,
          retries: 0,
          cache: { keys: 50_000, zipf: 1, policy: "lru", capacity: 5000, ttl: 0, flushAt: [60], startWarm: true },
        },
      ],
    },
    traffic: [{ from: 0, rate: 1500 }],
    seconds: 120,
  },
  {
    id: "mixed-pool",
    name: "Round robin on a mixed pool",
    lesson: "Four instances, one of them older and half as fast. At 560 req/s the pool runs at ρ 0.8 and looks healthy, but round robin gives every instance 140 req/s: the slow one runs at ρ 1.4, fills its queue and sheds requests while the other three idle at 0.7. Switch to least connections or power of two (they steer work to whoever drains), or weight the slow instance 1 against 2 for the others, and the errors vanish with no new hardware.",
    topology: {
      entry: "lb",
      components: [
        { id: "lb", servers: 8, serviceRate: 2000, queueLimit: 8000, timeout: 5 },
        {
          id: "app",
          servers: 8,
          serviceRate: 100,
          queueLimit: 200,
          timeout: 2,
          balancer: {
            algorithm: "round-robin",
            instances: [
              { servers: 2, serviceRate: 100, weight: 1 },
              { servers: 2, serviceRate: 100, weight: 1 },
              { servers: 2, serviceRate: 100, weight: 1 },
              { servers: 2, serviceRate: 50, weight: 1 },
            ],
          },
        },
      ],
      edges: [{ from: "lb", to: "app", weight: 1, latency: 0.0005, retries: 0 }],
    },
    traffic: [
      { from: 0, rate: 350 },
      { from: 30, rate: 560 },
      { from: 90, rate: 350 },
    ],
    seconds: 130,
  },
  {
    id: "autoscale-spike",
    name: "Autoscaling behind a spike",
    lesson: "Traffic quadruples at 60 s and the app tier needs 10 instances at its 60 % target. A saturated instance reports at most 100 %, so one evaluation can grow the fleet only to about 1/0.6 of its size, and every step waits for a 45 s boot, a 30 s warm-up and a 60 s metric window: full capacity arrives at 315 s and about 12 % of requests fail. The ratio policy multiplies booting instances by a stale metric: it has capacity by 140 s (about 4 % fail) but overshoots to the 30-instance cap, and with the scale-in window at 0 it flaps between 6 and 30 under steady load. If the peak is known, raise min to 10 before it: no errors, for 28 % more instance-seconds than tracking.",
    topology: {
      entry: "lb",
      components: [
        { id: "lb", servers: 8, serviceRate: 2000, queueLimit: 8000, timeout: 5 },
        {
          id: "app",
          servers: 2,
          serviceRate: 50,
          queueLimit: 2000,
          timeout: 10,
          autoscale: { policy: "tracking", min: 2, max: 30, target: 0.6, interval: 15, window: 60, delay: 45, warmup: 30, scaleInWindow: 300 },
        },
      ],
      edges: [{ from: "lb", to: "app", weight: 1, latency: 0.0005, retries: 0 }],
    },
    traffic: [
      { from: 0, rate: 150 },
      { from: 60, rate: 600 },
      { from: 420, rate: 150 },
    ],
    seconds: 900,
  },
  {
    id: "replica-lag",
    name: "Read replicas and failover",
    lesson: "Nine reads to every write. At 800 req/s each replica applies 80 writes/s on one apply thread rated 100/s (ρ 0.8): lag averages 100 ms and about 16 % of replica reads return an old value, far more on the hottest keys. From 60 s writes reach 110/s, more than the thread can apply: the backlog grows 10 writes a second, lag climbs past 4 s and about 70 % of replica reads are stale, yet no request fails, so an error-rate alert stays silent; watch lag. At 150 s the primary crashes: async replication loses about 4 acknowledged writes (λw × d) and writes fail for 15 s (10 s to detect, 5 s to promote); two replicas carry the reads afterwards. Semi-sync loses none for 100 ms more per commit. Pinning reads to the primary only fixes the reads you pin: pin them all and the 500 req/s primary drowns.",
    topology: {
      entry: "app",
      components: [
        { id: "app", servers: 16, serviceRate: 200, queueLimit: 8000, timeout: 5 },
        {
          id: "db",
          servers: 5,
          serviceRate: 100,
          queueLimit: 500,
          timeout: 2,
          replication: {
            replicas: 3,
            readShare: 0.9,
            primaryReads: 0,
            applyRate: 100,
            shipDelay: 0.05,
            mode: "async",
            keys: 1000,
            zipf: 1,
            crashAt: [150],
            detectSeconds: 10,
            promoteSeconds: 5,
          },
        },
      ],
      edges: [{ from: "app", to: "db", weight: 1, latency: 0.001, retries: 0 }],
    },
    traffic: [
      { from: 0, rate: 800 },
      { from: 60, rate: 1100 },
      { from: 100, rate: 800 },
    ],
    seconds: 220,
  },
  {
    id: "shard-rebalance",
    name: "Adding a shard: mod N vs consistent hashing",
    lesson: "Four shards of 500 req/s each, keys spread by hash mod N. Popularity is uneven (Zipf 0.8 over 20,000 keys), so the hottest shard carries about 27 % of the load: at 1500 req/s it runs at ρ 0.81 while the cluster shows 0.75. At 40 s traffic reaches 2000 req/s and that shard sheds. A fifth shard joins at 60 s. Mod N gives most keys a new home (16,088 of 20,000, about N/(N+1)): copying 400 keys/s takes 41 s, every shard spends capacity sending and receiving, and errors last until 99 s. Switch the strategy to ring or rendezvous: only about 1/5 of the keys move, all of them onto the new shard, the copy takes 10 s and the last error is at 68 s.",
    topology: {
      entry: "db",
      components: [
        {
          id: "db",
          servers: 2,
          serviceRate: 250,
          queueLimit: 500,
          timeout: 2,
          sharding: {
            strategy: "mod",
            shards: 4,
            vnodes: 64,
            keys: 20000,
            zipf: 0.8,
            seed: 7,
            migrationRate: 400,
            migrationCost: 0.5,
            changes: [
              { at: 60, action: "add" },
            ],
          },
        },
      ],
      edges: [],
    },
    traffic: [
      { from: 0, rate: 1500 },
      { from: 40, rate: 2000 },
    ],
    seconds: 180,
  },
  {
    id: "hot-key",
    name: "A hot key makes a hot shard",
    lesson: "Eight shards (4000 req/s in all), keys Zipf 1.2 over 20,000. The single hottest key is about 20 % of all requests, and the shard that owns it carries about 26 %. At 2400 req/s the cluster is only at ρ 0.6, yet that shard is offered 630 req/s against its 500. Shards nine and ten join at 60 s and 100 s and barely help: the hottest share only falls to about 24 %, so errors never stop. No placement can split one key, so this store can never serve more than about 500 / 0.20 ≈ 2450 req/s. The fixes work per key: cache it in front, replicate it for reads, or salt it across several shards and pay a fan-out on reads.",
    topology: {
      entry: "db",
      components: [
        {
          id: "db",
          servers: 2,
          serviceRate: 250,
          queueLimit: 500,
          timeout: 2,
          sharding: {
            strategy: "ring",
            shards: 8,
            vnodes: 64,
            keys: 20000,
            zipf: 1.2,
            seed: 7,
            migrationRate: 400,
            migrationCost: 0.5,
            changes: [
              { at: 60, action: "add" },
              { at: 100, action: "add" },
            ],
          },
        },
      ],
      edges: [],
    },
    traffic: [
      { from: 0, rate: 1500 },
      { from: 30, rate: 2400 },
    ],
    seconds: 160,
  },
  {
    id: "quorum",
    name: "Leaderless quorums and node crashes",
    lesson: "Three nodes hold every key; 1000 req/s, four in five are reads, keys Zipf 1.1, about 20 ms to reach a replica. With R = W = 2 (R + W > N) no read is ever stale, but each read asks two nodes and waits for the slower: reads average about 38 ms and writes 28 ms. Node 1 is down from 60 s to 140 s and node 2 from 100 s to 115 s: with one node left neither quorum can form, so for 15 s everything fails (91.7 % success over the run). Set R = W = 1: nothing fails and reads take about 24 ms, but about 6 % of reads return an old value, most of them on the hot keys. R = 1, W = 3 keeps reads fast and fresh, yet writes fail for all 80 s that node 1 is down; R = 3, W = 1 fails reads instead. A larger R also costs capacity: every read is served R times.",
    topology: {
      entry: "app",
      components: [
        { id: "app", servers: 16, serviceRate: 200, queueLimit: 8000, timeout: 5 },
        {
          id: "db",
          servers: 4,
          serviceRate: 300,
          queueLimit: 2000,
          timeout: 1,
          quorum: {
            n: 3,
            r: 2,
            w: 2,
            readShare: 0.8,
            networkDelay: 0.02,
            keys: 10_000,
            zipf: 1.1,
            outages: [
              { node: 0, at: 60, recoverAt: 140 },
              { node: 1, at: 100, recoverAt: 115 },
            ],
          },
        },
      ],
      edges: [{ from: "app", to: "db", weight: 1, latency: 0.001, retries: 0 }],
    },
    traffic: [{ from: 0, rate: 1000 }],
    seconds: 180,
  },
  {
    id: "queue-burst",
    name: "Queue: burst, retries, DLQ and a consumer pause",
    lesson: "Producers publish 120 msg/s, then 400 msg/s from 30 s to 60 s. Ten consumers finish 200 attempts a second and each attempt writes to a database that handles 240 a second. The queue absorbs the burst: about 6,200 messages wait, the oldest for 31 s, the database never passes 83 % utilisation and every publish succeeds. Call the database directly instead and it is offered 400 a second and fails about 10 % of requests. Half a percent of messages are poison: each is tried 5 times (1, 2, 4, 8 s apart) and then dead-lettered, 213 over the run. The consumers are paused from 180 s to 210 s (a bad deploy): 3,600 messages pile up and are cleared by about 259 s. Double the consumers and the queue drains faster but the database is offered 400 a second; its failures come back as about 15,600 retries and more dead letters, still with no producer errors. A queue moves the bottleneck, it does not remove it. Cap the queue at 2,000 messages and about 5,800 publishes are rejected: the limit turns delay back into errors.",
    topology: {
      entry: "api",
      components: [
        { id: "api", servers: 16, serviceRate: 200, queueLimit: 8000, timeout: 5 },
        {
          id: "queue",
          servers: 10,
          serviceRate: 20,
          queueLimit: 30_000,
          timeout: 1,
          queue: {
            failure: { poisonShare: 0.005, transientFailure: 0.02 },
            retry: { maxAttempts: 5, backoffBase: 1, backoffFactor: 2, backoffCap: 30 },
            publishLatency: 0.005,
            pauses: [{ at: 180, until: 210 }],
          },
        },
        { id: "db", servers: 4, serviceRate: 60, queueLimit: 400, timeout: 1 },
      ],
      edges: [
        { from: "api", to: "queue", weight: 1, latency: 0.001, retries: 0 },
        { from: "queue", to: "db", weight: 1, latency: 0.001, retries: 0 },
      ],
    },
    traffic: [
      { from: 0, rate: 120 },
      { from: 30, rate: 400 },
      { from: 60, rate: 120 },
    ],
    seconds: 300,
  },
  {
    id: "retry-storm",
    name: "Retry storm after a spike",
    lesson: "A spike to 1.5× the capacity of orders becomes about 4× once three retries pile on, yet goodput stays capped at capacity, and the retry load lingers after traffic falls. Set retries to 0 to compare. (This fluid model wastes no work on abandoned calls, so it recovers; real systems can stay down.)",
    topology: {
      entry: "gateway",
      components: [
        { id: "gateway", servers: 16, serviceRate: 200, queueLimit: 8000, timeout: 5 },
        { id: "orders", servers: 4, serviceRate: 100, queueLimit: 200, timeout: 1 },
      ],
      edges: [{ from: "gateway", to: "orders", weight: 1, latency: 0.002, retries: 3 }],
    },
    traffic: [
      { from: 0, rate: 300 },
      { from: 20, rate: 600 },
      { from: 30, rate: 300 },
    ],
    seconds: 90,
  },
  {
    id: "rate-limit",
    name: "Rate limiter in front of a service",
    lesson: "Clients send 250 req/s, a 500 req/s burst from 30 s to 33 s, then 600 req/s from 60 s to 90 s. Orders finishes 400 a second. The gateway's token bucket refills 360 tokens a second and holds 200: the burst passes in full for its first 1.4 s, then the excess gets an instant 429. Through the surge orders runs at 90 % and admitted requests take about 78 ms. Remove the limiter (bucket off) and orders is offered 600 a second: its queue fills and every request waits about a second, though success rises from 82.5 % to 86.4 %, because the limit sits below capacity on purpose; headroom costs throughput. Deepen the bucket to 2,000 tokens and the surge's first 8 s pass in full, so orders' queue fills anyway: the bucket depth is the burst you push downstream. Let clients retry a 429 twice and the gateway sees about 52 % more requests for 1.3 points more success: retries without backoff mostly multiply load.",
    topology: {
      entry: "clients",
      components: [
        { id: "clients", servers: 64, serviceRate: 1000, queueLimit: 0, timeout: 1 },
        {
          id: "gateway",
          servers: 16,
          serviceRate: 200,
          queueLimit: 8000,
          timeout: 5,
          rateLimit: { limiter: { kind: "tokenBucket", capacity: 200, refillRate: 360 } },
        },
        { id: "orders", servers: 4, serviceRate: 100, queueLimit: 400, timeout: 1 },
      ],
      edges: [
        { from: "clients", to: "gateway", weight: 1, latency: 0.02, retries: 0 },
        { from: "gateway", to: "orders", weight: 1, latency: 0.001, retries: 0 },
      ],
    },
    traffic: [
      { from: 0, rate: 250 },
      { from: 30, rate: 500 },
      { from: 33, rate: 250 },
      { from: 60, rate: 600 },
      { from: 90, rate: 250 },
    ],
    seconds: 120,
  },
  {
    id: "cdn",
    name: "CDN with an origin shield",
    lesson: "Clients send 4,000 req/s from four regions (NA 45 %, EU 30 %, APAC 20 %, SA 5 %) for 10,000 objects, and copies live 60 s. NA's edge hits 92 % of requests, quiet SA's only 59 %. The shield catches 71 % of edge misses, so the origin (400 req/s) sees about 154 req/s, ρ 0.39, and requests average 32 ms. Turn the shield off: edges hit a little more (88.5 % vs 86.8 %, because copies no longer expire together), but every region refetches on its own, so the origin gets 460 req/s at ρ 1.15 and is overloaded all run (about 97 % success, 97 ms). At 90 s every tier is purged: in that second the origin is asked for about 2,400 objects, six times its capacity, and about 12 % of requests fail over the next 10 s (31 % with no shield) while the edges refill to 65 % hits within 5 s. Raise the TTL to 300 s and the origin's steady load falls to ρ 0.08, but the purge herd is just as big: a purge costs the same whatever the TTL.",
    topology: {
      entry: "clients",
      components: [
        { id: "clients", servers: 64, serviceRate: 1000, queueLimit: 0, timeout: 1 },
        {
          id: "edge",
          servers: 64,
          serviceRate: 500,
          queueLimit: 1000,
          timeout: 1,
          cdn: {
            regions: [
              { name: "NA", share: 0.45 },
              { name: "EU", share: 0.3 },
              { name: "APAC", share: 0.2 },
              { name: "SA", share: 0.05 },
            ],
            keys: 10000,
            zipf: 0.8,
            locality: 0.4,
            policy: "ttl",
            ttl: 60,
            edgeCapacity: 2000,
            shield: true,
            shieldCapacity: 5000,
            shieldLatency: 0.015,
            purgeAt: [90],
          },
        },
        { id: "origin", servers: 8, serviceRate: 50, queueLimit: 200, timeout: 1 },
      ],
      edges: [
        { from: "clients", to: "edge", weight: 1, latency: 0.01, retries: 0 },
        { from: "edge", to: "origin", weight: 1, latency: 0.06, retries: 0 },
      ],
    },
    traffic: [{ from: 0, rate: 4000 }],
    seconds: 180,
  },
];

export function presetById(id: string): Scenario | undefined {
  return PRESETS.find((p) => p.id === id);
}

/**
 * Deep copy so the playground can edit a preset without mutating the shared constant. Structured
 * clone, not JSON, so `maxAttempts: Infinity` (a queue with no DLQ) survives the copy.
 */
export function cloneScenario(s: Scenario): Scenario {
  return structuredClone(s);
}
