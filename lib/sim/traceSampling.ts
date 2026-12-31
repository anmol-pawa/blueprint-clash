// Which traces to keep (CURRICULUM H12). Head sampling decides at the first service, before anybody knows how the request
// ends. Tail sampling collects all spans, waits until the request is over, and then decides.

const share = (p: number) => { if (!(p >= 0 && p <= 1)) throw new RangeError("a share lies in [0, 1]"); return p; };

/** The chance that at least one of `events` requests was kept, when each is kept with probability `keep`. */
export const chanceToSee = (events: number, keep: number) => (share(keep) === 1 ? (events > 0 ? 1 : 0) : -Math.expm1(events * Math.log1p(-keep)));

/** The share of traces that are complete when each of `services` decides for itself, instead of following the first. */
export const completeIfIndependent = (services: number, keep: number) => share(keep) ** services;

/** The share of all traces that tail sampling keeps: every interesting one, and a sample of the rest. */
export const tailKept = (interesting: number, keepRest: number) => share(interesting) + (1 - interesting) * share(keepRest);

/** Bytes that a tail sampler holds in memory while it waits for requests to end. */
export function tailBuffer(s: { requestsPerSecond: number; spans: number; bytesPerSpan: number; wait: number }): number {
  if (Object.values(s).some((v) => !(v > 0))) throw new RangeError("bad buffer spec");
  return s.requestsPerSecond * s.spans * s.bytesPerSpan * s.wait;
}
