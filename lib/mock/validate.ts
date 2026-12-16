import type { ReviewQuestion } from "./types";

export const MAX_OPTION_CHARS = 130;
/** The strong option may be at most this many times the length of the longest other option. */
export const LENGTH_TELL = 1.5;

/** Structural problems with a question (empty when it is well formed). Run over every bank by the tests. */
export function questionProblems(q: ReviewQuestion): string[] {
  const out: string[] = [];
  const strong = q.options.filter((o) => o.grade === "strong").length;
  if (strong !== 1) out.push(`${q.id}: needs exactly one strong option, has ${strong}`);
  if (!q.options.some((o) => o.grade === "weak" || o.grade === "red-flag")) out.push(`${q.id}: needs a weak or red-flag option`);
  if (q.options.length < 3 || q.options.length > 4) out.push(`${q.id}: needs 3 or 4 options`);
  if (new Set(q.options.map((o) => o.text)).size !== q.options.length) out.push(`${q.id}: duplicate option text`);
  for (const o of q.options) {
    if (!o.why.trim()) out.push(`${q.id}: option without a why`);
    if (o.text.length > MAX_OPTION_CHARS) out.push(`${q.id}: option longer than ${MAX_OPTION_CHARS} characters`);
  }
  const best = q.options.find((o) => o.grade === "strong");
  if (best && !best.detail?.trim()) out.push(`${q.id}: the strong option needs a detail for the debrief`);
  const longestOther = Math.max(0, ...q.options.filter((o) => o !== best).map((o) => o.text.length));
  if (best && best.text.length > LENGTH_TELL * longestOther) out.push(`${q.id}: the strong option is much longer than the others`);
  return out;
}

/** Evidence patterns that do not match the reference (empty when every claim holds). */
export function evidenceProblems(q: ReviewQuestion, reference: { path: string; content: string }[]): string[] {
  const out: string[] = [];
  for (const e of q.evidence ?? []) {
    const file = reference.find((f) => f.path === e.file || f.path.endsWith(`/${e.file}`));
    if (!file) out.push(`${q.id}: reference has no ${e.file}`);
    else if (!new RegExp(e.pattern).test(file.content)) out.push(`${q.id}: ${e.file} does not match /${e.pattern}/`);
  }
  return out;
}
