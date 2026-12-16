import type { Level } from "@/lib/workshop/types";

/** What a machine-coding round is graded on (GDD §5.9). */
export type MockDimension = "design" | "extensibility" | "codeQuality" | "testing" | "communication";
export const DIMENSIONS: MockDimension[] = ["design", "extensibility", "codeQuality", "testing", "communication"];
export const DIMENSION_LABEL: Record<MockDimension, string> = {
  design: "Design quality",
  extensibility: "Extensibility",
  codeQuality: "Code quality",
  testing: "Testing & correctness",
  communication: "Communication",
};

/**
 * How an answer would land with a real interviewer.
 * strong: what a hire at the question's level says (names the trade-off and the deciding factor).
 * ok: correct but shallow, or right idea with the wrong reason.
 * weak: vague, or a fix that does not address the question.
 * red-flag: wrong, or something an interviewer writes down as a concern (blames the requirements, "it can't happen").
 */
export type AnswerGrade = "strong" | "ok" | "weak" | "red-flag";
export const GRADE_VALUE: Record<AnswerGrade, number> = { strong: 1, ok: 0.6, weak: 0.25, "red-flag": 0 };

export interface ReviewOption {
  /** What the candidate says, as picked in the conversation. Kept short (at most 130 characters) and comparable in
   * length with the other options, so the strong answer cannot be spotted by its length. */
  text: string;
  /** The full answer, shown in the debrief. Required on the strong option ("what a strong candidate said"). */
  detail?: string;
  grade: AnswerGrade;
  /** Shown in the debrief: why the answer lands the way it does. */
  why: string;
}

/** What in the player's run makes an interviewer ask this. Workshop questions are always eligible. */
export type ProbeTrigger =
  | { kind: "always" }
  /** Any Senior Review finding with one of these rule ids. */
  | { kind: "finding"; rules: string[] }
  /** A storm phase whose best submission did not pass every test. */
  | { kind: "storm-failed" }
  /** Mean OCP below the three-star bar (0.7): the storms were absorbed by editing old code. */
  | { kind: "low-ocp" }
  /** The base phase's best submission did not pass every hidden test. */
  | { kind: "base-failed" };

/** A claim the question makes about the reference design, checked by a test so the conversation cannot drift from the code. */
export interface Evidence {
  /** Reference file name (as in `reference/`). */
  file: string;
  /** Regular-expression source that must match somewhere in that file. */
  pattern: string;
}

export interface ReviewQuestion {
  id: string;
  /** The interviewer's words. */
  prompt: string;
  dimension: MockDimension;
  level: Level;
  trigger: ProbeTrigger;
  /** Exactly one strong option and at least one weak or red-flag option; 3 or 4 options in all. */
  options: ReviewOption[];
  /** Workshop questions only: what the reference must contain for the question to be fair. */
  evidence?: Evidence[];
}

/** A workshop's own review questions (about its reference design). */
export interface ReviewBank {
  workshopId: string;
  questions: ReviewQuestion[];
}

export interface ReviewAnswer {
  questionId: string;
  /** Index into the question's `options` as authored (the UI shuffles for display only). */
  option: number;
}
