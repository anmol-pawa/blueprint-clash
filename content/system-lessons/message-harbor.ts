import { printCurve, type SystemLesson } from "@/lib/lessons/system";
import { consumersToKeepUp, groupLoad } from "@/lib/sim/consumerGroup";
import { exploreConsumer, explorePublisher, type ConsumerEvent, type ConsumerProtocol, type PublisherEvent, type PublisherProtocol } from "@/lib/sim/delivery";
import { burstAbsorption, consumersForBurst } from "@/lib/sim/messageQueue";
import { modResizeMoved } from "@/lib/sim/shardPlan";
import { pct } from "../forge/shared";

/**
 * Message Harbor lessons (CURRICULUM H8). Original wording. Every figure and every number in the text that a model can
 * produce comes from a solver; `tests/message-content.test.ts` pins the ones worked by hand.
 */
const count = (v: number) => Math.round(v).toLocaleString("en-US");
const minutes = (seconds: number) => `${count(seconds / 60)} minutes`;

// ---- Bursts ------------------------------------------------------------------------------------------------
const QUIET = 200, PEAK = 2_000, SALE = 300, WORKER = 10, WORKERS = 40, PROMISE = 300;
const sale = (workers: number, burstSeconds = SALE, queueLimit = Infinity) => burstAbsorption({ baseRate: QUIET, burstRate: PEAK, burstSeconds, drainRate: workers * WORKER, queueLimit });
const now = sale(WORKERS);
const enough = consumersForBurst({ baseRate: QUIET, burstRate: PEAK, burstSeconds: SALE }, WORKER, PROMISE);
const CREW = Array.from({ length: 17 }, (_, i) => 40 + 10 * i);
const WAITS = [60, 150, 300].map((s) => ({ label: `Burst of ${s / 60} min`, points: CREW.map((c): [number, number] => [c, sale(c, s).maxAge / 60]) }));
const limitBar = (label: string, limit: number) => {
  const r = sale(WORKERS, SALE, limit);
  const wait = r.maxAge === 0 ? "Nobody waits" : `The last one waits ${minutes(r.maxAge)}`;
  return { label, values: [r.peakBacklog, r.rejected], text: `${count(r.rejected)} refused`, note: wait };
};
const tenfold = burstAbsorption({ baseRate: 10 * QUIET, burstRate: 10 * PEAK, burstSeconds: SALE, drainRate: WORKERS * WORKER });

// ---- Order -------------------------------------------------------------------------------------------------
const SCANS = 12_000, ONE = 500, CONSUMERS = 24, PARTITIONS = 48;
const group = (partitions: number, consumers: number) => groupLoad({ partitions, consumers, rate: SCANS, perConsumer: ONE });
const SIZES = Array.from({ length: 48 }, (_, i) => i + 1);
const KEPT = [16, 32, 48].map((p) => ({ label: `${p} partitions`, points: SIZES.map((c): [number, number] => [c, group(p, c).processed]) }));

// ---- Delivery ----------------------------------------------------------------------------------------------
const PAYOUTS = 2_000_000, RATE_AGAIN = 0.0001;
const payRun = (label: string, events: ConsumerEvent[], verdict: string) => {
  const stores = (payments: number, done: boolean, end: boolean) => [
    { name: "Payments made", value: String(payments), ...(end && payments !== 1 ? { bad: true } : {}) },
    { name: "Message", value: done ? "done" : "not done" },
  ];
  return { label, start: stores(0, false, false), events: events.map((e, i) => ({ actor: e.actor, text: e.text, stores: stores(e.payments, e.done, i === events.length - 1) })), verdict };
};
const CONSUMER_ROWS: [ConsumerProtocol, string][] = [
  ["mark-first", "Mark as done, then pay"],
  ["pay-first", "Pay, then mark as done"],
  ["look-up", "Look the id up, pay, store the id"],
  ["one-transaction", "Pay and store the id in one transaction"],
];
const can = (runs: number) => (runs > 0 ? { ok: false, text: "can happen" } : { ok: true, text: "never" });

