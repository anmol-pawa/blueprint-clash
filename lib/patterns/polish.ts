// Rust on Patternlings (GDD §6): each one is an SRS card, reviewed by recognising the problem it solves in a design duel.
import type { SrsCard } from "@/lib/save/schema";
import { recordAnswer, rustLevel } from "@/lib/srs";
import { DESIGN_PROBLEMS, problemById, type DesignProblem } from "./chart";

export const duelCardId = (patternlingId: string): string => `duel:${patternlingId}`;

/**
 * Records a duel's FIRST pick; later picks are guesses narrowed by the feedback, so they prove nothing. A best fit counts
 * as remembered, but only when its card is new or due: replaying one duel ten times must not stretch the interval.
 * Any other first pick is a miss for every Patternling that would have fitted. Mutates `srs`; call inside `updateSave`.
 */
export function recordDuel(srs: Record<string, SrsCard>, problemId: string, firstPick: string, now: number): void {
  const problem = problemById(problemId);
  if (!problem) throw new Error(`unknown design problem ${problemId}`);
  if (!problem.best.includes(firstPick)) {
    for (const id of problem.best) recordAnswer(srs, duelCardId(id), false, now);
    return;
  }
  const id = duelCardId(firstPick);
  if (!srs[id] || srs[id].due <= now) recordAnswer(srs, id, true, now);
}

/** Overdue cards rust like any other. A missed one is rusty until the next right first pick: a miss must not look like a polish. */
export function patternlingRust(srs: Readonly<Record<string, SrsCard>>, id: string, now: number): 0 | 1 | 2 {
  const card = srs[duelCardId(id)];
  return card && card.reps === 0 ? 2 : rustLevel(card, now);
}

/** Rusting members of the party, the most overdue first. */
export function rustyPatternlings(srs: Readonly<Record<string, SrsCard>>, owned: readonly string[], now: number): string[] {
  return owned.filter((id) => patternlingRust(srs, id, now) > 0).sort((a, b) => srs[duelCardId(a)].due - srs[duelCardId(b)].due);
}

/** A design problem that polishes the most overdue rusty Patternling; null when none is rusty, or all were missed minutes ago. */
export function polishProblem(srs: Readonly<Record<string, SrsCard>>, owned: readonly string[], now: number): DesignProblem | null {
  for (const id of rustyPatternlings(srs, owned, now)) {
    const p = DESIGN_PROBLEMS.find((x) => x.best.includes(id));
    if (p && srs[duelCardId(id)].due <= now) return p;
  }
  return null;
}
