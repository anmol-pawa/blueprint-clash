import type { Level } from "@/lib/workshop/types";
import { LEVEL_RANK } from "./select";
import { DIMENSIONS, GRADE_VALUE, type AnswerGrade, type MockDimension, type ReviewAnswer, type ReviewQuestion } from "./types";

export type Outcome = "Strong Hire" | "Hire" | "Lean Hire" | "Lean No Hire" | "No Hire";
export const OUTCOMES: Outcome[] = ["Strong Hire", "Hire", "Lean Hire", "Lean No Hire", "No Hire"];

/** What the work sample produced, all 0..1 except where noted. Taken from `workshopScore` and `clarifyScore`. */
export interface WorkSample {
  /** Share of base hidden tests passing. */
  tests: number;
  baseAllPassed: boolean;
  /** The Workshop's storm part (tests and OCP averaged over storms). */
  storms: number;
  stormsAllPassed: boolean;
  meanOcp: number | null;
  /** Design Board rubric score; null when the board was skipped. */
  board: number | null;
  /** Senior Review score; null when review has not run. */
  review: number | null;
  /** Blocker + major findings; null when review has not run. */
  blockingFindings: number | null;
  clarify: number;
}

export interface MockInput {
  target: Level;
  asked: ReviewQuestion[];
  answers: ReviewAnswer[];
  work: WorkSample;
}

export interface AnsweredQuestion {
  question: ReviewQuestion;
  grade: AnswerGrade | null;
  /** What a strong candidate said, when the player's answer was not it. */
  strongAnswer: string | null;
}

export interface Scorecard {
  dimensions: Record<MockDimension, number | null>;
  overall: number;
  outcome: Outcome;
  /** Highest level whose signals the run showed, or null when not even SDE II. */
  levelShown: Level | null;
  /** The level the outcome is about: the target, or one below it when the signals fell short (a down-level). */
  downLevelled: boolean;
  /** Plain reasons for caps applied to the outcome. */
  caps: string[];
  answered: AnsweredQuestion[];
}

/** Share of the dimension score that comes from the work sample; the rest from the conversation. */
export const WORK_SHARE = 0.6;

const mean = (xs: number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length);

export function gradeOf(q: ReviewQuestion, answers: ReviewAnswer[]): AnswerGrade | null {
  const a = answers.find((x) => x.questionId === q.id);
  return a && q.options[a.option] ? q.options[a.option].grade : null;
}

function blend(work: number | null, talk: number | null): number | null {
  if (work === null) return talk;
  if (talk === null) return work;
  return WORK_SHARE * work + (1 - WORK_SHARE) * talk;
}

function outcomeFor(score: number): Outcome {
  if (score >= 0.85) return "Strong Hire";
  if (score >= 0.7) return "Hire";
  if (score >= 0.55) return "Lean Hire";
  if (score >= 0.4) return "Lean No Hire";
  return "No Hire";
}

const capAt = (o: Outcome, cap: Outcome): Outcome => (OUTCOMES.indexOf(o) < OUTCOMES.indexOf(cap) ? cap : o);

/**
 * The machine-coding scorecard (GDD §5.9). Each dimension blends the work sample (60 %) with the review conversation
 * (40 %): an interviewer reads the code first and uses the conversation to confirm or rescue the read.
 *   design: board rubric (or the review score without a board) + design answers
 *   extensibility: storms + extensibility answers
 *   code quality: Senior Review + code-quality answers
 *   testing: base hidden tests + testing answers
 *   communication: clarifying questions + every answer (the conversation itself is the communication sample)
 * Caps mirror how debriefs go: code that does not run is not a hire, and a run that does not show the target level's
 * signals is at best a Lean Hire at that level (a down-level).
 */
export function mockScorecard(input: MockInput): Scorecard {
  const { work, asked, answers, target } = input;
  const answered: AnsweredQuestion[] = asked.map((q) => {
    const grade = gradeOf(q, answers);
    const strong = q.options.find((o) => o.grade === "strong");
    return { question: q, grade, strongAnswer: grade === "strong" || !strong ? null : (strong.detail ?? strong.text) };
  });
  // An unanswered question counts as a red flag: in a real room, silence is an answer.
  const value = (a: AnsweredQuestion) => GRADE_VALUE[a.grade ?? "red-flag"];
  const talk = (d: MockDimension) => mean(answered.filter((a) => a.question.dimension === d).map(value));
  const allTalk = mean(answered.map(value));

  const dimensions: Record<MockDimension, number | null> = {
    design: blend(work.board ?? work.review, talk("design")),
    extensibility: blend(work.storms, talk("extensibility")),
    codeQuality: blend(work.review, talk("codeQuality")),
    testing: blend(work.tests, talk("testing")),
    communication: blend(work.clarify, allTalk),
  };
  const overall = mean(DIMENSIONS.map((d) => dimensions[d]).filter((x): x is number => x !== null)) ?? 0;

  const atLevel = (lvl: Level) => answered.filter((a) => a.question.level === lvl);
  const noMisses = (lvl: Level) => atLevel(lvl).every((a) => a.grade === "strong" || a.grade === "ok");
  const anyStrong = (lvl: Level) => atLevel(lvl).some((a) => a.grade === "strong");
  const sde2 = work.baseAllPassed && (dimensions.design ?? 0) >= 0.6 && noMisses("SDE2");
  const senior = sde2 && work.stormsAllPassed && (work.meanOcp ?? 0) >= 0.7 && anyStrong("Senior") && noMisses("Senior");
  const staff = senior && work.blockingFindings === 0 && anyStrong("Staff") && noMisses("Staff");
  const levelShown: Level | null = staff ? "Staff" : senior ? "Senior" : sde2 ? "SDE2" : null;

  let outcome = outcomeFor(overall);
  const caps: string[] = [];
  if (work.tests < 0.5) {
    const capped = capAt(outcome, "Lean No Hire");
    if (capped !== outcome) caps.push("Fewer than half of the base hidden tests pass: code that does not work is rarely a hire, however clean.");
    outcome = capped;
  }
  const downLevelled = levelShown === null || LEVEL_RANK[levelShown] < LEVEL_RANK[target];
  if (downLevelled) {
    const capped = capAt(outcome, "Lean Hire");
    if (capped !== outcome) caps.push(`The run did not show every ${target} signal, so the panel would not hire at ${target}.`);
    outcome = capped;
  }
  return { dimensions, overall, outcome, levelShown, downLevelled, caps, answered };
}

/** What each level needs, for the scorecard's legend. */
export const LEVEL_SIGNALS: Record<Level, string> = {
  SDE2: "All base hidden tests pass, a sound design (60 % or more) and no weak answers at SDE II.",
  Senior: "SDE II, plus both storms survive with OCP of 0.7 or more, and a strong Senior answer with no weak ones.",
  Staff: "Senior, plus no blocker or major review finding and a strong Staff answer with no weak ones.",
};
