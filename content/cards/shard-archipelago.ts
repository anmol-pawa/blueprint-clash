import type { McqCard } from "@/lib/battle/cards";
import { shardsNeeded } from "@/lib/estimation";
import { anySlow } from "@/lib/estimation/latency";
import { hotShardLoad, minimalResizeMoved, modResizeMoved, scatterCapacity } from "@/lib/sim/shardPlan";
import { pct, rate } from "../forge/shared";

/**
 * Shard Archipelago (CURRICULUM H6): partition keys, consistent hashing, hot keys, cross-shard work, resharding, maths.
 * Every figure comes from a solver under test; `tests/shard-content.test.ts` pins the answers worked by hand.
 * The right options are listed first here and shuffled on screen.
 */
type Topic = "key" | "ring" | "hot" | "cross" | "reshard" | "maths";
const card = (topic: Topic, id: string, level: 1 | 2 | 3, prompt: string, right: string, wrong: [string, string, string], explain: string): McqCard => ({
  id: `sa-${topic}-${id}`,
  kind: "mcq",
  topic: `H6.${topic}`,
  level,
  prompt,
  options: [right, ...wrong],
  answer: [0],
  explain,
});
const whole = (ratio: number) => pct(Number(ratio.toFixed(2)));
const count = (v: number) => Math.round(v).toLocaleString("en-US");

