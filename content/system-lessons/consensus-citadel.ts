import { SECONDS_PER_DAY } from "@/lib/estimation";
import { formatLatency } from "@/lib/estimation/latency";
import { printCurve, type StoreState, type SystemLesson } from "@/lib/lessons/system";
import { stampHistory, wrongOrderProbability, type ClockEvent, type Stamp } from "@/lib/sim/clocks";
import { meanLeaderless, needlessElections, rivalProbability } from "@/lib/sim/election";
import { RAFT_NODES, exploreRaft, printLog, type LogProtocol } from "@/lib/sim/raft";
import { SNOWFLAKE, UUID_V4_BITS, duplicateProbability, idsUntil, layoutLimits } from "@/lib/sim/uniqueIds";
import { pct } from "../forge/shared";

/**
 * Consensus Citadel lessons (CURRICULUM H10). Original wording. Every figure and every number in the text that a model
 * can produce comes from a solver; `tests/consensus-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const two = (v: number) => Number(v.toPrecision(2));
/** Two digits, and no false precision near zero or one. */
const share = (v: number) => (v === 0 ? "0 %" : v < 0.001 ? "under 0.1 %" : v > 0.995 ? "over 99 %" : pct(two(v)));

// ---- Raft --------------------------------------------------------------------------------------------------
const CHANGES = 200, FLUSH = 0.002;
const logRun = (label: string, protocol: LogProtocol, verdict: string) => {
  const events = exploreRaft(protocol).witness!;
  return {
    label,
    start: RAFT_NODES.map((n) => ({ name: `Log of ${n}`, value: "empty" })),
    events: events.map((e, i) => {
      const last = i === events.length - 1, winner = last ? RAFT_NODES.findIndex((n) => e.actor.endsWith(n)) : -1;
      return { actor: e.actor, text: e.text, stores: e.nodes.map((n, j) => ({ name: `Log of ${RAFT_NODES[j]}`, value: printLog(n.log), ...(j === winner ? { bad: true } : {}) })) };
    }),
    verdict,
  };
};
const RULES: [LogProtocol, string][] = [
  ["leader-only", "The leader confirms alone"],
  ["any-vote", "A majority stores it, anyone can be elected"],
  ["count-old", "Same, but only a log that is new enough is elected"],
  ["raft", "Same, and only entries of the current term are counted (Raft)"],
];

// ---- Elections ---------------------------------------------------------------------------------------------
const FOLLOWERS = 4, DELAY = 0.005, PAUSES = { perDay: 1_440, meanSeconds: 0.1 };
const TIMEOUTS = [0.15, 0.5, 1, 5];
const waits = (timeout: number) => ({ followers: FOLLOWERS, timeout, spread: timeout, delay: DELAY });
const perDay = (t: number) => needlessElections(PAUSES, t);
const often = (v: number) => (v >= 1 ? `about ${count(two(v))} a day` : 1 / v < 365 ? `about one in ${count(two(1 / v))} days` : "practically none");
const SPREADS = Array.from({ length: 60 }, (_, i) => 5 * (i + 1));
const RIVALS = [2, 4, 6].map((followers) => ({ label: `${followers + 1} nodes`, points: SPREADS.map((s): [number, number] => [s, rivalProbability({ followers, spread: s / 1000, delay: DELAY })]) }));

