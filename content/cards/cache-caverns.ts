import type { McqCard } from "@/lib/battle/cards";
import { bloomBitsFor, missTraffic, serversNeeded } from "@/lib/estimation";
import { groupPopularity, lfuHitRatio, lruHitRatio, ttlHitRatio, zipfPopularity } from "@/lib/sim/cache";
import { coalescedRebuilds, earlyRefreshRebuilds, stampedeRebuilds } from "@/lib/sim/stampede";
import { num, pct, rate, size } from "../forge/shared";

/**
 * Cache Caverns (CURRICULUM H4): where to cache, patterns, invalidation, stampedes, eviction and hit-ratio maths.
 * Every figure comes from a solver under test; `tests/cache-cards.test.ts` pins the answers worked by hand.
 * The right options are listed first here and shuffled on screen.
 */
type Topic = "where" | "patterns" | "invalidation" | "stampede" | "eviction" | "maths";
const multi = (topic: Topic, id: string, level: 1 | 2 | 3, prompt: string, right: string[], wrong: string[], explain: string): McqCard => ({
  id: `cc-${topic}-${id}`,
  kind: "mcq",
  topic: `H4.${topic}`,
  level,
  prompt,
  options: [...right, ...wrong],
  answer: right.map((_, i) => i),
  explain,
});
const card = (topic: Topic, id: string, level: 1 | 2 | 3, prompt: string, right: string, wrong: [string, string, string], explain: string) =>
  multi(topic, id, level, prompt, [right], wrong, explain);

const whole = (ratio: number) => pct(Number(ratio.toFixed(2)));

// Zipf(1) over 20,000 products: small enough to solve while the page loads.
const KEYS = 20_000;
const exact = zipfPopularity(KEYS, 1);
const popularity = groupPopularity(exact);
const lru = (share: number) => lruHitRatio(popularity, share * KEYS);
const HIT_1 = lru(0.01), HIT_10 = lru(0.1), HIT_20 = lru(0.2);
const BEST_1 = lfuHitRatio(exact, 0.01 * KEYS);

const HOURLY = ttlHitRatio([1], 1 / 3600, 60);
const HOURLY_LONG = ttlHitRatio([1], 1 / 3600, 6 * 3600);
const meanMs = (hit: number, hitMs: number, missMs: number) => `${Number((hit * hitMs + (1 - hit) * missMs).toFixed(2))} ms`;
const HERD = stampedeRebuilds(2000, 0.5);

