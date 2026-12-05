// A message queue with consumers, retries and a dead-letter queue inside the fluid tick model
// (ARCH §4, D3d2). The closed forms and the seeded event simulator are in lib/sim/messageQueue.ts
// and lib/sim/messageQueueSim.ts (D3d1); this file runs the same policy one simulated second at a time.
//
// Per tick, one component with `queue` set:
//   - Producers publish at the component's arrival rate. A publish succeeds as soon as the broker
//     stores it (`publishLatency`), so the producer never waits for the consumers. Publishes are
//     rejected only when the messages held (ready + waiting out a retry delay) would exceed the
//     component's `queueLimit`. `timeout` does not apply: a stored message waits until consumed.
//   - The component's `servers` are consumers, each finishing `serviceRate` deliveries a second.
//     With a visibility timeout V, a share p = e^(−μV) of deliveries outlast it and are delivered
//     again as a copy that does the work twice (outcome ignored), so the consumers finish
//     c μ (1 − p) attempts a second. Consumers can be paused (a deploy, a crash loop).
//   - The ready queue is FIFO by cohort (the messages that became ready in one tick). Each cohort
//     holds fluid amounts per (class, attempt): healthy or poison, attempt 1..A.
//   - A poison message fails every attempt. A healthy one fails with probability
//     1 − (1 − f)(1 − d), where f is the transient failure rate and d the chance that the calls the
//     consumer makes downstream fail (last tick's failure of the callees, after edge retries). So a
//     flaky downstream becomes consumer retries, not producer errors.
//   - After failed attempt i the message waits backoff(i) seconds out of the queue, then rejoins
//     the tail. Ticks are whole seconds, so a delay d is split between ⌊d⌋ and ⌊d⌋ + 1 ticks to keep
//     its mean, with at least one tick. After k failed attempts it goes to the DLQ (k = Infinity:
//     never; attempts past A = 64 reuse the 64th delay).
// Steady-state rates equal lib/sim/messageQueue.ts exactly (expected values propagate exactly);
// burst peaks, drain times and ages match its fluid forms to within a tick. Illustrative numbers.
import { mmc } from "./queueing";
import { attemptOutcomes, backoffDelay, redeliveryProbability, validateFailure, validateRetry, type FailureModel, type RetryPolicy } from "./messageQueue";

/** Most attempt buckets tracked (and the largest finite maxAttempts accepted). */
export const MAX_ATTEMPT_BUCKETS = 64;

export interface ConsumerPause {
  /** Simulated second the consumers stop. */
  at: number;
  /** Simulated second they resume. */
  until: number;
}

export interface QueueSpec {
  failure: FailureModel;
  retry: RetryPolicy;
  /** Visibility timeout, seconds. Omit for no redelivery of slow deliveries. */
  visibilityTimeout?: number;
  /** Seconds a producer waits for the broker to store a message. */
  publishLatency: number;
  pauses?: ConsumerPause[];
}

/** Queue state of one component in one tick. */
export interface QueueTick {
  /** Publishes offered, stored and rejected (queue full). */
  published: number;
  accepted: number;
  rejected: number;
  /** Retries whose delay ended this tick and rejoined the queue. */
  rejoined: number;
  /** Attempts the consumers finished (copies not counted), and the copies' extra deliveries. */
  delivered: number;
  copies: number;
  /** Messages that succeeded, attempts that failed, and messages dead-lettered this tick. */
  succeeded: number;
  failedAttempts: number;
  deadLettered: number;
  /** Messages in the DLQ so far. */
  dlqTotal: number;
  /** Ready messages left at the end of the tick, and messages waiting out a retry delay. */
  ready: number;
  delayed: number;
  /** Seconds the oldest ready message has waited (0 when the queue is empty). */
  oldestAge: number;
  /** Longest a message delivered this tick waited in the ready queue, whole seconds (fluid). */
  maxWait: number;
  /** Mean time from first publish to completion of the messages that succeeded this tick, seconds. */
  endToEnd: number;
  /** Per-attempt failure probability of a healthy message this tick (transient plus downstream). */
  attemptFailure: number;
  /** Consumers paused this tick. */
  paused: boolean;
  /** Offered consumer utilisation: (accepted + rejoined) deliveries / (c μ). */
  rho: number;
}

