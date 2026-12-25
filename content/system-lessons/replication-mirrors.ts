import { availabilitySeries, downtimePerYearSeconds } from "@/lib/estimation";
import { formatLatency } from "@/lib/estimation/latency";
import { printCurve, type StoreState, type SystemLesson } from "@/lib/lessons/system";
import { exploreFailover, type FencingEvent, type FencingProtocol } from "@/lib/sim/fencing";
import { availability, kOfNQuantile, quorumsOverlap, staleRead, visibilityTime } from "@/lib/sim/quorum";
import { failoverEstimate, lagStats, primaryPinWindow, readYourWritesMiss } from "@/lib/sim/replication";
import { pct } from "../forge/shared";

/**
 * Replication Mirrors lessons (CURRICULUM H7). Original wording. Every figure and every number in the text that a model
 * can produce comes from a solver; `tests/replication-content.test.ts` pins the ones worked by hand.
 */
const whole = (ratio: number) => pct(Number(ratio.toFixed(2)));
const count = (v: number) => Math.round(v).toLocaleString("en-US");
/** Two digits, and no false precision near zero. */
const share = (v: number) => (v === 0 ? "0 %" : v < 0.001 ? "under 0.1 %" : pct(Number(v.toPrecision(2))));
const ms = (seconds: number) => formatLatency(Number(seconds.toPrecision(2)));

// ---- Lag ---------------------------------------------------------------------------------------------------
const APPLY = 1_000, SHIP = 0.01, DAY = 800, BATCH = 990, RELOAD = 0.1;
const replica = (writeRate: number) => ({ writeRate, applyRate: APPLY, shipDelay: SHIP });
const LOADS = [...Array.from({ length: 40 }, (_, i) => 800 + 5 * i), 999];
const LAG = [0.1, 0.5, 2].map((t) => ({ label: `Reads after ${formatLatency(t)}`, points: LOADS.map((w): [number, number] => [w, readYourWritesMiss(replica(w), t)]) }));

// ---- Failover ----------------------------------------------------------------------------------------------
const PAYMENTS = 5_000, NEAR = 0.0005, FAR = 0.04, COPIES = 4, ANSWER = 0.002, UP = 0.999;
const timing = { detectSeconds: 10, promoteSeconds: 5 };
const fail = (shipDelay: number, mode: "async" | "semi-sync") => failoverEstimate({ writeRate: PAYMENTS, applyRate: 2 * PAYMENTS, shipDelay, mode }, timing);
const lossBar = (label: string, shipDelay: number, mode: "async" | "semi-sync") => {
  const f = fail(shipDelay, mode);
  return { label, values: [f.expectedLostWrites], text: String(Number(f.expectedLostWrites.toPrecision(2))), note: f.extraCommitLatency > 0 ? `Each write waits ${ms(f.extraCommitLatency)} longer` : "Writes do not wait" };
};
const waitFor = (k: number) => kOfNQuantile(COPIES, k, 1 / ANSWER, 0.99);
const waitBar = (label: string, k: number) => ({ label, values: [waitFor(k) * 1000], text: ms(waitFor(k)) });
const ALL_UP = availabilitySeries(Array.from({ length: COPIES }, () => UP));

// ---- Split brain -------------------------------------------------------------------------------------------
const LEASE = 10, PAUSE = 15, GROUPS = 100;
const START: StoreState[] = [{ name: "Orders in the store", value: "#1" }];
const splitRun = (label: string, events: FencingEvent[], lost: string, verdict: string) => {
  const term = (value: number | null): StoreState[] => (value === null ? [] : [{ name: "Highest term seen", value: String(value) }]);
  return {
    label,
    start: [...START, ...term(events[0].term === null ? null : 1)],
    events: events.map((e, i) => ({
      actor: e.actor,
      text: e.text,
      stores: [{ name: "Orders in the store", value: e.list.join(", ") + (i === events.length - 1 ? ` (${lost} lost)` : ""), bad: i === events.length - 1 }, ...term(e.term)],
    })),
    verdict,
  };
};
const PROTOCOLS: [FencingProtocol, string][] = [
  ["none", "Old leader just writes"],
  ["lease", "Old leader checks its lease first"],
  ["fence-writes", "Store checks the term of each write"],
  ["fence-announce", "Same, and a new leader announces its term before it reads"],
];
const safe = (lost: number) => (lost > 0 ? { ok: false, text: "can be lost" } : { ok: true, text: "never lost" });

