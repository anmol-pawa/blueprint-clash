// Message queue with consumers, retries and a dead-letter queue (ARCH §4, D3d1). Pure closed
// forms; lib/sim/messageQueueSim.ts is the seeded broker simulator the tests compare against.
//
// Model: messages arrive at rate λ (Poisson). c consumers each process one delivery at a time,
// service ~ Exp(μ). A delivery of a poison message always fails; any other delivery fails
// independently with probability f (a transient error). After failed attempt i the message waits
// backoff(i) = min(cap, base · factor^(i−1)) seconds out of the queue, then rejoins its tail. After
// k failed attempts it goes to the dead-letter queue (k = Infinity means no DLQ: it retries forever).
// Visibility timeout V (optional): if a delivery takes longer than V the broker assumes the consumer
// died and delivers a copy; the copy is extra work whose outcome is ignored (an idempotent consumer).
import { mmc, waitQuantile } from "./queueing";

export interface RetryPolicy {
  /** Attempts before a message is dead-lettered (k ≥ 1). Infinity = no DLQ. */
  maxAttempts: number;
  /** Delay after the first failed attempt, seconds. */
  backoffBase: number;
  /** Growth per failed attempt (1 = constant delay). */
  backoffFactor: number;
  /** Largest delay, seconds. */
  backoffCap: number;
}

export interface FailureModel {
  /** Share of messages that can never succeed (malformed, bad schema, a bug). */
  poisonShare: number;
  /** Per-attempt failure probability of a healthy message (timeouts, a flaky dependency). */
  transientFailure: number;
}

export interface BrokerSpec {
  arrivalRate: number;
  consumers: number;
  /** Deliveries per second one consumer completes. */
  serviceRate: number;
  failure: FailureModel;
  retry: RetryPolicy;
  /** Visibility timeout, seconds. Omit for no redelivery of slow deliveries. */
  visibilityTimeout?: number;
}

export function validateRetry(retry: RetryPolicy): void {
  const k = retry.maxAttempts;
  if (!(k === Infinity || (Number.isInteger(k) && k >= 1))) throw new RangeError("maxAttempts must be an integer ≥ 1 or Infinity");
  if (!(retry.backoffBase >= 0) || !(retry.backoffFactor >= 1) || !(retry.backoffCap >= retry.backoffBase)) {
    throw new RangeError("backoff needs base ≥ 0, factor ≥ 1 and cap ≥ base");
  }
}

export function validateFailure(f: FailureModel): void {
  if (!(f.poisonShare >= 0 && f.poisonShare <= 1)) throw new RangeError("poisonShare must be in [0, 1]");
  if (!(f.transientFailure >= 0 && f.transientFailure < 1)) throw new RangeError("transientFailure must be in [0, 1)");
}

/** Delay after failed attempt i (1-based). */
export function backoffDelay(retry: RetryPolicy, attempt: number): number {
  return Math.min(retry.backoffCap, retry.backoffBase * Math.pow(retry.backoffFactor, attempt - 1));
}

export interface AttemptOutcomes {
  /** Mean deliveries per message (Infinity with poison and no DLQ). */
  meanAttempts: number;
  /** Probability a message eventually succeeds. */
  success: number;
  /** Probability it is dead-lettered, split by cause. */
  dlq: number;
  dlqPoison: number;
  dlqTransient: number;
  /** E[attempts | success]. */
  meanAttemptsGivenSuccess: number;
  /** E[total backoff before the successful attempt | success], seconds. */
  meanBackoffGivenSuccess: number;
}

/**
 * Exact outcome distribution. A healthy message succeeds at attempt j ≤ k with probability
 * f^(j−1)(1 − f); a poison message always uses all k attempts.
 */
export function attemptOutcomes(failure: FailureModel, retry: RetryPolicy): AttemptOutcomes {
  validateFailure(failure);
  validateRetry(retry);
  const q = failure.poisonShare;
  const f = failure.transientFailure;
  const k = retry.maxAttempts;
  const fk = k === Infinity ? 0 : Math.pow(f, k);
  const healthyAttempts = f === 0 ? 1 : (1 - fk) / (1 - f);
  const success = (1 - q) * (1 - fk);
  const dlqTransient = (1 - q) * fk;
  const dlqPoison = q;
  let meanAttempts: number;
  if (q > 0 && k === Infinity) meanAttempts = Infinity;
  else meanAttempts = (q > 0 ? q * k : 0) + (1 - q) * healthyAttempts;
  // Conditional on success: j ~ truncated geometric on 1..k. Sum until the tail is negligible.
  let pSum = 0;
  let jSum = 0;
  let bSum = 0;
  let backoffBefore = 0; // Σ_{i<j} backoff(i)
  const limit = k === Infinity ? 100000 : k;
  for (let j = 1; j <= limit; j++) {
    const p = Math.pow(f, j - 1) * (1 - f);
    pSum += p;
    jSum += j * p;
    bSum += backoffBefore * p;
    backoffBefore += backoffDelay(retry, j);
    if (p < 1e-15 && j > 1) break;
  }
  return {
    meanAttempts,
    success,
    dlq: dlqPoison + dlqTransient,
    dlqPoison,
    dlqTransient,
    meanAttemptsGivenSuccess: pSum > 0 ? jSum / pSum : NaN,
    meanBackoffGivenSuccess: pSum > 0 ? bSum / pSum : NaN,
  };
}