// ---- Time --------------------------------------------------------------------------------------------------
const ERROR = 0.05, GAP = 0.02;
const GAPS = Array.from({ length: 101 }, (_, i) => 2 * i);
const ORDER = [0.005, 0.02, 0.05, 0.1].map((e) => ({ label: `Clocks off by up to ${formatLatency(e)}`, points: GAPS.map((g): [number, number] => [g, wrongOrderProbability(g / 1000, e)]) }));
const AHEAD = [40, 0]; // server A's clock is 40 ms ahead
const show = (s: Stamp) => `clock ${s.wall}, counter ${s.lamport}, vector (${s.vector.join(", ")})`;
const timeRun = (label: string, steps: (ClockEvent & { text: string })[], bad: number | null, verdict: string) => {
  const stamps = stampHistory(steps, AHEAD);
  const state = (node: number, upTo: number): StoreState => {
    const i = steps.slice(0, upTo + 1).findLastIndex((e) => e.node === node);
    return { name: `Last stamp of ${"AB"[node]}`, value: i < 0 ? "none yet" : show(stamps[i]), ...(i >= 0 && i === bad ? { bad: true } : {}) };
  };
  return { label, start: [state(0, -1), state(1, -1)], events: steps.map((e, i) => ({ actor: `Server ${"AB"[e.node]}`, text: `${e.text} (true time: ${e.at} ms)`, stores: [state(0, i), state(1, i)] })), verdict };
};
export const REPLY: (ClockEvent & { text: string })[] = [
  { node: 0, at: 100, message: "q", text: "stores a question and sends it on" },
  { node: 1, at: 110, message: "q", text: "receives the question" },
  { node: 1, at: 120, text: "stores the answer" },
];
export const EDITS: (ClockEvent & { text: string })[] = [
  { node: 0, at: 100, text: "stores an edit of the title" },
  { node: 0, at: 105, text: "stores a second edit" },
  { node: 1, at: 110, text: "stores an edit of the same title, without having seen the others" },
];
const vectors = stampHistory(EDITS, AHEAD).map((s) => s.vector);

// ---- Ids ---------------------------------------------------------------------------------------------------
const ORDERS = 50_000, MACHINES = 200, DAY = ORDERS * SECONDS_PER_DAY;
const flake = layoutLimits(SNOWFLAKE);
const POWERS = Array.from({ length: 69 }, (_, i) => 10 ** (3 + i / 4));
const DUPLICATES = [32, 63, UUID_V4_BITS].map((bits) => ({ label: bits === UUID_V4_BITS ? `${bits} bits (UUIDv4)` : `${bits} bits`, points: POWERS.map((n): [number, number] => [n, duplicateProbability(n, bits)]) }));
const big = (v: number) => (v >= 1e18 ? `${count(v / 1e18)} billion billion` : v >= 1e15 ? `${count(v / 1e15)} million billion` : v >= 1e12 ? `${count(v / 1e12)} trillion` : v >= 1e9 ? `${count(v / 1e9)} billion` : v >= 1e6 ? `${count(v / 1e6)} million` : count(v));
const yes = (text = "yes") => ({ ok: true, text }), no = (text = "no") => ({ ok: false, text });