// ---- Quorums -----------------------------------------------------------------------------------------------
const N = 3, SPREAD = 0.01, DOWN = 0.01;
const quorum = (r: number, w: number, n = N) => ({ n, r, w, propagationRate: 1 / SPREAD });
/** Breaks only after the comma in a narrow table. */
const setting = (r: number, w: number) => `R\u00a0=\u00a0${r}, W\u00a0=\u00a0${w}`;
const DELAYS = Array.from({ length: 31 }, (_, i) => i * 0.002);
const STALE = [[1, 1], [1, 2], [2, 1], [2, 2]].map(([r, w]) => ({ label: setting(r, w), points: DELAYS.map((t): [number, number] => [Math.round(t * 1000), staleRead({ ...quorum(r, w), t }).stale]) }));
const oneDown = (needed: number) => (needed <= N - 1 ? { ok: true, text: "still work" } : { ok: false, text: "stop" });
const quorumRow = (r: number, w: number) => ({
  label: setting(r, w),
  cells: [quorumsOverlap(N, r, w) ? { ok: true, text: "always" } : { ok: false, text: "not always" }, oneDown(r), oneDown(w)],
});
const uptime = (v: number) => pct(Number(v.toFixed(5)));

export const REPLICATION_MIRRORS_LESSONS: SystemLesson[] = [
  {
    id: "replica-lag",
    level: "H7",
    title: "Replication lag: where did my change go?",
    oneLiner: "Reads may use a replica, but a user who has just written needs one that has reached their write.",
    cardTopic: "H7.lag",
    requirement: `A profile service has one primary and **4 replicas**. All reads go to the replicas. During the day there are **${count(DAY)} writes per second**, and a nightly import raises that to **${count(BATCH)}**. A replica can apply **${count(APPLY)} per second**, and a write takes ${ms(SHIP)} to reach it.

People save their profile and see the page again **${ms(RELOAD)}** later. They must see their own change. Everyone else may see it a few seconds late.`,
    predict: {
      question: `During the import, how often does the page show the old profile ${ms(RELOAD)} after saving?`,
      options: [`About ${whole(readYourWritesMiss(replica(BATCH), RELOAD))} of the time`, "About 1 % of the time", "About 10 % of the time", "Never, the replica can keep up"],
      explain: `The replica does keep up, but only just: it has ${APPLY - BATCH} writes per second to spare, so its queue is long. The average lag is ${ms(lagStats(replica(BATCH)).meanLag)}. By day, with ${APPLY - DAY} to spare, it is ${ms(lagStats(replica(DAY)).meanLag)}, and practically nobody sees an old profile.`,
    },
    options: [
      { name: "Read everything from the primary", how: "Replicas are only there to take over.", gain: "Every read is up to date, and there is nothing to explain.", cost: "The primary carries all of the reads.", pickWhen: "One machine can carry the load. Check this first: it is the simplest answer." },
      { name: "Primary for a while after a write", how: "Note when a user last wrote, and send their reads to the primary for the next few seconds.", gain: "Easy to add, and only few reads move.", cost: "Works only while the lag is shorter than the period you chose. A second device needs the note too.", pickWhen: "Lag is watched and stays far below the period." },
      { name: "Carry the position", how: "A write returns its place in the log. The client sends it along, and a replica answers only once it has got that far.", gain: "Right for any lag. If reads also update the position, time never runs backwards.", cost: "The position must travel through every layer, and a read may have to wait or move on to the primary.", pickWhen: "Users must never miss their own change, or the lag is hard to predict." },
      { name: "Stay on one replica", how: "Each user is always sent to the same replica.", gain: "What a user has seen does not disappear again.", cost: "Does not show them their own write any sooner, and the promise ends when that replica fails.", pickWhen: "Jumping back and forth is the only complaint." },
    ],
    decidingFactor: `**Who has to see the write, and how soon?** Nearly always it is the person who made it, and now. That is a small share of the reads, so treat those differently and leave the rest on the replicas.

Then: **how much can the replicas still take?** To let only one read in a thousand miss, users must stay on the primary for ${ms(primaryPinWindow(replica(DAY), 0.001))} by day and for ${ms(primaryPinWindow(replica(BATCH), 0.001))} during the import. A period of a few seconds covers both, as long as somebody is told when the lag grows beyond it.`,
    figures: [
      {
        kind: "curve",
        title: "Users who do not see their own change",
        xLabel: `writes per second (a replica applies ${count(APPLY)})`,
        yLabel: "reads that miss it",
        xLog: false,
        yLog: false,
        xTicks: [800, 850, 900, 950, 1_000].map((at) => ({ at, label: count(at) })),
        yTicks: [0, 0.25, 0.5, 0.75, 1].map((at) => ({ at, label: pct(at) })),
        series: LAG,
        ...printCurve(LAG, [900, 950, 990, 999], count, share),
        caption: `Lag hides for a long time and then arrives at once. The model is a replica that applies one write after another, with random gaps and random work per write (an M/M/1 queue), in a steady state. Real imports come in bursts, which is worse.`,
      },
      {
        kind: "matrix",
        title: "What does each choice promise to one user?",
        rowHeader: "Reads go to",
        columns: ["Sees their own change", "Never goes back in time"],
        rows: [
          { label: "Any replica", cells: [{ ok: false, text: "no" }, { ok: false, text: "no" }] },
          { label: "One fixed replica", cells: [{ ok: false, text: "no" }, { ok: true, text: "until it fails" }] },
          { label: "Primary for a while after a write", cells: [{ ok: true, text: "if the lag stays shorter" }, { ok: false, text: "no, later reads can hit any replica" }] },
          { label: "A replica that has reached the position", cells: [{ ok: true, text: "yes" }, { ok: true, text: "if reads update the position too" }] },
          { label: "The primary", cells: [{ ok: true, text: "yes" }, { ok: true, text: "yes" }] },
        ],
        caption: "The two promises are called read-your-writes and monotonic reads. The table assumes that no failover happens. After one, even the new primary may lack the last writes.",
      },
    ],
    atTenX: `At ${count(10 * DAY)} writes per second, a replica that applies ${count(APPLY)} falls behind by another **${lagStats(replica(10 * DAY)).lagGrowthPerSecond} seconds every second**. No routing trick helps, and neither do more replicas, because each of them has to apply every write.

Let the replicas apply unrelated writes in parallel. When that is not enough, split the data, so that each primary and its replicas get only a part of the writes.`,
    interviewSignal: `Name the guarantee, not just the technology: "Reads go to replicas. The author reads from the primary for five seconds after a write, so they see their own change. Others may be a few seconds behind."

- **SDE II:** knows that replicas lag, and sends some reads to the primary.
- **Senior:** tells read-your-writes from monotonic reads, and watches lag with an alarm.
- **Staff:** asks which screens really need fresh data, and knows that replicas do not add room for writes.`,
    mistakes: `- Saying "replication takes a few milliseconds". On an average day it does. Plan for the import and the long transaction.
- Waiting a fixed 100 ms before reading. It slows everybody down and still fails when the lag grows.
- Reading a value from a replica, changing it, and writing it back to the primary. That builds a new value on an old one.`,
  },
  {
    id: "replica-failover",
    level: "H7",
    title: "Who has to confirm a write?",
    oneLiner: "I wait for one nearby replica, so that losing a machine costs a millisecond per write and no data.",
    cardTopic: "H7.failover",
    requirement: `A payment ledger takes **${count(PAYMENTS)} writes per second** on one primary. A replica in the next zone is **${NEAR * 1000} ms** away (one way), and a replica in another region **${formatLatency(FAR)}**.

A payment that was confirmed to a customer should survive the loss of a machine. A write should not take much longer than the 2 ms it takes today.`,
    predict: {
      question: "The primary confirms at once, and its only replica is in the other region. The primary is destroyed. How many confirmed payments are gone, on average?",
      options: [`About ${count(fail(FAR, "async").expectedLostWrites)}`, "None, they are on the replica", `About ${count(PAYMENTS)}`, "About 25"],
      explain: `Everything confirmed within the last ${formatLatency(FAR)} was still on its way: ${count(PAYMENTS)} x ${FAR} = ${count(fail(FAR, "async").expectedLostWrites)}. This holds while the link keeps up. If it is congested, much more is waiting to be sent.`,
    },
    options: [
      { name: "Asynchronous", how: "Confirm as soon as the primary has the write.", gain: "The fastest writes, and replicas can fail unnoticed.", cost: "The last moments before a crash are lost, although they were confirmed.", pickWhen: "Losing a second of data is acceptable, or the replica is far away and only there for disasters." },
      { name: "Wait for one replica (semi-synchronous)", how: "Confirm once any one replica has stored the write in its log.", gain: "The write survives the loss of either machine.", cost: "One round trip per write. With a single replica, its failure stops the writes, so have two.", pickWhen: "Confirmed data must survive a broken machine. It fits here, with the replica in the next zone." },
      { name: "Wait for a majority", how: "Confirm once more than half of the nodes have it. A new leader needs a majority too.", gain: "Every new leader is known to have all confirmed writes, and failover is safe to automate.", cost: "At least three nodes, and the protocol is hard to build. Use a database that has it.", pickWhen: "You want automatic failover without data loss." },
      { name: "Wait for all", how: "Confirm once every replica has it.", gain: "Any replica can take over.", cost: "The slowest replica sets the pace, and one that is down stops all writes.", pickWhen: "Hardly ever, and never with more than one or two replicas." },
    ],
    decidingFactor: `**How much confirmed data may you lose, and how long may writes be down?** Say both as numbers. They are called the recovery point and the recovery time objective.

The first decides whom to wait for, the second how failover starts. Here the answer is to wait for the next zone, which costs ${ms(fail(NEAR, "semi-sync").extraCommitLatency)}, and to send asynchronously to the other region, where waiting would cost ${ms(fail(FAR, "semi-sync").extraCommitLatency)}. If the whole region is lost, about ${count(fail(FAR, "async").expectedLostWrites)} payments are missing. Somebody has to agree to that beforehand.`,
    figures: [
      {
        kind: "bars",
        title: "Confirmed payments lost with the primary",
        unit: "payments, on average",
        parts: ["Lost"],
        rows: [
          lossBar("Next zone, do not wait", NEAR, "async"),
          lossBar("Next zone, wait", NEAR, "semi-sync"),
          lossBar("Other region, do not wait", FAR, "async"),
          lossBar("Other region, wait", FAR, "semi-sync"),
        ],
        caption: `${count(PAYMENTS)} writes per second, arriving at random. The model assumes a constant delay and that the replica with the write is the one that takes over. Some databases quietly stop waiting when the replica is slow to answer: look up what yours does.`,
      },
      {
        kind: "bars",
        title: `How long the slowest 1 % of writes wait, with ${COPIES} replicas`,
        unit: "ms",
        parts: ["Wait"],
        rows: [waitBar("For any 1", 1), waitBar("For any 2", 2), waitBar("For any 3", 3), waitBar("For all 4", COPIES)],
        caption: `Each replica answers independently in ${formatLatency(ANSWER)} on average (exponentially distributed, an illustrative assumption). Waiting for some of them hides the slow ones. Waiting for all means always waiting for the worst.`,
      },
    ],
    atTenX: `At ${count(10 * PAYMENTS)} writes per second, the replica in the other region is about ${count(10 * fail(FAR, "async").expectedLostWrites)} payments behind at every moment. The number to agree on is the time, ${formatLatency(FAR)}, because the count grows with the business.

With more replicas, waiting for all gets worse in two ways. If each is up ${pct(UP)} of the time, all ${COPIES} are up ${pct(Number(ALL_UP.toFixed(3)))} of the time. That is ${Math.round(downtimePerYearSeconds(ALL_UP) / 3600)} hours a year in which nothing can be written.`,
    interviewSignal: `Tie the choice to the loss: "I wait for one replica in the next zone. That adds a millisecond, and no single machine can lose a confirmed payment. The other region follows asynchronously, so a lost region costs us the last fraction of a second."

- **SDE II:** explains synchronous and asynchronous, and what each can lose.
- **Senior:** gives the loss and the delay as numbers, and picks different modes for the zone and the region.
- **Staff:** gets the business to agree on both limits, and has the failover practised before it is needed.`,
    mistakes: `- Calling data safe because "it is replicated", without saying when the write is confirmed.
- Waiting for a replica on the same rack. It shares the power supply with the primary.
- Treating replicas as backups. A wrong delete reaches every replica.`,
  },
  {
    id: "replica-split-brain",
    level: "H7",
    title: "Split brain: the leader that would not stop",
    oneLiner: "A replaced leader may still be writing. The store has to refuse it, because the leader cannot know.",
    cardTopic: "H7.failover",
    requirement: `An order service has one leader, which writes to a shared store. The leader holds a **lease of ${LEASE} seconds** and renews it all the time. If it stops renewing, a new leader is chosen when the lease runs out.

One night the leader freezes for **${PAUSE} seconds**: a long garbage collection, or a virtual machine being moved. It then carries on exactly where it stopped, without noticing. Both leaders must never overwrite each other's orders.`,
    predict: {
      question: `The leader checks its lease: 2 seconds left. It freezes for ${PAUSE} seconds, wakes up and sends its write. What happens?`,
      options: ["The store accepts it, unless the store itself checks", "The store refuses it, because the lease has run out", "The leader notices the pause and does not send it", "The new leader receives it and merges the orders"],
      explain: `The check was true when it was made. The leader does not check again, because as far as it knows no time has passed. The store knows nothing about leases unless you teach it. However short the gap between check and write is, a pause fits into it.`,
    },
    options: [
      { name: "Shorter timeouts", how: "Detect a silent leader sooner.", gain: "Writes are back sooner after a real failure.", cost: "Does nothing against split brain, and replaces healthy leaders after a hiccup.", pickWhen: "The outage is too long, and the timeout is far above any pause you have measured." },
      { name: "Lease", how: "The leader may act only while its lease is valid, and nobody is chosen before it has run out.", gain: "The leader stops by itself, even when it cannot reach anyone.", cost: "Relies on clocks running at about the same speed, and a pause after the check defeats it.", pickWhen: "As a first line of defence, or when a rare double action does little harm." },
      { name: "Fencing token", how: "Each new leader gets a higher number (the term) and sends it with every write. The store refuses lower numbers.", gain: "Holds whatever the pauses and clocks do.", cost: "The store must be able to compare and remember the number, and a new leader must announce it before it reads.", pickWhen: "Wrong data is not acceptable and you control the store. It fits here." },
      { name: "Cut the old leader off", how: "Switch off its machine, or take away its access to the storage, before the new leader starts.", gain: "Works with a store that knows nothing of terms.", cost: "You need a reliable way to do it, and must wait until it is confirmed.", pickWhen: "The store cannot check a token." },
    ],
    decidingFactor: `**Who makes the last check before the data changes?** If it is the leader, a pause can always slip in between. If it is the store, check and write are one step.

Leases and tokens work well together. The lease keeps the overlap short, and the token makes the rest harmless.`,
    figures: [
      {
        kind: "race",
        title: "Step through the bad runs",
        runs: [
          splitRun("Lease only", exploreFailover("lease").newWitness!, "#3", "The check came first and the pause after it. The old leader wrote the list as it remembered it, and order #3 disappeared although the customer had a confirmation."),
          splitRun("Token on writes", exploreFailover("fence-writes").oldWitness!, "#2", "The store had not heard of term 2 when the old leader wrote, so it said yes. The new leader had already read the list. It must announce its term first, and read afterwards."),
        ],
        caption: "Each leader adds an order by writing back the whole list. Both runs were found by trying every possible order of the steps, and each one is a shortest run that loses a confirmed order.",
      },
      {
        kind: "matrix",
        title: "Can a confirmed order get lost?",
        rowHeader: "Protection",
        columns: ["An order of the new leader", "An order of the old leader"],
        rows: PROTOCOLS.map(([p, label]) => {
          const r = exploreFailover(p);
          return { label, cells: [safe(r.newLost), safe(r.oldLost)] };
        }),
        caption: "Every order of the steps was checked, for one last write by the old leader. The model has a single store that never fails and handles one request at a time. A store that is itself replicated has to agree on the highest term among its own nodes.",
      },
    ],
    atTenX: `One leader that freezes past its lease once a year is an anecdote. With **${count(10 * GROUPS)} shards instead of ${GROUPS}**, each with its own leader, it happens about **${Number(((10 * GROUPS) / 365).toFixed(1))} times a day**. Rare cases become routine, so the protection has to be automatic.

A mass failover is the next danger. If a network fault makes hundreds of leaders look dead at once, choosing and warming up the new ones is a load of its own. Limit how many may change at the same time.`,
    interviewSignal: `Describe the pause: "The old leader can freeze after it has checked its lease. So each leader gets a growing number, and the store refuses a write with an old one."

- **SDE II:** knows that two leaders are possible, and that a majority vote picks only one.
- **Senior:** explains why a lease alone is not enough, and puts the check into the store.
- **Staff:** asks what the store can compare, and covers the gap between the new leader's first read and first write.`,
    mistakes: `- "Only one node can hold the lock, so only one node writes." The holder may have lost it without knowing.
- Taking the current time as the token. Clocks disagree and can go backwards; use a counter from the service that picks the leader.
- With two nodes, letting each take over when it cannot see the other. If only the link between them breaks, both do.`,
    furtherReading: "Gray and Cheriton, Leases (SOSP 1989), and Burrows, The Chubby Lock Service (OSDI 2006), on sequencers, an early form of fencing tokens.",
  },
  {
    id: "replica-quorums",
    level: "H7",
    title: "Quorums: how many nodes must answer?",
    oneLiner: "With three copies, I write to two and read from two: the groups overlap, and one node may be down.",
    cardTopic: "H7.quorum",
    requirement: `A leaderless store keeps **${N} copies** of each shopping basket. A client sends every write to all of them and waits for **W** answers. A read waits for **R** answers and takes the newest version. A write reaches each node after **${ms(SPREAD)}** on average.

A customer who puts something into the basket should see it on the next page. Losing one node must stop neither reads nor writes.`,
    predict: {
      question: "W = 1 and R = 1. A write has just been confirmed by one node. A read asks one node at random. How often does it miss the write?",
      options: [`About ${whole(staleRead(quorum(1, 1)).stale)} of the time`, `About ${whole(staleRead(quorum(1, 2)).stale)} of the time`, "About 50 % of the time", "Never, the write was confirmed"],
      explain: `One node has it and two do not, so two reads in three miss it. That gets better quickly: after ${formatLatency(0.02)} it is ${share(staleRead({ ...quorum(1, 1), t: 0.02 }).stale)}. For a read that comes a second later you would never notice, except when a node was down and missed the write.`,
    },
    options: [
      { name: "R = 1, W = 1", how: "The first answer is enough, for reads and writes.", gain: "The fastest choice, and it works while a single copy is alive.", cost: "Reads can miss confirmed writes, and a write that only one node has can die with that node.", pickWhen: "Data that may be a little old or lost: view counts, activity status." },
      { name: "R = 2, W = 2", how: "Two of the three must answer, for reads and for writes.", gain: "The groups share a node, and one node may be down.", cost: "Every request waits for the second-fastest node, and each read costs two.", pickWhen: "The usual choice when reads should see the last write. It fits here." },
      { name: "R = 1, W = 3", how: "Writes wait for every copy, so that any copy can answer.", gain: "Cheap reads that are up to date.", cost: "One node down stops the writes to its keys.", pickWhen: "Data that is hardly ever written, such as settings, where a failed write can wait." },
      { name: "Sloppy quorum", how: "If home nodes are down, other nodes accept the write and pass it on later.", gain: "Writes succeed even when most home nodes are gone.", cost: "Until it is passed on, a read can miss the write, even with R + W > N.", pickWhen: "Refusing a write is worse than a stale read." },
    ],
    decidingFactor: `**Does a stale read do harm, or does a refused request?** If stale reads do, pick R + W > N. The rest is a question of where to pay: a high W makes writes slow and fragile, a high R does the same to reads.

If being a little late is fine, ask **how late**. With R = W = 1, all but one read in a thousand see the write after ${ms(visibilityTime(quorum(1, 1), 0.001))}, as long as all nodes are up.`,
    figures: [
      {
        kind: "curve",
        title: "Reads that miss a confirmed write",
        xLabel: "ms after the write was confirmed",
        yLabel: "reads that miss it",
        xLog: false,
        yLog: false,
        xTicks: [0, 20, 40, 60].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 0.2, 0.4, 0.6, 0.8].map((at) => ({ at, label: pct(at) })),
        series: STALE,
        ...printCurve(STALE, [0, 10, 20, 60], (v) => `${v} ms`, share),
        caption: `${N} copies, all nodes up, a random delay of ${ms(SPREAD)} on average (exponential), and R nodes picked at random. R = 1, W = 2 and R = 2, W = 1 start equal, but the second one improves faster: after W = 1 more copies are still on their way, and it looks at two.`,
      },
      {
        kind: "matrix",
        title: `What does each setting give, with ${N} copies?`,
        rowHeader: "Setting",
        columns: ["Reads see the last confirmed write", "Reads with one node down", "Writes with one node down"],
        rows: [quorumRow(1, 1), quorumRow(2, 2), quorumRow(1, 3), quorumRow(3, 1)],
        caption: "Strict quorums, and no other write in progress. While a write is still running, one reader can see it and the next one not, even with R + W > N.",
      },
    ],
    atTenX: `Ten times the traffic needs more **nodes**, not more copies: each basket stays on ${N} of them. But with ten times the machines, some node is always down. If each is down ${pct(DOWN)} of the time, independently, two of ${N} answer ${uptime(availability(N, 2, 2, DOWN).both)} of the time, and three of five ${uptime(availability(5, 3, 3, DOWN).both)}. Five copies buy that with more storage and more work per write.

Failures are not really independent. Put the copies in different zones, or one power cut takes two at once.`,
    interviewSignal: `Say what the numbers buy: "Three copies, write to two, read from two. Any read shares a node with the last write, and we can lose one node. For the view counter I use one and one, because nobody is hurt by an old number."

- **SDE II:** knows R + W > N and can pick values for a case.
- **Senior:** says what happens with a node down, and how nodes that missed writes catch up.
- **Staff:** knows what quorums do not give (one agreed order of writes) and uses consensus where that is needed.`,
    mistakes: `- Believing that R + W > N makes the store behave like a single copy. Two writes at the same time still conflict, and a failed write may show up later.
- Settling conflicts by timestamp without saying that one of the writes is thrown away.
- Counting stand-in nodes of a sloppy quorum towards W, and still promising fresh reads.`,
    furtherReading: "DeCandia et al., Dynamo (SOSP 2007), and Bailis et al., Probabilistically Bounded Staleness (VLDB 2012).",
  },
];
