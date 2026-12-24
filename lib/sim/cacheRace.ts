// Cache and database races, checked exhaustively (CURRICULUM H4): every interleaving of a few readers and
// writers under one invalidation protocol. A run ends "stale" when the cache still holds an older version than
// the database after everybody has finished, so the old value stays until something else removes it.
// The database applies writes one at a time; each step below is atomic.

export type RaceProtocol = "delete-first" | "delete-after" | "set-after" | "lease" | "versioned";

export interface RaceSetup {
  protocol: RaceProtocol;
  readers: number;
  writers: number;
  /** True when the old value is in the cache at the start, false when the entry is missing. */
  cached: boolean;
  /** Also explore runs in which one writer dies between its two steps. */
  crash?: boolean;
}

export interface RaceEvent {
  /** "Reader", "Writer A"... */
  actor: string;
  text: string;
  /** Versions after the event: 0 is the old value; null means no entry. */
  db: number;
  cache: number | null;
}

export interface RaceReport {
  runs: number;
  staleRuns: number;
  /** A shortest run that ends stale. */
  witness: RaceEvent[] | null;
}

interface World {
  db: number;
  cache: number | null;
  /** Bumped by every delete; a lease is valid only while it has not moved. */
  deletes: number;
}
interface Local {
  value: number;
  lease: number;
}
type Outcome = { text: string; done?: boolean };
type Step = (w: World, me: Local) => Outcome;

const name = (v: number) => (v === 0 ? "the old value" : `version ${v}`);

function readerSteps(p: RaceProtocol): Step[] {
  return [
    (w, me) => {
      if (w.cache !== null) return { text: `reads the cache: a hit, ${name(w.cache)}`, done: true };
      me.lease = w.deletes;
      return { text: p === "lease" ? "reads the cache: a miss, and gets a lease" : "reads the cache: a miss" };
    },
    (w, me) => {
      me.value = w.db;
      return { text: `reads ${name(me.value)} from the database` };
    },
    (w, me) => {
      if (p === "lease" && me.lease !== w.deletes) return { text: "tries to store it: refused, the lease is void" };
      if (p === "versioned" && w.cache !== null && w.cache >= me.value) return { text: "tries to store it: refused, not newer" };
      w.cache = me.value;
      return { text: `stores ${name(me.value)} in the cache` };
    },
  ];
}

function writerSteps(p: RaceProtocol): Step[] {
  const commit: Step = (w, me) => {
    me.value = ++w.db;
    return { text: `commits version ${me.value} to the database` };
  };
  const remove: Step = (w) => {
    w.cache = null;
    w.deletes += 1;
    return { text: "deletes the cache entry" };
  };
  const store: Step = (w, me) => {
    if (p === "versioned" && w.cache !== null && w.cache >= me.value) return { text: "tries to store its version: refused, not newer" };
    w.cache = me.value;
    return { text: `stores version ${me.value} in the cache` };
  };
  if (p === "delete-first") return [remove, commit];
  return [commit, p === "set-after" || p === "versioned" ? store : remove];
}

/** Walks every distinct run. Small casts only: the count grows like a multinomial coefficient. */
export function exploreRaces(setup: RaceSetup): RaceReport {
  const { protocol, readers, writers, cached } = setup;
  if (![readers, writers].every((n) => Number.isInteger(n) && n >= 0) || readers + writers > 4) throw new RangeError("use at most four actors");
  const actors = [
    ...Array.from({ length: readers }, (_, i) => ({ who: readers > 1 ? `Reader ${i + 1}` : "Reader", steps: readerSteps(protocol), writer: false })),
    ...Array.from({ length: writers }, (_, i) => ({ who: writers > 1 ? `Writer ${"ABCD"[i]}` : "Writer", steps: writerSteps(protocol), writer: true })),
  ];
  const report: RaceReport = { runs: 0, staleRuns: 0, witness: null };

  const visit = (w: World, at: number[], locals: Local[], crashed: boolean, trace: RaceEvent[]): void => {
    if (at.every((s, i) => s >= actors[i].steps.length)) {
      report.runs += 1;
      if (w.cache !== null && w.cache < w.db) {
        report.staleRuns += 1;
        if (!report.witness || trace.length < report.witness.length) report.witness = trace;
      }
      return;
    }
    actors.forEach((a, i) => {
      if (at[i] >= a.steps.length) return;
      const world = { ...w };
      const mine = { ...locals[i] };
      const { text, done } = a.steps[at[i]](world, mine);
      const next = at.map((s, j) => (j !== i ? s : done ? a.steps.length : s + 1));
      visit(world, next, locals.map((l, j) => (j === i ? mine : l)), crashed, [...trace, { actor: a.who, text, db: world.db, cache: world.cache }]);
      if (setup.crash && !crashed && a.writer && at[i] === 1) {
        const dead = at.map((s, j) => (j === i ? a.steps.length : s));
        visit(w, dead, locals, true, [...trace, { actor: a.who, text: "crashes before its second step", db: w.db, cache: w.cache }]);
      }
    });
  };
  visit({ db: 0, cache: cached ? 0 : null, deletes: 0 }, actors.map(() => 0), actors.map(() => ({ value: 0, lease: 0 })), false, []);
  return report;
}

/** Whether any run with one reader and one or two writers can end stale, from either starting state. */
export function canEndStale(protocol: RaceProtocol, crash = false): boolean {
  return [1, 2].some((writers) => [true, false].some((cached) => exploreRaces({ protocol, readers: 1, writers, cached, crash }).staleRuns > 0));
}
