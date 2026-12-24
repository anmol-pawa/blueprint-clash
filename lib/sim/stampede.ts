// Cache stampede on one hot key (CURRICULUM H4): how many rebuilds one expiry causes, with and
// without protection. Requests are Poisson at `rate` per second and a rebuild takes `rebuild`
// seconds. Validated against `stampedeSim.ts`.

function check(rate: number, rebuild: number): void {
  if (!(rate >= 0) || !(rebuild >= 0)) throw new RangeError("rate and rebuild must be non-negative");
}

/** No protection: the first miss, plus everyone who arrives before its rebuild is stored. */
export function stampedeRebuilds(rate: number, rebuild: number): number {
  check(rate, rebuild);
  return 1 + rate * rebuild;
}

/**
 * Each of `servers` processes lets only one of its own requests rebuild at a time, and requests are
 * spread evenly at random. Expected rebuilds: the first server, plus every other server that sees at
 * least one request during the rebuild.
 */
export function coalescedRebuilds(rate: number, rebuild: number, servers: number): number {
  check(rate, rebuild);
  if (!Number.isInteger(servers) || servers < 1) throw new RangeError("servers must be a positive integer");
  return 1 + (servers - 1) * -Math.expm1((-rate * rebuild) / servers);
}

/**
 * Probabilistic early refresh: a request that finds `r` seconds left refreshes with probability
 * e^(-r / (beta * rebuild)). Probability that no refresh starts early enough (at least `rebuild`
 * seconds before expiry) to finish in time, so that readers still see an expired key.
 */
export function earlyRefreshLateProbability(rate: number, rebuild: number, ttl: number, beta = 1): number {
  check(rate, rebuild);
  if (!(beta > 0) || !(ttl >= rebuild)) throw new RangeError("beta must be positive and ttl at least rebuild");
  if (rebuild === 0) return 0;
  const scale = beta * rebuild;
  return Math.exp(-rate * scale * (Math.exp(-rebuild / scale) - Math.exp(-ttl / scale)));
}

/**
 * Expected rebuilds per cycle with early refresh on a busy key (rate * rebuild large, ttl much longer
 * than rebuild): the first refresh starts where the summed refresh intensity reaches an Exp(1) draw E,
 * and during its `rebuild` seconds the intensity grows by e^(1/beta), adding E (e^(1/beta) - 1) others.
 * The mean is e^(1/beta), whatever the traffic.
 */
export function earlyRefreshRebuilds(beta = 1): number {
  if (!(beta > 0)) throw new RangeError("beta must be positive");
  return Math.exp(1 / beta);
}
