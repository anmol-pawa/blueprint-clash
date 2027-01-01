import { Rng } from "./rng";

/**
 * Counting events per window by the time they happened (CURRICULUM H13). Events happen evenly; each arrives after a random
 * delay from a mix of exponential ones. A window of length L is counted W after its end, and what comes later is missing.
 */
export type DelayMix = readonly { share: number; mean: number }[];

/** Share of a window's events that have not arrived `wait` after its end. */
export function missingShare(mix: DelayMix, window: number, wait: number): number {
  // Average of exp(-(rest of the window + wait) / mean) over all moments of the window.
  return mix.reduce((sum, d) => sum + d.share * (d.mean / window) * Math.exp(-wait / d.mean) * (1 - Math.exp(-window / d.mean)), 0);
}

/** Shortest wait after which at most `allowed` is missing. */
export function waitFor(mix: DelayMix, window: number, allowed: number): number {
  if (missingShare(mix, window, 0) <= allowed) return 0;
  let low = 0, high = 1;
  while (missingShare(mix, window, high) > allowed) high *= 2;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (missingShare(mix, window, mid) > allowed) low = mid;
    else high = mid;
  }
  return high;
}

/** Plays one window event by event; used to check the closed form. */
export function simulateMissing(mix: DelayMix, window: number, wait: number, events: number, seed: number): number {
  const rng = new Rng(seed);
  let late = 0;
  for (let i = 0; i < events; i++) {
    const at = rng.next() * window;
    let pick = rng.next(), k = 0;
    while (k < mix.length - 1 && pick > mix[k].share) pick -= mix[k++].share;
    if (at + rng.exp(1 / mix[k].mean) > window + wait) late++;
  }
  return late / events;
}

/** Time for `workers` machines to read everything once, without the time to start or to exchange data. */
export function batchScan(bytes: number, workers: number, bytesPerSecond: number): number {
  return bytes / (workers * bytesPerSecond);
}
