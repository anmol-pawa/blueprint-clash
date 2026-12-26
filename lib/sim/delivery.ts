// Message delivery, checked exhaustively (CURRICULUM H8). Two small worlds, each walked through every order of its steps.
//
// 1. Consuming (`exploreConsumer`). One message asks for one payment. Consumer A gets it. At any moment A may crash, and at
//    any moment while the message is not marked as done the broker may give it to consumer B, although A may only be slow
//    and carry on. B neither crashes nor pauses for ever. Once B has the message, the broker refuses A's mark and A stops.
// 2. Publishing (`explorePublisher`). A service saves an order and publishes an event about it. It may crash once, between
//    any two steps. Only the outbox relay, which works from the database, is started again.
//
// Every step is atomic. The broker and the database themselves do not fail.

export type ConsumerProtocol =
  /** Mark the message as done, then pay. */
  | "mark-first"
  /** Pay, then mark. */
  | "pay-first"
  /** Look the message id up, pay, record the id, mark: four separate steps. */
  | "look-up"
  /** Pay and record the id in one transaction that fails if the id is already there, then mark. */
  | "one-transaction";

export type PublisherProtocol =
  /** Save the order, then publish. */
  | "save-first"
  /** Publish, then save the order. */
  | "publish-first"
  /** Publish while the database transaction is open, then commit. */
  | "publish-inside"
  /** Save the order and the event in one transaction; a relay publishes the event and then marks it as sent. */
  | "outbox";

export interface ConsumerEvent {
  actor: "Consumer A" | "Consumer B" | "Broker";
  text: string;
  payments: number;
  done: boolean;
}
export interface PublisherEvent {
  actor: "Order service" | "Relay";
  text: string;
  saved: boolean;
  published: number;
}
export interface ConsumerReport {
  runs: number;
  /** Runs that end with no payment, and with more than one. */
  lost: number;
  twice: number;
  /** A shortest run of each kind. */
  lostWitness: ConsumerEvent[] | null;
  twiceWitness: ConsumerEvent[] | null;
}
export interface PublisherReport {
  runs: number;
  /** Runs that end with an order nobody hears of, with an event about an order that does not exist, and with a repeated event. */
  missing: number;
  ghost: number;
  twice: number;
  missingWitness: PublisherEvent[] | null;
  ghostWitness: PublisherEvent[] | null;
  twiceWitness: PublisherEvent[] | null;
}

const shorter = <T>(a: T[] | null, b: T[]): T[] => (a && a.length <= b.length ? a : b);

interface PayWorld { payments: number; done: boolean; recorded: boolean; taken: boolean }
type PayStep = (w: PayWorld, who: "A" | "B") => { text: string; next?: "stop" | "mark" };

const mark: PayStep = (w, who) => {
  if (who === "A" && w.taken) return { text: "tries to mark the message as done: refused, it belongs to B now", next: "stop" };
  w.done = true;
  return { text: "marks the message as done" };
};
const pay: PayStep = (w) => {
  w.payments += 1;
  return { text: "makes the payment" };
};
const CONSUMER_STEPS: Record<ConsumerProtocol, PayStep[]> = {
  "mark-first": [mark, pay],
  "pay-first": [pay, mark],
  "look-up": [
    (w) => (w.recorded ? { text: "looks the id up: already handled", next: "mark" } : { text: "looks the id up: not handled yet" }),
    pay,
    (w) => {
      w.recorded = true;
      return { text: "records the id" };
    },
    mark,
  ],
  "one-transaction": [
    (w) => {
      if (w.recorded) return { text: "tries to pay and record the id: refused, the id is already there" };
      w.recorded = true;
      w.payments += 1;
      return { text: "makes the payment and records the id, in one transaction" };
    },
    mark,
  ],
};

