/**
 * One program or many services (CURRICULUM H13). Closed forms under independence: changes break, calls are slow and calls
 * fail independently of each other. Real faults come together more often (a shared network, a shared database).
 */

/** Chance that a release with this many changes has to be taken back, if each change is bad with the given chance. */
export function releaseTakenBack(changes: number, badShare: number): number {
  return 1 - (1 - badShare) ** changes;
}

/** Good changes that wait on a day because somebody else's change was bad and all leave together. */
export function goodChangesHeldUp(changes: number, badShare: number): number {
  // All good changes wait unless every change is good.
  return changes * (1 - badShare) - changes * (1 - badShare) ** changes;
}

/** Chance that at least one of `calls` calls falls into the slow (or failed) share. */
export function anyOf(calls: number, share: number): number {
  return 1 - (1 - share) ** calls;
}

export interface PageCalls {
  /** Work inside the services, in seconds, the same in every design. */
  work: number;
  /** Time on the network and for packing and unpacking, per call, in seconds. */
  hop: number;
  calls: number;
}
/** Time of a page whose work is split evenly over its calls, made one after another or all at once. */
export function pageTime(p: PageCalls, how: "inside" | "in turn" | "at once"): number {
  if (how === "inside") return p.work;
  return how === "in turn" ? p.work + p.calls * p.hop : p.work / p.calls + p.hop;
}