interface Cohort {
  /** Tick it became ready. */
  at: number;
  /** Amount per bucket (class × A + attempt − 1) and amount × first-publish time. */
  amount: Float64Array;
  publish: Float64Array;
}

export function validateQueue(spec: QueueSpec): string[] {
  const errors: string[] = [];
  try {
    validateFailure(spec.failure);
  } catch (err) {
    errors.push((err as Error).message);
  }
  try {
    validateRetry(spec.retry);
  } catch (err) {
    errors.push((err as Error).message);
  }
  if (spec.retry.maxAttempts !== Infinity && spec.retry.maxAttempts > MAX_ATTEMPT_BUCKETS) errors.push(`maxAttempts must be at most ${MAX_ATTEMPT_BUCKETS} (or Infinity)`);
  if (spec.visibilityTimeout !== undefined && !(spec.visibilityTimeout > 0)) errors.push("visibilityTimeout must be positive");
  if (!(spec.publishLatency >= 0)) errors.push("publishLatency must be non-negative");
  for (const p of spec.pauses ?? []) {
    if (!(p.at >= 0) || !(p.until > p.at)) errors.push("a pause needs 0 ≤ at < until");
  }
  return errors;
}

const sum = (a: Float64Array): number => a.reduce((s, x) => s + x, 0);

export class QueueBroker {
  readonly buckets: number;
  private readonly ready: Cohort[] = [];
  private readonly delayedAt = new Map<number, Cohort>();
  private delayedTotal = 0;
  private dlq = 0;

  constructor(readonly spec: QueueSpec) {
    const errors = validateQueue(spec);
    if (errors.length > 0) throw new RangeError(errors.join("; "));
    const k = spec.retry.maxAttempts;
    this.buckets = k === Infinity ? MAX_ATTEMPT_BUCKETS : k;
  }

  /** p: share of deliveries that outlast the visibility timeout for consumers at μ. */
  redeliveryShare(serviceRate: number): number {
    return redeliveryProbability(serviceRate, this.spec.visibilityTimeout);
  }

  get held(): number {
    return this.readyTotal() + this.delayedTotal;
  }

  get deadLettered(): number {
    return this.dlq;
  }

  private readyTotal(): number {
    return this.ready.reduce((s, c) => s + sum(c.amount), 0);
  }

  private cohort(at: number): Cohort {
    return { at, amount: new Float64Array(2 * this.buckets), publish: new Float64Array(2 * this.buckets) };
  }

  paused(t: number): boolean {
    return (this.spec.pauses ?? []).some((p) => t >= p.at && t < p.until);
  }

