import { Autoscaler, type AutoscaleSpec } from "./autoscale";

/**
 * Plays an autoscaler against a given demand, one second at a time. Requests above the capacity are refused at once: there is
 * no queue and nobody tries again, so the count of refused requests is the kindest possible one.
 */
export interface ScaleRun {
  /** Requests per second that the fleet could serve, per second of the run. */
  capacity: number[];
  /** Servers paid for, per second. */
  servers: number[];
  refused: number;
  /** Seconds in which at least one request was refused. */
  secondsShort: number;
  /** Server-seconds paid for. */
  paid: number;
}

export function runScaler(spec: AutoscaleSpec, perServer: number, demand: (t: number) => number, seconds: number): ScaleRun {
  if (!(perServer > 0)) throw new RangeError("perServer must be positive");
  const scaler = new Autoscaler(spec), run: ScaleRun = { capacity: [], servers: [], refused: 0, secondsShort: 0, paid: 0 };
  for (let t = 0; t < seconds; t++) {
    const capacity = scaler.effective(t) * perServer, wanted = demand(t), served = Math.min(wanted, capacity);
    run.capacity.push(capacity);
    const tick = scaler.observe(t, served, perServer);
    run.servers.push(tick.instances);
    run.paid += tick.instances;
    run.refused += wanted - served;
    if (wanted - served > 1e-9) run.secondsShort += 1;
  }
  return run;
}

/**
 * The highest target utilisation at which steadily growing traffic never exceeds the capacity: traffic multiplies by `growth`
 * while a new server gets ready, so the servers that run now must be able to carry that much more.
 */
export function highestSafeTarget(growth: number): number {
  if (!(growth >= 1)) throw new RangeError("growth must be at least 1");
  return 1 / growth;
}
