// Transaction isolation, checked exhaustively (CURRICULUM H5): every order of the steps of two concurrent
// transactions, under one isolation level. The question is always the same: can the business rule break?
//
// The model:
//   - Rows are named numbers. A write takes the row's lock and keeps it until the transaction ends. Others see the
//     new value only after the commit.
//   - Read committed: every read sees the latest committed value. A transaction that waited for a lock goes on with
//     the value that is committed by then.
//   - Snapshot (what PostgreSQL calls repeatable read): all reads see the state at the start. Writing or locking a
//     row that somebody else has changed since then ends the transaction with an error.
//   - Serializable, by two-phase locking: reads take shared locks, and all locks are kept until the end. When both
//     wait for each other, one of them is ended with an error.
//   - A transaction that ends with an error leaves no trace. The application would try again; the model does not.
//   - Every step is atomic. Phantoms (new rows that match an earlier search) are not modelled.

export type IsolationLevel = "read-committed" | "snapshot" | "serializable";
/** How the application changes a value it depends on. */
export type WriteStyle =
  /** Read, decide in the application, write the result. */
  | "read-write"
  /** The same, but the read locks the rows (SELECT ... FOR UPDATE). */
  | "lock-first"
  /** One statement that checks and changes its row (UPDATE ... SET n = n - 1 WHERE n > 0). */
  | "one-statement";
export type IsolationStory = "last-seat" | "on-call" | "report";

export interface TxEvent {
  actor: string;
  text: string;
  /** Committed values after the event. */
  rows: Record<string, number>;
  /** Actors whose transaction has committed with its change made (or its report printed). */
  done: string[];
}

export interface IsolationReport {
  runs: number;
  /** Runs that break the rule. */
  brokenRuns: number;
  /** Runs in which a transaction ends with an error. */
  errorRuns: number;
  /** A shortest run that breaks the rule. */
  witness: TxEvent[] | null;
  /** A shortest run with an error. */
  errorWitness: TxEvent[] | null;
}

type Rows = Record<string, number>;
type Op =
  | { kind: "read"; rows: string[]; lock: boolean }
  /** Writes `to(seen)`; null means that the rule forbids it and the transaction does nothing. */
  | { kind: "write"; row: string; to: (seen: Rows) => number | null }
  | { kind: "take-one"; row: string };

interface Program {
  actor: string;
  ops: Op[];
  /** What a report adds up. */
  sums?: boolean;
}
interface Story {
  start: Rows;
  programs: Program[];
  broken: (rows: Rows, done: string[], seen: Record<string, Rows>) => boolean;
}

export function story(kind: IsolationStory, style: WriteStyle): Story {
  const lock = style === "lock-first";
  if (kind === "last-seat") {
    const buy: Op[] = style === "one-statement"
      ? [{ kind: "take-one", row: "seats" }]
      : [{ kind: "read", rows: ["seats"], lock }, { kind: "write", row: "seats", to: (s) => (s.seats > 0 ? s.seats - 1 : null) }];
    return { start: { seats: 1 }, programs: ["Ada", "Bo"].map((actor) => ({ actor, ops: buy })), broken: (_rows, done) => done.length > 1 };
  }
  if (kind === "on-call") {
    // Each one leaves only if both are on call. "One statement" cannot help: the rule spans a row that is not written.
    if (style === "one-statement") throw new RangeError("the rule spans two rows");
    const leave = (me: string): Op[] => [{ kind: "read", rows: ["ada", "bo"], lock }, { kind: "write", row: me, to: (s) => (s.ada + s.bo > 1 ? 0 : null) }];
    return { start: { ada: 1, bo: 1 }, programs: [{ actor: "Ada", ops: leave("ada") }, { actor: "Bo", ops: leave("bo") }], broken: (rows) => rows.ada + rows.bo < 1 };
  }
  if (style === "one-statement") throw new RangeError("the report reads twice");
  return {
    start: { savings: 70, current: 30 },
    programs: [
      { actor: "Report", ops: [{ kind: "read", rows: ["savings"], lock }, { kind: "read", rows: ["current"], lock }], sums: true },
      { actor: "Transfer", ops: [{ kind: "write", row: "current", to: () => 80 }, { kind: "write", row: "savings", to: () => 20 }] },
    ],
    broken: (_rows, done, seen) => done.includes("Report") && seen.Report.savings + seen.Report.current !== 100,
  };
}