  /**
   * One tick at time t: `published` messages offered by producers, consumers of `servers` × μ,
   * `limit` messages held at most, `downstreamFailure` the chance a consumer's downstream calls fail.
   */
  tick(t: number, published: number, servers: number, serviceRate: number, limit: number, downstreamFailure: number): QueueTick {
    const A = this.buckets;
    const k = this.spec.retry.maxAttempts;
    const p = this.redeliveryShare(serviceRate);
    const paused = this.paused(t);
    const attemptCapacity = paused ? 0 : servers * serviceRate * (1 - p);

    // Retries whose delay ends now join the tail, followed by this tick's publishes.
    const now = this.cohort(t);
    const due = this.delayedAt.get(t);
    let rejoined = 0;
    if (due) {
      rejoined = sum(due.amount);
      now.amount.set(due.amount);
      now.publish.set(due.publish);
      this.delayedAt.delete(t);
      this.delayedTotal -= rejoined;
    }
    const before = this.readyTotal();
    // Reject the publishes that would leave more than `limit` held after this tick's work:
    // ready after = max(0, R0 + accepted − capacity) must fit in limit − delayed.
    const r0 = before + rejoined;
    const accepted = Math.max(0, Math.min(published, attemptCapacity - r0 + Math.max(0, limit - this.delayedTotal)));
    const rejected = published - accepted;
    const poison = this.spec.failure.poisonShare;
    now.amount[0] += accepted * (1 - poison);
    now.publish[0] += accepted * (1 - poison) * t;
    now.amount[A] += accepted * poison;
    now.publish[A] += accepted * poison * t;
    if (sum(now.amount) > 0) this.ready.push(now);

    // Consumers take from the head, FIFO.
    const doneAmount = new Float64Array(2 * A);
    const donePublish = new Float64Array(2 * A);
    let left = attemptCapacity;
    let delivered = 0;
        let maxWait = 0;
    while (left > 1e-12 && this.ready.length > 0) {
      const head = this.ready[0];
      const total = sum(head.amount);
      const take = Math.min(total, left);
      const share = take / total;
      for (let b = 0; b < 2 * A; b++) {
        const x = head.amount[b] * share;
        const y = head.publish[b] * share;
        doneAmount[b] += x;
        donePublish[b] += y;
        head.amount[b] -= x;
        head.publish[b] -= y;
      }
      delivered += take;
      if (take > 1e-9) maxWait = Math.max(maxWait, t - head.at);
      left -= take;
      if (share >= 1 - 1e-12) this.ready.shift();
    }

    // Outcomes per (class, attempt).
    const f = 1 - (1 - this.spec.failure.transientFailure) * (1 - Math.min(1, Math.max(0, downstreamFailure)));
    let succeeded = 0;
    let successPublish = 0;
    let successAttempts = 0;
    let failedAttempts = 0;
    let deadLettered = 0;
    for (let cls = 0; cls < 2; cls++) {
      for (let i = 1; i <= A; i++) {
        const b = cls * A + i - 1;
        const x = doneAmount[b];
        if (x <= 0) continue;
        const failShare = cls === 1 ? 1 : f;
        succeeded += x * (1 - failShare);
        successPublish += donePublish[b] * (1 - failShare);
        successAttempts += x * (1 - failShare) * i;
        const failed = x * failShare;
        failedAttempts += failed;
        if (failed <= 0) continue;
        if (k !== Infinity && i >= k) {
          deadLettered += failed;
          continue;
        }
        this.schedule(t, cls * A + Math.min(i + 1, A) - 1, failed, donePublish[b] * failShare, backoffDelay(this.spec.retry, i));
      }
    }
    this.dlq += deadLettered;

    const ready = this.readyTotal();
    const oldestAge = this.ready.length > 0 ? t + 1 - this.ready[0].at : 0;
    // Below saturation with an empty queue the fluid wait is zero; add the M/M/c wait instead.
    // (Otherwise t − publish time already holds the fluid wait.) Each attempt of a success paid one
    // wait and one service; t − publish time holds the backoff delays (and any fluid wait).
    const deliveries = (accepted + rejoined) / (1 - p);
    const rho = servers * serviceRate > 0 ? deliveries / (servers * serviceRate) : Infinity;
    const queueWait = !paused && ready === 0 && rho < 0.95 && deliveries > 0 ? mmc(servers, deliveries, serviceRate).meanWait : 0;
    const endToEnd = succeeded > 0 ? t - successPublish / succeeded + (successAttempts / succeeded) * (queueWait + 1 / serviceRate) : 0;
    return {
      published,
      accepted,
      rejected,
      rejoined,
      delivered,
      copies: delivered * (p / (1 - p)),
      succeeded,
      failedAttempts,
      deadLettered,
      dlqTotal: this.dlq,
      ready,
      delayed: Math.max(0, this.delayedTotal),
      oldestAge,
      maxWait,
      endToEnd,
      attemptFailure: f,
      paused,
      rho,
    };
  }

  /** Puts `amount` of bucket b back after `delay` seconds, split over two ticks to keep the mean. */
  private schedule(t: number, b: number, amount: number, publish: number, delay: number): void {
    const lo = Math.floor(delay);
    const frac = delay - lo;
    const parts: [number, number][] = frac > 0 ? [[lo, 1 - frac], [lo + 1, frac]] : [[lo, 1]];
    for (const [d, w] of parts) {
      if (w <= 0) continue;
      const at = t + Math.max(1, d);
      let c = this.delayedAt.get(at);
      if (!c) {
        c = this.cohort(at);
        this.delayedAt.set(at, c);
      }
      c.amount[b] += amount * w;
      c.publish[b] += publish * w;
    }
    this.delayedTotal += amount;
  }
}

/** Steady-state expectations for a queue component, from the D3d1 closed forms. */
export function queueSteadyRates(spec: QueueSpec, arrivalRate: number): { attemptRate: number; successRate: number; dlqRate: number } {
  const o = attemptOutcomes(spec.failure, spec.retry);
  return { attemptRate: arrivalRate * o.meanAttempts, successRate: arrivalRate * o.success, dlqRate: arrivalRate * o.dlq };
}