export const SHARD_ARCHIPELAGO_DECK: McqCard[] = [
  // ---- Partition key ---------------------------------------------------------
  card("key", "first-step", 1, "A database is at 40 % of its capacity and grows slowly. A colleague wants to shard it now. What is the best reply?",
    "Not yet: a bigger machine, replicas or an archive cost less", ["Yes: sharding later is impossible once there is data", "Yes: sharding makes every single query faster", "Not yet: sharding only works for key-value stores"],
    "Sharding costs you joins, simple transactions and easy schema changes. Take it on when writes or data size outgrow one machine. Do choose a likely partition key early, though, and keep it in every table: that makes the later move much easier."),
  card("key", "time-range", 1, "Sensor readings are split over shards by timestamp, one range per shard. What happens as readings arrive?",
    "All new readings go to the newest shard", ["Readings spread evenly, because time never repeats", "Old shards slow down, since they are the fullest ones", "Each sensor always writes to a shard of its own"],
    "Time only moves forward, so the newest range takes every write. Put the sensor id in front of the time: writes spread over the sensors, and the readings of one sensor stay in time order."),
  card("key", "good-key", 1, "Which of these is the best partition key for a table of user messages, read one conversation at a time?",
    "The conversation id", ["The day the message was sent", "The language of the message", "The delivery status"],
    "It has many values and is present in the main query, so one conversation is read from one shard. The day sends all new messages to one shard. Language and status have few values, and one of them dominates. Watch for giant group chats."),
  card("key", "cardinality", 2, "A table is hashed by country code over 64 shards. 30 % of the rows are from one country. What is wrong?",
    "One shard holds at least 30 % of the rows, and some may hold none", ["Hashing evens it out, so each shard holds about 1.6 % of the rows", "Range queries by country now have to visit all 64 shards", "The hash of a two-letter code is too short to be of any use"],
    "A hash spreads different values. Rows with the same value always stay together. A key needs many values, and none of them may be large compared with a shard."),
  card("key", "composite", 2, "In a wide-column store the key is (device id, reading time): the device picks the partition, the time sorts inside it. Which query is cheap?",
    "The last 100 readings of one device", ["All readings of the last minute", "The ten devices with the highest reading", "Every device that sent nothing today"],
    "One partition is read, from its end, in order. The others do not name a device, so every partition must be asked. Such stores expect one table for each query, not one table for all."),
  card("key", "directory", 2, "A business service has 5,000 small customers and three enormous ones. Which way of placing customers handles this best?",
    "A lookup table from customer to shard", ["A hash of the customer id", "A range over the customer name", "A random shard for each request"],
    "With a table you decide: the three giants get shards of their own, and a customer can be moved when it grows. The table must be highly available, so cache it in the clients and give it versions."),
  card("key", "auto-id", 2, "A range-sharded table uses an ever-increasing number as its key. How do you keep range sharding and still spread the inserts?",
    "Put a well-spread field in front of the number", ["Start the numbers at a random value", "Give each shard more memory for its newest rows", "Make the ranges smaller, so they fill up faster"],
    "Increasing keys always land at the end of the last range. Smaller ranges just move the busy spot sooner. A prefix, such as the customer or a few hashed bits, creates several ends. Reading in the order of the number then means merging the prefixes."),

  // ---- Consistent hashing ----------------------------------------------------
  card("ring", "clockwise", 1, "On a consistent-hash ring, which node owns a key?",
    "The first node clockwise from the key's hash", ["The node that holds the fewest keys at that moment", "The node whose number equals the hash mod N", "The two nearest nodes, which share it equally"],
    "Only the hash of the key and the positions of the nodes matter, so each client can work it out alone. Replicas usually go to the next different nodes clockwise."),
  card("ring", "mod-add", 2, "Keys are placed by hash mod 4. You add a fifth node and use mod 5. What share of the keys moves?",
    whole(modResizeMoved(4, 5)), [whole(minimalResizeMoved(4, 5)), "25 %", "50 %"],
    "A key stays only if both remainders are equal, which is true for 4 of every 20 hash values. The new node needs just 20 %. The rest is copied between old nodes for nothing."),
  card("ring", "ring-add", 2, "A balanced ring has 9 nodes with many positions each. You add a tenth. Which keys move?",
    "About 10 %, all of them to the new node", ["About 10 %, exchanged among all the nodes", "About 90 %, since each position shifts by one", "None, until the old nodes are full"],
    "The new positions cut pieces out of existing arcs, and only those pieces change owner. No key moves between two old nodes."),
  card("ring", "vnodes-why", 2, "Why does each node take many positions on the ring instead of one?",
    "Shares become even, and a dead node's load spreads over many others", ["Lookups become faster, because each search covers a much shorter arc", "Each key is stored several times, so a crash of one node loses no data", "A hot key is split over all the positions of the node that owns it"],
    "With one position, shares depend on luck, and one neighbour inherits everything when a node dies. More positions do not copy data (replication does that), and they do nothing for a single hot key."),
  card("ring", "weights", 2, "Half the machines in a ring have twice the memory of the others. How do you use it?",
    "Give the larger machines twice as many positions", ["Place the larger machines side by side, to share arcs", "Hash the large values to the larger machines", "Use two rings and pick one of them at random"],
    "A node's expected share is its share of all positions, so positions work as weights. Two rings picked at random would not even find a key again."),
  card("ring", "ring-hot", 2, "One celebrity's posts overload a node in a consistent-hash cluster. Will more virtual nodes help?",
    "No: the key still has exactly one place on the ring", ["Yes: the key is then spread over more positions", "Yes: each position then takes fewer requests", "No: virtual nodes help with reads but not with writes"],
    "Virtual nodes even out how many keys a node holds. They cannot divide one key. Cache it, replicate it, or split it into sub-keys."),
  card("ring", "fixed-partitions", 3, "A cluster hashes keys into 1,024 fixed partitions and keeps a table of which node holds which. What does this give an operator that a ring with random positions does not?",
    "They can pick which partitions move, and when", ["A new node can join without any data being copied", "Clients no longer need to know where data is", "The number of partitions can grow at any time"],
    "Placement becomes data that you edit, so a busy partition can be moved on purpose. The price: the table needs a reliable home, and the number of partitions is hard to change, so it limits how many nodes are useful."),

  // ---- Hot keys --------------------------------------------------------------
  card("hot", "more-shards", 1, "One key gets a quarter of all writes, and its shard is overloaded. You go from 20 to 40 shards. What happens to that shard?",
    "Little: the hot key stays whole and only its neighbours move away", ["Its load halves, because every shard now has half of the keys", "Its load falls to zero, because the key moves to a new shard", "Its load doubles, because more shards send it their writes"],
    "Before, it carried 25 % plus a twentieth of the rest; now 25 % plus a fortieth. One key can never be on more than one shard unless you split the key itself."),
  card("hot", "salt-cost", 2, "You split a hot key into 10 sub-keys and each write picks one at random. What have you given up?",
    "A read of the whole value must ask 10 places and merge", ["Writes are now confirmed only after all 10 accept", "The data takes up 10 times as much space", "Two writes to the value can no longer both succeed"],
    "Each write still goes to one place, and nothing is stored twice. Reads pay, and so does the order between writes: if it matters, you need a timestamp or sequence number to merge by."),
  card("hot", "read-hot", 2, "A product page goes viral: 200,000 reads and 2 writes per second on one key. What do you do first?",
    "Keep a copy in a cache or in the app servers", ["Split the key into 10 sub-keys and merge them", "Move the table to twice as many shards", "Queue the reads and answer them in batches"],
    "Hot by reads means make copies. At two writes per second, keeping them fresh is easy. Splitting is the tool for hot writes, and it would make each of these reads ten times as expensive."),
  card("hot", "likes", 2, "A video gets 50,000 likes per second. Only the total is shown, and it may lag by a second. What is the cheapest fix?",
    "Add likes up in memory and write a total each second", ["Give the video its own shard and write every like to it", "Lock the row, so that likes are added one by one", "Send every like to all the shards and take the maximum"],
    "Writes that can be added together should be combined before they reach the store. If no like may be lost, append them to a log first and add them up from there."),
  card("hot", "detect", 3, "Keys turn hot within minutes, and nobody knows which one is next. How do you find them without storing a counter for every key?",
    "Count with a small sketch on the request path and keep the top few", ["Log every request and look for the busiest keys once a night", "Alert when a shard is busy, and split all the keys it holds", "Ask each product team for a list of keys that may turn hot"],
    "A count-min sketch uses a fixed amount of memory and never counts too low, so real hot keys are not missed. A busy shard tells you where the problem is, but not which key."),
  card("hot", "tenant", 2, "One customer's reports slow down every other customer on the same shard. The customer still fits on one shard. What is the simplest lasting fix?",
    "Move the customer to a shard of its own", ["Split the customer's rows over all the shards", "Add a cache in front of every shard", "Switch the table to range sharding"],
    "Isolation stops a noisy neighbour, and queries for the customer stay on one shard. It needs placement you can control, such as a lookup table. A limit on requests per customer helps in the meantime."),

  // ---- Cross-shard -----------------------------------------------------------
  card("cross", "scatter", 1, "Users are sharded by user id. A query asks for a user by phone number, and there is no global index. What does the system do?",
    "Ask every shard and merge the answers", ["Hash the phone number to find the shard", "Ask the shard that holds the newest users", "Reject the query, as it has no key"],
    "This is called scatter-gather. The hash that placed the row used the user id, so the phone number says nothing about where it is."),
  card("cross", "local-global", 2, "What does a global secondary index cost compared with a local one?",
    "A write may touch a second shard, or the index lags behind", ["A read has to visit every shard instead of a single one", "The index can hold only as many rows as one shard has", "Rows must be sorted by the indexed field on every shard"],
    "A local index lives with its rows: cheap writes, but reads ask every shard. A global index is partitioned by the indexed field: cheap reads, but the entry is usually on another shard than the row."),
  card("cross", "unique-email", 2, "Accounts are sharded by account id. How do you make sure that no email address is used twice?",
    "Claim the address in a table partitioned by email", ["Put a unique constraint on the email in each shard", "Ask all shards first, then insert if nobody has it", "Compare all the shards every night and delete doubles"],
    "One place must own each address, so that two sign-ups at the same moment meet there and one loses. Per-shard constraints see only their own rows. Asking first leaves a gap between the check and the insert."),
  card("cross", "transfer", 3, "A transfer moves money between accounts on two shards. Why do many teams prefer a saga to a two-phase commit here?",
    "A stuck coordinator would leave rows locked on both shards", ["A saga hides every half-finished transfer from readers", "Two-phase commit cannot undo a prepared change", "A saga needs no record of which steps are done"],
    "In two-phase commit, a prepared shard must keep its locks until it hears the decision. A saga commits step by step and compensates on failure, so others can see the state in between: show the money as pending. Databases that replicate their coordinator make two-phase commit practical, so say which kind you have."),
  card("cross", "co-locate", 2, "Orders are sharded by customer id. Order lines are sharded by line id. Showing an order is slow. What is the best change?",
    "Shard order lines by customer id as well", ["Add more shards, so that each one holds fewer lines", "Give both tables the same number of shards", "Shard orders by order id and lines by line id"],
    "Rows that are read or changed together should share a partition key. Then the join and the transaction stay on one shard. The same number of shards is no help if the keys differ."),
  card("cross", "pagination", 3, "You need rows 1,001 to 1,010 by date, across 20 shards with local indexes. How many rows must the shards send if you ask by offset?",
    `${count(20 * 1010)}`, [`${count(1010)}`, "200", `${count(20 * 1000)}`],
    "Any shard might hold all of the first 1,010 rows, so each must send that many: 20 x 1,010. Ask for rows after the last date and id seen instead. Each shard then sends at most 10 rows, 200 in total."),

  // ---- Resharding ------------------------------------------------------------
  card("reshard", "order", 2, "You move a table to a new set of shards without downtime. What comes right after you start writing to both?",
    "Copy the old rows, without overwriting newer ones", ["Send all reads to the new shards, as they are now up to date", "Stop the writes to the old shards", "Drop the old shards to free up space"],
    "The usual order: write to both, copy the history, compare the two, move reads over step by step, and only then stop the old writes. Until that last step you can go back."),
  card("reshard", "backfill-race", 3, "During the copy, a job reads an old row, a user updates that row in both places, and then the job writes what it read. How do you prevent the damage?",
    "Write only if the copy's version is newer than the row's", ["Run the copy job at night, when there are fewer users", "Run the copy job twice, so the second pass repairs it", "Copy the newest rows first and the oldest ones last"],
    "The job's old value would replace the user's new one. A version or update time in the condition makes late writes harmless. Another way is to copy a snapshot and then replay the log of changes in order."),
  card("reshard", "throttle", 1, "Why limit the speed at which shards copy data to a new node?",
    "The copy competes with user requests", ["A faster copy would put the rows in the wrong order", "The new node can only accept one row at a time", "The hash ring needs time to calculate the new positions"],
    "Rebalancing usually happens when the cluster is already busy. A slow copy that nobody notices beats a fast one that causes an outage. So start before you are full."),
  card("reshard", "stale-map", 3, "A partition has moved, but one client still has the old table of partitions and writes to the old node. What should happen?",
    "The old node refuses, and the client loads the new table", ["The old node accepts it, and the next copy job moves the row", "The client writes to both nodes until its table expires", "The new node asks the old one for new rows every minute"],
    "Some client always has an old map. The safe design is that nodes know what they own, and requests carry the version of the map. If the old node accepted the write, it would be lost to every up-to-date reader."),
  card("reshard", "pre-split", 2, "You expect to grow from 4 to about 40 database nodes. Which choice today makes that easiest?",
    "Hash into 1,024 small partitions and spread them over the 4", ["Hash into 4 partitions and double them each time", "Hash into 40 partitions, so there is one for each later node", "Use hash mod 4 now and change to mod 40 in one step"],
    "Growing then means moving whole partitions, with no row changing its partition. With 40, each of the 40 nodes would hold exactly one, and a busy one could not be evened out. Too many partitions cost memory and files, so do not go to millions."),
  card("reshard", "verify", 2, "The copy to the new shards is complete. What should you do before users read from them?",
    "Read from both for a while, compare, and answer from the old", ["Delete the old rows, so that nobody can read them by mistake", "Restart all the clients, so that their caches are empty", "Stop all writes until every index has been built once more"],
    "These are called shadow reads. They find missing rows and code paths that forgot the double write, while users still get the trusted answer. Then move reads over a few percent at a time."),

  // ---- Maths -----------------------------------------------------------------
  card("maths", "count", 1, "You must store 30 TB and take 40,000 writes per second. A shard holds 2 TB and takes 5,000 writes per second. How many shards at least?",
    `${shardsNeeded(30e12, 2e12, 40_000, 5_000)}`, [`${Math.ceil(40_000 / 5_000)}`, `${30 / 2 + 40 / 5}`, "10"],
    "Size needs 30 / 2 = 15 and writes need 40 / 5 = 8. Take the larger one, not the sum: each shard does both jobs. Then add room for growth and uneven shards."),
  card("maths", "double", 2, "Keys are placed by hash mod 8. You double to 16 nodes and use mod 16. What share of the keys moves?",
    whole(modResizeMoved(8, 16)), [whole(modResizeMoved(15, 16)), "12 %", "100 %"],
    "Each old shard splits in two: a key stays, or moves to its number plus 8. New nodes must hold half of the data anyway, so nothing is wasted. Doubling is the one kind of growth that suits mod N."),
  card("maths", "hot-load", 2, `A store takes ${count(100_000)} writes per second on 20 shards. One key gets 10 % of them, and the rest are spread evenly. What does the busiest shard take?`,
    rate(hotShardLoad({ total: 100_000, hottest: 0.1 }, 20)), [rate(100_000 / 20), rate(10_000), rate(20_000)],
    "The key brings 10,000. The shard also gets its share of the rest: 90,000 / 20 = 4,500. That is almost three times the even share of 5,000."),
  card("maths", "hot-impossible", 3, `A shard may take ${count(8_000)} writes per second. One key gets ${count(10_000)} of the ${count(200_000)} writes per second. How many shards do you need, without splitting the key?`,
    "No number is enough", ["25, for an even load", "50, twice the even load", "26, one more for the key"],
    "200 / 8 = 25 would do for an even load, but the one key alone is above the limit of a shard. Split it in two and its pieces take 5,000 each, which leaves 3,000 for other keys: 190 / 3, so 64 shards. Split it further and the number falls towards 25."),
  card("maths", "scatter-cap", 3, "A shard serves 1,000 lookups per second. One query in ten must ask every shard. What is the most the store can serve, however many shards you add?",
    `${count(1_000 / 0.1)} queries per second`, [`${count(scatterCapacity(1_000, 10, 0.1))} queries per second`, "There is no limit: each shard adds 1,000", "1,000 queries per second"],
    "Each shard sees every one of those queries. At 10,000 queries per second they are 1,000 on each shard, and nothing is left for anything else. An index that names the shard removes the limit."),
  card("maths", "tail", 2, "One lookup in a hundred is slow. A query asks 100 shards and waits for all of them. How often is the query slow?",
    `About ${whole(anySlow(100, 0.01))} of the time`, ["About 1 % of the time", "About 10 % of the time", "Always"],
    "It is fast only if all 100 lookups are: 0.99 to the power of 100 is 37 %. Ask fewer shards, send a second request when one is late, or answer with what you have by a deadline."),
];
