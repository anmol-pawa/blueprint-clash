// How a group without a leader finds one (CURRICULUM H10): randomised timeouts, as in Raft.
//
// The model: every follower waits for `timeout` plus a random part of `spread` (uniform), counted from the last sign of
// life. The first to run out asks the others for their vote, and a request needs `delay` to arrive. A follower that runs
// out before it hears of that stands as well, and the votes may be split.

export interface ElectionSetup {
  /** Nodes that are still up and wait. */
  followers: number;
  /** Seconds that everybody waits at least. */
  timeout: number;
  /** Width in seconds of the random part. */
  spread: number;
  /** Seconds that a message is under way. */
  delay: number;
}

/**
 * The chance that a second node stands before it hears of the first. For m uniform waits, the gap between the two
 * shortest exceeds d with probability (1 - d / spread)^m. A round fails at most this often: with two candidates, one may
 * still win.
 */
export function rivalProbability({ followers, spread, delay }: Pick<ElectionSetup, "followers" | "spread" | "delay">): number {
  if (followers < 2) return 0;
  return spread <= delay ? 1 : 1 - (1 - delay / spread) ** followers;
}

/** Mean seconds from the last sign of life of the old leader to a new one, if the first round succeeds. */
export function meanLeaderless({ followers, timeout, spread, delay }: ElectionSetup): number {
  return timeout + spread / (followers + 1) + 2 * delay;
}

/**
 * How often a healthy leader is replaced because it paused. Pauses come `perDay` times and last exponentially long.
 * The first timeout of the group counts, and `spread` only makes it longer, so this is an upper bound.
 */
export function needlessElections({ perDay, meanSeconds }: { perDay: number; meanSeconds: number }, timeout: number): number {
  return perDay * Math.exp(-timeout / meanSeconds);
}
