import type { McqCard } from "@/lib/battle/cards";
import { choose, missProbability } from "@/lib/sim/quorum";
import { failoverEstimate, readScaling, readYourWritesMiss } from "@/lib/sim/replication";
import { pct } from "../forge/shared";

/**
 * Replication Mirrors (CURRICULUM H7): lag, failover, quorums, conflicts, consistency models, maths.
 * Figures come from solvers under test; `tests/replication-content.test.ts` pins the answers worked by hand.
 * The right options are listed first here and shuffled on screen.
 */
type Topic = "lag" | "failover" | "quorum" | "conflict" | "consistency" | "maths";
const card = (topic: Topic, id: string, level: 1 | 2 | 3, prompt: string, right: string, wrong: [string, string, string], explain: string): McqCard => ({
  id: `rm-${topic}-${id}`,
  kind: "mcq",
  topic: `H7.${topic}`,
  level,
  prompt,
  options: [right, ...wrong],
  answer: [0],
  explain,
});
const whole = (ratio: number) => pct(Number(ratio.toFixed(2)));
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const timing = { detectSeconds: 10, promoteSeconds: 5 };
const lost = (writeRate: number, shipDelay: number) => failoverEstimate({ writeRate, applyRate: 2 * writeRate, shipDelay }, timing).expectedLostWrites;
const replicas = readScaling({ readRate: 30_000, writeRate: 2_000, capacity: 10_000, applyCost: 1, replicas: 1 }).replicasNeeded;
/** Failures a majority of n survives. */
const survives = (n: number) => n - (Math.floor(n / 2) + 1);

