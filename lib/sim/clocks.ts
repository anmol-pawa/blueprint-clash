// Time and order between machines (CURRICULUM H10): how often two clocks put writes in the wrong order, and the three
// kinds of logical clock, run over a history of events.

/**
 * The chance that the later of two writes gets the earlier time stamp. The writes happen `gap` seconds apart on two
 * machines whose clocks are each wrong by up to `error` seconds (uniform, independent). The difference of the errors has
 * a triangular distribution.
 */
export function wrongOrderProbability(gap: number, error: number): number {
  return gap >= 2 * error ? 0 : (1 - gap / (2 * error)) ** 2 / 2;
}

/** One event at a node. `message` sends when the name is new, and receives when another node has sent it before. */
export interface ClockEvent {
  node: number;
  /** True time in milliseconds. */
  at: number;
  message?: string;
}

export interface Stamp {
  /** The node's own clock, in milliseconds. */
  wall: number;
  lamport: number;
  vector: number[];
  /** Hybrid logical clock: the highest wall clock heard of, and a counter for ties. */
  hybrid: [number, number];
}

/** Stamps every event. `errors[i]` is what node i's clock is ahead by, in milliseconds. */
export function stampHistory(events: readonly ClockEvent[], errors: readonly number[]): Stamp[] {
  const last: Stamp[] = errors.map(() => ({ wall: 0, lamport: 0, vector: errors.map(() => 0), hybrid: [0, 0] }));
  const sent = new Map<string, Stamp>();
  return events.map((e) => {
    const me = last[e.node], heard = e.message === undefined ? undefined : sent.get(e.message);
    const wall = e.at + errors[e.node];
    const vector = me.vector.map((v, i) => Math.max(v, heard?.vector[i] ?? 0) + (i === e.node ? 1 : 0));
    const known = [me.hybrid, ...(heard ? [heard.hybrid] : [])], top = Math.max(wall, ...known.map((h) => h[0]));
    const ties = known.filter((h) => h[0] === top).map((h) => h[1] + 1);
    const stamp: Stamp = { wall, lamport: Math.max(me.lamport, heard?.lamport ?? 0) + 1, vector, hybrid: [top, Math.max(0, ...ties)] };
    last[e.node] = stamp;
    if (e.message !== undefined && !heard) sent.set(e.message, stamp);
    return stamp;
  });
}

/** What two vector clocks say about their events. */
export function compareVectors(a: readonly number[], b: readonly number[]): "before" | "after" | "same" | "independent" {
  const less = a.some((v, i) => v < b[i]), more = a.some((v, i) => v > b[i]);
  return less && more ? "independent" : less ? "before" : more ? "after" : "same";
}
