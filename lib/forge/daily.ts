// The one estimation of the Daily Review (GDD §6). Estimates are spaced like cards, under ids of their own in the SRS map.
import { DAY_MS, lastAnsweredAt } from "@/lib/srs";
import type { SrsCard } from "@/lib/save/schema";
import { solveAll, variant } from "./engine";
import type { Scenario, Step, Values } from "./types";

const PREFIX = "forge:";

export interface DailyEstimate {
  /** SRS id, `forge:<scenario>.<step>`. */
  id: string;
  scenario: Scenario;
  step: Step;
  /** Position of the step in its scenario. */
  index: number;
  /** Givens and every solved step, in this day's numbers. */
  values: Values;
}

/** Calendar day in the player's time zone; `offsetMinutes` is `Date.getTimezoneOffset()` (positive west of UTC). */
export function dayNumber(at: number, offsetMinutes: number): number {
  return Math.floor((at - offsetMinutes * 60_000) / DAY_MS);
}

/** True once an estimate has been answered on the same calendar day. */
export function estimatedToday(srs: Readonly<Record<string, SrsCard>>, now: number, offsetMinutes: number): boolean {
  const today = dayNumber(now, offsetMinutes);
  return Object.entries(srs).some(([id, c]) => id.startsWith(PREFIX) && dayNumber(lastAnsweredAt(c), offsetMinutes) === today);
}

/**
 * Today's estimate: the most overdue one, else the next unseen (every scenario's first step before any second step, so
 * days alternate topics), else the one due soonest. Its numbers depend on the day only, so a reload does not change them.
 */
export function dailyEstimate(scenarios: readonly Scenario[], srs: Readonly<Record<string, SrsCard>>, now: number, offsetMinutes: number): DailyEstimate {
  const all = scenarios
    .flatMap((scenario) => scenario.steps.map((step, index) => ({ id: `${PREFIX}${scenario.id}.${step.key}`, scenario, step, index })))
    .sort((a, b) => a.index - b.index);
  const seen = all.filter((e) => srs[e.id]).sort((a, b) => srs[a.id].due - srs[b.id].due);
  const pick = seen.find((e) => srs[e.id].due <= now) ?? all.find((e) => !srs[e.id]) ?? seen[0];
  return { ...pick, values: solveAll(pick.scenario, variant(pick.scenario, dayNumber(now, offsetMinutes))) };
}