/** P(one delivery outlasts the visibility timeout) = e^(−μV) for Exp(μ) service. */
export function redeliveryProbability(serviceRate: number, visibilityTimeout: number | undefined): number {
  if (visibilityTimeout === undefined) return 0;
  if (!(visibilityTimeout > 0)) throw new RangeError("visibilityTimeout must be positive");
  return Math.exp(-serviceRate * visibilityTimeout);
}

export interface BrokerSteady {
  /** Deliveries per second from attempts (first tries plus retries), excluding copies. */
  attemptRate: number;
  /** All deliveries per second including visibility-timeout copies. */
  deliveryRate: number;
  /** Consumer utilisation deliveryRate / (c μ). */
  rho: number;
  stable: boolean;
  /** Mean wait in the queue per delivery, seconds. */
  meanWait: number;
  p95Wait: number;
  /** Messages per second that succeed and that are dead-lettered. */
  successRate: number;
  dlqRate: number;
  /** Duplicate deliveries per original attempt: p/(1 − p) with p the redelivery probability. */
  duplicatesPerAttempt: number;
  /** Mean time from publish to the successful delivery's completion, for messages that succeed. */
  meanEndToEnd: number;
  /** Largest λ these consumers sustain with this failure mix (c μ / work per message). */
  maxArrivalRate: number;
  /**
   * "exact": with no visibility copies the system is a BCMP network (one FCFS exponential station,
   * one infinite-server backoff station, class-dependent routing), so each delivery's wait is the
   * M/M/c wait at the total delivery rate. "approximation": copies are spawned mid-service, which
   * breaks the product form; M/M/c at the total rate is then an estimate.
   */
  method: "exact" | "approximation";
}

export function brokerSteady(spec: BrokerSpec): BrokerSteady {
  const { arrivalRate: lambda, consumers: c, serviceRate: mu } = spec;
  if (!(lambda >= 0) || !(mu > 0) || !Number.isInteger(c) || c < 1) throw new RangeError("need λ ≥ 0, μ > 0 and integer c ≥ 1");
  const o = attemptOutcomes(spec.failure, spec.retry);
  const p = redeliveryProbability(mu, spec.visibilityTimeout);
  const attemptRate = lambda * o.meanAttempts;
  const deliveryRate = attemptRate / (1 - p);
  const capacity = c * mu;
  const rho = deliveryRate / capacity;
  const stable = Number.isFinite(rho) && rho < 1;
  const q = stable ? mmc(c, deliveryRate, mu) : null;
  const meanWait = q ? q.meanWait : Infinity;
  const p95Wait = stable ? waitQuantile(c, deliveryRate, mu, 0.95) : Infinity;
  const workPerMessage = o.meanAttempts / (1 - p);
  return {
    attemptRate,
    deliveryRate,
    rho,
    stable,
    meanWait,
    p95Wait,
    successRate: lambda * o.success,
    dlqRate: lambda * o.dlq,
    duplicatesPerAttempt: p / (1 - p),
    meanEndToEnd: stable ? o.meanAttemptsGivenSuccess * (meanWait + 1 / mu) + o.meanBackoffGivenSuccess : Infinity,
    maxArrivalRate: Number.isFinite(workPerMessage) ? capacity / workPerMessage : 0,
    method: p > 0 ? "approximation" : "exact",
  };
}

export interface BurstSpec {
  /** Arrival rate before and after the burst, messages per second. */
  baseRate: number;
  burstRate: number;
  burstSeconds: number;
  /** Messages per second the consumers finish (c μ / work per message). */
  drainRate: number;
  /** Most messages the queue holds; arrivals beyond it are rejected. Default Infinity. */
  queueLimit?: number;
}

