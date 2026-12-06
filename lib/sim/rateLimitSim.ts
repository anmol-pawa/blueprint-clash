// Seeded simulator for the rate limiters in `rateLimit.ts`, used only to validate its closed forms
// (ARCH §4 validation tests). It replays any list of arrival times through one limiter, exactly as a
// server-side limiter would decide them one by one.
import type { Limiter } from "./rateLimit";
import { validateLimiter } from "./rateLimit";
import { Rng } from "./rng";

/** Poisson arrival times on [0, seconds). */
export function poissonArrivals(rate: number, seconds: number, seed: number): number[] {
  const rng = new Rng(seed);
  const out: number[] = [];
  for (let t = rng.exp(rate); t < seconds; t += rng.exp(rate)) out.push(t);
  return out;
}

export interface LimiterSimResult {
  /** One decision per arrival, in order. */
  admitted: boolean[];
  /** Times of the admitted requests. */
  admittedTimes: number[];
  /** Token bucket only: seconds the bucket spent full between 0 and the last arrival. */
  fullSeconds: number;
  /**
   * Sliding counter only: decisions where the estimate disagreed with the exact count of admitted
   * requests in (t − W, t]: admitted although the true count was already L (over), or rejected
   * although it was below L (under).
   */
  overAdmits: number;
  underAdmits: number;
}

const EPS = 1e-9;

/** Runs the limiter over sorted arrival times. Token buckets start full; windows start empty at t = 0. */
export function simulateLimiter(limiter: Limiter, arrivals: readonly number[]): LimiterSimResult {
  validateLimiter(limiter);
  const admitted: boolean[] = [];
  const admittedTimes: number[] = [];
  let fullSeconds = 0;
  let overAdmits = 0;
  let underAdmits = 0;

  // Token bucket state.
  let tokens = limiter.kind === "tokenBucket" ? limiter.capacity : 0;
  let last = 0;
  // Window state.
  let windowIndex = 0;
  let current = 0;
  let previous = 0;
  const log: number[] = []; // admitted times, oldest first (sliding log, and the counter's ground truth)
  let logHead = 0;

  for (const t of arrivals) {
    if (t < last) throw new RangeError("arrivals must be sorted");
    let admit: boolean;
    if (limiter.kind === "tokenBucket") {
      const { capacity, refillRate } = limiter;
      const fullAt = last + (capacity - tokens) / refillRate;
      if (t > fullAt) fullSeconds += t - fullAt;
      tokens = Math.min(capacity, tokens + (t - last) * refillRate);
      admit = tokens >= 1 - EPS;
      if (admit) tokens = Math.max(0, tokens - 1);
    } else {
      const { limit, window } = limiter;
      const index = Math.floor(t / window);
      if (index !== windowIndex) {
        previous = index === windowIndex + 1 ? current : 0;
        current = 0;
        windowIndex = index;
      }
      while (logHead < log.length && log[logHead] <= t - window) logHead++;
      const trueCount = log.length - logHead;
      if (limiter.kind === "fixedWindow") {
        admit = current < limit;
      } else if (limiter.kind === "slidingLog") {
        admit = trueCount < limit;
      } else {
        const f = t / window - index;
        admit = previous * (1 - f) + current < limit;
        if (admit && trueCount >= limit) overAdmits++;
        if (!admit && trueCount < limit) underAdmits++;
      }
      if (admit) {
        current++;
        log.push(t);
      }
    }
    last = t;
    admitted.push(admit);
    if (admit) admittedTimes.push(t);
  }
  return { admitted, admittedTimes, fullSeconds, overAdmits, underAdmits };
}

/** The most admitted times inside any closed span [s, s + span]. */
export function maxInSpan(times: readonly number[], span: number): number {
  let best = 0;
  let lo = 0;
  for (let hi = 0; hi < times.length; hi++) {
    while (times[hi] - times[lo] > span + EPS) lo++;
    best = Math.max(best, hi - lo + 1);
  }
  return best;
}
