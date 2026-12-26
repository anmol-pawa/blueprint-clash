/**
 * One slow dependency and a server with a fixed number of threads (or connections): who still gets an answer?
 *
 * Requests arrive at random (Poisson) and each holds one thread for as long as it takes. If no thread is free, the request is
 * refused. That is a loss system, so the refused share is Erlang B of the average number of threads needed. It holds for any
 * distribution of the holding times. Not modelled: a queue in front of the threads (it adds waiting, not capacity).
 */

/** Share of requests that find all `servers` busy, for `load` = arrivals per second x seconds held. */
export function erlangB(servers: number, load: number): number {
  if (!Number.isInteger(servers) || servers < 0) throw new RangeError("servers must be a non-negative integer");
  if (!(load >= 0)) throw new RangeError("load must be non-negative");
  let b = 1;
  for (let k = 1; k <= servers; k++) b = (load * b) / (k + load * b);
  return b;
}

export interface PoolLoad {
  threads: number;
  /** Requests per second that call the dependency, and the seconds each then holds a thread. */
  dependentRate: number;
  dependentSeconds: number;
  /** All other requests. */
  otherRate: number;
  otherSeconds: number;
}

export interface PoolResult {
  /** Threads that would be busy on average if there were enough of them (Little's law). */
  threadsNeeded: number;
  /** Share of requests that find a thread, per kind. */
  dependentServed: number;
  otherServed: number;
}

/** All requests share the threads; or, with `limit`, calls to the dependency may hold at most that many, set aside for them. */
export function threadPool(p: PoolLoad, limit?: number): PoolResult {
  const dependent = p.dependentRate * p.dependentSeconds, other = p.otherRate * p.otherSeconds;
  if (limit === undefined) {
    const served = 1 - erlangB(p.threads, dependent + other);
    return { threadsNeeded: dependent + other, dependentServed: served, otherServed: served };
  }
  if (limit > p.threads) throw new RangeError("the limit is larger than the pool");
  return { threadsNeeded: dependent + other, dependentServed: 1 - erlangB(limit, dependent), otherServed: 1 - erlangB(p.threads - limit, other) };
}
