// Alarms on an error budget (CURRICULUM H12). Traffic is steady, and an incident is a constant share of failing requests
// that starts at time 0. Before it, nothing fails. A rule looks at the share of failures over its window and fires once
// that share is `burn` times what the target allows.

export interface AlarmRule {
  /** Seconds the rule looks back. */
  window: number;
  /** How many times faster than allowed the budget must be burning. 1 uses it up exactly at the end of the period. */
  burn: number;
  /** A second, shorter window that must be over the same limit, so that the alarm ends soon after the incident. */
  short?: number;
}

function check(target: number, errors: number): void {
  if (!(target > 0 && target < 1) || !(errors >= 0 && errors <= 1)) throw new RangeError("target must lie in (0, 1) and errors in [0, 1]");
}

/** How many times faster than allowed the budget burns. */
export function burnRate(target: number, errors: number): number {
  check(target, errors);
  return errors / (1 - target);
}

/** The share of the period's budget that is gone after `seconds` of the incident. Can exceed 1. */
export function budgetSpent(target: number, period: number, errors: number, seconds: number): number {
  return (burnRate(target, errors) * seconds) / period;
}

/** Seconds of failures at this share that a window must hold before the limit is reached. */
const needed = (r: AlarmRule, window: number, target: number, errors: number) => (window * r.burn) / burnRate(target, errors);

/** Seconds from the start of the incident to the alarm, or Infinity if it never fires. */
export function firesAfter(r: AlarmRule, target: number, errors: number): number {
  if (!(r.window > 0) || !(r.burn > 0) || (r.short !== undefined && !(r.short > 0 && r.short <= r.window))) throw new RangeError("bad rule");
  check(target, errors);
  // A small tolerance, so that errors exactly at the limit count as reaching it in spite of rounding.
  if (errors === 0 || burnRate(target, errors) < r.burn * (1 - 1e-9)) return Infinity;
  return needed(r, r.window, target, errors);
}

/** Seconds from the end of an incident of `length` seconds until the alarm ends. Undefined if it never fired. */
export function clearsAfter(r: AlarmRule, target: number, errors: number, length: number): number | undefined {
  if (firesAfter(r, target, errors) > length) return undefined;
  // The failures leave a window in the order they came, so it falls below the limit when fewer than `needed` are left.
  const one = (window: number) => window - needed(r, window, target, errors);
  return Math.min(one(r.window), one(r.short ?? r.window));
}

/** The chance that more than `limit` of `requests` fail by accident, when each fails with probability `errors`. */
export function falseAlarm(requests: number, errors: number, limit: number): number {
  if (!Number.isInteger(requests) || requests < 1 || !(errors > 0 && errors < 1) || !(limit >= 0)) throw new RangeError("bad window");
  const most = Math.floor(limit * requests + 1e-9); // the most failures that are still quiet
  let term = Math.exp(requests * Math.log1p(-errors)), quiet = 0;
  for (let k = 0; k <= Math.min(most, requests); k++) {
    quiet += term;
    term *= ((requests - k) / (k + 1)) * (errors / (1 - errors));
  }
  return Math.max(0, 1 - quiet);
}
