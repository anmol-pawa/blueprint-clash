// Idempotency keys, checked exhaustively (CURRICULUM H9): a client asks for a payment, does not know whether it worked, and
// asks again with the same key. Every order of the steps is walked. Two questions: can the card be charged twice, and can the
// client be left without an answer for good?
//
// The model:
//   - Up to three attempts carry one key. The client may give up waiting at any moment and send the next one, as long as it
//     has no answer. So the first two attempts can overlap.
//   - At most one server crashes, before any step of the first or the second attempt. A crash loses what was not stored.
//   - The third attempt is sent much later: the other two have ended and every claim has run out. It does not crash.
//   - The card is charged by another company, so the charge cannot be part of a transaction in our database.
//   - "In progress" is not an answer: the client still does not know whether it has paid.
//   - Every step is atomic. A payment that is refused is not modelled.

export type KeyDesign =
  /** The key is ignored. */
  | "none"
  /** Look for the key, charge, then store the result under the key. */
  | "check-first"
  /** Insert the key before charging (a unique index lets one win). Whoever finds it unfinished answers "in progress". */
  | "claim"
  /** The same, but a claim runs out, and a later attempt may then take it over. */
  | "claim-expires"
  /** The same, and the payment company gets the key as well and charges only once per key. */
  | "claim-expires-pass-key"
  /** Only for an effect in our own database: key, effect and result in one transaction. */
  | "one-transaction";

export interface KeyEvent {
  actor: string;
  text: string;
  charges: number;
  /** The row of the key: missing, claimed without a result, or finished. */
  key: "missing" | "claimed" | "finished";
  answered: boolean;
}
export interface KeyReport {
  runs: number;
  twiceRuns: number;
  stuckRuns: number;
  /** A shortest run in which the card is charged twice. */
  twice: KeyEvent[] | null;
  /** A shortest run that leaves the client without an answer. */
  stuck: KeyEvent[] | null;
}

type Step = "arrive" | "charge" | "store" | "reply" | "over";
interface World {
  next: Step[]; // one per attempt that was sent
  key: KeyEvent["key"];
  charges: number;
  answered: boolean;
  crashed: boolean;
}
const SENDERS = ["First try", "Second try", "Last try"];

export function exploreIdempotency(design: KeyDesign): KeyReport {
  const report: KeyReport = { runs: 0, twiceRuns: 0, stuckRuns: 0, twice: null, stuck: null };
  const expires = design === "claim-expires" || design === "claim-expires-pass-key";

  /** What attempt `i` may do next. Several entries where the outcome depends on timing. */
  const moves = (w: World, i: number): { text: string; to: Partial<World>; step: Step }[] => {
    const step = w.next[i], last = i === 2;
    if (step === "arrive") {
      if (design === "none") return [{ text: "arrives, and nobody looks at the key", to: {}, step: "charge" }];
      if (design === "one-transaction") {
        return w.key === "finished"
          ? [{ text: "finds the key with its result", to: {}, step: "reply" }]
          : [{ text: "stores key, payment and result in one transaction", to: { key: "finished", charges: w.charges + 1 }, step: "reply" }];
      }
      if (w.key === "finished") return [{ text: "finds the key with its result", to: {}, step: "reply" }];
      if (design === "check-first") return [{ text: "looks for the key: not there", to: {}, step: "charge" }];
      if (w.key === "missing") return [{ text: "inserts the key", to: { key: "claimed" }, step: "charge" }];
      const wait = { text: "finds the key without a result, and answers \"in progress\"", to: {}, step: "over" as Step };
      const takeOver = { text: "finds a claim that has run out, and takes it over", to: {}, step: "charge" as Step };
      return !expires ? [wait] : last ? [takeOver] : [wait, takeOver];
    }
    if (step === "charge") {
      return design === "claim-expires-pass-key" && w.charges > 0
        ? [{ text: "asks for the charge; the payment company knows the key and returns the first result", to: {}, step: "store" }]
        : [{ text: "charges the card", to: { charges: w.charges + 1 }, step: design === "none" ? "reply" : "store" }];
    }
    if (step === "store") return [{ text: "stores the result under the key", to: { key: "finished" }, step: "reply" }];
    return [{ text: "answers: paid", to: { answered: true }, step: "over" }];
  };

  const keep = (best: KeyEvent[] | null, trace: KeyEvent[]) => (best === null || trace.length < best.length ? trace : best);
  const visit = (w: World, trace: KeyEvent[]): void => {
    const go = (to: World, actor: string, text: string) => visit(to, [...trace, { actor, text, charges: to.charges, key: to.key, answered: to.answered }]);
    const step = (i: number, s: Step) => w.next.map((old, j) => (j === i ? s : old));
    const busy = w.next.flatMap((s, i) => (s === "over" ? [] : [i]));
    if (busy.length === 0 && (w.answered || w.next.length === 3)) {
      report.runs += 1;
      if (w.charges > 1) {
        report.twiceRuns += 1;
        report.twice = keep(report.twice, trace);
      }
      if (!w.answered) {
        report.stuckRuns += 1;
        report.stuck = keep(report.stuck, trace);
      }
      return;
    }
    for (const i of busy) {
      for (const m of moves(w, i)) go({ ...w, ...m.to, next: step(i, m.step) }, SENDERS[i], m.text);
      if (!w.crashed && i < 2) go({ ...w, crashed: true, next: step(i, "over") }, SENDERS[i], "is lost: its server crashes");
    }
    // The client sends the second try at any moment, and the last one when all is quiet.
    if (!w.answered && (w.next.length === 1 || (w.next.length === 2 && busy.length === 0))) {
      go({ ...w, next: [...w.next, "arrive"] }, "Client", w.next.length === 1 ? "has no answer yet, and sends the same key again" : "still does not know, and asks a last time, much later");
    }
  };
  visit({ next: ["arrive"], key: "missing", charges: 0, answered: false, crashed: false }, []);
  return report;
}
