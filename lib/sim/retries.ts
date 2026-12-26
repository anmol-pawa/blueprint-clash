/**
 * What retries add to the load, in closed form. `retryStorm.ts` plays the same rules event by event.
 */

/** Attempts per call when each attempt fails with probability f, independently, and up to r retries follow. */
export function attemptsPerCall(f: number, retries: number): number {
  let sum = 0;
  let p = 1;
  for (let k = 0; k <= retries; k++) {
    sum += p;
    p *= f;
  }
  return sum;
}

/** The same with a retry budget: retries may be at most `budget` times the first attempts. */
export const attemptsWithBudget = (f: number, retries: number, budget: number) => Math.min(attemptsPerCall(f, retries), 1 + budget);

/** Calls that reach the lowest service per user request, when it is down and each of `layers` callers makes `attempts`. */
export const layeredAttempts = (attempts: number, layers: number) => attempts ** layers;

export interface StormSpec {
  /** First attempts per second, and attempts per second that the service can work on. */
  rate: number;
  capacity: number;
  /** Seconds after which a caller gives up on an attempt. */
  timeout: number;
  retries: number;
  /** Seconds in which the service does nothing. */
  outage: number;
  /** Retries may be at most this share of first attempts. Infinity without a budget. */
  budget?: number;
}

/**
 * Seconds from the end of an outage until new attempts are answered in time again, or Infinity if that never happens.
 * The service works through its queue in order, and also on attempts whose caller has given up. While waits exceed the
 * timeout every attempt fails, so the load is rate x (1 + extra). Exact for evenly flowing work without backoff, and for
 * outages longer than timeout x (retries + 1), after which every round of retries is running.
 */
export function stormRecovery(s: StormSpec): number {
  const rounds = s.budget === undefined ? s.retries : 0;
  const extra = s.budget === undefined ? s.retries : Math.min(s.retries, s.budget);
  if (s.outage < s.timeout * (Math.max(rounds, 1) + 1)) throw new RangeError("the outage is too short for this formula");
  // Round k of the retries starts k timeouts after the outage begins. A budget is used up from the first round on, plus the
  // one second's worth that was saved up before.
  let queued = s.rate * s.outage;
  if (s.budget === undefined) for (let k = 1; k <= s.retries; k++) queued += s.rate * (s.outage - k * s.timeout);
  else if (s.retries > 0) queued += s.rate * extra * (s.outage - s.timeout + 1);
  const load = s.rate * (1 + extra);
  const late = queued - s.capacity * s.timeout;
  if (late <= 0) return 0;
  return load < s.capacity ? late / (s.capacity - load) : Infinity;
}

/** The highest rate from which the service still recovers by itself, however long the outage was. */
export const safeRate = (capacity: number, retries: number, budget = Infinity) => capacity / (1 + Math.min(retries, budget));
