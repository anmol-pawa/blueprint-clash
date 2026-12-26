/**
 * A circuit breaker as a pure state machine, and how often one trips by accident.
 *
 * Closed: calls pass, and the last `window` results are kept. Once the window is full and at least `threshold` of it failed,
 * the breaker opens. Open: calls fail at once. After `openFor` seconds it lets `probes` calls through (half-open). If all of
 * them succeed it closes with an empty window; one failure opens it again. Late answers to calls from an earlier state are
 * ignored, so an old timeout cannot reopen a breaker that has just closed.
 */
export type BreakerState = "closed" | "open" | "half-open";

export interface BreakerSpec {
  window: number;
  /** Share of failures in the window that opens the breaker, above 0 and up to 1. */
  threshold: number;
  openFor: number;
  probes: number;
}

export function validateBreaker(s: BreakerSpec): void {
  if (!Number.isInteger(s.window) || s.window < 1) throw new RangeError("window must be a positive integer");
  if (!(s.threshold > 0 && s.threshold <= 1)) throw new RangeError("threshold must be in (0, 1]");
  if (!(s.openFor > 0)) throw new RangeError("openFor must be positive");
  if (!Number.isInteger(s.probes) || s.probes < 1) throw new RangeError("probes must be a positive integer");
}

/** Failures among a full window that open the breaker. */
export const failuresToTrip = (s: Pick<BreakerSpec, "window" | "threshold">) => Math.ceil(s.window * s.threshold - 1e-9);

export class CircuitBreaker {
  private current: BreakerState = "closed";
  private results: boolean[] = [];
  private reopenAt = 0;
  private sent = 0;
  private succeeded = 0;
  /** Goes up with every change of state; a call carries the one it started in. */
  private era = 0;
  /** Times the breaker went from closed to open. */
  trips = 0;

  constructor(readonly spec: BreakerSpec) {
    validateBreaker(spec);
  }

  state(now: number): BreakerState {
    if (this.current === "open" && now >= this.reopenAt) this.enter("half-open");
    return this.current;
  }

  /** A ticket if the call may go ahead, to hand back with its result; undefined if it must fail at once. */
  allow(now: number): number | undefined {
    const state = this.state(now);
    if (state === "open" || (state === "half-open" && this.sent >= this.spec.probes)) return undefined;
    if (state === "half-open") this.sent += 1;
    return this.era;
  }

  record(now: number, ticket: number, ok: boolean): void {
    if (ticket !== this.era) return;
    if (this.current === "half-open") {
      if (!ok) this.open(now);
      else if (++this.succeeded >= this.spec.probes) this.enter("closed");
      return;
    }
    this.results.push(ok);
    if (this.results.length > this.spec.window) this.results.shift();
    if (this.results.length === this.spec.window && this.results.filter((r) => !r).length >= failuresToTrip(this.spec)) {
      this.trips += 1;
      this.open(now);
    }
  }

  private open(now: number): void {
    this.reopenAt = now + this.spec.openFor;
    this.enter("open");
  }

  private enter(state: BreakerState): void {
    this.current = state;
    this.era += 1;
    this.results = [];
    this.sent = 0;
    this.succeeded = 0;
  }
}

/** Probability that one full window of independent calls, each failing with probability f, is bad enough to trip. */
export function windowTrips(s: Pick<BreakerSpec, "window" | "threshold">, f: number): number {
  if (!(f >= 0 && f <= 1)) throw new RangeError("f must be in [0, 1]");
  if (f === 0) return 0;
  if (f === 1) return 1;
  const n = s.window;
  let logChoose = 0;
  let sum = 0;
  for (let k = 0; k <= n; k++) {
    if (k > 0) logChoose += Math.log((n - k + 1) / k);
    if (k >= failuresToTrip(s)) sum += Math.exp(logChoose + k * Math.log(f) + (n - k) * Math.log(1 - f));
  }
  return Math.min(1, sum);
}