export const CONSENSUS_CITADEL_LESSONS: SystemLesson[] = [
  {
    id: "consensus-log",
    level: "H10",
    title: "Raft: when is a write really safe?",
    oneLiner: "A write is safe when a majority has it and no node without it can become leader.",
    cardTopic: "H10.raft",
    requirement: `A database is split into shards, and a small service keeps the list of **which machine leads which shard**. It gets about **${CHANGES} changes per second**. It runs on **3 nodes** in three zones, and one of them may fail at any moment.

A change that was confirmed must never disappear. If two machines believed that they lead the same shard, both would write to it.`,
    predict: {
      question: "The leader stores each change and confirms it once one of the two followers has it too. The leader dies, and the nodes vote for whoever asks first. Can a confirmed change be lost?",
      options: ["Yes, if the follower that lacks it asks first", "No, because two of three nodes have it", "No, because the dead leader still has it on disk", "Only if two nodes fail at the same time"],
      explain: "Two copies are enough to keep the change, but not enough to make it count. The new leader makes the other logs equal to its own. So the election must refuse a node whose log is behind.",
    },
    options: [
      { name: "One node and a backup", how: "A single machine holds the list. Another copy is made every minute.", gain: "Nothing to agree on, and very fast.", cost: "While it is down there are no changes, and the last minute may be gone.", pickWhen: "A person can repair it in time and the list can be rebuilt." },
      { name: "A primary and an automatic failover", how: "One replica follows, and a script promotes it when the primary is silent.", gain: "Easy to build with the database you have.", cost: "The script decides from one point of view. A cut network gives you two primaries.", pickWhen: "The old primary can be switched off for certain before the new one starts." },
      { name: "An existing consensus service", how: "Keep the list in etcd, ZooKeeper or a database that replicates through Raft or Paxos.", gain: "Confirmed changes survive any one node, and failover needs nobody.", cost: "Another cluster to run, a round trip per change, and no changes without a majority.", pickWhen: "A few facts must be right at all times. It fits here." },
      { name: "Your own Raft", how: "Put a Raft library, or your own code, into the service.", gain: "No other system to depend on, and full control over the data format.", cost: "Snapshots, new members, disk errors and tests of all this are your job now.", pickWhen: "You are building a database, or cannot depend on another service." },
    ],
    decidingFactor: `**What happens if two nodes disagree for ten seconds?** If the answer is "a stale page", do not use consensus. If it is "two owners of one shard", you need it.

Then keep the agreed part small. The list of leaders goes through the majority. The user data goes straight to the shard, whose leader is found in the list.`,
    figures: [
      {
        kind: "race",
        title: "Step through what each missing rule costs",
        runs: [
          logRun("Leader alone", "leader-only", "Only A had the order. B and C are a majority and need nobody's permission to go on without it."),
          logRun("Any candidate wins", "any-vote", "Two nodes had the order, but C did not, and A gave C its vote. C will now make the other logs equal to its own. Raft lets a node refuse a candidate whose log is behind."),
          logRun("Old entries counted", "count-old", "This is the subtle one. Order x was on two of three nodes, and still not safe: B's last entry has a later term, so B may win against A. Raft confirms x only after an entry of A's current term is on a majority too. From then on, B cannot win."),
        ],
        caption: "Three nodes, A starts as leader in term 1. The term counts the elections. Each run was found by trying every possible order of the steps, and is a shortest one in which a leader starts without a confirmed order.",
      },
      {
        kind: "matrix",
        title: "Can a confirmed order get lost?",
        rowHeader: "Rules",
        columns: ["Result"],
        rows: RULES.map(([p, label]) => {
          const r = exploreRaft(p);
          return { label, cells: [r.losing > 0 ? no("can be lost") : yes(`never lost, in ${count(r.states)} situations`)] };
        }),
        caption: "All situations that three nodes can get into with up to 4 terms and 2 orders. This is a check of a small model and not a proof. Messages arrive at once or not at all, and the list of members does not change.",
      },
    ],
    atTenX: `At **${count(10 * CHANGES)} changes per second**, the disk of each node becomes the limit. If one forced write takes ${formatLatency(FLUSH)} (illustrative), only ${count(1 / FLUSH)} fit into a second one after another. The leader has to collect changes and store them together, at least ${Math.ceil(10 * CHANGES * FLUSH)} at a time.

More nodes do not help, because all changes still go through one leader. When batches are not enough, split the list into several groups with a leader each. That is how large databases use Raft: one group per shard.`,
    interviewSignal: `Say what goes through consensus and what does not: "The shard map lives in a consensus store with three nodes in three zones. It is small and must be right. User traffic never touches it, because the routers keep a copy."

- **SDE II:** knows that a majority must confirm, and why two leaders cannot both get one.
- **Senior:** explains why the vote depends on the log, and what the service does while there is no majority.
- **Staff:** keeps the agreed data small, and plans what still works when the consensus store is down.`,
    mistakes: `- "We use Raft, so reads are always fresh." A follower may be behind, and a replaced leader too. Ask for a read that is checked with a majority where it matters.
- Putting all of the user data into etcd or ZooKeeper.
- Running 4 nodes for more safety than 3. A majority of 4 is 3, so still only one may fail.`,
    furtherReading: "Ongaro and Ousterhout, In Search of an Understandable Consensus Algorithm (USENIX ATC 2014). Its section on entries from earlier terms describes the third run with five nodes.",
  },
  {
    id: "consensus-election",
    level: "H10",
    title: "Choosing a leader: how long should the others wait?",
    oneLiner: "Followers wait a random time that is far longer than a message and longer than the usual pause.",
    cardTopic: "H10.election",
    requirement: `A Raft group has **5 nodes** in one region. A message takes up to **${formatLatency(DELAY)}**. The leader shows every few milliseconds that it is alive.

About once a minute, the leader's process stops for a moment, **${formatLatency(PAUSES.meanSeconds)} on average**, and sometimes much longer. When the leader really dies, writes should be possible again within **2 seconds**.`,
    predict: {
      question: "Every follower waits exactly 1 second for a sign of life, then stands for election. The leader dies. What happens next?",
      options: ["All four stand at once, vote for themselves, and nobody wins", "The node with the lowest number is elected", "The first one wins, because its message arrives first", "Two leaders are elected, one by each half"],
      explain: "Each node has one vote per term, and gives it to itself. All start again a second later, at the same moment. A random part in the waiting time breaks the tie.",
    },
    options: [
      { name: "Short random wait", how: `${formatLatency(TIMEOUTS[0])} plus up to the same again.`, gain: `A new leader after about ${formatLatency(two(meanLeaderless(waits(TIMEOUTS[0]))))}.`, cost: `Every longer pause costs a healthy leader its place: ${often(perDay(TIMEOUTS[0]))} here.`, pickWhen: "Pauses are rare and short, and you have measured them." },
      { name: "Medium random wait", how: `${formatLatency(TIMEOUTS[2])} plus up to the same again.`, gain: `Hardly any election without need: ${often(perDay(TIMEOUTS[2]))}.`, cost: `About ${formatLatency(two(meanLeaderless(waits(TIMEOUTS[2]))))} without writes when the leader dies.`, pickWhen: "A second or two without writes is acceptable. It fits here." },
      { name: "Long wait", how: `${formatLatency(TIMEOUTS[3])} or more.`, gain: "Survives long pauses and short faults of the network without any change.", cost: `Every real failure costs about ${formatLatency(two(meanLeaderless(waits(TIMEOUTS[3]))))} without writes.`, pickWhen: "The nodes are far apart, or a change of leader is expensive because it has to load a lot first." },
      { name: "Hand over on purpose", how: "Before a restart, the leader names a follower that has everything, and that one stands at once.", gain: "Planned work costs a few milliseconds instead of a full wait.", cost: "Helps only when the leader still runs, so you need one of the others as well.", pickWhen: "Always, for releases and maintenance." },
    ],
    decidingFactor: `**How long are your pauses, and how long may writes stop?** The wait must lie between the two. Measure the pauses first: garbage collection, a slow disk, a virtual machine that is being moved.

The random part has a rule of its own: it must be much longer than a message. With ${formatLatency(DELAY)} per message and a random part of ${formatLatency(0.05)}, a second candidate appears in ${share(rivalProbability({ followers: FOLLOWERS, spread: 0.05, delay: DELAY }))} of the elections. With ${formatLatency(0.3)} it is ${share(rivalProbability({ followers: FOLLOWERS, spread: 0.3, delay: DELAY }))}.`,
    figures: [
      {
        kind: "bars",
        title: "Without a leader after a crash",
        unit: "seconds, on average",
        parts: ["No leader"],
        rows: TIMEOUTS.map((t) => ({ label: `Wait ${formatLatency(t)} to ${formatLatency(2 * t)}`, values: [meanLeaderless(waits(t))], text: formatLatency(two(meanLeaderless(waits(t)))), note: `Elections without need: ${often(perDay(t))}` })),
        caption: `Counted from the last sign of life, if the first round has a winner. For the elections without need, the model takes ${count(PAUSES.perDay)} pauses a day whose lengths are exponentially distributed. Real pauses have a longer tail, so measure yours.`,
      },
      {
        kind: "curve",
        title: "How often do two nodes stand at once?",
        xLabel: "random part of the wait, ms",
        yLabel: "elections with a rival",
        xLog: false,
        yLog: false,
        xTicks: [0, 50, 100, 200, 300].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, label: pct(at) })),
        series: RIVALS,
        ...printCurve(RIVALS, [10, 50, 100, 300], (v) => `${v} ms`, share),
        caption: `A request for a vote takes ${formatLatency(DELAY)}, and the old leader is gone. A rival does not always spoil the round, since one of the two may still get a majority. If neither does, everybody waits again.`,
      },
    ],
    atTenX: `With the nodes on three continents, a message takes about **${formatLatency(0.1)}** instead of ${formatLatency(DELAY)}. A random part of ${formatLatency(0.3)} would then bring a rival in ${share(rivalProbability({ followers: FOLLOWERS, spread: 0.3, delay: 0.1 }))} of the elections. The wait has to grow with the distance, and so does the time without a leader.

With 1,000 groups on the same machines, one dead machine starts hundreds of elections together. Databases with many groups share the signs of life between them, and spread the leaders evenly again afterwards.`,
    interviewSignal: `Give the two limits: "Our pauses are mostly under half a second, and we can live without writes for two seconds. So followers wait one to two seconds, at random."

- **SDE II:** knows that followers wait for a random time, and why.
- **Senior:** derives the wait from pauses and message times, and hands the lead over before a restart.
- **Staff:** asks what clients do during the gap, and whether the service behind it can live with a few seconds.`,
    mistakes: `- Setting the wait as low as possible. A busy leader is then replaced, the new one gets even more load, and is replaced as well.
- Treating a needless election as harmless because no data is lost. Writes stop each time.
- Forgetting the clients. They must find the new leader and send their request again, with the same request id.`,
  },
  {
    id: "consensus-time",
    level: "H10",
    title: "Which came first? Clocks and order",
    oneLiner: "Clocks on two machines disagree, so I order events by what they knew, or let one place decide.",
    cardTopic: "H10.time",
    requirement: `Two servers accept edits of the same shared notes. Each edit gets the time of the server's own clock, and the edit with the **later time wins**. The clocks are each wrong by up to **${formatLatency(ERROR)}**.

A user edits a note on server A. **${formatLatency(GAP)}** later, a script corrects it on server B. The correction must win.`,
    predict: {
      question: `How often does the correction lose, although it came ${formatLatency(GAP)} later?`,
      options: [`About ${share(wrongOrderProbability(GAP, ERROR))} of the time`, "Never, it has the later time", "About 2 % of the time", "About half of the time"],
      explain: `The two errors together can be up to ${formatLatency(2 * ERROR)}, which is far more than the ${formatLatency(GAP)} between the edits. Nobody gets an error message. The correction is simply gone.`,
    },
    options: [
      { name: "Wall clock, last write wins", how: "Stamp with the machine's clock and keep the highest.", gain: "Nothing to build, and people understand the stamp.", cost: "Later writes can lose without a trace, and a clock that is far ahead wins for a long time.", pickWhen: "Losing one of two close writes does no harm, for example with a \"last seen\" time." },
      { name: "One place decides the order", how: "All edits of a note go through one leader or one database row, which counts versions.", gain: "A true order without clocks. A write based on an old version can be refused.", cost: "A round trip to that place, and no writes while it is away.", pickWhen: "Edits of one item can all go to one place. It is the simplest right answer here." },
      { name: "Lamport or hybrid clock", how: "Send the counter along with each message, and continue from the higher one.", gain: "An effect never comes before its cause. A hybrid clock also stays close to real time.", cost: "Independent events get some order too, so a real conflict goes unnoticed.", pickWhen: "You need one agreed order across many nodes, for example for versions in a distributed database." },
      { name: "Vector clock", how: "Keep one counter per server, and compare all of them.", gain: "Tells \"later\" from \"at the same time, without knowing\". Only the second is a conflict.", cost: "Grows with the number of servers, and somebody has to merge the conflicts.", pickWhen: "Several places must accept writes on their own, and no edit may get lost." },
    ],
    decidingFactor: `**Do you need an order, or do you need to notice conflicts?** Any counter gives you an order. Only a comparison of what each side knew shows a conflict.

First ask whether two places have to accept writes at all. If all edits of a note go to one place, a version number does the job. Here that is easy, because a note belongs to one shard.`,
    figures: [
      {
        kind: "curve",
        title: "How often the later write loses",
        xLabel: "ms between the two writes",
        yLabel: "wrong order",
        xLog: false,
        yLog: false,
        xTicks: [0, 50, 100, 150, 200].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((at) => ({ at, label: pct(at) })),
        series: ORDER,
        ...printCurve(ORDER, [0, 20, 50, 100], (v) => `${v} ms`, share),
        caption: "Each clock is wrong by a random amount up to the limit, in either direction, all amounts equally likely. A clock that has lost its synchronisation can be wrong by seconds, and then the limit is only a hope.",
      },
      {
        kind: "race",
        title: "The same events, stamped three ways",
        runs: [
          timeRun("An answer to a question", REPLY, 2, "By the clocks, the answer was stored before its question. The counter and the vector are right, because B went on from what it had heard."),
          timeRun("Two edits without contact", EDITS, null, `The counters 2 and 1 look like an order, but B did not know of A's edits. The vectors show it: (${vectors[1].join(", ")}) and (${vectors[2].join(", ")}) are each ahead in one place. This is a conflict, and somebody has to merge it.`),
        ],
        caption: `Server A's clock is ${AHEAD[0]} ms ahead of true time, and B's is right. The counter is a Lamport clock. A vector lists how many events of A and of B are known.`,
      },
      {
        kind: "matrix",
        title: "What does each stamp promise?",
        rowHeader: "Stamp",
        columns: ["An effect is never before its cause", "Shows a conflict"],
        rows: [
          { label: "Wall clock", cells: [no(), no()] },
          { label: "Lamport clock", cells: [yes(), no()] },
          { label: "Hybrid clock", cells: [yes(), no()] },
          { label: "Vector clock", cells: [yes(), yes()] },
          { label: "Version from one place", cells: [yes("yes, for that item"), yes("yes, an old version is refused")] },
        ],
        caption: "The first four rows were checked on random histories of three servers with wrong clocks.",
      },
    ],
    atTenX: `With **ten regions instead of two servers**, a vector has ten entries, which is fine. With one entry per phone it would have millions. So the servers get an entry, and not their users.

Some databases go the other way and limit the error of the clocks with special hardware. A write then waits until its time has certainly passed everywhere. With errors of up to ${formatLatency(ERROR)}, that wait would be about ${formatLatency(2 * ERROR)} per write, so it only pays off with very good clocks.`,
    interviewSignal: `Question the clock before the interviewer does: "I would not order these by timestamp, because two servers can differ by tens of milliseconds. Each note has a version number on its shard, and an edit names the version it is based on."

- **SDE II:** knows that clocks differ, and uses version numbers.
- **Senior:** explains what last write wins loses, and tells an order from a conflict.
- **Staff:** decides per type of data what a lost write costs, and where a single order is worth a round trip.`,
    mistakes: `- "We use NTP, so the clocks are the same." They are close, as long as somebody watches the difference.
- Measuring a duration with the wall clock. It can jump. Use the monotonic clock.
- Reading a cause into two Lamport numbers. The smaller one may have nothing to do with the larger one.`,
    furtherReading: "Lamport, Time, Clocks, and the Ordering of Events in a Distributed System (Communications of the ACM, 1978).",
  },
  {
    id: "consensus-ids",
    level: "H10",
    title: "Unique ids without asking anyone",
    oneLiner: "Time, machine number and counter give 64-bit ids in order; with 128 bits, random ones will do.",
    cardTopic: "H10.ids",
    requirement: `A shop takes **${count(ORDERS)} orders per second** on **${MACHINES} machines**. Each order needs an id at once, without a round trip to a central place. The id column is a signed **64-bit integer**, so 63 bits can be used.

New orders should sort near the end of the index. No two orders may ever share an id.`,
    predict: {
      question: "Each machine simply draws 63 random bits. How likely is at least one duplicate after a single day?",
      options: [`About ${Math.round(100 * duplicateProbability(DAY, 63))} %`, "About 1 in a million", "About 0.1 %", "Practically zero"],
      explain: `${(DAY / 1e9).toFixed(1)} billion ids is a tiny part of all values. But each new id can clash with every earlier one, and that makes about 9 billion billion pairs, as many as there are values. A 1 % risk is reached after about ${Math.round(idsUntil(0.01, 63) / ORDERS / 3600 * 10) / 10} hours.`,
    },
    options: [
      { name: "Central counter with blocks", how: "One database row counts. Each machine fetches 1,000 numbers at a time.", gain: "Short numbers, no clocks, and no risk of duplicates.", cost: "The row must be available, though not for every id. Crashes leave gaps, and the order is only rough.", pickWhen: "You have a database anyway and want small numbers." },
      { name: "Time, machine, counter", how: `${SNOWFLAKE.timeBits} bits of milliseconds, ${SNOWFLAKE.machineBits} bits for the machine, ${SNOWFLAKE.counterBits} bits for a counter.`, gain: "Fits into 64 bits, sorts by time, and needs no contact per id.", cost: "Every machine needs a number of its own, and must stop when its clock goes back.", pickWhen: "The id must fit into 64 bits and arrive in order. It fits here." },
      { name: "Random (UUIDv4)", how: `${UUID_V4_BITS} random bits.`, gain: "Nothing to set up, and it can even be made on the client.", cost: "16 bytes in every index, and inserts land all over a B-tree.", pickWhen: "Tables are small or the key is not the sort order, and nobody should read anything from the id." },
      { name: "Time and random (UUIDv7)", how: "48 bits of milliseconds, then 74 bits that are mostly random.", gain: "Nothing to set up, and new rows sort last.", cost: "16 bytes, and everyone who sees the id can read when it was made.", pickWhen: "128 bits are fine. For a new table, it is a good default." },
    ],
    decidingFactor: `**Do the ids have to fit into 64 bits?** If not, take UUIDv7 and stop there. If so, random bits are too few, and something must keep the machines apart: a machine number, or blocks from a counter.

A machine number has to come from somewhere. A coordination service can lend it for as long as the machine is alive. Two machines with the same number are the usual cause of duplicates.`,
    figures: [
      {
        kind: "curve",
        title: "The chance of at least one duplicate",
        xLabel: "random ids drawn",
        yLabel: "chance",
        xLog: true,
        yLog: false,
        xTicks: [[1e3, "1,000"], [1e6, "million"], [1e9, "billion"], [1e13, "10^13"], [1e16, "10^16"], [1e20, "10^20"]].map(([at, label]) => ({ at: at as number, label: label as string })),
        yTicks: [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, label: pct(at) })),
        series: DUPLICATES,
        ...printCurve(DUPLICATES, [1e5, 1e9, 1e10, 1e18], big, share),
        caption: "Assumes good random numbers. A badly seeded generator, for example the same one in every copy of a virtual machine, makes duplicates at once.",
      },
      {
        kind: "matrix",
        title: "What does each kind of id give you?",
        rowHeader: "Kind",
        columns: ["Fits into 64 bits", "New ids sort last", "Nothing to set up per machine"],
        rows: [
          { label: "Counter with blocks", cells: [yes(), yes("roughly"), no("needs the counter")] },
          { label: "Time, machine, counter", cells: [yes(), yes("to about the clock error"), no("needs a number")] },
          { label: "UUIDv4", cells: [no("128 bits"), no(), yes()] },
          { label: "UUIDv7", cells: [no("128 bits"), yes("to about the clock error"), yes()] },
        ],
        caption: "None of these is a secret. An id in a link does not replace a check of who may open it.",
      },
    ],
    atTenX: `At **${count(10 * ORDERS)} orders per second**, each of the ${MACHINES} machines makes ${count((10 * ORDERS) / MACHINES)} ids per second. The counter allows ${count(flake.perMachinePerSecond)}, so there is plenty of room.

The limits are elsewhere. ${SNOWFLAKE.machineBits} bits give ${count(flake.machines)} machine numbers, which is not many if every container takes one and they are replaced several times a day. And ${SNOWFLAKE.timeBits} bits of milliseconds last ${Math.floor(flake.years)} years from the start date you choose.`,
    interviewSignal: `Start from the constraint: "Is a 128-bit id acceptable? Then UUIDv7. If it has to be 64 bits, I put time, a machine number and a counter into it, and the machine number is leased."

- **SDE II:** knows that one auto-increment column per shard does not work, and names an alternative.
- **Senior:** estimates the risk of duplicates, and says what happens when the clock goes back.
- **Staff:** asks who sees the ids and what they give away, and plans for the day the machine numbers run out.`,
    mistakes: `- "64 random bits are practically unique." Do the sum with the square root in mind.
- Using part of the IP address as the machine number. Two networks can use the same addresses.
- Sending 64-bit ids to a browser as JSON numbers. JavaScript is exact only up to 53 bits, so send them as text.`,
    furtherReading: "RFC 9562 (2024) defines the UUID versions, including version 7.",
  },
];
