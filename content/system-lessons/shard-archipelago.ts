import { anySlow } from "@/lib/estimation/latency";
import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import { hotShardLoad, minimalResizeMoved, modResizeMoved, scatterCapacity, shardsForHotKey } from "@/lib/sim/shardPlan";
import { ringShareStats } from "@/lib/sim/sharding";
import { num, pct } from "../forge/shared";

/**
 * Shard Archipelago lessons (CURRICULUM H6). Original wording. Every figure and every number in the text that a model
 * can produce comes from a solver; `tests/shard-content.test.ts` pins the ones worked by hand.
 */
const whole = (ratio: number) => pct(Number(ratio.toFixed(2)));
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const hours = (bytes: number, perSecond: number) => Number((bytes / perSecond / 3600).toPrecision(2));
const logGrid = (from: number, decades: number, perDecade: number) => [...new Set(Array.from({ length: decades * perDecade + 1 }, (_, i) => Math.round(from * Math.pow(10, i / perDecade))))];

// ---- Partition key -----------------------------------------------------------------------------------------
const ORDERS = 20_000, SHARDS = 16, SHARD_WRITES = 2_500, SHOP = 0.02, COUNTRY = 0.4;
const busiest = (hottest: number) => hotShardLoad({ total: ORDERS, hottest }, SHARDS);
const keyBar = (label: string, load: number, note?: string) => ({ label, values: [load], text: count(load), note });

// ---- Rebalancing -------------------------------------------------------------------------------------------
const NODES = 10, DATA = 10e12, COPY = 200e6;
const tb = (share: number) => `${Number(((share * DATA) / 1e12).toPrecision(2))} TB`;
const moveBar = (label: string, share: number) => ({ label, values: [(share * DATA) / 1e12], text: tb(share), note: `${whole(share)} of the keys` });
const TOKENS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];
const uneven = (nodes: number, vnodes: number) => ringShareStats({ nodes, vnodes }).expectedImbalance;
const RING = [100, 10].map((n) => ({ label: `${n} nodes`, points: TOKENS.map((v): [number, number] => [v, uneven(n, v)]) }));

// ---- Hot key -----------------------------------------------------------------------------------------------
const COMMENTS = 100_000, FINAL = 0.05, LIMIT = 6_000;
const hot = (salt: number, scale = 1) => shardsForHotKey({ total: COMMENTS * scale, hottest: FINAL, salt }, LIMIT);
const EVEN = Math.ceil(COMMENTS / LIMIT);
const HOT_SHARDS = logGrid(10, 2, 15);
const hotLine = (label: string, salt: number) => ({ label, points: HOT_SHARDS.map((n): [number, number] => [n, hotShardLoad({ total: COMMENTS, hottest: FINAL, salt }, n)]) });
const HOT = [hotLine("One key", 1), hotLine("Split into 4", 4), hotLine("Split into 10", 10), { label: "Perfectly even", points: HOT_SHARDS.map((n): [number, number] => [n, COMMENTS / n]) }];

// ---- Cross-shard queries -----------------------------------------------------------------------------------
const PER_SHARD = 5_000, QUERIES = 60_000, NO_KEY = 0.05;
const CROSS_SHARDS = logGrid(1, 3, 10);
const CROSS = [0, 0.01, 0.05, 0.2].map((f) => ({ label: f === 0 ? "Every query has the key" : `${whole(f)} ask every shard`, points: CROSS_SHARDS.map((n): [number, number] => [n, scatterCapacity(PER_SHARD, n, f)]) }));
const NOW = scatterCapacity(PER_SHARD, SHARDS, NO_KEY);
/** Fewest shards that serve `load`, by trying each count. */
export function shardsForScatter(load: number, fanOut: number): number {
  if (fanOut > 0 && load >= PER_SHARD / fanOut) return Infinity;
  let n = 1;
  while (scatterCapacity(PER_SHARD, n, fanOut) < load - 1e-6) n++;
  return n;
}
const threeDigits = (v: number) => num(Number(v.toPrecision(3)));

