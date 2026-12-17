import type { Finding, ReviewResult } from "@/lib/review";
import { reviewScore } from "@/lib/review/score";
import type { FlowState } from "@/lib/workshop/flow";
import { workshopScore } from "@/lib/workshop/score";
import type { PhaseId } from "@/lib/workshop/types";
import { MOCK_CONFIG, MOCK_STAGES, mockPhases, stageDeadlines, type MockStage } from "./config";
import type { RunSignals } from "./select";
import type { WorkSample } from "./scorecard";

/**
 * Glue between a played Workshop run and the mock's scorecard (GDD §5.9). Pure: the page passes in the flow state, the
 * Senior Review result of the last locked-in snapshot, the board score and the clarify score.
 */

export interface MockEntry {
  id: string;
  title: string;
  hasBank: boolean;
}

/** Workshops a mock can run on (at least two storms), banked ones first, then by title. */
export function eligibleMocks(
  workshops: { id: string; title: string; phases: PhaseId[] }[],
  bankIds: Iterable<string>,
): MockEntry[] {
  const banks = new Set(bankIds);
  return workshops
    .filter((w) => mockPhases(w.phases) !== null)
    .map((w) => ({ id: w.id, title: w.title, hasBank: banks.has(w.id) }))
    .sort((a, b) => Number(b.hasBank) - Number(a.hasBank) || a.title.localeCompare(b.title));
}

/** Which slice of the 90-minute plan the run is in. The brief counts as clarifying: the clock is already running. */
export function currentStage(flow: FlowState, reviewing: boolean): MockStage {
  if (reviewing || flow.stage === "debrief") return "review";
  if (flow.stage === "brief" || flow.stage === "clarify") return "clarify";
  if (flow.stage === "design") return "design";
  const i = flow.phases.indexOf(flow.phase);
  return i <= 0 ? "code" : i === 1 ? "storm1" : "storm2";
}

export interface Pace {
  stage: MockStage;
  /** Minutes from the start at which this stage's budget ends. */
  deadline: number;
  /** Positive when the stage has run past its budget (minutes over, fractional). */
  overBy: number;
  /** Whole minutes left on the 90-minute clock; negative once over time. */
  left: number;
}

/**
 * Pace against the plan. The clock is advisory (GDD §5.9): the run carries on past 90 minutes, and the scorecard says
 * how far over it went, as an interviewer's note would.
 */
export function pace(flow: FlowState, reviewing: boolean, elapsedMs: number): Pace {
  const stage = currentStage(flow, reviewing);
  const deadline = stageDeadlines()[stage];
  const minutes = elapsedMs / 60000;
  return { stage, deadline, overBy: Math.max(0, minutes - deadline), left: Math.ceil(MOCK_CONFIG.totalMinutes - minutes) };
}

export const STAGE_LABEL: Record<MockStage, string> = {
  clarify: "Clarify",
  design: "Design",
  code: "Code",
  storm1: "Storm 1",
  storm2: "Storm 2",
  review: "Review",
};
export { MOCK_STAGES };

/** Probes are chosen from the review of the last locked-in code and from the test outcomes. */
export function runSignals(flow: FlowState, findings: Pick<Finding, "rule" | "severity">[]): RunSignals {
  const score = workshopScore({ flow, parMinutes: MOCK_CONFIG.totalMinutes });
  const base = flow.records[flow.phases[0]].best;
  const baseFailed = !base || base.total === 0 || base.passed < base.total;
  const stormFailed = score.stormOutcomes.some((o) => !o.tests || o.tests.total === 0 || o.tests.passed < o.tests.total);
  return { findings: findings.map((f) => ({ rule: f.rule, severity: f.severity })), baseFailed, stormFailed, meanOcp: score.meanOcp };
}

/** The work-sample half of the scorecard, from the same scoring the Workshop debrief uses. */
export function workSample(flow: FlowState, review: Pick<ReviewResult, "counts"> | null, board: number | null, clarify: number): WorkSample {
  const blocking = review ? review.counts.blocker + review.counts.major : null;
  const revScore = review ? reviewScore(review.counts) : null;
  const s = workshopScore({ flow, parMinutes: MOCK_CONFIG.totalMinutes, boardScore: board, reviewScore: revScore, reviewBlockingFindings: blocking });
  const base = flow.records[flow.phases[0]].best;
  const baseAll = !!base && base.total > 0 && base.passed === base.total;
  const stormsAll = s.stormOutcomes.length > 0 && s.stormOutcomes.every((o) => !!o.tests && o.tests.total > 0 && o.tests.passed === o.tests.total);
  return {
    tests: s.parts.tests,
    baseAllPassed: baseAll,
    storms: s.parts.storms,
    stormsAllPassed: stormsAll,
    meanOcp: s.meanOcp,
    board,
    review: revScore,
    blockingFindings: blocking,
    clarify,
  };
}

/** Minutes past the 90-minute mark when the run ended (0 when it finished in time). */
export function overtimeMinutes(totalElapsedMs: number): number {
  return Math.max(0, Math.round(totalElapsedMs / 60000 - MOCK_CONFIG.totalMinutes));
}
