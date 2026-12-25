import { missTraffic } from "@/lib/estimation";
import { groupPopularity, lfuHitRatio, lruHitRatio, zipfPopularity } from "@/lib/sim/cache";
import { patternLoad, type CachePattern } from "@/lib/sim/cachePatterns";
import { canEndStale, exploreRaces, type RaceProtocol, type RaceSetup } from "@/lib/sim/cacheRace";
import { coalescedRebuilds, earlyRefreshRebuilds, stampedeRebuilds } from "@/lib/sim/stampede";
import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import { num, pct } from "../forge/shared";

/**
 * Cache Caverns lessons (CURRICULUM H4). Original wording. Every figure and every number in the text that a model
 * can produce comes from a solver; `tests/system-lessons.test.ts` pins the ones worked by hand.
 */
const whole = (ratio: number) => pct(Number(ratio.toFixed(2)));
const count = (v: number) => Math.round(v).toLocaleString("en-US");

// ---- Shared workload: Zipf(1) over 20,000 products ---------------------------------------------------------
const KEYS = 20_000;
const exact = zipfPopularity(KEYS, 1);
const popularity = groupPopularity(exact);
const lru = (share: number) => lruHitRatio(popularity, share * KEYS);
const best = (share: number) => lfuHitRatio(exact, Math.round(share * KEYS));

// ---- Patterns ----------------------------------------------------------------------------------------------
const READS = 10_000, WRITES = 1_000, FLUSH = 5, TTL = 60;
const load = (pattern: CachePattern) => patternLoad(exact, READS, WRITES, pattern);
const NONE = load({ kind: "none" }), ASIDE = load({ kind: "aside" }), THROUGH = load({ kind: "through" });
const BACK = load({ kind: "back", flush: FLUSH }), AROUND = load({ kind: "around", ttl: TTL });
const bar = (label: string, l: { reads: number; writes: number }, note?: string) => ({
  label, values: [l.reads, l.writes], text: `${count(l.reads)} + ${count(l.writes)}`, note,
});

// ---- Races -------------------------------------------------------------------------------------------------
const versionName = (v: number | null) => (v === null ? "empty" : v === 0 ? "old value" : `version ${v}`);
const raceStores = (db: number, cache: number | null) => {
  const stale = cache !== null && cache < db;
  return [{ name: "Database", value: versionName(db) }, { name: "Cache", value: versionName(cache) + (stale ? " (stale)" : ""), bad: stale }];
};
const race = (label: string, setup: RaceSetup, verdict: string) => ({
  label,
  start: raceStores(0, setup.cached ? 0 : null),
  events: exploreRaces(setup).witness!.map((e) => ({ actor: e.actor, text: e.text, stores: raceStores(e.db, e.cache) })),
  verdict,
});
const PROTOCOLS: [RaceProtocol, string][] = [
  ["delete-first", "Delete, then commit"],
  ["delete-after", "Commit, then delete"],
  ["set-after", "Commit, then store the new value"],
  ["lease", "Commit, then delete, fills need a lease"],
  ["versioned", "Commit, then store, newest version wins"],
];
const verdict = (p: RaceProtocol, crash: boolean) => (canEndStale(p, crash) ? { ok: false, text: "can stay stale" } : { ok: true, text: "never stale" });

// ---- Stampede ----------------------------------------------------------------------------------------------
const REBUILD = 0.5, SERVERS = 40, HOT = 2_000;
const RATES = Array.from({ length: 31 }, (_, i) => 100 * Math.pow(10, i / 10));
const threeDigits = (v: number) => num(Number(v.toPrecision(3)));
const curve = (f: (rate: number) => number): [number, number][] => RATES.map((r) => [r, f(r)]);

// ---- Hit ratio ---------------------------------------------------------------------------------------------
const SHARES = Array.from({ length: 31 }, (_, i) => Math.pow(10, -3 + i / 10));
const DB_LIMIT = 2_000;
/** Smallest share of the keys an LRU cache must hold to reach a hit ratio. */
export function lruShareFor(target: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (lru(mid) < target) lo = mid;
    else hi = mid;
  }
  return hi;
}
const NEED_1X = 1 - DB_LIMIT / READS, NEED_10X = 1 - DB_LIMIT / (10 * READS);
const SHARE_1X = lruShareFor(NEED_1X), SHARE_10X = lruShareFor(NEED_10X);