// ---- Outbox ------------------------------------------------------------------------------------------------
const ORDERS_A_DAY = 500_000, CRASHES = 40, INSTANCES = 10, GAP = 0.005, DAY = 86_400;
/** Orders caught in the gap per year: those in it at any moment on one instance, times the crashes. */
const caughtPerYear = (ORDERS_A_DAY / DAY / INSTANCES) * GAP * CRASHES * 365;
const orderRun = (label: string, events: PublisherEvent[], bad: "saved" | "published", verdict: string) => {
  const stores = (saved: boolean, published: number, end: boolean) => [
    { name: "Order in the database", value: saved ? "yes" : "no", ...(end && bad === "saved" ? { bad: true } : {}) },
    { name: "Events published", value: String(published), ...(end && bad === "published" ? { bad: true } : {}) },
  ];
  return { label, start: stores(false, 0, false), events: events.map((e, i) => ({ actor: e.actor, text: e.text, stores: stores(e.saved, e.published, i === events.length - 1) })), verdict };
};
const PUBLISHER_ROWS: [PublisherProtocol, string][] = [
  ["save-first", "Save, then publish"],
  ["publish-first", "Publish, then save"],
  ["publish-inside", "Publish before the commit"],
  ["outbox", "Outbox and relay"],
];

export const MESSAGE_HARBOR_LESSONS: SystemLesson[] = [
  {
    id: "message-burst",
    level: "H8",
    title: "Bursts: what a queue can and cannot do",
    oneLiner: "A queue turns a burst into a wait. I size the consumers so that the wait stays within the promise.",
    cardTopic: "H8.flow",
    requirement: `A ticket shop makes a PDF for every ticket sold. On a normal day that is **${count(QUIET)} per second**. When a big concert goes on sale, it is **${count(PEAK)} per second for ${SALE / 60} minutes**. One worker makes ${WORKER} per second, and there are **${WORKERS} workers**.

The sale itself must not slow down because of the PDFs. Buyers are promised their ticket within **${PROMISE / 60} minutes**.`,
    predict: {
      question: `The PDFs go through a queue. How long does the last buyer of the ${SALE / 60}-minute burst wait?`,
      options: [`About ${minutes(now.maxAge)}`, "About 5 minutes", "About 1 hour", "A few seconds"],
      explain: `The workers do ${count(WORKERS * WORKER)} per second, so ${count(PEAK - WORKERS * WORKER)} per second pile up. After ${SALE / 60} minutes that is ${count(now.peakBacklog)} tickets, and ${count(now.peakBacklog)} / ${WORKERS * WORKER} = ${count(now.maxAge)} seconds. Clearing the queue takes even longer, ${minutes(now.drainSeconds)}, because new tickets keep coming.`,
    },
    options: [
      { name: "Do it in the request", how: "The buyer waits while the PDF is made.", gain: "Nothing to run besides the shop, and errors show at once.", cost: `Needs workers for the peak, ${PEAK / WORKER} of them, or sales are refused.`, pickWhen: "The caller needs the result to go on, or the peak is close to the normal load." },
      { name: "Queue without a limit", how: "The shop puts a message in and answers. Workers take messages when they can.", gain: "Every ticket gets done, and the sale does not notice the workers.", cost: "The wait can grow without anyone noticing.", pickWhen: "Late work is still worth doing. It fits here, with enough workers and an alarm on the oldest message." },
      { name: "Queue with a limit", how: "When the queue is full, new work is refused or done in a simpler way.", gain: "The wait has an upper bound, and so has the memory.", cost: "Someone has to handle a refusal.", pickWhen: "Work that comes too late is worthless, or the producer can slow down." },
      { name: "Add workers when it grows", how: "Scale on the age of the oldest message.", gain: "You pay for the peak only while it lasts.", cost: "New workers need minutes to start, and the database behind them must bear them.", pickWhen: "Bursts last much longer than a worker takes to start. If the date is known, start them beforehand." },
    ],
    decidingFactor: `**How late may the result be?** Turn that into workers. The last one waits as long as the backlog takes to work off. To stay within ${PROMISE / 60} minutes you need **${enough} workers**. That is half of the ${PEAK / WORKER} that doing it in the request would take, and the queue saves the other half.

If nobody can name a limit, ask what happens to a ticket that comes after an hour. The answer is the limit.`,
    figures: [
      {
        kind: "curve",
        title: "How long the last buyer waits",
        xLabel: `workers (${WORKER} tickets per second each)`,
        yLabel: "minutes",
        xLog: false,
        yLog: false,
        xTicks: [40, 80, 120, 160, 200].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 10, 20, 30].map((at) => ({ at, label: String(at) })),
        series: WAITS,
        ...printCurve(WAITS, [40, 60, 100, 200], String, (v) => `${Number(v.toPrecision(2))} min`),
        caption: `${count(PEAK)} tickets per second during the burst, first come, first served. The model lets work flow evenly. Random gaps add a little more on top. The first extra workers help the most.`,
      },
      {
        kind: "bars",
        title: `What happens to the tickets, with ${WORKERS} workers`,
        unit: "tickets at the end of the burst",
        parts: ["Waiting", "Refused"],
        rows: [limitBar("No limit", Infinity), limitBar(`Room for ${count(now.peakBacklog / 2)}`, now.peakBacklog / 2), limitBar("No queue", 0)],
        caption: "The same work is too much in all three cases. The limit only decides whether it waits or is refused. Without a queue, everything above the capacity of the workers is refused at once.",
      },
    ],
    atTenX: `Ten times the traffic with the same workers: the backlog reaches ${(tenfold.peakBacklog / 1e6).toFixed(1)} million tickets, and the last one waits ${(tenfold.maxAge / 3600).toFixed(1)} hours. Worse, the **normal** load is now ${count(10 * QUIET)} per second against ${count(WORKERS * WORKER)}, so the queue **never empties**. A queue helps with peaks. The average has to fit.

At that size, look at what the workers share. ${count(10 * enough)} workers that all write to one database only move the jam. And give the tickets for tonight a queue of their own, so that they do not wait behind next year's.`,
    interviewSignal: `Give the wait as a number: "${count(PEAK)} come in, we do ${count(WORKERS * WORKER)}, for five minutes. That is ${count(now.peakBacklog)} waiting and twenty minutes for the last one. With ${enough} workers it is five."

- **SDE II:** moves slow work behind a queue, and says what the user sees meanwhile.
- **Senior:** calculates backlog, wait and time to recover, and watches the age of the oldest message.
- **Staff:** asks what may be dropped or simplified, and makes sure that the systems behind the workers survive the catch-up.`,
    mistakes: `- "We add a queue, so it scales." The queue does no work. It only waits for you.
- Forgetting that new messages keep arriving while the backlog is worked off.
- An alarm on the number of messages alone. It says nothing about how long people wait.`,
  },
  {
    id: "message-order",
    level: "H8",
    title: "Partitions: keeping order while working in parallel",
    oneLiner: "I key the log by the thing whose events must stay in order, and give it enough partitions to grow.",
    cardTopic: "H8.log",
    requirement: `A parcel service receives **${count(SCANS)} scans per second**: collected, in the van, delivered. Each scan updates the status of one parcel, and one consumer can process **${count(ONE)} per second**.

A parcel must never go from "delivered" back to "in the van". A second team wants to read the same scans for statistics, and sometimes read last week's again.`,
    predict: {
      question: `The topic has 32 partitions, and ${CONSUMERS} consumers read it. ${CONSUMERS} x ${count(ONE)} = ${count(CONSUMERS * ONE)}. Do they keep up?`,
      options: [`No, they fall behind by ${count(group(32, CONSUMERS).lagGrowth)} scans every second`, "Yes, but only just, at full load", "Yes, with 8 partitions to spare", `No, they fall behind by ${count(8 * ONE)} scans every second`],
      explain: `A partition cannot be split between consumers. With 32 partitions, 8 of the ${CONSUMERS} consumers get two, which is ${count(group(32, CONSUMERS).busiest)} scans per second. They manage ${count(ONE)}. The other 16 get one and have time to spare, but may not help.`,
    },
    options: [
      { name: "Work queue, many consumers", how: "Whoever is free takes the next message.", gain: "Spreads the work perfectly, and you can add consumers at will.", cost: "Two scans of one parcel can overtake each other. A message is gone once it is done.", pickWhen: "Messages do not depend on each other, such as sending emails." },
      { name: "Log with one partition", how: "A single consumer reads everything in order.", gain: "One order for everything.", cost: `Ends at the speed of one consumer, here ${count(ONE)} per second.`, pickWhen: "The volume is small, and the order over everything really matters." },
      { name: "Log keyed by parcel", how: "The parcel number picks the partition. Each partition has one consumer in the group.", gain: "Every parcel is in order, and different parcels run side by side. Other teams read the same log with a group of their own.", cost: "The number of partitions limits the group. A slow message holds up those behind it.", pickWhen: "Order matters per thing, and there are many things. It fits here." },
      { name: "Do without order", how: "Each scan carries a counter or time. A consumer ignores anything older than what it has stored.", gain: "Any queue will do, and repeats are harmless too.", cost: "Works only if the newest state is all you need, and the counter has to be reliable.", pickWhen: "Consumers store a latest state and do not act on every step in between." },
    ],
    decidingFactor: `**Which messages must stay in order with each other?** Rarely all of them. Usually it is those about the same parcel, account or document, and that is your key.

Then: **how many consumers will you ever need?** Have at least as many partitions, with some to spare. ${PARTITIONS} partitions and ${consumersToKeepUp({ partitions: PARTITIONS, rate: SCANS, perConsumer: ONE })} consumers just manage today's load, and the group can double. Partitions are cheap, though not free: each one costs the brokers some memory and makes a restart slower.`,
    figures: [
      {
        kind: "curve",
        title: "Scans processed by a group",
        xLabel: "consumers in the group",
        yLabel: "scans per second",
        xLog: false,
        yLog: false,
        xTicks: [1, 8, 16, 24, 32, 40, 48].map((at) => ({ at, label: String(at) })),
        yTicks: [0, 4_000, 8_000, 12_000].map((at) => ({ at, label: count(at) })),
        series: KEPT,
        ...printCurve(KEPT, [8, 16, 24, 32, 48], String, count),
        caption: `${count(SCANS)} scans per second arrive, spread evenly over the partitions, and a consumer does ${count(ONE)}. With 16 partitions no group is big enough. With 32, each consumer beyond the 16th adds only half as much, because it takes over a single partition and that does not fill its time.`,
      },
      {
        kind: "matrix",
        title: "What does each design give?",
        rowHeader: "Design",
        columns: ["Scans of one parcel in order", "Faster with more consumers", "Can be read again"],
        rows: [
          { label: "Work queue, many consumers", cells: [{ ok: false, text: "no" }, { ok: true, text: "yes" }, { ok: false, text: "no" }] },
          { label: "Log with one partition", cells: [{ ok: true, text: "yes" }, { ok: false, text: "no" }, { ok: true, text: "yes" }] },
          { label: "Log without a key", cells: [{ ok: false, text: "no" }, { ok: true, text: "up to one per partition" }, { ok: true, text: "yes" }] },
          { label: "Log keyed by parcel", cells: [{ ok: true, text: "yes" }, { ok: true, text: "up to one per partition" }, { ok: true, text: "yes" }] },
        ],
        caption: "In order means: as they were written to the log, by a consumer that processes one scan after another. Some work queues offer groups of messages that stay in order, which is close to a keyed log. Reading again works only as far back as the log is kept.",
      },
    ],
    atTenX: `${count(10 * SCANS)} scans per second need at least ${count((10 * SCANS) / ONE)} consumers, and so at least as many partitions. Going from ${PARTITIONS} to ${10 * PARTITIONS} sends **${pct(modResizeMoved(PARTITIONS, 10 * PARTITIONS))} of the parcels** to another partition (with hash mod N), and their new scans can overtake old ones that still wait. Let the consumers finish the old partitions first, or write to a new topic and switch over.

Often it is better to make each consumer faster: write 100 updates to the database at once rather than one by one. Also check for a hot key. All events of one key go to one consumer, so a key with more than ${count(ONE)} events per second cannot be saved by partitions.`,
    interviewSignal: `Say what the key protects: "I key by parcel, so each parcel is in order, and I give up order between parcels because nobody needs it. ${PARTITIONS} partitions let the group grow to ${PARTITIONS} consumers."

- **SDE II:** knows that order holds within a partition, and picks a sensible key.
- **Senior:** calculates partitions and consumers, and knows what a failed or slow message does to those behind it.
- **Staff:** plans how to change the number of partitions, and asks whether consumers could do without order.`,
    mistakes: `- Asking for "strict global order" without a reason. It costs you all parallel work.
- Handing the messages of a partition to a pool of threads. The order is lost again, inside the consumer.
- Using a key with few values, such as the country. A few partitions get all the work.`,
  },
  {
    id: "message-delivery",
    level: "H8",
    title: "Delivered twice: consumers that can take it",
    oneLiner: "The broker delivers at least once, so I store the message id in the same transaction as the effect.",
    cardTopic: "H8.delivery",
    requirement: `A marketplace pays its sellers. Each payout is a message, **${count(PAYOUTS / 1e6)} million a day**, and a consumer adds the amount to the seller's balance in our own database.

Consumers are restarted with every release, and sometimes they crash. A payout must be booked **exactly once**: a missing one is as bad as a double one.`,
    predict: {
      question: "The consumer looks up whether it knows the message id. If not, it pays, and then it stores the id. Can a seller be paid twice?",
      options: ["Yes, after a crash between paying and storing", "No, the id is checked before each payment", "Yes, but only if two messages have the same id", "No, the broker does not repeat a message"],
      explain: "Paying and storing are two steps, and a crash fits between them. The next consumer finds no id and pays again. It also goes wrong without a crash: if a slow consumer is replaced while it still works, both look up the id before either of them has stored it.",
    },
    options: [
      { name: "At most once", how: "Mark the message as done, then do the work.", gain: "Nothing is ever done twice.", cost: "A crash after the mark loses the message, silently.", pickWhen: "A lost message does not matter: a metric, a position that is sent again a second later." },
      { name: "At least once", how: "Do the work, then mark the message.", gain: "Nothing is lost.", cost: "Work can be repeated after a crash or a long pause.", pickWhen: "The work is safe to repeat by its nature, such as setting a status or overwriting a file." },
      { name: "At least once, and remember the id", how: "Store the id in the same transaction as the effect, with a unique constraint. If it is there already, skip the work.", gain: "The effect happens exactly once, whatever crashes.", cost: "One more row per message, which you must keep as long as a repeat is possible. The effect must be in the same database.", pickWhen: "The effect is a change in your own database. It fits here." },
      { name: "Pass an idempotency key on", how: "Send the message id along with the call to another system, which ignores repeats.", gain: "Works across company borders.", cost: "The other side must support it, and usually remembers keys only for a limited time.", pickWhen: "The effect happens elsewhere, such as at a payment company." },
    ],
    decidingFactor: `**Can the effect and the note that it happened be saved together?** If both are in one database, one transaction settles it. If the effect is somewhere else, the other side has to recognise the repeat. If it cannot, you must choose which mistake is worse: losing or repeating.

"Exactly once" in a broker's description covers what the broker stores. It ends at the first call to anything else.`,
    figures: [
      {
        kind: "race",
        title: "Step through the bad runs",
        runs: [
          payRun("Mark first", exploreConsumer("mark-first").lostWitness!, "As far as the broker knows, the message is done. Nobody will ever look at it again, and the seller is not paid."),
          payRun("Look up the id first", exploreConsumer("look-up").twiceWitness!, "The payment was made, but there was no note of it yet. For consumer B the message looks new."),
        ],
        caption: "Found by trying every order of the steps, with a crash or a replacement at any moment. Each is a shortest run that ends badly.",
      },
      {
        kind: "matrix",
        title: "What can go wrong?",
        rowHeader: "The consumer's steps",
        columns: ["Payment lost", "Paid twice"],
        rows: CONSUMER_ROWS.map(([p, label]) => {
          const r = exploreConsumer(p);
          return { label, cells: [can(r.lost), can(r.twice)] };
        }),
        caption: "Every order was checked, for one message and two consumers, of which the second does not fail. In all but the first row the message is marked as done at the end. The broker and the database do not lose anything themselves.",
      },
    ],
    atTenX: `Repeats are rare, and rare things happen every day at this size. If one message in ${count(1 / RATE_AGAIN)} is delivered again, that is ${count(PAYOUTS * RATE_AGAIN)} a day now, and **${count(10 * PAYOUTS * RATE_AGAIN)} a day** at ten times the volume.

The table of ids grows by ${count((10 * PAYOUTS) / 1e6)} million rows a day. Delete ids that are older than the longest time after which a message can come back. Include the replays that people start by hand. If a payout has a natural key, such as seller and week, a unique constraint on that needs no extra table at all.`,
    interviewSignal: `Say it before you are asked: "Delivery is at least once, so the consumer has to cope with repeats. It writes the booking and the message id in one transaction. A repeat hits the unique constraint and is skipped."

- **SDE II:** knows at-most-once and at-least-once, and what a crash does in each.
- **Senior:** makes the consumer idempotent, and explains why a look-up beforehand is not enough.
- **Staff:** says where the guarantee ends, and how a wrong payout would be noticed anyway, for example by a daily comparison.`,
    mistakes: `- "We use exactly-once delivery, so there are no duplicates." The payment company does not know about your broker.
- Making a new id for each attempt. The repeat then looks like a new message. The producer must set the id once.
- Keeping the ids in a cache that may drop them. A forgotten id is a second payout.`,
  },
  {
    id: "message-outbox",
    level: "H8",
    title: "The outbox: save and publish, or neither",
    oneLiner: "I write the event into my own database with the order, and a relay publishes it until it succeeds.",
    cardTopic: "H8.outbox",
    requirement: `An order service saves each order in its database and publishes an "order placed" event. The warehouse and the invoices depend on that event. There are **${count(ORDERS_A_DAY)} orders a day**.

It runs on **${INSTANCES} instances**. With releases and crashes, one of them is stopped without warning about **${CRASHES} times a day**. Between saving and publishing lie about ${GAP * 1000} ms. No order may be forgotten, and nothing may be shipped for an order that does not exist.`,
    predict: {
      question: "A developer moves the publishing inside the database transaction, just before the commit. If publishing fails, the order is rolled back. Is the problem solved?",
      options: ["No: a crash before the commit leaves an event without an order", "Yes: the transaction now covers both of the steps", "No: a crash before the commit leaves an order without an event", "Yes: the broker takes the event back when the order is rolled back"],
      explain: "The transaction belongs to the database. It cannot take back a message that has left the building. Now the warehouse packs a parcel for an order that was rolled back. The connection to the database is also held for as long as the broker takes to answer.",
    },
    options: [
      { name: "Save, then publish", how: "Two steps, one after the other.", gain: "Simple, and right nearly always.", cost: "A crash in between, or a broker that is down, leaves an order that nobody hears of.", pickWhen: "A missing event does little harm, or a regular job finds and repairs the gaps." },
      { name: "Outbox", how: "Save the order and the event in one transaction. A relay reads the outbox table, publishes, and marks the event as sent.", gain: "No event is lost and none is invented, even if the broker is down for an hour.", cost: "A relay to run and a table to clean up. Events come a little later, and sometimes twice.", pickWhen: "Others act on the event, and you have a database with transactions. It fits here." },
      { name: "Read the database's log", how: "A tool follows the log of committed changes and publishes them (change data capture).", gain: "No polling, no change to the service, and commit order for free.", cost: "Another system to operate. Published raw, your table layout becomes a promise to others.", pickWhen: "High volume, or old code that you cannot change. Also a good relay for an outbox table." },
      { name: "Publish only, save later", how: "The event goes into the log first, and the service's own database is filled from it.", gain: "One write, so there is no gap.", cost: "The service cannot read its own order right away, and checks such as \"is it in stock\" become hard.", pickWhen: "The log is the source of truth by design (event sourcing)." },
    ],
    decidingFactor: `**Is a missing event a nuisance or a damage?** If others only show something, save first and repair the gaps at night. If they ship goods or charge money, use an outbox.

Do not judge it by how rarely it happens. At this volume a crash hits the gap about ${Number(caughtPerYear.toPrecision(2))} times a year, as long as the broker is up. Every minute in which the broker is **not** reachable loses about ${count(ORDERS_A_DAY / (DAY / 60))} events, unless the code can keep them somewhere. That is the more common case.`,
    figures: [
      {
        kind: "race",
        title: "Step through three crashes",
        runs: [
          orderRun("Save first", explorePublisher("save-first").missingWitness!, "published", "The order is in the database, and the warehouse never hears of it. No error shows up anywhere."),
          orderRun("Before the commit", explorePublisher("publish-inside").ghostWitness!, "saved", "The warehouse packs a parcel for an order that does not exist."),
          orderRun("Outbox", explorePublisher("outbox").twiceWitness!, "published", "The relay could not know that the event was already out, so it sent it again. This is the harmless kind of fault, as long as consumers recognise the event id."),
        ],
        caption: "The service or the relay crashes once, at the worst moment. After a crash, the outbox relay starts again, because its work is still in the table.",
      },
      {
        kind: "matrix",
        title: "What can one crash leave behind?",
        rowHeader: "Design",
        columns: ["Order without event", "Event without order", "Event sent twice"],
        rows: PUBLISHER_ROWS.map(([p, label]) => {
          const r = explorePublisher(p);
          return { label, cells: [can(r.missing), can(r.ghost), can(r.twice)] };
        }),
        caption: "A crash was tried before, between and after all steps. The model has no retries by the client, which would add repeated orders in every row.",
      },
    ],
    atTenX: `With ${count((10 * ORDERS_A_DAY) / 1e6)} million orders a day, the outbox table is one of the busiest in the database: each event is inserted, read, marked and deleted. Delete in large pieces, for example by dropping a partition of the table per day. Reading the database's log instead of polling takes the queries away.

One relay may no longer be enough. Two of them can swap the events of one order, so divide the work by order id. And watch the age of the oldest unsent event. It is the delay that every other service sees.`,
    interviewSignal: `Name the gap yourself: "Database and broker do not share a transaction. So I save the event next to the order, and a relay publishes it. It may publish twice, and the consumers skip event ids they know."

- **SDE II:** sees that a crash between the two steps loses the event.
- **Senior:** suggests the outbox, and knows that it makes repeats possible.
- **Staff:** weighs polling against reading the log, treats the event format as a contract, and keeps a daily comparison as a safety net.`,
    mistakes: `- Catching the publishing error and trying again in memory. A crash forgets the attempt too.
- Calling two-phase commit the easy way out. Many brokers do not take part, and a dead coordinator leaves rows locked.
- Forgetting the consumers. An outbox without idempotent consumers trades lost events for double shipments.`,
  },
];