export const REPLICATION_MIRRORS_DECK: McqCard[] = [
  // ---- Lag -------------------------------------------------------------------
  card("lag", "own-write", 1, "A user changes their name, and the next page still shows the old one. A minute later it is right. Reads go to replicas. What happened?",
    "The replica had not applied the write yet", ["The primary lost the write and later retried it", "The replica rejected the write as a duplicate", "Two users changed the same name at once"],
    "With asynchronous replication the primary confirms first and the replicas follow. The missing guarantee is called read-your-writes. Send this user's reads to the primary for a moment, or to a replica that has already reached their write."),
  card("lag", "monotonic", 2, "A user reloads a thread. A new comment is there, then gone, then there again. Which guarantee is missing?",
    "Monotonic reads: time must not run backwards", ["Read-your-writes: you must see your own changes", "Consistent prefix: causes come before effects", "Durability: a confirmed write must survive a crash"],
    "Each reload hits another replica, and some are further behind. Keep a user on one replica, or remember the newest position they have seen and use only replicas that have reached it."),
  card("lag", "prefix", 3, "Questions and answers are stored on different shards, each with its own replicas. A reader sees an answer to a question that is not there yet. What went wrong?",
    "Shards replicate independently, so the order across them is lost", ["The replica applied the writes of a single shard in the wrong order", "The answer was written before the question had been confirmed", "The reader's session was pinned to the primary for too long"],
    "One replica of one shard applies writes in commit order. Nothing orders two shards. Put rows that depend on each other on the same shard, or track the dependency and hold the answer back."),
  card("lag", "more-writes", 2, "Replicas fall behind because writes arrive faster than they can apply them. Will adding more replicas help?",
    "No: every replica has to apply every write", ["Yes: each replica then applies fewer of the writes", "Yes: the primary can then confirm its writes sooner", "No: replicas only help when reads are cached too"],
    "Replicas divide the reads, never the writes. Apply writes in parallel, make them smaller, or split the data over shards so that each primary has fewer."),
  card("lag", "alarm", 2, "Which signal warns you earliest that replicas are about to fall far behind?",
    "The apply process is busy nearly all of the time", ["The number of reads per second on the primary falls", "The average lag over the last month has gone up", "Users report that their changes are missing"],
    "Lag stays tiny until the apply process has almost no spare time, and then it shoots up. Watch how busy it is, and set an alarm on lag as well."),
  card("lag", "token", 3, "After a write, the client keeps the log position of that write and sends it with each read. What does a replica do with it?",
    "Wait until it has applied that position, or pass the read on", ["Apply that write before all others that are still in its queue", "Compare it with its clock and correct the time of the row", "Ask the other replicas to vote on which value is the newest"],
    "The token says how fresh is fresh enough for this client. Everyone else can still use any replica. To cover a second device of the same user, keep the token on the server."),
  card("lag", "statement", 2, "A primary sends its SQL statements to the replicas, which run them again. Which statement makes the copies differ?",
    "An insert that uses a random number", ["An update that sets a price to 10", "A delete by primary key", "An insert with fixed values"],
    "Run twice, it gives two results. Ship the changed rows instead, or let the primary replace such calls with the value it got. Row changes are larger but leave no room for doubt."),

  // ---- Failover --------------------------------------------------------------
  card("failover", "async-loss", 1, "Replication is asynchronous. The primary confirms a write and then its disk dies. What can happen to the write?",
    "It is lost if no replica had received it", ["Nothing, as a confirmed write is always safe", "The client is told later that it has failed", "The replicas rebuild it from their own logs"],
    "The confirmation meant one disk only. If that is not acceptable, wait for at least one replica before you confirm, and pay a round trip on every write."),
  card("failover", "sync-all", 2, "A primary waits for all five replicas before it confirms. What is the main problem?",
    "One slow or dead replica stops every write", ["Replicas may apply the writes in different orders", "Reads on the replicas become stale more often", "The primary can no longer be replaced at all"],
    "You wait for the slowest of five, every time. Waiting for one or for a majority keeps the write safe and hides the stragglers."),
  card("failover", "split-brain", 1, "What is split brain?",
    "Two nodes both act as the leader", ["A replica that holds half of the rows", "A leader that answers reads but no writes", "A cluster whose nodes are in two regions"],
    "It usually follows a failover while the old leader is still alive behind a broken network. Both accept writes and the data drifts apart. A majority vote allows only one new leader, and fencing keeps the old one from writing."),
  card("failover", "fencing", 2, "A leader pauses for 20 seconds, is replaced, wakes up and sends a write. What stops that write reliably?",
    "The storage refuses terms older than the newest it has seen", ["The leader looks at its own clock just before it sends", "The new leader sends the old one a message to shut down", "A shorter pause between the heartbeats of the leader"],
    "The leader can pause again right after looking at the clock, and the message may never arrive. Only the place that takes the write can check at the right moment. The growing number is called a fencing token."),
  card("failover", "timeout", 2, "You cut the failover timeout from 30 seconds to 1. What do you risk?",
    "Healthy leaders are replaced because of short hiccups", ["Dead leaders are noticed later than they were before", "Writes need the approval of more replicas than before", "The replicas stop receiving the log from their leader"],
    "A timeout cannot tell a dead node from a slow one. Each needless failover costs an outage of its own, and under load it can set off the next one. Pick the timeout from measured pauses."),
  card("failover", "which-replica", 2, "The primary is gone for good and three asynchronous replicas are left. Which one should take over?",
    "The one that has received the most of the log", ["The one with the lowest load at that moment", "The one closest to the largest group of users", "The one that has been running the longest"],
    "Whatever the new primary lacks is lost. Received is enough: it can apply the rest before it opens for writes. The other two then follow it."),
  card("failover", "old-returns", 3, "An asynchronous primary crashed with writes that it had not sent. A replica took over. Now the old primary restarts. What must happen before it joins as a replica?",
    "It drops the writes that the new primary never had", ["It sends those writes to the new primary to be added", "It becomes the primary again, since it has more data", "It keeps both versions and lets readers choose one"],
    "Its history has split from the new one, so it goes back to the last common point and follows from there. Adding the writes later could overwrite newer ones. Save them to a file for people to look at."),

  // ---- Quorums ---------------------------------------------------------------
  card("quorum", "overlap", 1, "Each key has N copies. A write waits for W of them and a read asks R. When must a read meet at least one copy with the last confirmed write?",
    "When R + W is greater than N", ["When R + W is equal to N", "When R is greater than W", "When W is at least half of N"],
    "Then the two groups cannot avoid each other. With R + W = N they can miss each other completely."),
  card("quorum", "write-all", 2, "N = 3. You pick W = 3 and R = 1, because reads should be fast. What is the price?",
    "One dead node stops the writes to its keys", ["One dead node stops the reads of its keys", "Reads may miss the last confirmed write", "Every read has to wait for the slowest node"],
    "R + W = 4 still overlaps, so reads are correct and cheap. But a write needs all three. W = 2 and R = 2 survives one dead node on both sides."),
  card("quorum", "sloppy", 3, "With a sloppy quorum, a write that cannot reach enough home nodes is kept by other nodes for now. What do you lose?",
    "R + W > N no longer promises that a read sees the write", ["The write is lost when the home nodes come back online", "Reads need all N of the home nodes until that is over", "Two clients can no longer write to the same key at once"],
    "The stand-ins are not among the nodes that a read asks. You trade that promise for writes that still succeed. When the home nodes return, the stand-ins hand the writes over: hinted handoff."),
  card("quorum", "read-repair", 2, "A read gets version 7 from two nodes and version 6 from the third. What does read repair do?",
    "Return version 7 and send it to the third node", ["Return version 6, as it has been stored for longer", "Return an error until all three nodes agree", "Lower the other two nodes to version 6 again"],
    "The read has found a node that is behind, so it fixes it on the way. Keys that nobody reads are never repaired like this. That is why there is a background comparison too."),
  card("quorum", "merkle", 2, "Two replicas hold 100 million keys each and differ in a few. How do they find those without sending every key?",
    "Compare hashes of ranges, and split only the ranges that differ", ["Send the keys in random order and stop at the first match", "Compare the number of keys, and copy everything if it differs", "Ask the clients which of the keys they have changed lately"],
    "This is a Merkle tree. If the top hashes match, the data matches. If not, follow the differing branch down. The work depends on how much differs, not on how much is stored."),
  card("quorum", "not-linear", 3, "R + W > N, and a write is still in progress. One read returns the new value, and a later read by someone else returns the old one. Is that possible?",
    "Yes: the write has reached only some nodes so far", ["No: the overlap rule prevents it in every case", "No: the first read makes the new value permanent", "Yes: but only if one of the clocks is wrong"],
    "The overlap rule speaks of confirmed writes. Here the first reader met the one node with the new value, and the second did not. Real linearisability needs more, for example reads that first write back what they found."),
  card("quorum", "even", 2, "A cluster decides by majority. You grow it from 3 nodes to 4. How many failed nodes does it survive now?",
    `Still ${survives(4)}`, [`${survives(5)} instead of ${survives(3)}`, "3 instead of 1", "None any more"],
    "The majority of 4 is 3, so only one may fail, as before. You pay for a node and wait for one more answer. That is why such clusters have 3 or 5 nodes."),

  // ---- Conflicts -------------------------------------------------------------
  card("conflict", "multi-leader", 1, "Two regions each accept writes to the same rows and exchange them afterwards. Which new problem do you have to solve?",
    "Both can change a row before hearing of the other's change", ["Writes become slower, since both regions must confirm them", "Reads in one region have to travel to the other region", "Neither of the two regions can keep an index on the rows"],
    "Local writes are fast and survive the loss of a region. Conflicts are the price. Avoid them where you can, for instance by giving every user one home region."),
  card("conflict", "lww", 2, "Conflicts are settled by last write wins: the higher timestamp stays. What is the danger?",
    "Confirmed writes vanish without any error", ["The two copies never agree on one value", "Reads must wait until the clocks agree", "Each value has to be stored twice for ever"],
    "The copies do agree, but one of the two writes is thrown away in silence. A clock that runs ahead wins even against later writes. Fine for a status that is replaced as a whole, wrong for a shopping basket."),
  card("conflict", "version-vector", 3, "One copy has the version vector (A: 3, B: 1), another has (A: 2, B: 2). What does that tell you?",
    "Neither has seen all of the other: they are in conflict", ["The first is newer, because its largest number is higher", "They are equal, because both of the sums are the same", "The second is newer, because B wrote after A had finished"],
    "One version replaces another only if it is at least as high in every place. The first has a change by A that the second lacks, and the other way round for B. Keep both and merge them."),
  card("conflict", "crdt-counter", 2, "A like counter keeps one number per node. Node A counts its own likes, node B its own. The copies are {A: 5, B: 2} and {A: 3, B: 4}. What is the merged total?",
    `${Math.max(5, 3) + Math.max(2, 4)}`, ["7", "14", "5"],
    "Take the higher number for each node, 5 and 4, then add. Each node only raises its own number, so the higher one is the newer one. Merging again, or in another order, changes nothing. That is what makes it a CRDT."),
  card("conflict", "crdt-limit", 3, "Which rule can no merge function keep, if both regions accept writes on their own?",
    "A balance never drops below zero", ["A counter ends up as the sum of all likes", "A set keeps every element ever added", "A text field ends up equal in all regions"],
    "Each region can approve a payment that is fine alone and too much together. By the time they merge, the money is gone. Such a rule needs coordination before the write, or a limit handed to each region in advance."),
  card("conflict", "home-region", 2, "A profile service runs in three regions with writes in each. Conflicts are rare but annoying. What is the simplest way to avoid nearly all of them?",
    "Send all writes for one user to that user's home region", ["Synchronise the clocks of the three regions more often", "Let each region keep its own profile for every user", "Resend each write until the other regions accept it"],
    "With one place per user there is one order of writes. If the region fails, another takes over that user, and only then are conflicts possible."),
  card("conflict", "delete", 3, "A leaderless store deletes a row by removing it from two of three nodes. The third was down. It comes back. What happens without a deletion marker?",
    "Repair copies the row back to the other two", ["The third node notices the gap and deletes its row", "Reads fail until an operator deletes the row again", "The row stays on the third node but is never read"],
    "To the repair process, a missing row looks like a write that was missed. So a delete is written as a marker (a tombstone), and kept until every replica has surely seen it."),

  // ---- Consistency models ----------------------------------------------------
  card("consistency", "cap", 2, "What does the CAP theorem say?",
    "In a network partition, choose between linearisability and answering on every node", ["Out of consistency, availability and partition tolerance, any two are free to pick", "A distributed database cannot be consistent while its network is working well", "A system that is available in a partition will lose some of its data for good"],
    "Partitions are not optional: the network decides. Only while one lasts must you refuse some requests or give answers that may be out of date. CAP says nothing about normal days."),
  card("consistency", "pacelc", 2, "PACELC adds something to CAP. What does it add?",
    "Without a partition, you still trade latency against consistency", ["With more replicas, a partition becomes less and less likely", "During a partition, you can have both if the clocks are exact", "After a partition, the data is always repaired automatically"],
    "Partitions are rare, but every single write asks: wait for a distant copy, or confirm now? That choice shapes the system far more often."),
  card("consistency", "linearisable", 2, "A register is linearisable. A write of 5 has been confirmed. What may a read that starts afterwards return, if nobody else writes?",
    "Only 5, from any node", ["5 or the value before it", "5, but only on the leader", "Any value written so far"],
    "The system behaves as if there were one copy. Once a write is confirmed, or any reader has seen it, nobody may see the past again."),
  card("consistency", "eventual", 1, "What does eventual consistency promise?",
    "If writes stop, all copies end up with the same value", ["Every read is at most a few seconds behind the last write", "All copies apply the same writes in the same order", "A user always sees their own writes at once"],
    "It gives no time limit and says nothing about what you read meanwhile. Teams usually need a bit more, such as read-your-writes, so name the exact guarantee."),
  card("consistency", "pick", 2, "Which of these needs linearisable reads and writes most?",
    "Claiming a user name that must be unique", ["Showing the number of views of a video", "Listing the friends that are online now", "Loading the newest posts for a feed"],
    "Two people must not both be told that they got the name. The other three can be a few seconds old and nobody is harmed. Pay for the strong guarantee only where a stale answer does damage."),
  card("consistency", "serialisable", 3, "How does linearisable differ from serialisable?",
    "One is about real time on single objects, the other about whole transactions", ["One is about reads from replicas, the other about writes to the primary", "They are two names for one guarantee, used by different databases", "One allows stale reads inside a transaction, the other never does"],
    "Serialisable: the result equals some order of the transactions, which may be an old one. Linearisable: each operation takes effect between its start and its end. A database can offer either without the other, and both together are called strict serialisable."),
  card("consistency", "backup", 1, "A team has three replicas and wants to stop making backups. What do you say?",
    "Keep them: a wrong delete reaches all replicas", ["Fine: three copies are safer than one backup", "Keep them: replicas cannot be read after a crash", "Fine: a replica can undo any write it applied"],
    "Replicas protect against a broken machine. A mistake is copied faithfully within milliseconds. A backup with a log lets you go back to the minute before."),

  // ---- Maths -----------------------------------------------------------------
  card("maths", "lost", 2, `A primary takes ${count(2_000)} writes per second. They reach the only replica 50 ms after they are confirmed. The primary dies. How many confirmed writes are lost on average?`,
    `About ${count(lost(2_000, 0.05))}`, ["About 40", `About ${count(2_000)}`, "None"],
    "Only what was still on its way is lost: 2,000 x 0.05. How long the failover takes changes how long you cannot write, not how many confirmed writes disappear."),
  card("maths", "semi-sync", 1, "A write takes 2 ms on the primary. You now wait until a replica 30 ms away (one way) has confirmed that it has it. How long does a write take?",
    "About 62 ms", ["About 32 ms", "About 30 ms", "About 17 ms"],
    "The write travels there and the answer travels back: 2 + 2 x 30. A replica in a neighbouring zone costs about a millisecond instead. That is why the one you wait for is usually close by."),
  card("maths", "stale-one", 2, "N = 3, W = 1, R = 1. A write has just been confirmed and has reached one node. A read asks one node at random. How often does it miss the write?",
    `About ${whole(missProbability(3, 1, 1))} of the time`, ["About 33 % of the time", "About 50 % of the time", "Never, if the clocks agree"],
    "Two of the three nodes do not have it yet. The chance drops within milliseconds as the write spreads, but nothing guarantees when."),
  card("maths", "r-for-w", 2, "N = 5 and writes wait for W = 2. What is the smallest R that always meets the last confirmed write?",
    `${[1, 2, 3, 4, 5].find((r) => choose(3, r) === 0)}`, ["3", "2", "5"],
    "Three nodes may not have the write, so asking three can miss it. The fourth must have it: R > 5 - 2. Reads then survive only one dead node."),
  card("maths", "replica-count", 3, `Reads: ${count(30_000)} per second, all sent to replicas. Writes: ${count(2_000)} per second. A node does ${count(10_000)} operations per second, and applying a write costs as much as a read. How many replicas do you need at least?`,
    `${replicas}`, ["3", "2", "6"],
    "Every replica applies all 2,000 writes, which leaves 8,000 for reads: 30 / 8, rounded up. Forgetting the writes gives 3, and those would be overloaded. Add one more so that you can lose one."),
  card("maths", "miss-own", 3, "A replica applies 1,000 writes per second at most and gets 990. A write needs 10 ms to arrive. Someone reads their own change after 100 ms. How often is it missing, if the queue behaves like M/M/1?",
    `About ${whole(readYourWritesMiss({ writeRate: 990, applyRate: 1_000, shipDelay: 0.01 }, 0.1))} of the time`, ["About 1 % of the time", "About 10 % of the time", "About 99 % of the time"],
    "The time in the queue is exponential with rate 1,000 - 990 = 10 per second. The change has 90 ms to get through: e to the power of -0.9. At 900 writes per second the same sum gives almost zero."),
];