export const CACHE_CAVERNS_DECK: McqCard[] = [
  // ---- Where to cache ------------------------------------------------------
  card("where", "in-process", 1, "Forty app servers each keep the feature flags in their own memory for 30 seconds. What do you give up compared with one shared cache?",
    "For up to 30 seconds the servers can disagree about a flag", ["Every read of a flag needs a network trip", "The flags are lost when any one server restarts", "The database gets a read for every request"],
    "Local memory is the fastest cache there is, but nobody can reach into forty processes to delete an entry. Fine for flags and configuration if you can live with the delay; for anything stricter, push changes to the servers or read a shared cache."),
  card("where", "cdn-private", 2, "A CDN caches the account page using only the URL as its key. The page greets the user by name. What goes wrong?",
    "One user can be served a page built for another", ["Nothing: the browser sends its cookie to the CDN", "The page loads slowly for users far from the origin", "The CDN runs out of memory"],
    "A cache key must contain everything the response depends on. Mark personal responses private or no-store, or cache the shared shell and fetch the personal part separately. Adding the user id to the key is safe, but almost nothing will be shared."),
  card("where", "layers", 2, "A CDN answers 80 % of reads. Of the rest, a shared cache answers 90 %. What share of reads reaches the database?",
    pct(Number(missTraffic(missTraffic(1, 0.8), 0.9).toFixed(4))), [pct(0.1), pct(0.2), pct(0.15)],
    "Multiply the miss ratios: 0.2 x 0.1. The lower layer also sees a harder mix, because the CDN has already taken the easy, popular requests. Expect its hit ratio to be lower than if it stood alone."),
  card("where", "hot-shard", 2, "One celebrity profile gets most of the reads, and its cache node is overloaded. You double the number of cache shards. What happens?",
    "Little: that key still lives on a single shard", ["Its load halves, because reads spread over the shards", "Its hit ratio falls to zero", "The database takes over the reads"],
    "Sharding spreads keys, not the reads of one key. Keep the hottest keys in the app servers for a second or two, or store several copies under different names and read one at random. Both cost you extra work when the value changes."),
  card("where", "hot-copies", 3, `One key gets ${rate(300_000)} reads. A cache node handles ${rate(100_000)} and you plan for 60 % load. How many copies of the key do you need, each on its own node?`,
    `${serversNeeded(300_000, 100_000, 0.6)}`, [`${serversNeeded(300_000, 100_000, 1)}`, `${serversNeeded(300_000, 100_000, 0.3)}`, "2"],
    "300 / (100 x 0.6) = 5. A write must now update or delete all five copies, so this suits values that are read far more than they change. A copy in each app server's memory with a one-second life often does the job with less machinery."),
  card("where", "do-not-cache", 1, "Which of these is the worst thing to read from a cache?",
    "The balance checked just before approving a withdrawal", ["The list of countries offered in an address form at checkout", "The number of views on a video", "The description of a product"],
    "Ask what a stale answer costs. An old view count costs nothing; an old balance pays out money that is not there. Let the database decide inside the transaction. Showing the balance on a screen is another matter and may well be cached."),
  card("where", "redis-memcached", 2, "You need a live leaderboard: add points, and read the top 100 or one player's rank. Redis or Memcached?",
    "Redis, because a sorted set does both on the server", ["Memcached, because its threads update one shared list faster", "Memcached, because values are plain bytes", "Either: both offer sorted structures"],
    "Memcached stores plain values, so every change to the board would be read, edited and written back by a client. It remains a fair choice for simple cached objects, where its threads and small feature set are an advantage."),

  // ---- Patterns ------------------------------------------------------------
  card("patterns", "aside", 1, "In cache-aside, what happens on a miss?",
    "The application reads the database and then fills the cache", ["The cache reads the database by itself", "The request fails, and the client tries again until the cache is full", "The database pushes the value into the cache"],
    "The application owns both steps, so any store can be the cache and only data that is asked for gets in. When the cache itself loads the value, it is called read-through."),
  card("patterns", "write-back", 1, "What is the main risk of a write-back (write-behind) cache?",
    "Confirmed writes are lost if the cache dies before saving them", ["Every write waits for the database, so bursts slow all users down", "Reads always return old values", "The cache can hold only small values"],
    "It answers first and saves later, which absorbs bursts and merges repeated updates of one key. Use it where losing the last few seconds is acceptable, or put a durable log in front."),
  card("patterns", "write-through", 2, "Why choose write-through over cache-aside for user profiles?",
    "A read just after a write finds the new value in the cache", ["Writes become faster than going to the database alone", "The cache holds only values that somebody reads", "The database can be offline during writes"],
    "Each write goes to both places before it is confirmed. The price is slower writes and a cache filled with values that may never be read. An expiry time limits that waste."),
  card("patterns", "write-around", 2, "Audit records are written all day and almost never read. How should writes treat the cache?",
    "Skip it: write to the database only", ["Write-through, so that reads are fast", "Write-back, so that writes are fast", "Write to the cache only, with a long expiry"],
    "Write-around keeps cold data from pushing out warm data. Write-back would be quick but could lose audit records, which is the one thing they must not do."),
  card("patterns", "like-counter", 2, "A post collects 5,000 likes per second. The shown count may lag, and a crash may lose a second of likes. What fits best?",
    "Count in the cache and save the total every second", ["Update the database row on every like", "Delete the cached count on every like, so it is always fresh", "Lock the row and add the likes one at a time"],
    "This is write-back used on purpose: 5,000 updates of one row become one. The two conditions in the question are what allow it. If every like must survive, append likes to a log and add them up from there. Deleting the entry 5,000 times per second leaves you with no cache."),
  card("patterns", "cache-down", 3, "A cache-aside cache serves 95 % of reads. It goes down completely. What does the database see?",
    `${Math.round(1 / missTraffic(1, 0.95))} times its usual read load`, ["5 % more reads than usual", "About twice its usual read load", "The same load, only slower"],
    "The database was handling 5 % of the reads and now gets all of them. A cache that hides this much load is no longer an optimisation: the system cannot run without it. Plan for its loss with replicas, load shedding, and a limit on concurrent database reads."),
  card("patterns", "read-through", 2, "What does a read-through cache change compared with cache-aside?",
    "The loading code lives in the cache layer, not in every caller", ["Values can no longer become stale", "The first read of a key is a hit, because the cache loads ahead", "Writes no longer reach the database"],
    "One loader also gives you one place to merge simultaneous misses. The cost is a cache that must know your data source, and a load failure that shows up as a cache error. The first read is still a miss."),

  // ---- Invalidation --------------------------------------------------------
  card("invalidation", "delete-not-set", 2, "After a database write, why do many teams delete the cache entry rather than write the new value into it?",
    "Two writers may reach the cache in the opposite order and leave the older value", ["Deleting uses less network than writing", "A cache cannot overwrite an existing key", "Deleting guarantees that no reader can ever see or store an old value again"],
    "Writer A commits, then B commits, but B's cache update arrives first and A's overwrites it. A delete has no value to get wrong. It costs one miss, and a rarer race remains, so keep an expiry time as well."),
  card("invalidation", "delete-first", 2, "A service deletes the cache entry first and updates the database second. What can go wrong between the two steps?",
    "A reader misses, loads the old row and caches it again", ["The database rejects the update because the entry is gone", "Two readers see different cache servers", "The new value is written to the cache twice"],
    "The old value then stays until it expires. Update the database first and delete afterwards: the window shrinks to a much rarer race."),
  card("invalidation", "late-fill", 3, "You update the database and then delete the entry. How can an old value still end up in the cache?",
    "A reader that missed earlier read the old row and stores it after the delete", ["The delete is ignored if nobody reads the key", "The database returns uncommitted data to the next reader, who then caches it", "It cannot: this order is always safe"],
    "It needs a miss, a slow reader and a write at the same moment: rare, but at scale rare things happen daily. Limit it with an expiry time. Remove it by letting a fill succeed only if no delete came since the miss (a lease), or by refusing to replace a newer version."),
  card("invalidation", "crash-between", 3, "The process crashes after the database commit and before the cache delete. What makes sure the entry is still removed?",
    "Deletes driven by the database's change log", ["A try/catch around the delete that logs the error", "Running the delete before the commit", "A second cache server"],
    "Two systems without a shared transaction can always be cut apart. Reading committed changes from the log (change data capture) or from an outbox table retries until the delete is done. An expiry time does not remove the problem, but it does put a ceiling on it. Often that is enough."),
  card("invalidation", "replica-lag", 3, "Reads that miss the cache go to a database replica that is 2 seconds behind. A user saves a change and the entry is deleted. What may happen next?",
    "The next miss loads the old row from the replica and caches it", ["The replica rejects the read until it catches up", "The primary holds the user's next write until the cache is filled again", "Nothing: the delete already fixed the cache"],
    "Two seconds of lag become a whole expiry period of stale data. Fill from the primary for a short time after a write, delete a second time after the usual lag, or issue the delete from the replica's own change log."),
  card("invalidation", "assets", 1, "How do you let browsers cache app.js for a year and still ship a new version today?",
    "Put a hash of the content in the file name", ["Ask users to clear their cache", "Set the expiry to one minute", "Purge the CDN on every release you ship"],
    "A new version has a new name, so nothing ever has to be invalidated. Only the small HTML page that names the file needs a short life. A purge reaches the CDN but not the copies already in browsers."),
  card("invalidation", "own-writes", 2, "Users edit their profile, reload and see the old text. Other people may see the change a minute late. What is the cheapest fix?",
    "Skip the cache for that user for a minute after their own edit", ["Remove the cache for all profiles", "Shorten the expiry to one second for everyone", "Lock the profile for all readers until every cache is updated"],
    "The requirement is to read your own writes, not to be up to date everywhere. Spend the extra reads on the one person who will notice. Asking which reader needs which freshness is a strong move in an interview."),
  card("invalidation", "ttl-meaning", 1, "An entry has a 5-minute expiry and nothing ever deletes it. What does that promise?",
    "A reader sees data at most about 5 minutes old", ["The data changes every 5 minutes", "The entry stays in memory for at least 5 minutes", "The cache is refreshed by itself every 5 minutes"],
    "Expiry limits staleness; it does not schedule a refresh, and a full cache may evict the entry much sooner. If the value was already old when it was stored, for example read from a lagging replica, add that age."),

  // ---- Stampede ------------------------------------------------------------
  card("stampede", "count", 2, "One key gets 2,000 reads per second and takes 0.5 s to rebuild. It expires, and nothing protects it. About how many rebuilds start?",
    `About ${num(Math.round(HERD / 100) * 100).replace("1 K", "1,000")}`, ["1", "About 100", "About 4,000"],
    "Everyone who arrives before the first rebuild is stored also misses: 2,000 x 0.5. In practice it is worse, because a thousand copies of a heavy query slow the database down, which lengthens the rebuild and lets in more."),
  card("stampede", "coalesce", 1, "What does request coalescing (single flight) do?",
    "One caller rebuilds the value while the others wait for its result", ["It joins several keys into one large value", "It refuses requests above a limit", "Every server rebuilds the value at once, and the fastest result is kept"],
    "A thousand simultaneous misses become one query. The waiting callers also share its fate: if the one rebuild hangs, all of them hang. Give it a timeout."),
  card("stampede", "per-server", 3, "Forty app servers each merge their own simultaneous misses. A key with 2,000 reads per second and a 0.5 s rebuild expires. How many rebuilds reach the database?",
    `Up to ${Math.round(coalescedRebuilds(2000, 0.5, 40))}`, ["1", "About 1,000", "Up to 400"],
    "Each server merges only what it can see, so you get one rebuild per server. Forty is often cheap enough. To get down to one you need a shared lock in the cache, and then you must handle a lock holder that dies."),
  card("stampede", "early", 3, "Each request may refresh a busy key a little early, with a probability that rises steeply as expiry comes near (scaled by the rebuild time). How many rebuilds does a cycle cost?",
    `About ${Math.round(earlyRefreshRebuilds(1))}, however busy the key is`, ["Exactly 1, however busy the key is", "About one per app server", "About 1,000 at 2,000 reads per second"],
    `The model gives e, about ${earlyRefreshRebuilds(1).toFixed(1)}, on average. More traffic only makes the first refresh start sooner. No locks and no waiting, but it relies on traffic: a key that is rarely read will simply expire.`),
  card("stampede", "jitter", 2, `A nightly job loads ${num(600_000)} keys, all with a one-hour expiry. An hour later the database is hit hard. What is the simplest fix?`,
    "Add a random few minutes to each expiry time", ["Give all the keys a two-hour expiry", "Merge simultaneous misses on the same key", "Run the job twice a night"],
    `Spread over 10 minutes, the reloads come at no more than about ${rate(600_000 / 600)}. A longer expiry moves the spike, it does not flatten it. Merging misses does not help either, because these are different keys.`),
  card("stampede", "lock-expiry", 3, "The first caller to miss takes a lock in the cache, and the lock expires after 5 seconds. One rebuild takes 8 seconds and then releases the lock. What must the release check?",
    "That the lock still holds this caller's own random token", ["That the cache entry is empty", "That no other caller is waiting for the same lock right now", "Nothing: releasing a lock is always safe"],
    "After 5 seconds someone else may own the lock, and a blind release would free theirs. Compare and delete in one atomic step. For rebuilding a cache, an occasional double rebuild is harmless; if the lock protected money, you would also need fencing tokens."),
  card("stampede", "stale-serve", 2, "What do you accept when you serve the old value while one background task refreshes it?",
    "Some readers get data past its expiry time", ["Readers wait for the whole rebuild", "The database sees one query for every waiting reader", "The key can never be deleted"],
    "Readers stay fast, even when the rebuild is slow or failing. Set a hard limit on how old the value may get, and delete the entry outright when a change must be seen at once."),
  card("stampede", "cold-start", 2, "A deploy emptied the shared cache, and the database is drowning in misses. What helps right now?",
    "Let in a small share of traffic and raise it as the cache fills", ["Restart the database so that it drops the queue of waiting queries", "Send all traffic at once so that the cache fills faster", "Raise the expiry time of every key"],
    "Few requests are enough to load the most popular keys, so the hit ratio climbs quickly at first. Next time, warm the new cache before sending traffic to it, or replace nodes one at a time."),
  multi("stampede", "pick-two", 2, "One very popular key expires and floods the database. Which two of these help with that key?",
    ["Merging simultaneous misses", "Refreshing the key before it expires"], ["Adding more cache shards", "Adding a random few minutes to its expiry time"],
    "Both keep the crowd away from the database. Random expiry times keep different keys from expiring together, but a single key still expires at one moment. Shards spread keys, and this is one key."),

  // ---- Eviction ------------------------------------------------------------
  card("eviction", "lru-structure", 1, "Which structures give an LRU cache constant-time get and put?",
    "A hash map and a doubly linked list", ["A binary heap ordered by last use", "A sorted array of keys and timestamps", "Two hash maps"],
    "The map finds the node; the list moves it to the front and drops the tail. A heap would work, but costs O(log n) per access. You can build this one in the Workshop."),
  card("eviction", "scan", 2, "Every night a report reads every product once. In the morning the LRU cache performs badly. Why?",
    "The scan pushed out the popular items with ones read only once", ["The report deleted the popular items", "Reading an item every night resets its count to zero for the day", "Popular items expire at midnight"],
    "To LRU, the latest item is the best item. Let the report bypass the cache, or use a policy that admits an item only if it is asked for more often than the one it would replace."),
  card("eviction", "lfu-ageing", 2, "A pure LFU cache keeps yesterday's viral video although nobody watches it today. What is missing?",
    "Old counts must fade over time", ["A larger cache", "A second cache for videos only", "Counters that never overflow or lose a hit"],
    "Without ageing, past fame counts for ever and new items never catch up. Real policies halve the counters from time to time. LRU has the opposite nature: it adapts at once and forgets at once."),
  card("eviction", "noeviction", 3, "A Redis instance used as a cache reaches its memory limit and writes start to fail with errors. What is the likely cause?",
    "Its eviction policy is still the default, noeviction", ["Its keys have expired", "It has too few replicas", "Clients read keys faster than it is able to evict them"],
    "By default Redis refuses writes that need more memory instead of dropping your data, which is right for a database and wrong for a cache. Choose an LRU or LFU policy, and do not mix cache entries with data you must keep in one instance."),
  card("eviction", "missing-ids", 2, "Bots request product ids that do not exist. Every request misses the cache and reaches the database. What is the first remedy?",
    "Cache the answer \"not found\" for a short time", ["Raise the expiry time of the products that do exist", "Use LFU in place of LRU", "Add a database index on the id"],
    "Keep it short, or delete it when the id is created, so that a new product is not hidden. If the bots never repeat an id, this only fills your cache with useless entries; then use a Bloom filter or a rate limit."),
  card("eviction", "bloom", 3, `A Bloom filter should reject unknown ids before they reach the database. How much memory for ${num(100e6)} ids with 1 % false positives?`,
    `About ${size(Math.round(bloomBitsFor(100e6, 0.01) / 8 / 1e7) * 1e7)}`, [`About ${size(12e6)}`, `About ${size(1.2e9)}`, `About ${size(12e9)}`],
    "About 9.6 bits per id, whatever the length of the id. It never rejects an id that was added, so new ids must be added at once, before anyone can ask for them. A plain Bloom filter cannot remove ids; those become false positives until you rebuild it."),

  // ---- Hit-ratio maths -----------------------------------------------------
  card("maths", "mean", 1, "A hit takes 1 ms and a miss takes 51 ms. The hit ratio is 90 %. What is the average read time?",
    meanMs(0.9, 1, 51), [meanMs(0.99, 1, 51), meanMs(0.5, 1, 51), "1 ms"],
    "0.9 x 1 + 0.1 x 51 = 6. The misses contribute 5.1 of the 6 ms, so raising the hit ratio pays far more than making hits faster."),
  card("maths", "p99", 2, "Hits take 1 ms, misses 50 ms, and the hit ratio is 95 %. What is the 99th percentile?",
    "About 50 ms: it falls among the misses", ["About 1 ms: most reads are hits", `About ${meanMs(0.95, 1, 50)}: the average`, "About 25 ms: halfway between"],
    "The slowest 5 % of reads are misses, so everything beyond the 95th percentile is a miss. A cache moves the median and the load on the database. To improve the tail, make the miss itself faster, or get the hit ratio above 99 %."),
  card("maths", "small-cache", 2, `Requests over ${num(KEYS)} products follow a Zipf curve with exponent 1. An LRU cache holds 1 % of them. Roughly what hit ratio do you get?`,
    `About ${whole(HIT_1)}`, ["About 1 %", "About 10 %", "About 95 %"],
    `Popularity is so uneven that a tiny cache already catches a large share of the requests. Holding exactly the most popular 1 % would give ${whole(BEST_1)}; LRU loses some room to items seen only once. If all products were equally popular, the answer would be 1 %.`),
  card("maths", "double", 3, `Same ${num(KEYS)} products (Zipf, exponent 1). You double the LRU cache from 10 % to 20 % of them. What happens to the hit ratio?`,
    `It goes from about ${whole(HIT_10)} to about ${whole(HIT_20)}`, ["It doubles", `It goes from about ${whole(HIT_10)} to about ${whole(0.99)}`, "It stays the same"],
    `Each doubling buys less than the one before. But look at it from the database: misses fall from ${whole(1 - HIT_10)} to ${whole(1 - HIT_20)}, about ${Math.round((1 - (1 - HIT_20) / (1 - HIT_10)) * 100)} % less load. Whether that is worth twice the memory is a question of cost, so compare it with the price of a replica.`),
  card("maths", "ttl-bound", 3, "Each item is read about once an hour and expires after 60 seconds. The cache is half empty and the hit ratio is poor. What would help?",
    "A longer expiry time", ["More memory for the cache", "LFU instead of LRU", "More cache shards"],
    `With one read per hour, a 60-second life gives a hit ratio of about ${pct(Number(HOURLY.toFixed(3)))}; six hours would give about ${whole(HOURLY_LONG)}. Items leave because they expire, not because they are pushed out, so memory and policy are not the limit. Ask first how stale the data may be.`),
];