export const SHARD_ARCHIPELAGO_LESSONS: SystemLesson[] = [
  {
    id: "shard-partition-key",
    level: "H6",
    title: "The partition key: which rows live together",
    oneLiner: "I pick the key from the most frequent query, then check that its biggest value fits on one shard.",
    cardTopic: "H6.key",
    requirement: `A marketplace stores **${count(ORDERS)} new orders per second** on **${SHARDS} shards**. Each shard can take ${count(SHARD_WRITES)} writes per second. The largest shop places **${whole(SHOP)}** of all orders, and the largest country **${whole(COUNTRY)}**.

Nine queries in ten ask for the latest orders of one shop. The rest fetch one order by its id, or everything from the last hour. The partition key decides which of these can be answered by a single shard.`,
    predict: {
      question: "The table is split by order time, one range per shard. How many shards take the new orders right now?",
      options: ["One", `All ${SHARDS}`, `${SHARDS / 2}`, "It depends on the shop"],
      explain: `Every new order carries the current time, so they all fall into the newest range. One shard gets ${count(ORDERS)} writes per second and ${SHARDS - 1} shards get none. Adding shards does not change that.`,
    },
    options: [
      { name: "Range of the order time", how: "Each shard holds a span of time.", gain: "A time span is read in order from one or two shards, and old ranges are easy to archive.", cost: "All new writes go to one shard.", pickWhen: "Writes are few and most reads are time spans. Otherwise put another field in front of the time." },
      { name: "Hash of the order id", how: "Each order goes to a shard picked by its id.", gain: "The most even spread there is, since every id is used once.", cost: "The orders of one shop are scattered over every shard.", pickWhen: "Rows are nearly always read one at a time by id." },
      { name: "Hash of the shop, sorted by time inside", how: "The shop picks the shard. Within it, the orders of a shop are kept in time order.", gain: "The main query reads one short stretch of one shard.", cost: "A very large shop makes one shard busy, and a query without the shop must ask every shard.", pickWhen: "Most queries name the shop, and no shop outgrows a shard. It fits here." },
      { name: "Lookup table", how: "A small table says which shard holds which shop.", gain: "Any shop can be moved, and a giant can have a shard to itself.", cost: "One more lookup on every request, and a service that must never be down. Cache it in the clients.", pickWhen: "Tenants differ enormously in size, or some must stay in a certain region." },
    ],
    decidingFactor: `**Which query must be fast, and does it name the key?** Then **how big is the largest value** of that key? Here the largest shop needs ${count(ORDERS * SHOP)} writes per second, well within one shard.

A good key passes three checks: many different values, no giant among them, and present in the queries you run most.`,
    figures: [
      {
        kind: "bars",
        title: "Writes on the busiest shard",
        unit: "writes per second",
        parts: ["Writes"],
        rows: [
          keyBar("Order time (range)", ORDERS, "Every new order lands on the newest range"),
          keyBar("Country (hash)", busiest(COUNTRY), "The largest country alone overloads its shard"),
          keyBar("Shop (hash)", busiest(SHOP), `Within the limit of ${count(SHARD_WRITES)}`),
          keyBar("Order id (hash)", busiest(0), "An even split"),
        ],
        caption: `${SHARDS} shards. For a hashed key: the largest value, plus an equal share of everything else. This is an average over all placements. In a real one some shards are fuller by chance, so leave headroom.`,
      },
      {
        kind: "matrix",
        title: "How many shards does each query ask?",
        rowHeader: "Partition key",
        columns: ["Latest orders of one shop", "One order by id", "All orders of the last hour"],
        rows: [
          { label: "Order time (range)", cells: [{ ok: false, text: "every range the shop has orders in" }, { ok: false, text: "all" }, { ok: true, text: "one or two" }] },
          { label: "Order id (hash)", cells: [{ ok: false, text: "all" }, { ok: true, text: "one" }, { ok: false, text: "all" }] },
          { label: "Shop (hash)", cells: [{ ok: true, text: "one" }, { ok: false, text: "all, unless the id contains the shop" }, { ok: false, text: "all" }] },
        ],
        caption: "No key wins every column. Put the most frequent query on one shard, and give the others an index or a copy of the data.",
      },
    ],
    atTenX: `At ${count(10 * ORDERS)} orders per second you need more shards, but the largest shop now writes **${count(10 * ORDERS * SHOP)} per second, more than one shard can take**. No number of shards fixes that, because a shop still lives on one of them.

Extend the key for the giants with a bucket number, so that their orders sit on several shards. Reading them means asking those few and merging. Adding the month instead would keep partitions small, but this month's orders would still all go to one shard.`,
    interviewSignal: `Tie the key to a query: "Nine in ten reads are for one shop, so I partition by shop and sort by time. The largest shop is 2 % of the writes, which still fits on a shard."

- **SDE II:** picks a key that spreads the data and serves the main query.
- **Senior:** asks for the size of the largest value, and says which queries the key makes expensive.
- **Staff:** asks whether sharding is needed yet, and plans how the key could be changed later.`,
    mistakes: `- Sharding by date because "the data is a time series". Today's shard then does all the work.
- Choosing a field with few values, such as country or status. There can never be more useful shards than values.
- Sharding before trying a bigger machine, read replicas or an archive for old rows. Sharding is hard to undo.`,
  },
  {
    id: "shard-rebalancing",
    level: "H6",
    title: "Adding a node: how much data has to move?",
    oneLiner: "I never tie a key to the number of nodes. I tie it to a partition or a ring position, and move those.",
    cardTopic: "H6.ring",
    requirement: `**${NODES} nodes** hold **${DATA / 1e12} TB**, and you add one more. Copying is limited to **${COPY / 1e6} MB per second** in total, so that users do not notice it.

Every key that changes its node must be copied, and until that is done, requests for it need special care. The placement rule decides how many keys that is.`,
    predict: {
      question: `Keys are placed by hash(key) mod ${NODES}. You switch to mod ${NODES + 1}. What share of the keys changes node?`,
      options: [`About ${whole(modResizeMoved(NODES, NODES + 1))}`, `About ${whole(minimalResizeMoved(NODES, NODES + 1))}`, "About 50 %", "None, only new keys go to the new node"],
      explain: `A key stays only if its hash has the same remainder for ${NODES} and for ${NODES + 1}, which happens for 1 key in ${NODES + 1}. The new node needs only ${whole(minimalResizeMoved(NODES, NODES + 1))} of the data. All other moves are between old nodes, for nothing.`,
    },
    options: [
      { name: "Hash mod N", how: "The remainder of the hash, divided by the number of nodes, picks the node.", gain: "One line of code, no state, an even spread.", cost: "Nearly everything moves when N changes.", pickWhen: "N never changes, or losing the data is harmless. Even a cache suffers: almost every key misses at once." },
      { name: "Consistent hashing", how: "Nodes and keys are placed on a ring by hash. A key belongs to the next node clockwise. Each node takes many positions (virtual nodes).", gain: "A new node takes only its own share, a little from everyone.", cost: "Shares are uneven with few positions, and every client needs the same ring.", pickWhen: "Nodes come and go often: caches and Dynamo-style stores." },
      { name: "Fixed partitions", how: "Hash into many more partitions than nodes, say 1,024, and keep a table of which node holds which partition.", gain: "Whole partitions move, and you choose which, when and where.", cost: "The table needs a reliable home. The number of partitions is hard to change, so it caps the growth.", pickWhen: "A database you operate with planned growth. The easiest one to explain and to run." },
      { name: "Rendezvous hashing", how: "Score every node with hash(key, node). The highest score wins.", gain: "Least movement and an even spread, with only the list of nodes to share.", cost: "The work per lookup grows with the number of nodes.", pickWhen: "Tens of nodes, and you want no ring and no table." },
    ],
    decidingFactor: `**How often does the set of nodes change, and who decides?** If machines join and leave by themselves, use a ring or rendezvous hashing. If an operator grows the cluster a few times a year, fixed partitions give the most control: you can move the busy partition, not a random one.

All three move only what must move. Copying ${tb(modResizeMoved(NODES, NODES + 1))} at this speed takes about ${hours(modResizeMoved(NODES, NODES + 1) * DATA, COPY)} hours, and ${tb(minimalResizeMoved(NODES, NODES + 1))} about ${hours(minimalResizeMoved(NODES, NODES + 1) * DATA, COPY)}.`,
    figures: [
      {
        kind: "bars",
        title: "Data to copy when the cluster grows",
        unit: "TB",
        parts: ["Copied"],
        rows: [
          moveBar(`${NODES} to ${NODES + 1} nodes, mod N`, modResizeMoved(NODES, NODES + 1)),
          moveBar(`${NODES} to ${NODES + 1}, ring or partitions`, minimalResizeMoved(NODES, NODES + 1)),
          moveBar(`${NODES} to ${2 * NODES} nodes, mod N`, modResizeMoved(NODES, 2 * NODES)),
          moveBar(`${NODES} to ${2 * NODES}, ring or partitions`, minimalResizeMoved(NODES, 2 * NODES)),
        ],
        caption: `Averages for ${DATA / 1e12} TB of evenly spread keys, one copy of each. Doubling is the one case where mod N moves no more than it must: every shard splits in two. That is why teams that use it always double.`,
      },
      {
        kind: "curve",
        title: "How full is the fullest node on a ring?",
        xLabel: "positions (virtual nodes) per node",
        yLabel: "times an even share",
        xLog: true,
        yLog: false,
        xTicks: [1, 8, 64, 512].map((at) => ({ at, label: String(at) })),
        yTicks: [1, 2, 3, 4, 5].map((at) => ({ at, label: `${at}x` })),
        series: RING,
        ...printCurve(RING, [1, 8, 64, 512], String, (v) => `${v.toFixed(2)}x`),
        caption: "Expected share of the fullest node, compared with an even split. With one position each, luck decides. The values for more than one position use an approximation that a simulated ring confirms to within about 5 %. The number of keys is assumed to be large.",
      },
    ],
    atTenX: `With ${10 * NODES} nodes, adding one by mod N would move ${whole(modResizeMoved(10 * NODES, 10 * NODES + 1))} of the data, and the right schemes about ${whole(minimalResizeMoved(10 * NODES, 10 * NODES + 1))}. With so many machines, failures are routine, so what happens when one **leaves** matters more. With a single ring position, its whole load falls on one neighbour, which may fail next. Many positions spread it over all the others.

More positions are not free. Each node then shares data with more others, so when two fail together it is more likely that some key had its copies on both. Real systems settle on a middle value and balance with a planner.`,
    interviewSignal: `Say what moves: "With mod N, going from ten to eleven nodes moves about nine keys in ten. With a ring or fixed partitions, about one in eleven."

- **SDE II:** explains the ring and why mod N fails.
- **Senior:** explains virtual nodes for both reasons, even shares and a spread-out failure, and limits the speed of copying.
- **Staff:** compares the ring with fixed partitions, and picks by who operates the cluster.`,
    mistakes: `- Saying that consistent hashing solves hot keys. It spreads keys; one busy key still has one home.
- Drawing a ring with one position per node and calling it balanced.
- Rebalancing automatically on every short outage. A node that restarts would set off a copy storm.`,
    furtherReading: "Karger et al., Consistent Hashing and Random Trees (STOC 1997), and DeCandia et al., Dynamo (SOSP 2007), on virtual nodes in practice.",
  },
  {
    id: "shard-hot-key",
    level: "H6",
    title: "Hot keys: when one value outgrows its shard",
    oneLiner: "More shards spread the other keys. Only splitting the hot key spreads the hot key.",
    cardTopic: "H6.hot",
    requirement: `A comment service takes **${count(COMMENTS)} comments per second**, partitioned by match. Tonight's final gets **${whole(FINAL)}** of them. You plan for at most **${count(LIMIT)} writes per second on a shard**.

If the load were perfectly even, ${EVEN} shards would do.`,
    predict: {
      question: `The final stays on one shard, together with its share of the other matches. How many shards keep that shard within ${count(LIMIT)}?`,
      options: [String(hot(1)), String(EVEN), String(EVEN + 1), String(2 * EVEN)],
      explain: `The final alone takes ${count(COMMENTS * FINAL)}. That leaves room for ${count(LIMIT - COMMENTS * FINAL)} other writes on its shard, and there are ${count(COMMENTS * (1 - FINAL))} of them to spread: ${count(COMMENTS * (1 - FINAL))} / ${count(LIMIT - COMMENTS * FINAL)} = ${hot(1)}. You would pay for ${hot(1)} shards, most of them nearly idle, because of one match.`,
    },
    options: [
      { name: "Split the key", how: "Append a number from 0 to 9 to the hot key and write to one of the ten at random (salting).", gain: "The writes spread over up to ten shards.", cost: "A reader must fetch all ten pieces and merge them, and someone must know which keys are split.", pickWhen: "One key gets more writes than a shard should carry." },
      { name: "Combine writes first", how: "Collect changes in memory or in a log for a moment and write one total.", gain: "Thousands of updates become one.", cost: "Works only for writes that can be combined, and a crash can lose the last moment unless a log keeps it.", pickWhen: "Counters: likes, views, votes." },
      { name: "Cache or replicate", how: "Serve reads of the key from a cache or from several replicas.", gain: "Reads scale with the number of copies, and the key stays whole.", cost: "Readers may see slightly old data. It does nothing for writes.", pickWhen: "The key is hot because of reads, which is the more common case." },
      { name: "A shard of its own", how: "Move the hot key to a shard that holds nothing else.", gain: "Its neighbours no longer suffer, and nothing changes for readers.", cost: "Needs a lookup table, time to move the key, and still ends at the limit of one shard.", pickWhen: "A steady giant that you know in advance, such as one large customer." },
    ],
    decidingFactor: `First: **is it hot by reads or by writes?** For reads, make copies. For writes, split or combine.

Then: **does the key alone exceed the limit of a shard?** While it does not, isolating it is enough. Once it does, only splitting or combining helps. Here it takes ${count(COMMENTS * FINAL)} of ${count(LIMIT)}: allowed, but wasteful. Split into 10, the whole service needs ${hot(10)} shards instead of ${hot(1)}.`,
    figures: [
      {
        kind: "curve",
        title: "Load on the shard that holds the final",
        xLabel: "number of shards",
        yLabel: "writes per second",
        xLog: true,
        yLog: true,
        xTicks: [10, 100, 1_000].map((at) => ({ at, label: num(at) })),
        yTicks: [100, 1_000, 10_000].map((at) => ({ at, label: num(at) })),
        series: HOT,
        ...printCurve(HOT, [10, 100, 1_000], num, threeDigits),
        caption: `${count(COMMENTS)} writes per second, ${whole(FINAL)} of them to one key, on scales where each step is ten times the last. The unsplit line flattens at ${count(COMMENTS * FINAL)}: from there on, new shards take nothing off it. The model spreads all other keys evenly and puts each piece on its own shard. With hashed pieces, two can meet on one shard.`,
      },
    ],
    atTenX: `At ${count(10 * COMMENTS)} comments per second the final alone writes ${count(10 * COMMENTS * FINAL)}, more than eight shards should carry. **Without splitting, no number of shards is enough.** Split into 10 pieces you need ${count(hot(10, 10))} shards, into 100 pieces ${count(hot(100, 10))}.

But a reader now asks 100 pieces. Nobody can read 50,000 comments per second either, so stop pretending: show each viewer a sample, and store the full stream for later.

You also cannot name the hot keys by hand any more. Count the busiest keys as they pass (a small sketch such as count-min is enough) and split them automatically.`,
    interviewSignal: `Raise it yourself: "One match can take 5 % of the traffic. Hashing does not help, because it is a single key, so I would write to ten sub-keys and merge on read."

- **SDE II:** recognises that one key can overload a shard.
- **Senior:** separates hot reads from hot writes, and states what the reader pays for the split.
- **Staff:** detects hot keys while they happen, and questions the product need: does everybody have to see every comment?`,
    mistakes: `- "Consistent hashing takes care of it."
- Splitting every key "to be safe". Every read then costs ten.
- Adding a cache in front of a key that is hot because of writes.`,
  },
  {
    id: "shard-cross-shard",
    level: "H6",
    title: "Queries without the key: the price of asking everyone",
    oneLiner: "A query that asks every shard costs the same on every shard, so adding shards does not make room for it.",
    cardTopic: "H6.cross",
    requirement: `Users are partitioned by user id over **${SHARDS} shards**, each good for **${count(PER_SHARD)} lookups per second**. The service gets **${count(QUERIES)} queries per second**. Most name the user id, but **${whole(NO_KEY)}** are logins that know only the email address.

If every query named the key, the shards could serve ${count(PER_SHARD * SHARDS)} per second. That sounds like enough.`,
    predict: {
      question: `Each login asks all ${SHARDS} shards. How many queries per second can the service handle at most?`,
      options: [`About ${count(Math.round(NOW / 1000) * 1000)}`, `About ${count(PER_SHARD * SHARDS * (1 - NO_KEY))}`, `About ${count(PER_SHARD * SHARDS)}`, `About ${count(PER_SHARD * 2)}`],
      explain: `Take 100 queries: 95 cost one lookup each and 5 cost ${SHARDS} each, together ${95 + 5 * SHARDS} lookups instead of 100. The logins are ${whole(NO_KEY)} of the queries and nearly half of the work. ${count(QUERIES)} per second is too much.`,
    },
    options: [
      { name: "Ask every shard", how: "Each shard keeps an index of its own rows (a local index). The query goes to all shards and the answers are merged.", gain: "Writes stay on one shard, and the index always matches the rows.", cost: "Every shard works for every such query, and the slowest one sets the response time.", pickWhen: "Such queries are rare, or there are few shards." },
      { name: "Global index", how: "A second table, partitioned by email, points to the user id.", gain: "Two lookups instead of one per shard, however many shards there are.", cost: "A write touches two shards. Update the index later and it can lag; update both in one transaction and writes are slower.", pickWhen: "The query is frequent and finds few rows. It fits a login." },
      { name: "A copy with another key", how: "Store the full rows again, partitioned for the other query, fed by a stream of changes.", gain: "Each query reads one shard and gets everything it needs.", cost: "Twice the storage, and the copy runs a little behind.", pickWhen: "Two access patterns are both heavy, such as orders by customer and orders by shop." },
      { name: "A separate search store", how: "Stream the changes into a store built for search or analysis.", gain: "Free-form filters, text search and totals, away from the live traffic.", cost: "Another system to run, and answers that lag.", pickWhen: "The questions are open-ended: support tools, reports, search boxes." },
    ],
    decidingFactor: `**How many shard lookups does the query cause per second?** Multiply its rate by the number of shards. Here ${count(QUERIES * NO_KEY)} x ${SHARDS} = ${count(QUERIES * NO_KEY * SHARDS)}, which is ${whole((QUERIES * NO_KEY * SHARDS) / (PER_SHARD * SHARDS))} of all the capacity. That justifies an index. Ten such queries per minute from a support tool would not.

Then ask **how fresh the answer must be**. A person who has just signed up expects to log in, so either write the index entry in the same step or fall back to asking every shard.`,
    figures: [
      {
        kind: "curve",
        title: "What adding shards buys",
        xLabel: "number of shards",
        yLabel: "queries per second",
        xLog: true,
        yLog: true,
        xTicks: [1, 10, 100, 1_000].map((at) => ({ at, label: num(at) })),
        yTicks: [[1_000, "1 K"], [10_000, "10 K"], [100_000, "100 K"], [1_000_000, "1 M"]].map(([at, label]) => ({ at: Number(at), label: String(label) })),
        series: CROSS,
        ...printCurve(CROSS, [1, 10, 100, 1_000], num, threeDigits),
        caption: `Shards of ${count(PER_SHARD)} lookups per second, on scales where each step is ten times the last. With ${whole(NO_KEY)} of the queries asking every shard, the service can never exceed ${count(PER_SHARD)} / ${NO_KEY} = ${count(PER_SHARD / NO_KEY)}. The model counts each shard's part of such a query as one full lookup.`,
      },
    ],
    atTenX: `At ${count(10 * QUERIES)} queries per second, the logins alone put ${count(10 * QUERIES * NO_KEY)} lookups per second on **every** shard, six times what it can do. More shards change nothing. Today ${shardsForScatter(QUERIES, NO_KEY)} shards would still have hidden the problem; at ten times the load the index is not optional.

Response times suffer too. If one lookup in a hundred is slow, a query over ${SHARDS} shards meets a slow one ${whole(anySlow(SHARDS, 0.01))} of the time, and over 100 shards ${whole(anySlow(100, 0.01))}.`,
    interviewSignal: `Put a number on it: "Login has no user id, so it would hit all sixteen shards. That is 5 % of the queries and almost half the work, so I add an index keyed by email."

- **SDE II:** notices which queries lack the partition key.
- **Senior:** compares local and global indexes by their cost on writes and their freshness.
- **Staff:** lists the access patterns before picking the key, and keeps transactions inside one shard by design.`,
    mistakes: `- Promising a unique email address with a local index. Each shard sees only its own rows; you need one place that owns each email.
- Joining across shards in the application, one request per row.
- Adding shards to a service that is slow because every query asks all of them.`,
  },
];
