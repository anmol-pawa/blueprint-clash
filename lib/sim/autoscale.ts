// App-tier autoscaling for the fluid tick model (ARCH §4, D2c). Pure and deterministic.
//
// A scaled component runs `n` identical instances of `servers` x `serviceRate`. Every `interval`
// seconds the scaler reads a utilisation metric averaged over the last `window` seconds and picks a
// desired count. New instances boot for `delay` seconds (no capacity), then warm up, serving a
// share of their capacity that rises linearly to full over `warmup` seconds. Scale-in removes the
// newest instances at once, but only down to the highest recommendation seen in the last
// `scaleInWindow` seconds (the stabilisation window that stops flapping).
//
// Two policies show the trade-off the lesson is about:
// - "tracking" sizes the fleet from measured demand in instance units, desired = ceil(busy / target),
//   where busy = served / one instance's capacity. Booting and warming instances are not counted
//   twice, so it does not overshoot because of its own pending work.
// - "ratio" applies desired = ceil(counted x u / target) with u = utilisation of the instances that
//   currently serve and counted = every instance including booting ones. It is the formula people
//   write when they forget that the metric still describes the old fleet; it overshoots and, with
//   no stabilisation window, keeps oscillating.
// Both are capped by saturation: measured utilisation cannot exceed 1, so one evaluation can grow
// the fleet by at most a factor 1 / target. That is the scale-out lag the tests pin.

export type ScalingPolicy = "tracking" | "ratio";
export const SCALING_POLICIES: readonly ScalingPolicy[] = ["tracking", "ratio"];

export interface AutoscaleSpec {
  policy: ScalingPolicy;
  min: number;
  max: number;
  /** Instances running (and warm) at t = 0. Defaults to `min`. */
  initial?: number;
  /** Target utilisation in (0, 1]. */
  target: number;
  /** Seconds between evaluations (integer, at least 1). */
  interval: number;
  /** Seconds of metric averaged per evaluation (integer, at least 1). */
  window: number;
  /** Seconds from a scale-out decision until the instance can serve (integer, at least 0). */
  delay: number;
  /** Seconds over which a new instance ramps from no capacity to full (integer, at least 0). */
  warmup: number;
  /** Scale in only to the highest recommendation of the last this-many seconds (0 = at once). */
  scaleInWindow: number;
  /** Relative deviation from target ignored by the "ratio" policy (Kubernetes uses 0.1). Default 0. */
  tolerance?: number;
}

export function validateAutoscale(a: AutoscaleSpec): void {
  if (!SCALING_POLICIES.includes(a.policy)) throw new RangeError("unknown scaling policy");
  const int = (x: number) => Number.isInteger(x);
  if (!int(a.min) || a.min < 1) throw new RangeError("autoscale min must be an integer of at least 1");
  if (!int(a.max) || a.max < a.min || a.max > 1000) throw new RangeError("autoscale max must be an integer in [min, 1000]");
  const initial = a.initial ?? a.min;
  if (!int(initial) || initial < a.min || initial > a.max) throw new RangeError("autoscale initial must be an integer in [min, max]");
  if (!(a.target > 0 && a.target <= 1)) throw new RangeError("autoscale target must be in (0, 1]");
  if (!int(a.interval) || a.interval < 1) throw new RangeError("autoscale interval must be an integer of at least 1");
  if (!int(a.window) || a.window < 1) throw new RangeError("autoscale window must be an integer of at least 1");
  if (!int(a.delay) || a.delay < 0) throw new RangeError("autoscale delay must be a non-negative integer");
  if (!int(a.warmup) || a.warmup < 0) throw new RangeError("autoscale warmup must be a non-negative integer");
  if (!(a.scaleInWindow >= 0) || !Number.isFinite(a.scaleInWindow)) throw new RangeError("autoscale scaleInWindow must be non-negative");
  const tol = a.tolerance ?? 0;
  if (!(tol >= 0 && tol < 0.5)) throw new RangeError("autoscale tolerance must be in [0, 0.5)");
}

/** Share of full capacity an instance that can serve from `readyAt` has at time t. */
export function warmFactor(t: number, readyAt: number, warmup: number): number {
  if (t < readyAt) return 0;
  if (warmup === 0) return 1;
  return Math.min(1, (t - readyAt + 1) / (warmup + 1));
}

export interface ScalingTick {
  /** Every instance the scaler pays for, including booting ones. */
  instances: number;
  /** Instances able to serve (booted, warm or warming). */
  serving: number;
  /** Capacity this tick in units of one warm instance (warming instances count fractionally). */
  effective: number;
  /** The count the scaler asked for at its latest evaluation. */
  desired: number;
}

export class Autoscaler {
  /** Time each instance can start serving, oldest first. */
  private readyAt: number[];
  private readonly busy: number[] = [];
  private readonly util: number[] = [];
  private readonly recommendations: { t: number; n: number }[] = [];
  private desired: number;

  constructor(private readonly spec: AutoscaleSpec) {
    validateAutoscale(spec);
    const initial = spec.initial ?? spec.min;
    this.readyAt = Array.from({ length: initial }, () => -Infinity);
    this.desired = initial;
  }

  /** Capacity at time t in units of one warm instance. */
  effective(t: number): number {
    return this.readyAt.reduce((sum, r) => sum + warmFactor(t, r, this.spec.warmup), 0);
  }

  /** Instances able to serve at time t (any non-zero capacity). */
  serving(t: number): number {
    return this.readyAt.filter((r) => warmFactor(t, r, this.spec.warmup) > 0).length;
  }

  /**
   * Records tick t (served requests and one instance's capacity), evaluates when an interval ends,
   * and returns the fleet as it was during tick t.
   */
  observe(t: number, served: number, instanceCapacity: number): ScalingTick {
    const effective = this.effective(t);
    const tick: ScalingTick = { instances: this.readyAt.length, serving: this.serving(t), effective, desired: this.desired };
    this.busy.push(served / instanceCapacity);
    this.util.push(effective > 0 ? Math.min(1, served / (effective * instanceCapacity)) : 1);
    if ((t + 1) % this.spec.interval === 0) this.evaluate(t);
    return tick;
  }

  private evaluate(t: number): void {
    const { policy, target, window, min, max, delay, scaleInWindow } = this.spec;
    const mean = (xs: number[]) => {
      const recent = xs.slice(-window);
      return recent.reduce((s, x) => s + x, 0) / recent.length;
    };
    const counted = this.readyAt.length;
    let rec: number;
    if (policy === "tracking") {
      rec = Math.ceil(mean(this.busy) / target - 1e-9);
    } else {
      const ratio = mean(this.util) / target;
      rec = Math.abs(ratio - 1) <= (this.spec.tolerance ?? 0) ? counted : Math.ceil(counted * ratio - 1e-9);
    }
    rec = Math.min(max, Math.max(min, rec));
    this.recommendations.push({ t, n: rec });
    while (this.recommendations.length > 0 && this.recommendations[0].t <= t - scaleInWindow) {
      if (this.recommendations.length === 1) break;
      this.recommendations.shift();
    }
    // Scale out to the latest recommendation at once; scale in only to the window's highest.
    const stable = Math.max(...this.recommendations.filter((r) => r.t > t - scaleInWindow || r.t === t).map((r) => r.n));
    const next = rec > counted ? rec : Math.min(counted, stable);
    if (next > counted) {
      for (let i = counted; i < next; i++) this.readyAt.push(t + 1 + delay);
    } else if (next < counted) {
      this.readyAt = this.readyAt.slice(0, next);
    }
    this.desired = next;
  }
}
