// Rate limiters (ARCH §4, D3e2). Pure maths, no randomness; lib/sim/rateLimitSim.ts is the seeded
// simulator the tests compare against.
//
// Four limiters, each admitting or rejecting one request at a time (cost 1):
//  - Token bucket (capacity b, refill r tokens/s, starts full): admit iff at least one whole token.
//  - Fixed window (limit L per window of W seconds, windows aligned at multiples of W).
//  - Sliding log (admit iff fewer than L admitted requests in the last W seconds, (t − W, t]).
//  - Sliding counter (the cheap approximation of the log): estimate = previous window's count ×
//    (1 − f) + current window's count, f = fraction of the current window elapsed; admit iff < L.
//
// Exact results used here:
//  - Token bucket under Poisson(λ) is an M/D/1/b loss queue. Let V = (b − tokens)/r: an admitted
//    request adds 1/r of "work", V drains at rate 1, and a request is admitted iff V ≤ (b − 1)/r,
//    i.e. iff fewer than b "customers" of service time 1/r are present. The blocking probability of
//    M/G/1/K comes from the embedded chain at departures (solved by cut equations, all terms
//    positive, so no cancellation) and the standard time-average relation.
//  - Fixed window under Poisson: a window admits min(N, L) of N ~ Poisson(λW) requests.
//  - Sliding log under Poisson: each admitted request holds one of L "slots" for exactly W seconds,
//    an M/D/L/L loss system, so the rejection probability is Erlang B(L, λW) (insensitivity).
//  - The sliding counter has no closed form under Poisson; the simulator measures it. Its worst case
//    over a span is exact (`maxAdmittedInSpan`).

export type Limiter =
  | { kind: "tokenBucket"; capacity: number; refillRate: number }
  | { kind: "fixedWindow"; limit: number; window: number }
  | { kind: "slidingLog"; limit: number; window: number }
  | { kind: "slidingCounter"; limit: number; window: number };

export interface PoissonLimiterResult {
  /** Probability an arriving request is rejected (PASTA: also the time share with no whole token or a full window). */
  rejectProbability: number;
  /** Requests admitted per second. */
  admittedRate: number;
  /** Requests rejected per second. */
  rejectedRate: number;
}

export interface TokenBucketResult extends PoissonLimiterResult {
  /** Long-run share of time the bucket is full (tokens = b), so refill is wasted. */
  fullProbability: number;
}

function checkPositive(name: string, value: number): void {
  if (!(value > 0) || !Number.isFinite(value)) throw new RangeError(`${name} must be a positive finite number`);
}

