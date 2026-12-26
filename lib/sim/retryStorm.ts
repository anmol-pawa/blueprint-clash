/**
 * A service that stops for a few seconds, and callers that time out and retry: played event by event.
 *
 * The service works through a queue in order, 1 / capacity seconds per attempt, and cannot tell that a caller has given up.
 * That wasted work is what keeps a storm alive after its cause is gone. Not modelled: network time, refusals that cost the
 * service something, autoscaling, and users who press reload (which would add load).
 */
import { CircuitBreaker, type BreakerSpec } from "./circuitBreaker";
import type { StormSpec } from "./retries";
import type { Rng } from "./rng";

export interface StormRun extends StormSpec {
  /** Seconds simulated, and the second in which the outage starts. */
  duration: number;
  outageAt: number;
  /** Seconds before retry k: backoff x 2^(k-1). With `rng` it is random between 0 and twice that. */
  backoff?: number;
  /** The service refuses an attempt at once if the queue already holds this many seconds of work. */
  queueSeconds?: number;
  breaker?: BreakerSpec;
  /** Random (Poisson) arrivals and jitter; without it, arrivals are evenly spaced and waits exact. */
  rng?: Rng;
}

export interface StormResult {
  /** Per second, by the time a call began: calls that got an answer in the end, and all calls. */
  answered: number[];
  calls: number[];
  /** Attempts per second that reached the service, by the time they were sent. */
  attempts: number[];
  /** Attempts that the service finished after the caller had given up. */
  wasted: number;
  /** When the last attempt that failed was sent; 0 if none did. */
  lastFailure: number;
  trips: number;
}

interface Attempt {
  at: number;
  born: number;
  tries: number;
}
interface Event {
  at: number;
  kind: "send" | "result";
  call: Attempt;
  ok: boolean;
  ticket?: number;
}

/** A small binary heap ordered by time; ties keep the order in which they were added. */
class Agenda {
  private heap: { e: Event; n: number }[] = [];
  private added = 0;
  private before(i: number, j: number): boolean {
    const a = this.heap[i], b = this.heap[j];
    return a.e.at < b.e.at || (a.e.at === b.e.at && a.n < b.n);
  }
  private swap(i: number, j: number): void {
    [this.heap[i], this.heap[j]] = [this.heap[j], this.heap[i]];
  }
  push(e: Event): void {
    this.heap.push({ e, n: this.added++ });
    for (let i = this.heap.length - 1; i > 0; ) {
      const parent = (i - 1) >> 1;
      if (!this.before(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop(): Event | undefined {
    const top = this.heap[0];
    const last = this.heap.pop();
    if (!top || !last) return undefined;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      for (let i = 0; ; ) {
        let least = i;
        for (const child of [2 * i + 1, 2 * i + 2]) if (child < this.heap.length && this.before(child, least)) least = child;
        if (least === i) break;
        this.swap(i, least);
        i = least;
      }
    }
    return top.e;
  }
}

export function simulateStorm(s: StormRun): StormResult {
  const seconds = Math.ceil(s.duration);
  const answered = new Array<number>(seconds).fill(0), calls = new Array<number>(seconds).fill(0), attempts = new Array<number>(seconds).fill(0);
  const breaker = s.breaker && new CircuitBreaker(s.breaker);
  const agenda = new Agenda();
  const outageEnd = s.outageAt + s.outage;
  /** The moment at which the service has worked off everything it has accepted. */
  let freeAt = 0;
  let wasted = 0;
  let lastFailure = 0;
  /** Retries the budget still allows; each first attempt earns a share. Holds at most one second's worth. */
  let allowance = 0;

  const begin = (at: number) => {
    if (at < s.duration) agenda.push({ at, kind: "send", ok: false, call: { at, born: at, tries: 0 } });
  };
  begin(s.rng ? s.rng.exp(s.rate) : 0);
  let nth = 0;

  for (let e = agenda.pop(); e; e = agenda.pop()) {
    const { call, at } = e;
    if (e.kind === "result") {
      if (breaker && e.ticket !== undefined) breaker.record(at, e.ticket, e.ok);
      if (!e.ok) lastFailure = Math.max(lastFailure, call.at);
      if (e.ok) answered[Math.floor(call.born)] += 1;
      else if (call.tries <= s.retries) {
        if (s.budget !== undefined) {
          if (allowance < 1) continue;
          allowance -= 1;
        }
        const mean = (s.backoff ?? 0) * 2 ** (call.tries - 1);
        agenda.push({ at: at + (s.rng ? 2 * mean * s.rng.next() : mean), kind: "send", ok: false, call });
      }
      continue;
    }
    if (call.tries === 0) {
      calls[Math.floor(at)] += 1;
      if (s.budget !== undefined) allowance = Math.min(allowance + s.budget, Math.max(1, s.budget * s.rate));
      nth += 1;
      begin(s.rng ? at + s.rng.exp(s.rate) : nth / s.rate);
    }
    const sent: Attempt = { ...call, at, tries: call.tries + 1 };
    const ticket = breaker?.allow(at);
    if (breaker && ticket === undefined) continue; // Fails at once. The caller uses its fallback and does not retry.
    if (at < s.duration) attempts[Math.floor(at)] += 1;
    let start = Math.max(at, freeAt);
    if (start >= s.outageAt && start < outageEnd) start = outageEnd;
    // The service cannot answer while it is down, so refusing by queue length works from the queue it had at that point.
    if (s.queueSeconds !== undefined && start - at > s.queueSeconds) {
      agenda.push({ at: at >= s.outageAt && at < outageEnd ? at + s.timeout : at, kind: "result", ok: false, call: sent, ticket });
      continue;
    }
    const done = start + 1 / s.capacity;
    freeAt = done;
    const ok = done - at <= s.timeout;
    if (!ok) wasted += 1;
    agenda.push({ at: ok ? done : at + s.timeout, kind: "result", ok, call: sent, ticket });
  }
  return { answered, calls, attempts, wasted, lastFailure, trips: breaker?.trips ?? 0 };
}
