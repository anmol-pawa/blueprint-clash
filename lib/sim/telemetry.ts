// What it costs to watch a system, and what averages hide (CURRICULUM H12).

const DAY = 86_400;

/**
 * Time series that a metric can have at most: one per combination of its label values.
 */
export function possibleSeries(labels: readonly number[]): number {
  if (labels.some((n) => !Number.isInteger(n) || n < 1)) throw new RangeError("a label needs one value or more");
  return labels.reduce((a, b) => a * b, 1);
}

/**
 * Combinations that `requests` random requests really touch, on average, if all of the `possible` ones are equally likely.
 * It can exceed neither number. Real traffic is uneven and touches fewer.
 */
export function touchedSeries(possible: number, requests: number): number {
  if (!(possible >= 1) || !(requests >= 0)) throw new RangeError("bad series spec");
  return possible === 1 ? Math.min(1, requests) : possible * -Math.expm1(requests * Math.log1p(-1 / possible));
}

/** Bytes per day for `series` values, each stored every `interval` seconds. */
export const metricBytesPerDay = (series: number, interval: number, bytesPerValue: number) => (series * bytesPerValue * DAY) / interval;
/** Bytes per day for `records` written per request. */
export const recordBytesPerDay = (requestsPerSecond: number, records: number, bytesPerRecord: number) => requestsPerSecond * records * bytesPerRecord * DAY;

/** A group of servers: its share of all requests, and its mean response time (exponential, so the p99 is 4.6 times that). */
export interface ServerGroup {
  share: number;
  mean: number;
}
export const groupQuantile = (g: ServerGroup, q: number) => -g.mean * Math.log1p(-q);

/** The response time that a share `q` of all requests stays below, over all groups together. */
export function fleetQuantile(groups: readonly ServerGroup[], q: number): number {
  const total = groups.reduce((s, g) => s + g.share, 0);
  if (!(q > 0 && q < 1) || Math.abs(total - 1) > 1e-9 || groups.some((g) => !(g.mean > 0) || g.share < 0)) throw new RangeError("bad fleet");
  let low = 0, high = Math.max(...groups.map((g) => groupQuantile(g, q)));
  for (let i = 0; i < 100; i++) {
    const t = (low + high) / 2;
    if (groups.reduce((s, g) => s + g.share * -Math.expm1(-t / g.mean), 0) < q) low = t; else high = t;
  }
  return high;
}
/** What a dashboard shows that averages the quantile of each server. */
export const averagedQuantile = (groups: readonly ServerGroup[], q: number) => groups.reduce((s, g) => s + g.share * groupQuantile(g, q), 0);