interface Tx {
  at: number;
  state: "open" | "done" | "nothing" | "error";
  snapshot: Rows | null;
  seen: Rows;
  writes: Rows;
  exclusive: string[];
  shared: string[];
}
interface World {
  rows: Rows;
  txs: Tx[];
}
const copy = (w: World): World => ({
  rows: { ...w.rows },
  txs: w.txs.map((t) => ({ ...t, snapshot: t.snapshot && { ...t.snapshot }, seen: { ...t.seen }, writes: { ...t.writes }, exclusive: [...t.exclusive], shared: [...t.shared] })),
});
const list = (rows: Rows) => Object.entries(rows).map(([k, v]) => `${k} = ${v}`).join(", ");
const end = (t: Tx, state: Tx["state"]) => {
  t.state = state;
  t.exclusive = [];
  t.shared = [];
};

/** Runs the next step of transaction `i` in place. Null when it has to wait for a lock. */
function advance(w: World, i: number, program: Program, level: IsolationLevel): string | null {
  const t = w.txs[i], others = w.txs.filter((_, j) => j !== i);
  if (level === "snapshot" && t.snapshot === null) {
    t.snapshot = { ...w.rows };
    return `begins, with a snapshot: ${list(t.snapshot)}`;
  }
  const op = program.ops[t.at];
  if (op === undefined) {
    Object.assign(w.rows, t.writes);
    end(t, "done");
    return program.sums ? `prints a total of ${Object.values(t.seen).reduce((a, b) => a + b, 0)}` : "commits";
  }
  const wants = op.kind === "read" ? op.rows : [op.row];
  const exclusive = op.kind !== "read" || op.lock;
  if (exclusive || level === "serializable") {
    if (others.some((o) => wants.some((r) => o.exclusive.includes(r) || (exclusive && o.shared.includes(r))))) return null;
    // Versions are compared by value: no story writes a value back that was there before.
    if (level === "snapshot" && wants.some((r) => w.rows[r] !== t.snapshot![r])) {
      end(t, "error");
      return `wants to ${op.kind === "read" ? "lock" : "write"} ${wants.join(" and ")}: error, changed since the snapshot`;
    }
  }
  const view = (r: string) => t.writes[r] ?? (level === "snapshot" ? t.snapshot![r] : w.rows[r]);
  const target = op.kind === "write" ? op.to(t.seen) : op.kind === "take-one" ? (view(op.row) > 0 ? view(op.row) - 1 : null) : 0;
  if (target === null) {
    end(t, "nothing");
    return op.kind === "take-one" ? "asks for one less, if any is left: none is" : "sees that the rule forbids it, and stops";
  }
  (exclusive ? t.exclusive : level === "serializable" ? t.shared : []).push(...wants);
  t.at += 1;
  if (op.kind === "read") {
    const got = Object.fromEntries(wants.map((r) => [r, view(r)]));
    Object.assign(t.seen, got);
    return `${op.lock ? "locks and reads" : "reads"} ${list(got)}`;
  }
  t.writes[op.row] = target;
  return op.kind === "take-one" ? `takes one ${op.row === "seats" ? "seat" : op.row} in one statement: ${target} left` : `writes ${op.row} = ${target}`;
}

/** Walks every distinct run of the story's two transactions. */
export function exploreIsolation(kind: IsolationStory, level: IsolationLevel, style: WriteStyle = "read-write"): IsolationReport {
  const { start, programs, broken } = story(kind, style);
  const report: IsolationReport = { runs: 0, brokenRuns: 0, errorRuns: 0, witness: null, errorWitness: null };
  const doneIn = (w: World) => programs.filter((_, i) => w.txs[i].state === "done").map((p) => p.actor);
  const visit = (w: World, trace: TxEvent[]): void => {
    const open = w.txs.flatMap((t, i) => (t.state === "open" ? [i] : []));
    if (open.length === 0) {
      report.runs += 1;
      if (w.txs.some((t) => t.state === "error")) {
        report.errorRuns += 1;
        if (!report.errorWitness || trace.length < report.errorWitness.length) report.errorWitness = trace;
      }
      if (broken(w.rows, doneIn(w), Object.fromEntries(programs.map((p, i) => [p.actor, w.txs[i].seen])))) {
        report.brokenRuns += 1;
        if (!report.witness || trace.length < report.witness.length) report.witness = trace;
      }
      return;
    }
    const go = (next: World, i: number, text: string) => visit(next, [...trace, { actor: programs[i].actor, text, rows: { ...next.rows }, done: doneIn(next) }]);
    let moved = false;
    for (const i of open) {
      const next = copy(w), text = advance(next, i, programs[i], level);
      if (text === null) continue;
      moved = true;
      go(next, i, text);
    }
    if (moved) return;
    // Everybody waits for somebody: a deadlock. The database may end any one of them.
    for (const i of open) {
      const next = copy(w);
      end(next.txs[i], "error");
      go(next, i, "waits for a lock while the other waits for it: error, ended to break the deadlock");
    }
  };
  visit({ rows: start, txs: programs.map(() => ({ at: 0, state: "open", snapshot: null, seen: {}, writes: {}, exclusive: [], shared: [] })) }, []);
  return report;
}