export function exploreConsumer(protocol: ConsumerProtocol): ConsumerReport {
  const steps = CONSUMER_STEPS[protocol], end = steps.length;
  const report: ConsumerReport = { runs: 0, lost: 0, twice: 0, lostWitness: null, twiceWitness: null };
  const visit = (w: PayWorld, a: number, b: number, crashed: boolean, trace: ConsumerEvent[]): void => {
    const aBusy = !crashed && a < end, bBusy = w.taken && b < end;
    if (!aBusy && !bBusy && (w.done || w.taken)) {
      report.runs += 1;
      if (w.payments === 0) {
        report.lost += 1;
        report.lostWitness = shorter(report.lostWitness, trace);
      } else if (w.payments > 1) {
        report.twice += 1;
        report.twiceWitness = shorter(report.twiceWitness, trace);
      }
      return;
    }
    const after = (world: PayWorld, actor: ConsumerEvent["actor"], text: string): ConsumerEvent[] => [...trace, { actor, text, payments: world.payments, done: world.done }];
    const run = (who: "A" | "B", at: number) => {
      const world = { ...w };
      const { text, next } = steps[at](world, who);
      return { world, at: next === "stop" ? end : next === "mark" ? end - 1 : at + 1, trace: after(world, `Consumer ${who}`, text) };
    };
    if (aBusy) {
      const r = run("A", a);
      visit(r.world, r.at, b, false, r.trace);
      // After the hand-over a crash is no different from a pause that never ends, so it is only tried before.
      if (!w.taken) visit(w, a, b, true, after(w, "Consumer A", "crashes"));
    }
    if (!w.done && !w.taken) {
      const world = { ...w, taken: true };
      visit(world, a, b, crashed, after(world, "Broker", "hears nothing from A and gives the message to B"));
    }
    if (bBusy) {
      const r = run("B", b);
      visit(r.world, a, r.at, crashed, r.trace);
    }
  };
  visit({ payments: 0, done: false, recorded: false, taken: false }, 0, 0, false, []);
  return report;
}

interface OrderWorld { saved: boolean; published: number; open: boolean; row: "none" | "waiting" | "sent" }
type OrderStep = { actor: PublisherEvent["actor"]; run: (w: OrderWorld) => string };

const save: OrderStep = { actor: "Order service", run: (w) => ((w.saved = true), "saves the order") };
const publish: OrderStep = { actor: "Order service", run: (w) => ((w.published += 1), "publishes the event") };
const relaySteps: OrderStep[] = [
  { actor: "Relay", run: (w) => ((w.published += 1), "reads the waiting event and publishes it") },
  { actor: "Relay", run: (w) => ((w.row = "sent"), "marks the event as sent") },
];
const PUBLISHER_STEPS: Record<PublisherProtocol, OrderStep[]> = {
  "save-first": [save, publish],
  "publish-first": [publish, save],
  "publish-inside": [
    { actor: "Order service", run: (w) => ((w.open = true), "opens a transaction and inserts the order") },
    publish,
    { actor: "Order service", run: (w) => ((w.saved = true), (w.open = false), "commits the transaction") },
  ],
  outbox: [{ actor: "Order service", run: (w) => ((w.saved = true), (w.row = "waiting"), "saves the order and the event, in one transaction") }, ...relaySteps],
};

export function explorePublisher(protocol: PublisherProtocol): PublisherReport {
  const steps = PUBLISHER_STEPS[protocol];
  const report: PublisherReport = { runs: 0, missing: 0, ghost: 0, twice: 0, missingWitness: null, ghostWitness: null, twiceWitness: null };
  for (let crashAt = 0; crashAt <= steps.length; crashAt++) {
    const w: OrderWorld = { saved: false, published: 0, open: false, row: "none" };
    const trace: PublisherEvent[] = [];
    const log = (actor: PublisherEvent["actor"], text: string) => trace.push({ actor, text, saved: w.saved, published: w.published });
    const take = (s: OrderStep) => log(s.actor, s.run(w));
    steps.slice(0, crashAt).forEach(take);
    if (crashAt < steps.length) {
      const rolledBack = w.open;
      w.open = false;
      log(steps[crashAt].actor, rolledBack ? "crashes, and the database rolls the order back" : "crashes");
      if (w.row === "waiting") relaySteps.forEach(take); // a relay is started again and finds the row
    }
    report.runs += 1;
    if (w.saved && w.published === 0) {
      report.missing += 1;
      report.missingWitness = shorter(report.missingWitness, trace);
    }
    if (!w.saved && w.published > 0) {
      report.ghost += 1;
      report.ghostWitness = shorter(report.ghostWitness, trace);
    }
    if (w.published > 1) {
      report.twice += 1;
      report.twiceWitness = shorter(report.twiceWitness, trace);
    }
  }
  return report;
}
