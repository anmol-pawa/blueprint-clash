/**
 * Health checks of a load balancer: how long a dead server keeps getting requests, how often a healthy one is taken out by
 * accident, and what a server that fails fast does to "least connections".
 *
 * A check starts every `interval` seconds and fails after `timeout` seconds without an answer. A server is taken out after
 * `failures` failed checks in a row. Not modelled: checks from several balancers that disagree, and the way back in.
 */
export interface HealthCheckSpec {
  interval: number;
  timeout: number;
  failures: number;
}

export function validateHealthCheck(h: HealthCheckSpec): void {
  if (!(h.interval > 0)) throw new RangeError("interval must be positive");
  if (!(h.timeout >= 0 && h.timeout <= h.interval)) throw new RangeError("timeout must be between 0 and the interval");
  if (!Number.isInteger(h.failures) || h.failures < 1) throw new RangeError("failures must be a positive integer");
}

/** Seconds from the crash until the server is out. The crash comes at a random moment between two checks. */
export function detectionTime(h: HealthCheckSpec): { min: number; mean: number; max: number } {
  validateHealthCheck(h);
  const min = (h.failures - 1) * h.interval + h.timeout;
  return { min, mean: min + h.interval / 2, max: min + h.interval };
}

/** Requests sent to the dead server until it is out, when each of `servers` gets an equal share of `rate` per second. */
export function requestsToDeadServer(h: HealthCheckSpec, rate: number, servers: number): number {
  return (rate / servers) * detectionTime(h).mean;
}

/**
 * Average seconds until a healthy server is taken out by accident, if each check fails with probability `p`, independently.
 * The number of tries until a run of k failures is (1 - p^k) / ((1 - p) p^k). Real faults come in groups, so this is hopeful.
 */
export function secondsToFalseRemoval(h: HealthCheckSpec, p: number): number {
  validateHealthCheck(h);
  if (!(p > 0 && p < 1)) throw new RangeError("p must be between 0 and 1");
  const run = p ** h.failures;
  return (h.interval * (1 - run)) / ((1 - p) * run);
}

/**
 * Shares under "least connections" once every server holds the same number of open requests. By Little's law a server that
 * needs `seconds[i]` per request then gets a share in proportion to 1 / seconds[i]: whoever answers fastest gets the most,
 * also when the answer is an error. This is the limit for many open requests; with
 * about 10 per server the simulated share is some points lower.
 */
export function equalConnectionShares(seconds: readonly number[]): number[] {
  if (seconds.length === 0 || seconds.some((s) => !(s > 0))) throw new RangeError("times must be positive");
  const total = seconds.reduce((sum, s) => sum + 1 / s, 0);
  return seconds.map((s) => 1 / s / total);
}
