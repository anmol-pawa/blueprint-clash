// Rate limiter in front of a component in the fluid tick model (ARCH §4, D3e3a).
//
// The tick model is fluid: a tick carries an amount of requests, not individual arrivals. A limiter
// is modelled in two layers:
//  1. A fluid limiter carries its state between ticks. A token bucket holds `level` tokens (refilled
//     at r per second, capped at b): within a tick at rate a > r it passes everything until it runs
//     dry after level / (a − r) seconds, then exactly r per second (lib/sim/rateLimit.ts
//     `tokenBucketBurst`). A fixed window of W whole ticks admits at most L per window, aligned at
//     multiples of W, so a window's quota is spent at its start (the burst a fixed window lets in).
//  2. Fluid traffic loses nothing to randomness, real traffic does: Poisson requests at a = 90/s into
//     a 100/s bucket of 10 tokens still see 1.66 % rejected, because arrivals clump. So each tick's
//     fluid admission is scaled by the efficiency k(a) = (exact Poisson admitted rate) / (fluid
//     steady admitted rate) at the tick's arrival rate. In steady state that makes the tick model
//     equal the exact Poisson results (`tokenBucketPoisson`, `fixedWindowPoisson`); in a burst the
//     fluid layer drives it and k ≈ 1 once a ≫ r. The fluid state advances by the unscaled amount,
//     so the scaling never feeds back into the bucket or window. An approximation between steady
//     states (stated in ARCH §4); the tests pin both ends.
// Sliding logs and counters stay in the pure model only (`slidingLogPoisson`, the simulator).
import { fixedWindowPoisson, tokenBucketPoisson, validateLimiter } from "./rateLimit";

export type TickLimiter = { kind: "tokenBucket"; capacity: number; refillRate: number } | { kind: "fixedWindow"; limit: number; window: number };

export interface RateLimitSpec {
  limiter: TickLimiter;
  /** Start with an empty bucket (a cold restart) instead of a full one. Token bucket only. Default false. */
  startEmpty?: boolean;
}

export interface RateLimitTick {
  /** Requests per second reaching the limiter (retries included). */
  offered: number;
  admitted: number;
  /** Rejected at once (HTTP 429): no queueing, no work downstream. */
  rejected: number;
  /** Tokens left at the end of the tick (token bucket), or quota left in the window (fixed window). */
  remaining: number;
  /** Poisson efficiency k applied this tick (1 = no loss to clumping). */
  efficiency: number;
}

/** Largest bucket or window limit the tick model accepts (the exact solver is O(b²) per new rate). */
export const MAX_TICK_LIMIT = 2000;

export function validateRateLimit(spec: RateLimitSpec): string[] {
  const errors: string[] = [];
  const l = spec.limiter;
  if (l.kind !== "tokenBucket" && l.kind !== "fixedWindow") return ["unknown limiter kind (the tick model has tokenBucket and fixedWindow)"];
  try {
    validateLimiter(l);
  } catch (err) {
    errors.push((err as Error).message);
  }
  const size = l.kind === "tokenBucket" ? l.capacity : l.limit;
  if (size > MAX_TICK_LIMIT) errors.push(`${l.kind === "tokenBucket" ? "capacity" : "limit"} must be at most ${MAX_TICK_LIMIT}`);
  if (l.kind === "fixedWindow" && !Number.isInteger(l.window)) errors.push("window must be a whole number of seconds in the tick model");
  if (l.kind === "tokenBucket" && l.refillRate > 1e6) errors.push("refillRate must be at most 1e6");
  if (spec.startEmpty && l.kind !== "tokenBucket") errors.push("startEmpty applies to a token bucket only");
  return errors;
}

/** Fluid steady admitted rate at a constant rate a: what the limiter passes with no randomness. */
export function fluidSteadyRate(limiter: TickLimiter, a: number): number {
  return limiter.kind === "tokenBucket" ? Math.min(a, limiter.refillRate) : Math.min(a, limiter.limit / limiter.window);
}

/** Exact admitted rate under Poisson arrivals at rate a (lib/sim/rateLimit.ts). */
export function poissonAdmittedRate(limiter: TickLimiter, a: number): number {
  if (!(a > 0)) return 0;
  return limiter.kind === "tokenBucket"
    ? tokenBucketPoisson(a, limiter.refillRate, limiter.capacity).admittedRate
    : fixedWindowPoisson(a, limiter.limit, limiter.window).admittedRate;
}

export class RateLimitGate {
  /** Token bucket: tokens held. Fixed window: fluid requests admitted so far in the current window. */
  private state: number;
  private readonly efficiencyCache = new Map<string, number>();

  constructor(readonly spec: RateLimitSpec) {
    const errors = validateRateLimit(spec);
    if (errors.length > 0) throw new RangeError(errors.join("; "));
    this.state = spec.limiter.kind === "tokenBucket" ? (spec.startEmpty ? 0 : spec.limiter.capacity) : 0;
  }

  /** Efficiency k(a): exact Poisson admitted rate over the fluid steady rate, cached per rate (6 significant digits). */
  efficiency(a: number): number {
    if (!(a > 0)) return 1;
    const key = a.toPrecision(6);
    let k = this.efficiencyCache.get(key);
    if (k === undefined) {
      const rate = Number(key);
      k = Math.min(1, poissonAdmittedRate(this.spec.limiter, rate) / fluidSteadyRate(this.spec.limiter, rate));
      if (this.efficiencyCache.size > 4096) this.efficiencyCache.clear();
      this.efficiencyCache.set(key, k);
    }
    return k;
  }

  /** One tick (one second) at second t with `a` requests arriving at a steady rate through it. */
  tick(t: number, a: number): RateLimitTick {
    const l = this.spec.limiter;
    const offered = Math.max(0, a);
    let fluid: number;
    let remaining: number;
    if (l.kind === "tokenBucket") {
      const r = l.refillRate;
      const level = this.state;
      if (offered <= r) {
        fluid = offered;
        this.state = Math.min(l.capacity, level + r - offered);
      } else {
        const dryAfter = level / (offered - r);
        fluid = dryAfter >= 1 ? offered : offered * dryAfter + r * (1 - dryAfter);
        this.state = Math.max(0, level - (offered - r));
      }
      remaining = this.state;
    } else {
      if (t % l.window === 0) this.state = 0;
      fluid = Math.min(offered, Math.max(0, l.limit - this.state));
      this.state += fluid;
      remaining = l.limit - this.state;
    }
    const efficiency = this.efficiency(offered);
    const admitted = fluid * efficiency;
    return { offered, admitted, rejected: offered - admitted, remaining, efficiency };
  }
}
