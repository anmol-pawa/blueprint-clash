// Refactor Arena scoring (GDD §5.5): tests kept green, goal reached, targeted findings removed, a reviewable diff.
import type { Finding } from "@/lib/review/model";

export interface RefactorAttempt {
  /** The green suite still passes. */
  behaviourGreen: boolean;
  /** The hidden goal tests pass. */
  goalMet: boolean;
  /** Senior Review findings on the legacy code and on the player's code. */
  before: Finding[];
  after: Finding[];
  /** Senior Review rule ids the module targets. */
  targets: string[];
  /** Lines added + removed against the legacy code. */
  diffLines: number;
  par: number;
}

export interface RuleDelta {
  rule: string;
  before: number;
  after: number;
}

export interface RefactorScore {
  stars: 0 | 1 | 2 | 3;
  /** Per targeted rule: how many findings remain. */
  targets: RuleDelta[];
  /** Blocker/major findings the refactor added that legacy did not have (by rule, counted). */
  introduced: RuleDelta[];
  /** Findings of any rule that went away. */
  removedCount: number;
  withinPar: boolean;
  /** One line per missing condition, in the order a reviewer would raise them. Empty at three stars. */
  notes: string[];
}

function countByRule(fs: Finding[], keep: (f: Finding) => boolean = () => true): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of fs) if (keep(f)) m.set(f.rule, (m.get(f.rule) ?? 0) + 1);
  return m;
}

/**
 * Stars: 0 when behaviour changed (that is a rewrite, not a refactor). 1 for green tests and the goal met.
 * 2 adds every targeted finding removed with no new blocker or major finding. 3 adds a diff within par.
 * A goal not met caps the attempt at 0 stars too: the module asked for a specific change.
 */
export function scoreRefactor(a: RefactorAttempt): RefactorScore {
  const before = countByRule(a.before);
  const after = countByRule(a.after);
  const targets = a.targets.map((rule) => ({ rule, before: before.get(rule) ?? 0, after: after.get(rule) ?? 0 }));
  const serious = (f: Finding) => f.severity !== "minor";
  const beforeSerious = countByRule(a.before, serious);
  const introduced = [...countByRule(a.after, serious)]
    .filter(([rule, n]) => n > (beforeSerious.get(rule) ?? 0))
    .map(([rule, n]) => ({ rule, before: beforeSerious.get(rule) ?? 0, after: n }))
    .sort((x, y) => x.rule.localeCompare(y.rule));
  let removedCount = 0;
  for (const [rule, n] of before) removedCount += Math.max(0, n - (after.get(rule) ?? 0));
  const withinPar = a.diffLines <= a.par;

  const notes: string[] = [];
  if (!a.behaviourGreen) notes.push("The green suite went red: behaviour changed, so this is a rewrite, not a refactor.");
  if (!a.goalMet) notes.push("The goal tests fail: the requested structure is not there yet.");
  const left = targets.filter((t) => t.after > 0);
  if (left.length) notes.push(`Targeted findings remain: ${left.map((t) => `${t.rule} ×${t.after}`).join(", ")}.`);
  if (introduced.length) notes.push(`New blocker/major findings: ${introduced.map((t) => `${t.rule} ×${t.after - t.before}`).join(", ")}.`);
  if (!withinPar) notes.push(`The diff is ${a.diffLines} lines against a par of ${a.par}: a reviewer has more to read than the goal needs.`);

  let stars: RefactorScore["stars"] = 0;
  if (a.behaviourGreen && a.goalMet) {
    stars = 1;
    if (left.length === 0 && introduced.length === 0) stars = withinPar ? 3 : 2;
  }
  return { stars, targets, introduced, removedCount, withinPar, notes };
}
