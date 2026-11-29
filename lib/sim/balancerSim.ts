// Event simulator of a load balancer in front of N FCFS instances (k workers each), Poisson arrivals.
// Used only to validate lib/sim/balancer.ts (ARCH §4). Dispatch decisions see each instance's live
// connection count (requests queued or in service), as a real least-connections balancer does.
import type { BalancerAlgorithm, InstanceSpec } from "./balancer";
import { validatePool } from "./balancer";
import { Rng } from "./rng";

export interface BalancerSimResult {
  /** Measured fraction of requests per instance. */
  shares: number[];
  /** Measured busy fraction per instance (work done / (k x window)). */
  rho: number[];
  /** Mean response per instance, seconds. */
  instanceResponse: number[];
  meanResponse: number;
  served: number;
}

/** Picks an instance per request. Exposed so tests can check the deterministic orders directly. */
export class Dispatcher {
  private next = 0;
  private readonly current: number[];
  private readonly weights: number[];

  constructor(
    private readonly algorithm: BalancerAlgorithm,
    instances: readonly InstanceSpec[],
    private readonly rng: Rng,
  ) {
    validatePool(instances);
    this.weights = instances.map((i) => i.weight ?? 1);
    this.current = instances.map(() => 0);
  }

  /** `connections[i]` = requests currently at instance i. */
  pick(connections: readonly number[]): number {
    const n = connections.length;
    switch (this.algorithm) {
      case "round-robin": {
        const i = this.next;
        this.next = (this.next + 1) % n;
        return i;
      }
      case "weighted-round-robin": {
        // Smooth weighted round robin: interleaves picks instead of sending bursts to the heavy instance.
        const total = this.weights.reduce((a, b) => a + b, 0);
        let best = 0;
        for (let i = 0; i < n; i++) {
          this.current[i] += this.weights[i];
          if (this.current[i] > this.current[best]) best = i;
        }
        this.current[best] -= total;
        return best;
      }
      case "random":
        return Math.min(n - 1, Math.floor(this.rng.next() * n));
      case "least-connections": {
        // Fewest connections per unit weight; ties broken uniformly at random.
        let best = -1;
        let ties = 0;
        let bestScore = Infinity;
        for (let i = 0; i < n; i++) {
          const score = connections[i] / this.weights[i];
          if (score < bestScore) {
            bestScore = score;
            best = i;
            ties = 1;
          } else if (score === bestScore) {
            ties += 1;
            if (this.rng.next() * ties < 1) best = i;
          }
        }
        return best;
      }
      case "power-of-two": {
        if (n === 1) return 0;
        const a = Math.min(n - 1, Math.floor(this.rng.next() * n));
        let b = Math.min(n - 2, Math.floor(this.rng.next() * (n - 1)));
        if (b >= a) b += 1;
        const sa = connections[a] / this.weights[a];
        const sb = connections[b] / this.weights[b];
        if (sa !== sb) return sa < sb ? a : b;
        return this.rng.next() < 0.5 ? a : b;
      }
    }
  }
}

export function simulateBalancer(
  algorithm: BalancerAlgorithm,
  instances: readonly InstanceSpec[],
  lambda: number,
  customers: number,
  seed: number,
  warmup = Math.floor(customers / 10),
): BalancerSimResult {
  const n = instances.length;
  const rng = new Rng(seed);
  const dispatcher = new Dispatcher(algorithm, instances, rng);
  const freeAt = instances.map((i) => new Array<number>(i.servers).fill(0));
  const departures = instances.map(() => new MinHeap());
  const connections = new Array<number>(n).fill(0);
  const count = new Array<number>(n).fill(0);
  const busy = new Array<number>(n).fill(0);
  const respSum = new Array<number>(n).fill(0);
  let t = 0;
  let windowStart = 0;
  let measured = 0;
  for (let c = 0; c < customers; c++) {
    t += rng.exp(lambda);
    for (let i = 0; i < n; i++) {
      const live = departures[i];
      while (live.size > 0 && live.peek() <= t) live.pop();
      connections[i] = live.size;
    }
    const i = dispatcher.pick(connections);
    const workers = freeAt[i];
    let idx = 0;
    for (let s = 1; s < workers.length; s++) if (workers[s] < workers[idx]) idx = s;
    const start = Math.max(t, workers[idx]);
    const service = rng.exp(instances[i].serviceRate);
    const done = start + service;
    workers[idx] = done;
    departures[i].push(done);
    if (c === warmup) windowStart = t;
    if (c >= warmup) {
      measured += 1;
      count[i] += 1;
      busy[i] += service;
      respSum[i] += done - t;
    }
  }
  const span = t - windowStart;
  return {
    shares: count.map((x) => x / measured),
    rho: busy.map((b, i) => b / (instances[i].servers * span)),
    instanceResponse: respSum.map((r, i) => (count[i] > 0 ? r / count[i] : 0)),
    meanResponse: respSum.reduce((a, b) => a + b, 0) / measured,
    served: measured,
  };
}

/** Binary min-heap of departure times, so an overloaded instance's growing queue stays O(log n). */
class MinHeap {
  private readonly a: number[] = [];
  get size(): number {
    return this.a.length;
  }
  peek(): number {
    return this.a[0];
  }
  push(x: number): void {
    const a = this.a;
    a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p] <= a[i]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0];
    const last = a.pop() as number;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l] < a[m]) m = l;
        if (r < a.length && a[r] < a[m]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}
