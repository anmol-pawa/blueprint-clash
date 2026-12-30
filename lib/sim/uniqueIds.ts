// Unique ids without asking anyone (CURRICULUM H10): the birthday problem, and ids built from time, machine and counter.

/** The chance that `count` random ids of `bits` random bits contain at least one duplicate. */
export function duplicateProbability(count: number, bits: number): number {
  return -Math.expm1((-count * Math.max(0, count - 1)) / 2 / 2 ** bits);
}

/** How many random ids can be drawn until a duplicate has probability `p`. */
export function idsUntil(p: number, bits: number): number {
  return Math.sqrt(-2 * Math.log1p(-p) * 2 ** bits);
}

/** Random bits of a UUID of version 4, and those of version 7 beside its 48 bits of time (RFC 9562). */
export const UUID_V4_BITS = 122, UUID_V7_BITS = 74;

/** An id made of milliseconds since a chosen start, a machine number and a counter that starts again each millisecond. */
export interface IdLayout {
  timeBits: number;
  machineBits: number;
  counterBits: number;
}
export const SNOWFLAKE: IdLayout = { timeBits: 41, machineBits: 10, counterBits: 12 };

export function layoutLimits({ timeBits, machineBits, counterBits }: IdLayout) {
  return { bits: timeBits + machineBits + counterBits, years: 2 ** timeBits / 1000 / 86_400 / 365.25, machines: 2 ** machineBits, perMachinePerSecond: 2 ** counterBits * 1000 };
}
