// Split brain at failover, checked exhaustively (CURRICULUM H7): every order of the steps of a leader that has been
// replaced without knowing it, the failover itself, and the new leader. Both leaders write to one shared store.
//
// The model:
//   - The store holds a list of orders. A leader adds an order by writing the whole list: what it knows plus one.
//   - The old leader (term 1) knows the list from memory. Its write is already decided on; it may be delayed for any
//     time between two of its steps (a long pause, a slow network).
//   - The failover promotes the new leader (term 2) at any moment. It then reads the list and writes it back plus one.
//   - A write that the store accepts is confirmed to a customer. An order is lost when it was confirmed but is not in
//     the list at the end.
//   - Every step is atomic. The store itself does not fail.

export type FencingProtocol =
  /** The old leader simply writes. */
  | "none"
  /** It first checks its own lease, then writes. */
  | "lease"
  /** The store refuses a write whose term is lower than the highest term it has seen on a write. */
  | "fence-writes"
  /** The same, and the new leader first announces its term to the store, before it reads. */
  | "fence-announce";

export interface FencingEvent {
  actor: "Old leader" | "New leader" | "Failover";
  text: string;
  /** Orders in the store after the event. */
  list: string[];
  /** Highest term the store has seen; null when it does not keep one. */
  term: number | null;
}

export interface FencingReport {
  runs: number;
  /** Runs in which a confirmed order of the old or of the new leader is missing at the end. */
  oldLost: number;
  newLost: number;
  /** A shortest run of each kind. */
  oldWitness: FencingEvent[] | null;
  newWitness: FencingEvent[] | null;
}

interface World {
  list: string[];
  seen: number;
  promoted: boolean;
  known: string[];
  confirmed: string[];
}

const START = ["#1"];
const OLD = "#2", NEW = "#3";
const show = (list: readonly string[]) => list.join(", ");

type Step = (w: World) => { text: string; stop?: boolean };

export function exploreFailover(protocol: FencingProtocol): FencingReport {
  const fenced = protocol === "fence-writes" || protocol === "fence-announce";
  const write = (w: World, term: number, list: string[], order: string) => {
    if (fenced && term < w.seen) return { text: `sends ${show(list)} with term ${term}: refused, the store has seen term ${w.seen}` };
    w.seen = Math.max(w.seen, term);
    w.list = list;
    w.confirmed = [...w.confirmed, order];
    return { text: `writes ${show(list)}: accepted, order ${order} is confirmed` };
  };
  const oldSteps: Step[] = [(w) => write(w, 1, [...START, OLD], OLD)];
  if (protocol === "lease") oldSteps.unshift((w) => (w.promoted ? { text: "checks its lease: it has run out, so it stops", stop: true } : { text: "checks its lease: still valid" }));
  const newSteps: Step[] = [
    (w) => {
      w.known = w.list;
      return { text: `reads the list: ${show(w.known)}` };
    },
    (w) => write(w, 2, [...w.known, NEW], NEW),
  ];
  if (protocol === "fence-announce") newSteps.unshift((w) => {
    w.seen = 2;
    return { text: "tells the store that term 2 has begun" };
  });

  const report: FencingReport = { runs: 0, oldLost: 0, newLost: 0, oldWitness: null, newWitness: null };
  const visit = (w: World, o: number, n: number, trace: FencingEvent[]): void => {
    if (o >= oldSteps.length && w.promoted && n >= newSteps.length) {
      report.runs += 1;
      const lost = (order: string) => w.confirmed.includes(order) && !w.list.includes(order);
      if (lost(OLD)) {
        report.oldLost += 1;
        if (!report.oldWitness || trace.length < report.oldWitness.length) report.oldWitness = trace;
      }
      if (lost(NEW)) {
        report.newLost += 1;
        if (!report.newWitness || trace.length < report.newWitness.length) report.newWitness = trace;
      }
      return;
    }
    const take = (actor: FencingEvent["actor"], step: Step, next: (world: World, stop: boolean, t: FencingEvent[]) => void) => {
      const world = { ...w };
      const { text, stop } = step(world);
      next(world, stop === true, [...trace, { actor, text, list: world.list, term: fenced ? world.seen : null }]);
    };
    if (o < oldSteps.length) take("Old leader", oldSteps[o], (world, stop, t) => visit(world, stop ? oldSteps.length : o + 1, n, t));
    if (!w.promoted) take("Failover", (world) => {
      world.promoted = true;
      return { text: "hears nothing from the old leader and promotes the new one, with term 2" };
    }, (world, _stop, t) => visit(world, o, n, t));
    else if (n < newSteps.length) take("New leader", newSteps[n], (world, _stop, t) => visit(world, o, n + 1, t));
  };
  visit({ list: START, seen: 1, promoted: false, known: [], confirmed: [] }, 0, 0, []);
  return report;
}
