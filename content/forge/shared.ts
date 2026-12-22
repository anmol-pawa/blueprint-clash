import { formatQuantity } from "@/lib/forge/quantity";

export const num = (v: number) => formatQuantity(v, "count");
export const rate = (v: number) => formatQuantity(v, "perSecond");
/** A rate the way one says it: "11.6 K messages per second". */
export const spoken = (v: number, what: string) => `${formatQuantity(v, "count")} ${what} per second`;
export const size = (v: number) => formatQuantity(v, "bytes");
export const bits = (v: number) => formatQuantity(v, "bitsPerSecond");
export const time = (v: number) => formatQuantity(v, "duration");
export const times = (v: number) => `${v}x`;
export const pct = (v: number) => `${Number((v * 100).toFixed(4))} %`;
export const years = (v: number) => (v === 1 ? "1 year" : `${v} years`);

/** Shown with every scenario: the capacities are chosen for practice, not quoted from a vendor. */
export const ASSUMPTION_NOTE = "Capacities and sizes here are round planning assumptions for practice, not measurements of any product. In an interview, say yours aloud.";
