// The Daily Review's question on a past design (GDD §6): one interviewer question about a Workshop problem the player has passed.
import type { SrsCard, WorkshopRecord } from "@/lib/save/schema";
import { answeredToday, dailyPick, dayNumber } from "@/lib/srs/daily";
import { LEVEL_RANK } from "./select";
import type { ReviewBank, ReviewOption, ReviewQuestion } from "./types";

const PREFIX = "review:";

export interface DailyQuestion {
  /** SRS id: `review:<workshop>.<question>`, or `review:general.<question>` for the shared pool. */
  id: string;
  /** The past problem the question is asked about. */
  workshopId: string;
  question: ReviewQuestion;
}

/** Workshops whose base round was locked in with every hidden test passing. */
export function passedWorkshops(records: Readonly<Record<string, WorkshopRecord>>): string[] {
  return Object.keys(records).filter((id) => records[id].bestPhase >= 0);
}

export const questionedToday = (srs: Readonly<Record<string, SrsCard>>, now: number, offsetMinutes: number): boolean => answeredToday(srs, PREFIX, now, offsetMinutes);

/**
 * Today's question, spaced like a card. New questions come easiest first and alternate between the passed problems.
 * Problems without a bank of their own share the general `always` questions; which one is named changes daily.
 * Null when nothing has been passed yet.
 */
export function dailyQuestion(
  passed: readonly string[],
  banks: Readonly<Record<string, ReviewBank>>,
  generic: readonly ReviewQuestion[],
  srs: Readonly<Record<string, SrsCard>>,
  now: number,
  offsetMinutes: number,
): DailyQuestion | null {
  const byLevel = (qs: readonly ReviewQuestion[]) => [...qs].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
  const pools = passed
    .filter((id) => banks[id])
    .map((workshopId) => byLevel(banks[workshopId].questions).map((question, index) => ({ id: `${PREFIX}${workshopId}.${question.id}`, workshopId, question, index })));
  const unbanked = passed.filter((id) => !banks[id]);
  if (unbanked.length > 0) {
    const workshopId = unbanked[dayNumber(now, offsetMinutes) % unbanked.length];
    pools.push(byLevel(generic.filter((q) => q.trigger.kind === "always")).map((question, index) => ({ id: `${PREFIX}general.${question.id}`, workshopId, question, index })));
  }
  const pick = dailyPick(
    pools.flat().sort((a, b) => a.index - b.index),
    srs,
    now,
  );
  return pick && { id: pick.id, workshopId: pick.workshopId, question: pick.question };
}

/** Only the strong answer counts as remembered: "ok" is what gets a candidate a follow-up, not a hire. */
export const isRemembered = (o: ReviewOption): boolean => o.grade === "strong";