export interface BurstResult {
  /** Backlog when the burst ends (capped at the queue limit). */
  peakBacklog: number;
  /** Messages rejected because the queue was full. */
  rejected: number;
  /** Seconds after the burst until the backlog is empty (Infinity if baseRate ≥ drainRate). */
  drainSeconds: number;
  /** Wait of the last message of the burst (FIFO): peak / drainRate. */
  maxAge: number;
  /** What a synchronous service of the same capacity would shed: (burst − drain) × T. */
  syncShed: number;
}

/**
 * Fluid burst absorption: the backlog grows at burstRate − drainRate for burstSeconds (from an
 * empty queue, baseRate < drainRate), is capped at the queue limit, then drains at
 * drainRate − baseRate. A queue turns rejected requests into delay; the limit bounds the delay.
 */
export function burstAbsorption(spec: BurstSpec): BurstResult {
  const { baseRate, burstRate, burstSeconds: T, drainRate: D } = spec;
  const K = spec.queueLimit ?? Infinity;
  if (!(D > 0) || !(baseRate >= 0) || !(burstRate >= 0) || !(T >= 0) || !(K >= 0)) throw new RangeError("bad burst spec");
  const excess = Math.max(0, (burstRate - D) * T);
  const peakBacklog = Math.min(excess, K);
  const rejected = excess - peakBacklog;
  const drainSeconds = peakBacklog === 0 ? 0 : baseRate >= D ? Infinity : peakBacklog / (D - baseRate);
  return { peakBacklog, rejected, drainSeconds, maxAge: peakBacklog / D, syncShed: excess };
}

/** Fewest consumers whose fluid max age for this burst stays within maxAge seconds. */
export function consumersForBurst(
  spec: Omit<BurstSpec, "drainRate">,
  perConsumerRate: number,
  maxAge: number,
  limit = 10000,
): number {
  for (let c = 1; c <= limit; c++) {
    const D = c * perConsumerRate;
    if (D <= spec.baseRate) continue;
    if (burstAbsorption({ ...spec, drainRate: D }).maxAge <= maxAge) return c;
  }
  return Infinity;
}

export interface PoisonBuildUp {
  /** Mean time between deliveries of one poison message: backoff + service (queue wait ignored). */
  cycleSeconds: number;
  /** Expected poison deliveries in [0, t]. */
  poisonDeliveries: number;
  /** Expected poison messages alive at t (all of them: none ever leave). */
  poisonAlive: number;
  /** Poison delivery rate at t (approximately λq (t / cycle + 1/2)). */
  poisonDeliveryRate: number;
  /** When healthy work plus poison redeliveries reach c μ (fluid estimate). */
  saturationSeconds: number;
}

/**
 * No DLQ (k = Infinity) and a constant retry delay r: every poison message is delivered at its
 * arrival s and then every cycle = r + 1/μ seconds forever, so by time t it has
 * floor((t − s)/cycle) + 1 deliveries. Integrating over Poisson arrivals of rate λq gives the
 * expected count exactly (when queue waits are negligible). Its rate grows linearly, so a few
 * poison messages per second eventually take every consumer: this is why a DLQ exists.
 */
export function poisonBuildUp(spec: BrokerSpec, t: number): PoisonBuildUp {
  if (spec.retry.maxAttempts !== Infinity) throw new RangeError("poison build-up is the no-DLQ case (maxAttempts = Infinity)");
  validateFailure(spec.failure);
  const lq = spec.arrivalRate * spec.failure.poisonShare;
  const cycle = spec.retry.backoffBase + 1 / spec.serviceRate;
  if (spec.retry.backoffFactor !== 1 && spec.retry.backoffCap > spec.retry.backoffBase) {
    throw new RangeError("poison build-up assumes a constant delay (factor 1 or cap = base)");
  }
  const M = Math.floor(t / cycle);
  // ∫_0^t (floor((t − s)/cycle) + 1) ds = cycle · Σ_{m=0}^{M−1} (m + 1) + (t − M cycle)(M + 1).
  const integral = (cycle * M * (M + 1)) / 2 + (t - M * cycle) * (M + 1);
  const f = spec.failure.transientFailure;
  const healthyWork = spec.arrivalRate * (1 - spec.failure.poisonShare) / (1 - f) / spec.serviceRate;
  const spare = spec.consumers - healthyWork; // consumer-seconds per second left for poison
  // Poison work rate ≈ λq (t/cycle + 1/2) / μ; solve for when it equals the spare capacity.
  const saturationSeconds = lq === 0 ? Infinity : Math.max(0, cycle * ((spare * spec.serviceRate) / lq - 0.5));
  return {
    cycleSeconds: cycle,
    poisonDeliveries: lq * integral,
    poisonAlive: lq * t,
    poisonDeliveryRate: lq * (t / cycle + 0.5),
    saturationSeconds,
  };
}