function checkLimit(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer`);
}

export function validateLimiter(limiter: Limiter): void {
  if (limiter.kind === "tokenBucket") {
    checkLimit("capacity", limiter.capacity);
    checkPositive("refillRate", limiter.refillRate);
  } else {
    checkLimit("limit", limiter.limit);
    checkPositive("window", limiter.window);
  }
}

/** Poisson pmf p_0..p_n (log-space terms, so large means do not underflow p_0 into garbage). */
function poissonPmf(mean: number, n: number): number[] {
  const out = new Array<number>(n + 1);
  let logP = -mean;
  for (let k = 0; k <= n; k++) {
    if (k > 0) logP += Math.log(mean) - Math.log(k);
    out[k] = Math.exp(logP);
  }
  return out;
}

/** An index beyond which Poisson(mean) mass is below 1e-300 relative terms (safe tail cut). */
function poissonCut(mean: number): number {
  return Math.ceil(mean + 40 * Math.sqrt(mean) + 60);
}

/**
 * Token bucket (capacity b, refill r) fed by Poisson(λ) requests: exact, as M/D/1/b blocking.
 * Departure chain on {0..b−1}: from i ≥ 1 go to min(i − 1 + A, b − 1), from 0 to min(A, b − 1), with
 * A ~ Poisson(λ/r) arrivals per service. Cut between {0..j} and {j+1..}: the only downward move is
 * j+1 → j with A = 0, so π_{j+1}·a_0 = π_0·Ā_{j+1} + Σ_{i=1..j} π_i·Ā_{j−i+2}, Ā_k = P(A ≥ k).
 * Then with ρ = λ/r: P(full bucket) = π_0/(π_0 + ρ) and P(reject) = 1 − 1/(π_0 + ρ).
 */
export function tokenBucketPoisson(lambda: number, refillRate: number, capacity: number): TokenBucketResult {
  checkPositive("lambda", lambda);
  checkPositive("refillRate", refillRate);
  checkLimit("capacity", capacity);
  const rho = lambda / refillRate;
  const n = Math.max(capacity + 1, poissonCut(rho));
  const pmf = poissonPmf(rho, n);
  // tail[k] = P(A ≥ k), summed from the far end so small tails keep full relative precision.
  const tail = new Array<number>(n + 2).fill(0);
  for (let k = n; k >= 0; k--) tail[k] = tail[k + 1] + pmf[k];
  const a0 = pmf[0];
  if (a0 < 1e-280) {
    // λ/r in the hundreds: the bucket is never full and admits exactly r per second (to double precision).
    const reject = 1 - 1 / rho;
    return { rejectProbability: reject, admittedRate: refillRate, rejectedRate: lambda - refillRate, fullProbability: 0 };
  }
  const pi = new Array<number>(capacity).fill(0);
  pi[0] = 1;
  for (let j = 0; j + 1 < capacity; j++) {
    let up = pi[0] * tail[j + 1];
    for (let i = 1; i <= j; i++) up += pi[i] * tail[j - i + 2];
    pi[j + 1] = up / a0;
    if (pi[j + 1] > 1e200) for (let i = 0; i <= j + 1; i++) pi[i] /= pi[j + 1];
  }
  const total = pi.reduce((a, b) => a + b, 0);
  const pi0 = pi[0] / total;
  const reject = Math.min(1, Math.max(0, 1 - 1 / (pi0 + rho)));
  return {
    rejectProbability: reject,
    admittedRate: lambda * (1 - reject),
    rejectedRate: lambda * reject,
    fullProbability: pi0 / (pi0 + rho),
  };
}

/** Fixed window (L per W) under Poisson(λ): rejected share E[(N − L)⁺] / (λW), N ~ Poisson(λW). */
export function fixedWindowPoisson(lambda: number, limit: number, window: number): PoissonLimiterResult {
  checkPositive("lambda", lambda);
  checkLimit("limit", limit);
  checkPositive("window", window);
  const a = lambda * window;
  const n = Math.max(limit + 1, poissonCut(a));
  const pmf = poissonPmf(a, n);
  let excess = 0;
  for (let k = n; k > limit; k--) excess += (k - limit) * pmf[k];
  const reject = excess / a;
  return { rejectProbability: reject, admittedRate: lambda * (1 - reject), rejectedRate: lambda * reject };
}

/** Erlang B(c, a) by the stable recursion B_n = a·B_{n−1} / (n + a·B_{n−1}). */
export function erlangB(servers: number, offered: number): number {
  checkLimit("servers", servers);
  if (!(offered >= 0)) throw new RangeError("offered load must be non-negative");
  let b = 1;
  for (let k = 1; k <= servers; k++) b = (offered * b) / (k + offered * b);
  return b;
}

/** Sliding log (L in any W) under Poisson(λ): M/D/L/L, so P(reject) = Erlang B(L, λW). */
export function slidingLogPoisson(lambda: number, limit: number, window: number): PoissonLimiterResult {
  checkPositive("lambda", lambda);
  checkPositive("window", window);
  const reject = erlangB(limit, lambda * window);
  return { rejectProbability: reject, admittedRate: lambda * (1 - reject), rejectedRate: lambda * reject };
}

/**
 * The most requests a limiter can admit within any closed span of `span` seconds (0 < span < W for the
 * window limiters), for the worst-case client starting from an idle limiter:
 *  - token bucket: b at once, then one per 1/r: b + ⌊r·span⌋;
 *  - fixed window: L just before a boundary and L just after it: 2L, however short the span;
 *  - sliding log: L;
 *  - sliding counter: L at the end of a window after a quiet one (weighted by 1 − f, it barely counts),
 *    then the new window admits while its count < L·f: L + ⌈L·span/W⌉.
 */
export function maxAdmittedInSpan(limiter: Limiter, span: number): number {
  validateLimiter(limiter);
  checkPositive("span", span);
  switch (limiter.kind) {
    case "tokenBucket":
      return limiter.capacity + Math.floor(limiter.refillRate * span + 1e-9);
    case "fixedWindow":
    case "slidingLog":
    case "slidingCounter": {
      if (span >= limiter.window) throw new RangeError("span must be shorter than the window");
      if (limiter.kind === "fixedWindow") return 2 * limiter.limit;
      if (limiter.kind === "slidingLog") return limiter.limit;
      return limiter.limit + Math.ceil((limiter.limit * span) / limiter.window - 1e-9);
    }
  }
}

export interface BurstResult {
  /** Seconds until the bucket runs dry (Infinity if the burst never drains it). */
  emptyAfter: number;
  admitted: number;
  rejected: number;
}

/**
 * Fluid view of a burst at `burstRate` req/s for `duration` seconds into a full token bucket: every
 * request passes until the bucket is dry after b / (burstRate − r) seconds, then exactly r per second
 * passes. The discrete bucket differs from this by at most one request.
 */
export function tokenBucketBurst(capacity: number, refillRate: number, burstRate: number, duration: number): BurstResult {
  checkLimit("capacity", capacity);
  checkPositive("refillRate", refillRate);
  checkPositive("burstRate", burstRate);
  checkPositive("duration", duration);
  const offered = burstRate * duration;
  if (burstRate <= refillRate) return { emptyAfter: Infinity, admitted: offered, rejected: 0 };
  const emptyAfter = capacity / (burstRate - refillRate);
  const admitted = duration <= emptyAfter ? offered : burstRate * emptyAfter + refillRate * (duration - emptyAfter);
  return { emptyAfter, admitted, rejected: offered - admitted };
}
