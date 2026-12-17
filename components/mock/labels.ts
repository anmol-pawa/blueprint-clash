import type { AnswerGrade } from "@/lib/mock/types";
import type { Outcome } from "@/lib/mock/scorecard";
import type { Level } from "@/lib/workshop/types";

export const LEVEL_LABEL: Record<Level, string> = { SDE2: "SDE II", Senior: "Senior", Staff: "Staff" };

export const GRADE_STYLE: Record<AnswerGrade, { label: string; cls: string }> = {
  strong: { label: "Strong", cls: "bg-emerald-700" },
  ok: { label: "OK", cls: "bg-sky-700" },
  weak: { label: "Weak", cls: "bg-amber-700" },
  "red-flag": { label: "Red flag", cls: "bg-red-700" },
};

export const OUTCOME_COLOR: Record<Outcome, string> = {
  "Strong Hire": "#34d399",
  Hire: "#7dd3fc",
  "Lean Hire": "#fbbf24",
  "Lean No Hire": "#fb923c",
  "No Hire": "#f87171",
};
