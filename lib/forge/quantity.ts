import { formatBytes } from "@/lib/estimation";
import type { Quantity } from "./types";

/** At most three significant digits, without exponent or trailing zeros: 1157.4 -> "1160", 2.70 -> "2.7". */
function short(n: number): string {
  return String(Number(n.toPrecision(3)));
}

function scaled(n: number, units: readonly [number, string][]): string {
  // Pick the unit after rounding, so 999 999 reads "1 million" and not "1000 K"; divide the exact value.
  const r = Number(n.toPrecision(3));
  const [size, name] = units.find(([s]) => r >= s) ?? units[units.length - 1];
  return `${short(n / size)}${name ? ` ${name}` : ""}`;
}

const COUNT: readonly [number, string][] = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "K"], [1, ""]];
const BITS: readonly [number, string][] = [[1e15, "Pbit/s"], [1e12, "Tbit/s"], [1e9, "Gbit/s"], [1e6, "Mbit/s"], [1e3, "Kbit/s"], [1, "bit/s"]];
const TIME: readonly [number, string][] = [[86_400, "days"], [3600, "h"], [60, "min"], [1, "s"]];

export function formatQuantity(n: number, q: Quantity): string {
  switch (q) {
    case "perSecond":
      return `${scaled(n, COUNT)}/s`;
    case "bytes":
      return formatBytes(Number(n.toPrecision(3)));
    case "bitsPerSecond":
      return scaled(n, BITS);
    case "duration":
      return scaled(n, TIME);
    case "count":
      return scaled(n, COUNT);
  }
}

const SI: Record<string, number> = { "": 1, k: 1e3, m: 1e6, g: 1e9, t: 1e12, p: 1e15 };
const WORDS: Record<string, number> = { thousand: 1e3, million: 1e6, mn: 1e6, billion: 1e9, bn: 1e9, b: 1e9, trillion: 1e12 };

/** Multiplier of a unit suffix for this quantity, or null when it does not belong to it. */
function multiplier(unit: string, q: Quantity): number | null {
  const lower = unit.toLowerCase();
  if (q === "count" || q === "perSecond") {
    const bare = q === "perSecond" ? lower.replace(/\s*(\/\s*s(ec)?|qps|rps|per second)$/, "") : lower;
    return SI[bare] ?? WORDS[bare] ?? null;
  }
  if (q === "bytes") {
    const m = /^([kmgtp]?)(i?)(b|bytes?)?$/.exec(lower);
    if (!m || (m[2] && !m[1])) return null;
    return m[2] ? 1024 ** ("kmgtp".indexOf(m[1]) + 1) : SI[m[1]];
  }
  if (q === "bitsPerSecond") {
    // Case matters for the letter b only: "1 GB/s" is bytes, "1 Gb/s" and "1 Gbps" are bits.
    const m = /^([kmgtpKMGTP]?)(?:(bits?|b|B)(?:\/s|ps)?)?$/.exec(unit);
    return m ? SI[m[1].toLowerCase()] * (m[2] === "B" ? 8 : 1) : null;
  }
  const m = /^(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)?$/.exec(lower);
  return m ? { s: 1, m: 60, h: 3600, d: 86_400 }[(m[1] ?? "s")[0] as "s" | "m" | "h" | "d"] : null;
}

/** Reads "12k", "1,200", "3.5 TB", "40 Gbps", "3e5" or "8.8 h". Null when it is not a positive amount of `q`. */
export function parseQuantity(text: string, q: Quantity): number | null {
  const m = /^(\d+(?:\.\d+)?|\.\d+)(?:[eE]([+-]?\d{1,2}))?\s*([a-zA-Z][a-zA-Z/ ]*|\/\s*s(?:ec)?)?$/.exec(text.trim().replace(/[,_](?=\d{3}(?!\d))/g, ""));
  if (!m) return null;
  const mult = multiplier((m[3] ?? "").trim(), q);
  if (mult === null) return null;
  const n = Number(m[1]) * 10 ** Number(m[2] ?? 0) * mult;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Suffixes offered as one-tap keys, so a phone never needs the symbol keyboard. */
export const UNIT_KEYS: Record<Quantity, readonly string[]> = {
  perSecond: ["K", "M", "B"],
  count: ["K", "M", "B"],
  bytes: ["MB", "GB", "TB", "PB"],
  bitsPerSecond: ["Mbps", "Gbps", "Tbps"],
  duration: ["s", "min", "h", "days"],
};