const REBUILDS = [
  { label: "No protection", points: curve((r) => stampedeRebuilds(r, REBUILD)) },
  { label: `Merged per server (${SERVERS})`, points: curve((r) => coalescedRebuilds(r, REBUILD, SERVERS)) },
  { label: "Early refresh", points: curve(() => earlyRefreshRebuilds()) },
  { label: "One shared lock", points: curve((r) => coalescedRebuilds(r, REBUILD, 1)) },
];
const HITS: { label: string; points: [number, number][] }[] = [
  { label: "Best possible", points: SHARES.map((s) => [s, best(s)]) },
  { label: "LRU", points: SHARES.map((s) => [s, lru(s)]) },
  { label: "LRU, all equally popular", points: SHARES.map((s) => [s, s]) },
];

export const CACHE_CAVERNS_LESSONS: SystemLesson[] = [
  {
    id: "cache-patterns",
    level: "H4",
    title: "Write patterns: who updates the cache, and when",
    oneLiner: "Reads decide whether I need a cache; the writes, and what losing one costs, decide which pattern I use.",
    cardTopic: "H4.patterns",
    requirement: `A shop serves **${count(READS)} reads and ${count(WRITES)} writes per second** over ${count(KEYS)} products. A few products get most of the traffic. The database is the bottleneck, and it is the only place where a write is truly safe.

Every pattern below answers the same two questions: who fills the cache on a read, and what happens to the cached copy on a write.`,
    predict: {
      question: "Which pattern gives the database the fewest writes?",
      options: ["Write-back", "Write-through", "Cache-aside", "Write-around"],
      explain: "Only write-back saves later, so many changes to one key become one database write. All the others send every write to the database at once. That delay is also its danger.",
    },
    options: [
      { name: "Cache-aside", how: "The application reads the cache, loads from the database on a miss and stores the result. A write goes to the database, then deletes the entry.", gain: "Works with any store. Only data somebody reads takes up memory. If the cache is down, the application can still read the database.", cost: "The first read after every write is a miss, and every caller must follow the same steps.", pickWhen: "Reads far outnumber writes and you have no special needs. This is the usual default." },
      { name: "Read-through", how: "The cache itself loads a missing value, using a loader you give it.", gain: "One copy of the loading code, and one place to merge simultaneous misses.", cost: "The cache must know your data source. It loads the database just as much as cache-aside does.", pickWhen: "Many services or teams read the same data and keep getting the steps wrong." },
      { name: "Write-through", how: "A write updates the database and the cache before it is confirmed.", gain: "A read right after a write is a hit with the new value.", cost: "Slower writes, and memory spent on values nobody may read.", pickWhen: "Data is read soon after it is written, such as a profile or a session." },
      { name: "Write-back", how: "A write updates the cache and is confirmed. Changed keys are saved to the database later, in batches.", gain: "Fast writes, and repeated changes to one key are merged.", cost: "A cache crash loses confirmed writes that were not saved yet.", pickWhen: "Losing a few seconds of writes is acceptable: view counts, likes, last-seen times." },
      { name: "Write-around", how: "A write goes to the database only. The cached copy stays until it expires.", gain: "Data that is written and rarely read never fills the cache.", cost: `Readers can see the old value until the entry expires, here for up to ${TTL} seconds.`, pickWhen: "Written data is rarely read, such as audit records, or old values do no harm." },
    ],
    decidingFactor: `Ask **what it costs to lose a confirmed write**. If the answer is "money" or "trust", write-back is out unless a durable log sits in front of it.

Then ask **how soon a write is read**. At once: write-through. Some time later, or never: cache-aside or write-around.`,
    figures: [
      {
        kind: "bars",
        title: "Load that reaches the database",
        unit: "operations per second",
        parts: ["Reads", "Writes"],
        rows: [
          bar("No cache", NONE),
          bar("Cache-aside or read-through", ASIDE),
          bar("Write-through", THROUGH),
          bar(`Write-back, saved every ${FLUSH} s`, BACK, `A crash loses about ${count(BACK.atRisk)} confirmed writes on average`),
          bar(`Write-around, ${TTL} s expiry`, AROUND, `Values can be up to ${TTL} s old`),
        ],
        caption: `Steady state, with memory for every product, reads and writes following the same Zipf curve (exponent 1). Cache-aside misses once for each run of writes to a key, so its miss ratio is writes / (reads + writes) = ${whole(ASIDE.reads / READS)}. A real cache also evicts entries, which adds misses to every row but the first.`,
      },
    ],
    atTenX: `At ten times the traffic, the cache still absorbs most of the reads, but **${count(10 * WRITES)} writes per second** now reach the database in every pattern except write-back. A cache does not scale durable writes. Shard the database, or append the writes to a log and apply them in batches.

The other thing that grows is your dependence on the cache. With cache-aside here the database normally sees ${count(ASIDE.reads)} reads per second. If the cache fails, it sees all ${count(READS)}. Limit concurrent database reads, so that a cache failure makes the service slow instead of taking the database down too.`,
    interviewSignal: `Name the pattern, then give the reason in the same sentence: "I would use cache-aside, because reads are ten times the writes and a one-off miss after a write is fine."

- **SDE II:** describes the read path and the write path correctly.
- **Senior:** states what each pattern loses in a crash, and plans for a cache outage.
- **Staff:** questions whether the cache is needed at all, and compares it with a read replica or a better index.`,
    mistakes: `- Choosing write-back for speed and never mentioning lost writes.
- Saying "write-through keeps the cache and the database consistent". It updates two systems, and a crash between the two steps still leaves them different.
- Caching data that is written more often than it is read.`,
  },
  {
    id: "cache-invalidation-races",
    level: "H4",
    title: "Invalidation races: how an old value gets stuck",
    oneLiner: "I commit first and delete second, I keep an expiry time as a safety net, and I add leases or versions if stale data would hurt.",
    cardTopic: "H4.invalidation",
    requirement: `A product price lives in the database and in a cache with a **one-hour expiry**. A price change must be visible within seconds. The page gets **500 reads per second**, and several servers may change prices at the same time.

The database and the cache are two systems with no shared transaction. Between any two steps of one server, another server can run.`,
    predict: {
      question: "A write commits to the database, then deletes the cache entry. Can an old price still sit in the cache afterwards?",
      options: ["Yes, if a reader is slow at the wrong moment", "No, the delete always comes last", "Only if the database is replicated", "Only if two writers run at once"],
      explain: "One reader and one writer are enough. The reader misses and reads the old price, the writer commits and deletes, and only then does the reader store what it read. Step through it below.",
    },
    options: [
      { name: "Delete, then commit", how: "Remove the entry first and update the database second.", gain: "A crash between the steps is harmless: the entry is gone and nothing else has changed.", cost: "Any read between the two steps puts the old value back. On a busy key that happens often.", pickWhen: "Never on its own. Know it so that you can spot it in a review." },
      { name: "Commit, then delete", how: "Update the database first and remove the entry second.", gain: "Simple. Goes wrong only if a reader missed before the commit and stores after the delete.", cost: "Rare is not never, and a crash between the steps leaves the old value in place.", pickWhen: "A rare stale value is acceptable for one expiry period. This covers most systems." },
      { name: "Commit, then store", how: "Write the new value into the cache instead of deleting it.", gain: "No miss after a write.", cost: "Two writers can store in the opposite order to their commits, and the older value wins.", pickWhen: "There is only one writer per key, or each value carries a version." },
      { name: "Lease on a miss", how: "A miss hands the reader a token. A delete cancels the token, and the cache refuses to store without a valid one.", gain: "The late reader can no longer store an old value.", cost: "The cache must support it, for example with a small server-side script.", pickWhen: "Stale values are costly and the data has no version number." },
      { name: "Versioned values", how: "Store a version with each value, and replace it only with a newer one.", gain: "The order of arrival stops mattering, for readers and writers alike.", cost: "Every row needs a version that only grows. If the entry is evicted, the cache forgets which version it had seen.", pickWhen: "Rows already have a version or a commit sequence number." },
    ],
    decidingFactor: `Ask **how long a wrong value may live**, and what it costs meanwhile. An expiry time is the only thing here that puts a limit on every kind of failure, so always set one. With a tolerance of a minute, commit, delete and a one-minute expiry are enough.

If a crash must not leave an old value behind either, let the database drive the deletes: read its change log, or write the delete to an outbox table in the same transaction, and retry until it succeeds.`,
    figures: [
      {
        kind: "race",
        title: "Step through the bad runs",
        runs: [
          race("Delete first", { protocol: "delete-first", readers: 1, writers: 1, cached: true }, "The entry was gone while the database still held the old value, so a perfectly ordinary read put it back."),
          race("Commit first", { protocol: "delete-after", readers: 1, writers: 1, cached: false }, "The reader has to be slower than a commit and a delete together. Rare, but at scale it happens."),
          race("Two writers", { protocol: "set-after", readers: 0, writers: 2, cached: true }, "The commits went in one order and the stores in the other. A delete would have been safe here, because it carries no value."),
        ],
        caption: "Found by trying every possible order of the steps. Each one is a shortest run that leaves an old value in the cache after everybody has finished.",
      },
      {
        kind: "matrix",
        title: "Can an old value stay until it expires?",
        rowHeader: "Protocol",
        columns: ["Everyone finishes", "A writer crashes midway"],
        rows: PROTOCOLS.map(([p, label]) => ({ label, cells: [verdict(p, false), verdict(p, true)] })),
        caption: "Every order of one reader with one or two writers was checked, starting with and without a cached value. The model assumes that nothing is evicted and that reads go to the primary database. A crash right after the commit leaves the old value behind in every protocol that commits first.",
      },
    ],
    atTenX: `Ten times the traffic makes the rare race an everyday event, and brings **read replicas**. A miss that reads a replica two seconds behind the primary can cache the old value even when the steps ran in a perfect order. Fill from the primary for a short time after a write, or issue the delete from the replica's own change log.

With several regions, each has its own cache, and a delete must reach all of them. Send deletes through the same replication stream as the data, so that a delete never arrives before the row it belongs to.`,
    interviewSignal: `Say the order and the reason: "Commit, then delete. If I deleted first, a read in between would cache the old price for an hour."

- **SDE II:** gets the order right and sets an expiry time.
- **Senior:** describes the late reader without being asked, and the crash between the two steps.
- **Staff:** asks how stale each screen may be, and spends the effort only where it matters.`,
    mistakes: `- "We delete the entry, so the cache is consistent."
- Wrapping both steps in a try/catch and calling it a transaction.
- Holding a lock on every read to rule out a race that a short expiry time would have covered.`,
    furtherReading: "Nishtala et al., Scaling Memcache at Facebook (NSDI 2013), describes leases in production.",
  },
  {
    id: "cache-stampede",
    level: "H4",
    title: "Stampedes: when one key expires and everyone rebuilds it",
    oneLiner: "The danger of a hot key is not the miss, it is the thousand misses that arrive before the first one is answered.",
    cardTopic: "H4.stampede",
    requirement: `The home page reads one cached list **${count(HOT)} times per second**. Rebuilding it takes a heavy query of **${REBUILD} seconds**. The entry expires every five minutes. **${SERVERS} application servers** share one cache.

For ${REBUILD} seconds after each expiry the list is missing, and every reader finds that out for itself.`,
    predict: {
      question: "The entry expires and nothing protects it. How many times is the heavy query started?",
      options: [`About ${count(stampedeRebuilds(HOT, REBUILD) - 1)} times`, "Once", `About ${SERVERS} times, once per server`, "About 10 times"],
      explain: `Everyone who arrives in the ${REBUILD} seconds before the first result is stored also misses: ${count(HOT)} x ${REBUILD}. And this is the optimistic figure, because the extra queries slow the database down, which keeps the entry missing for longer.`,
    },
    options: [
      { name: "Merge misses per server", how: "Within one process, the first caller rebuilds and the others wait for its result (single flight).", gain: "A few lines of code and no new parts.", cost: "One rebuild per server is still possible. A hung rebuild makes all its waiters hang, so it needs a timeout.", pickWhen: `You run tens of servers and the database can take tens of these queries.` },
      { name: "Shared lock", how: "The first caller takes a short lock in the cache. The others wait briefly, or use the old value.", gain: "One rebuild for the whole fleet.", cost: "You must handle a holder that dies or outlives its lock, and the others need something to do meanwhile.", pickWhen: "The rebuild is so heavy that even one per server is too many." },
      { name: "Refresh early at random", how: "Each reader may refresh a little before expiry, with a chance that rises steeply as expiry comes near.", gain: "No locks, no waiting. The number of rebuilds does not grow with traffic.", cost: "Needs steady traffic: a key that is rarely read will simply expire. You must store the rebuild time and the expiry time with the value.", pickWhen: "Many busy keys, and you want no coordination between servers." },
      { name: "Serve the old value", how: "Keep the entry past its expiry time and return it while one background task refreshes it.", gain: "Readers never wait, even if the rebuild is slow or failing.", cost: "Readers may get data older than the expiry time. Set a hard limit on its age.", pickWhen: "A slightly old answer is better than a slow one, which is true of most public pages." },
    ],
    decidingFactor: `First ask **whether readers may see an old value for a moment**. If so, serve it while refreshing: this is the only option in which nobody waits.

If not, ask **how many simultaneous rebuilds the database can take**. If it can take one per server, merge misses per server. If not, use a shared lock.`,
    figures: [
      {
        kind: "curve",
        title: "Rebuilds caused by one expiry",
        xLabel: "reads of the key per second",
        yLabel: "rebuilds",
        xLog: true,
        yLog: true,
        xTicks: [100, 1_000, 10_000, 100_000].map((at) => ({ at, label: num(at) })),
        yTicks: [1, 10, 100, 1_000, 10_000].map((at) => ({ at, label: num(at) })),
        series: REBUILDS,
        ...printCurve(REBUILDS, [100, 1_000, 10_000, 100_000], threeDigits, (v) => (v < 10 ? String(Number(v.toFixed(1))) : count(v))),
        caption: `A ${REBUILD} s rebuild, on scales where each step is ten times the last. The model keeps the rebuild time fixed even when the database is overloaded, so the unprotected line is a lower bound. The shared lock is assumed to outlast the rebuild. The early refresh line holds for busy keys only.`,
      },
    ],
    atTenX: `At **${count(10 * HOT)} reads per second** the unprotected key starts about ${count(stampedeRebuilds(10 * HOT, REBUILD) - 1)} rebuilds, and the database is gone. The protected lines do not move: that is why you choose them before you need them.

Two new problems appear instead. The key may be too hot for a single cache node, so keep a copy in each server's memory for a second. And if a job loads many keys at once, they all expire together. Merging misses does not help there, because they are different keys. Add a random amount to each expiry time.`,
    interviewSignal: `When you place a cache in front of a slow query, raise this yourself: "This key is hot and slow to build, so I will serve the old copy while one worker refreshes it."

- **SDE II:** knows the problem and names one fix.
- **Senior:** does the multiplication (rate x rebuild time) and picks a fix from the result.
- **Staff:** covers the cold start as well: after a cache restart every key is missing, so traffic must be let in gradually.`,
    mistakes: `- Adding random expiry times to fix a single hot key. One key still expires at one moment.
- A lock with no expiry time: if the holder dies, the key is never rebuilt.
- Releasing a lock without checking that you still own it.`,
    furtherReading: "Vattani, Chierichetti and Lowenstein, Optimal Probabilistic Cache Stampede Prevention (VLDB 2015), derives the early refresh rule.",
  },
  {
    id: "cache-hit-ratio",
    level: "H4",
    title: "Hit ratio: how much memory is enough?",
    oneLiner: "I size a cache by the misses the database can absorb, not by the hit ratio that sounds good.",
    cardTopic: "H4.maths",
    requirement: `**${count(READS)} reads per second** go to ${count(KEYS)} products of about equal size. The database can take **${count(DB_LIMIT)} reads per second**. How much of the catalogue must an LRU cache hold?

Popularity is uneven. Assume a Zipf curve with exponent 1: the second most popular product gets half the reads of the first, the third a third, and so on. Check that assumption against your own access log.`,
    predict: {
      question: "An LRU cache holds 1 % of the products. Roughly what share of the reads does it answer?",
      options: [whole(lru(0.01)), "1 %", "10 %", "90 %"],
      explain: `A handful of products get a large part of the reads, so even a tiny cache is useful. If every product were equally popular, the answer would be 1 %.`,
    },
    options: [
      { name: "More memory", how: "Hold a larger share of the keys.", gain: "Always helps, and needs no thought.", cost: `Each doubling gives less: from 10 % to 20 % of the keys, LRU goes from ${whole(lru(0.1))} to ${whole(lru(0.2))}.`, pickWhen: "Entries are being evicted while they are still wanted, and memory costs less than database capacity." },
      { name: "Longer expiry", how: "Let entries live longer.", gain: "Free, if entries leave because they expire.", cost: "Older data.", pickWhen: "The cache is not full and the hit ratio is still poor." },
      { name: "A better policy", how: "Count how often keys are used (LFU, or an admission filter in front of LRU).", gain: `Best for small caches: at 1 % of the keys, up to ${whole(best(0.01))} instead of ${whole(lru(0.01))}. It also resists scans.`, cost: "Slower to notice that popularity has changed, unless old counts fade.", pickWhen: "Memory is fixed and popularity changes slowly." },
      { name: "Smaller entries", how: "Compress values, or cache only the fields that are used.", gain: "More keys in the same memory.", cost: "Processor time for each read, or several shapes of the same data to invalidate.", pickWhen: "Values are large and callers use only a small part of them." },
    ],
    decidingFactor: `Work backwards from the **miss budget**. ${count(DB_LIMIT)} of ${count(READS)} reads may miss, so the hit ratio must be at least ${whole(NEED_1X)}. On this curve an LRU cache then needs about **${whole(SHARE_1X)} of the products**.

Look at misses, not hits. Going from 98 % to 99 % sounds small, yet it halves the load on the database.`,
    figures: [
      {
        kind: "curve",
        title: "Hit ratio against cache size",
        xLabel: "share of the products held in the cache",
        yLabel: "hit ratio",
        xLog: true,
        yLog: false,
        xTicks: [0.001, 0.01, 0.1, 1].map((at) => ({ at, label: pct(at) })),
        yTicks: [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, label: pct(at) })),
        series: HITS,
        ...printCurve(HITS, [0.001, 0.01, 0.1, 1], (v) => pct(Number(v.toPrecision(2))), (v) => pct(Number(v.toFixed(3)))),
        caption: `${count(KEYS)} products, Zipf exponent 1, each request independent of the last. "Best possible" always holds the most popular products. LRU is computed with the Che approximation and checked against an exact LRU simulation. Real traffic has bursts of repeated reads, which helps LRU.`,
      },
    ],
    atTenX: `At ten times the traffic the hit ratio stays the same, so the misses grow tenfold too: with ${whole(NEED_1X)} hits the database would see ${count(missTraffic(10 * READS, NEED_1X))} reads per second. To stay within ${count(DB_LIMIT)} you would need a hit ratio of ${whole(NEED_10X)}, and that means holding about **${whole(SHARE_10X)} of the products**.

At that point the cache is a second copy of the database. Compare it with read replicas, or with a small cache inside each server in front of the shared one.`,
    interviewSignal: `Give a number and its source: "The database takes ${count(DB_LIMIT)} reads per second and we have ${count(READS)}, so I need ${whole(NEED_1X)} hits. With skewed traffic that is about a quarter of the catalogue."

- **SDE II:** computes the average read time from the hit ratio.
- **Senior:** starts from the miss budget, and says that the slowest reads are the misses.
- **Staff:** asks what happens when the hit ratio drops to zero after a restart, and how long the cache takes to fill.`,
    mistakes: `- "A 90 % hit ratio is good." It depends on the traffic and on what the database can take.
- Using the rule "20 % of the keys get 80 % of the reads" without looking at the access log.
- Buying memory for a cache whose entries expire before they are read again.`,
    furtherReading: "Che, Tung and Wang, Hierarchical Web Caching Systems (IEEE JSAC, 2002), is the source of the approximation.",
  },
];
