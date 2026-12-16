import type { PhaseResult } from "@/lib/workshop/flow";
import type { PhaseId } from "@/lib/workshop/types";

/**
 * Interview mode for the machine-coding mock (GDD §5.9). 90 minutes, split the way a real round runs: a few minutes to
 * clarify, a sketch, most of the time coding, two short change requests and a review conversation at the end.
 */
export const MOCK_CONFIG = {
  totalMinutes: 90,
  budgets: { clarify: 5, design: 10, code: 45, storm1: 10, storm2: 10, review: 10 },
  storms: 2,
  questions: 5,
  /** At most this many questions are probes chosen from the player's weak spots; the rest are about the problem. */
  maxProbes: 2,
  hints: false,
} as const;

export type MockStage = keyof typeof MOCK_CONFIG.budgets;
export const MOCK_STAGES = Object.keys(MOCK_CONFIG.budgets) as MockStage[];

/** The phases a mock plays (base + first two storms), or null when the workshop has fewer than two storms. */
export function mockPhases(phases: PhaseId[]): PhaseId[] | null {
  if (phases[0] !== "base" || phases.length < 1 + MOCK_CONFIG.storms) return null;
  return phases.slice(0, 1 + MOCK_CONFIG.storms);
}

/** Minutes from the start at which each stage's budget runs out (cumulative), for the clock's milestones. */
export function stageDeadlines(): Record<MockStage, number> {
  let t = 0;
  const out = {} as Record<MockStage, number>;
  for (const s of MOCK_STAGES) {
    t += MOCK_CONFIG.budgets[s];
    out[s] = t;
  }
  return out;
}

/** In Interview mode the player sees counts only: no test names, no messages, as with a real hidden suite. */
export function hiddenSummary(r: PhaseResult): string {
  if (r.total === 0) return "No hidden tests ran (does it compile?)";
  if (r.passed === r.total) return `All ${r.total} hidden tests pass`;
  return `${r.passed} of ${r.total} hidden tests pass`;
}

/** Remaining whole minutes on the 90-minute clock (never negative). */
export function minutesLeft(startedAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil(MOCK_CONFIG.totalMinutes - (nowMs - startedAtMs) / 60000));
}
