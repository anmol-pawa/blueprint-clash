// Seeded discrete-event broker simulator (validation only, ARCH §4, D3d1). It plays the model in
// lib/sim/messageQueue.ts message by message: Poisson arrivals at a piecewise-constant rate, a FIFO
// queue with an optional limit, c consumers with Exp(μ) service, poison and transient failures,
// backoff out of the queue, dead-lettering after k attempts and visibility-timeout copies.
import type { FailureModel, RetryPolicy } from "./messageQueue";
import { backoffDelay } from "./messageQueue";
import { Rng } from "./rng";

export interface RateStep {
  /** From this time (seconds) the arrival rate is `rate` until the next step. */
  at: number;
  rate: number;
}

export interface BrokerSimSpec {
  rates: RateStep[];
  consumers: number;
  serviceRate: number;
  failure: FailureModel;
  retry: RetryPolicy;
  visibilityTimeout?: number;
  /** Most deliveries waiting in the queue; anything enqueued beyond it is rejected. */
  queueLimit?: number;
  duration: number;
  /** Statistics on waits and end-to-end times count only after this time. */
  warmup?: number;
  /** End-to-end times count only for messages published before this time (default duration). */
  measureUntil?: number;
  /** Sample the backlog every this many seconds (default 1). */
  sampleEvery?: number;
}

export interface BrokerSimResult {
  published: number;
  succeeded: number;
  dlqPoison: number;
  dlqTransient: number;
  rejected: number;
  /** Deliveries started (attempts plus copies) and copies alone. */
  deliveries: number;
  copies: number;
  /** Poison deliveries started over the whole run. */
  poisonDeliveries: number;
  /** Original attempts started after warm-up and their summed queue wait. */
  measuredDeliveries: number;
  meanWait: number;
  /** Successful messages published after warm-up and their mean end-to-end time. */
  measuredSuccesses: number;
  meanEndToEnd: number;
  /** Busy consumer-seconds / (c × measured time). */
  utilisation: number;
  /** Backlog (deliveries waiting) sampled every sampleEvery seconds, and the head's age. */
  backlog: number[];
  headAge: number[];
  peakBacklog: number;
}

interface Msg {
  publishedAt: number;
  attempts: number;
  poison: boolean;
}

interface Delivery {
  msg: Msg;
  copy: boolean;
  enqueuedAt: number;
}

// Event kinds: 0 arrival, 1 consumer done, 2 retry due, 3 visibility copy due.
interface Ev {
  t: number;
  seq: number;
  kind: 0 | 1 | 2 | 3;
  delivery?: Delivery;
  consumer?: number;
}

