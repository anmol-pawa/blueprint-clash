/**
 * Downtime of a service with a spare, and what it costs to survive the loss of a zone. Averages over many years; outages are
 * assumed not to overlap, which is fair while they fill a small part of the year.
 */
import { SECONDS_PER_YEAR } from "../estimation";

export interface SpareSpec {
  /** Failures of the active side per year, and seconds until it is repaired. */
  failures: number;
  repair: number;
  /** Seconds from the failure until the spare serves (notice, decide, switch). Undefined without a spare. */
  switchOver?: number;
  /** Share of failures in which the switch does not work, so that users wait for the repair. */
  switchFails?: number;
  /** Failures per year that hit both sides at once: a bad release, a wrong setting, a shared system. */
  shared?: number;
}

/** Expected seconds of downtime per year, by cause. */
export function yearlyDowntime(s: SpareSpec): { switching: number; failedSwitch: number; shared: number; total: number } {
  const p = s.switchFails ?? 0;
  if (!(p >= 0 && p <= 1)) throw new RangeError("switchFails must be in [0, 1]");
  const both = (s.shared ?? 0) * s.repair;
  const parts = s.switchOver === undefined
    ? { switching: 0, failedSwitch: s.failures * s.repair, shared: both }
    : { switching: s.failures * (1 - p) * s.switchOver, failedSwitch: s.failures * p * s.repair, shared: both };
  return { ...parts, total: parts.switching + parts.failedSwitch + parts.shared };
}

export const availabilityOf = (downtime: number) => 1 - downtime / SECONDS_PER_YEAR;

/** Capacity to buy, as a multiple of the peak, so that `zones` equal zones still carry it after losing `lost` of them. */
export function capacityToSurvive(zones: number, lost = 1): number {
  if (!Number.isInteger(zones) || !Number.isInteger(lost) || lost < 0 || zones <= lost) throw new RangeError("need more zones than are lost");
  return zones / (zones - lost);
}
