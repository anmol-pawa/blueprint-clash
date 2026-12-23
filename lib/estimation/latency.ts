// Latency figures for estimates. Two kinds, kept apart: physics and geometry that can be computed (disk rotation, light
// in glass), and approximate round figures for hardware and networks, which drift and carry the date they were checked.

/** When the approximate figures below were last compared with published datasheets and measurements. */
export const LATENCY_CHECKED = "December 2026";

export interface LatencyFigure {
  label: string;
  /** Approximate, rounded to an easy number. */
  seconds: number;
  /** Where the round figure comes from, and how far reality strays from it. */
  basis: string;
}

export const LATENCY = {
  memory: { label: "Random read from main memory", seconds: 100e-9, basis: "A cache miss on a server is on the order of 100 ns, more under load; the memory chip itself is only part of it." },
  ssd: { label: "Random 4 KB read from an NVMe drive", seconds: 100e-6, basis: "Data centre TLC drives list roughly 75 to 100 µs at queue depth 1." },
  zone: { label: "Round trip inside one availability zone", seconds: 0.5e-3, basis: "Cloud measurements are commonly some tenths of a millisecond." },
  crossZone: { label: "Round trip between two zones of a region", seconds: 1e-3, basis: "Published measurements range from about 0.5 to 1.5 ms, depending on the pair of zones." },
} as const satisfies Record<string, LatencyFigure>;

/** Speed of light in a vacuum, km/s. */
export const LIGHT_KM_PER_S = 299_792.458;
/** Typical refractive index of the glass in optical fibre: light travels about a third slower than in a vacuum. */
export const FIBRE_INDEX = 1.468;
/** Great-circle distance from New York to London, km (rounded). Real cables are longer. */
export const NEW_YORK_LONDON_KM = 5570;

/** The least a round trip can take over fibre laid in a straight line. Real routes and equipment add to it. */
export function fibreRoundTripSeconds(km: number): number {
  return (2 * km * FIBRE_INDEX) / LIGHT_KM_PER_S;
}

/** Average random read on a spinning disk: the seek plus half a turn (transfer time of a small block is negligible). */
export function diskRandomReadSeconds(seekSeconds: number, rpm: number): number {
  if (rpm <= 0) throw new RangeError("rpm must be positive");
  return seekSeconds + 60 / rpm / 2;
}

/** Time to send `bytes` over a link of `bitsPerSecond`, at full rate. */
export function transferSeconds(bytes: number, bitsPerSecond: number): number {
  return (bytes * 8) / bitsPerSecond;
}

/** Chance that at least one of `calls` independent calls is slow, when each is slow with probability `slow`. */
export function anySlow(calls: number, slow: number): number {
  return 1 - Math.pow(1 - slow, calls);
}

/** "100 ns", "250 µs", "54.5 ms", "1.2 s": three significant digits. */
export function formatLatency(seconds: number): string {
  const r = Number(seconds.toPrecision(3));
  const [size, unit] = r >= 1 ? [1, "s"] : r >= 1e-3 ? [1e-3, "ms"] : r >= 1e-6 ? [1e-6, "µs"] : [1e-9, "ns"];
  return `${Number((r / size).toPrecision(3))} ${unit}`;
}