class Heap {
  private a: Ev[] = [];
  get size(): number {
    return this.a.length;
  }
  push(e: Ev): void {
    const a = this.a;
    a.push(e);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(a[p], a[i])) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): Ev {
    const a = this.a;
    const top = a[0];
    const last = a.pop() as Ev;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && less(a[l], a[m])) m = l;
        if (r < a.length && less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

function less(x: Ev, y: Ev): boolean {
  return x.t < y.t || (x.t === y.t && x.seq < y.seq);
}

/** Simple FIFO with an amortised O(1) shift. */
class Fifo<T> {
  private items: T[] = [];
  private head = 0;
  get length(): number {
    return this.items.length - this.head;
  }
  push(x: T): void {
    this.items.push(x);
  }
  peek(): T | undefined {
    return this.items[this.head];
  }
  shift(): T | undefined {
    if (this.head >= this.items.length) return undefined;
    const x = this.items[this.head++];
    if (this.head > 4096 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return x;
  }
}

export function simulateBroker(spec: BrokerSimSpec, seed: number): BrokerSimResult {
  const rng = new Rng(seed);
  const { consumers: c, serviceRate: mu, failure, retry, duration } = spec;
  const warmup = spec.warmup ?? 0;
  const measureUntil = spec.measureUntil ?? duration;
  const limit = spec.queueLimit ?? Infinity;
  const sampleEvery = spec.sampleEvery ?? 1;
  const steps = [...spec.rates].sort((x, y) => x.at - y.at);
  const rateAt = (t: number): { rate: number; until: number } => {
    let rate = 0;
    let until = Infinity;
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].at <= t) {
        rate = steps[i].rate;
        until = i + 1 < steps.length ? steps[i + 1].at : Infinity;
      }
    }
    return { rate, until };
  };

  const heap = new Heap();
  let seq = 0;
  const queue = new Fifo<Delivery>();
  const busy = new Array<boolean>(c).fill(false);
  let freeCount = c;

  const r: BrokerSimResult = {
    published: 0,
    succeeded: 0,
    dlqPoison: 0,
    dlqTransient: 0,
    rejected: 0,
    deliveries: 0,
    copies: 0,
    poisonDeliveries: 0,
    measuredDeliveries: 0,
    meanWait: 0,
    measuredSuccesses: 0,
    meanEndToEnd: 0,
    utilisation: 0,
    backlog: [],
    headAge: [],
    peakBacklog: 0,
  };
  let waitSum = 0;
  let e2eSum = 0;
  let busySeconds = 0;

  const scheduleArrival = (from: number): void => {
    let t = from;
    for (;;) {
      const { rate, until } = rateAt(t);
      if (rate > 0) {
        const next = t + rng.exp(rate);
        if (next < until) {
          heap.push({ t: next, seq: seq++, kind: 0 });
          return;
        }
      }
      if (until === Infinity) return;
      t = until; // memoryless: restart at the step boundary
    }
  };

  const start = (d: Delivery, now: number, consumer: number): void => {
    busy[consumer] = true;
    freeCount--;
    r.deliveries++;
    if (d.copy) r.copies++;
    if (d.msg.poison) r.poisonDeliveries++;
    if (!d.copy && now >= warmup) {
      r.measuredDeliveries++;
      waitSum += now - d.enqueuedAt;
    }
    const s = rng.exp(mu);
    const end = now + s;
    const from = Math.max(now, warmup);
    const to = Math.min(end, duration);
    if (to > from) busySeconds += to - from;
    heap.push({ t: end, seq: seq++, kind: 1, delivery: d, consumer });
    if (spec.visibilityTimeout !== undefined && s > spec.visibilityTimeout) {
      heap.push({ t: now + spec.visibilityTimeout, seq: seq++, kind: 3, delivery: { msg: d.msg, copy: true, enqueuedAt: 0 } });
    }
  };

  const enqueue = (d: Delivery, now: number): void => {
    if (freeCount > 0) {
      for (let i = 0; i < c; i++) {
        if (!busy[i]) {
          start(d, now, i);
          return;
        }
      }
    }
    if (queue.length >= limit) {
      r.rejected++;
      return;
    }
    queue.push(d);
    if (queue.length > r.peakBacklog) r.peakBacklog = queue.length;
  };

  scheduleArrival(0);
  let nextSample = sampleEvery;
  while (heap.size > 0) {
    const ev = heap.pop();
    while (nextSample <= ev.t && nextSample <= duration) {
      r.backlog.push(queue.length);
      const head = queue.peek();
      r.headAge.push(head ? nextSample - head.enqueuedAt : 0);
      nextSample += sampleEvery;
    }
    if (ev.t > duration) break;
    const now = ev.t;
    if (ev.kind === 0) {
      r.published++;
      const msg: Msg = { publishedAt: now, attempts: 0, poison: rng.next() < failure.poisonShare };
      enqueue({ msg, copy: false, enqueuedAt: now }, now);
      scheduleArrival(now);
    } else if (ev.kind === 1) {
      const d = ev.delivery as Delivery;
      const consumer = ev.consumer as number;
      busy[consumer] = false;
      freeCount++;
      if (!d.copy) {
        const msg = d.msg;
        msg.attempts++;
        const failed = msg.poison || rng.next() < failure.transientFailure;
        if (!failed) {
          r.succeeded++;
          if (msg.publishedAt >= warmup && msg.publishedAt < measureUntil) {
            r.measuredSuccesses++;
            e2eSum += now - msg.publishedAt;
          }
        } else if (msg.attempts >= retry.maxAttempts) {
          if (msg.poison) r.dlqPoison++;
          else r.dlqTransient++;
        } else {
          heap.push({ t: now + backoffDelay(retry, msg.attempts), seq: seq++, kind: 2, delivery: { msg, copy: false, enqueuedAt: 0 } });
        }
      }
      const next = queue.shift();
      if (next) start(next, now, consumer);
    } else {
      const d = ev.delivery as Delivery;
      d.enqueuedAt = now;
      enqueue(d, now);
    }
  }
  r.meanWait = r.measuredDeliveries > 0 ? waitSum / r.measuredDeliveries : 0;
  r.meanEndToEnd = r.measuredSuccesses > 0 ? e2eSum / r.measuredSuccesses : 0;
  r.utilisation = busySeconds / (c * Math.max(1e-9, duration - warmup));
  return r;
}
