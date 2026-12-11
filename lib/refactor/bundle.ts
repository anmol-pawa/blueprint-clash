// A Refactor Arena module in the shape the browser needs: serialisable, without the wrong refactors.
// Pure: the server page builds it at build time; the client calls the helpers below.
import type { BrowserJudgeResult } from "@/lib/judge/browser/protocol";
import type { ProjectFile } from "@/lib/judge/types";
import type { WorkshopFile } from "@/lib/workshop/types";
import { parFor } from "./diff";
import type { RefactorPackage } from "./types";

export interface RefactorBundle {
  id: string;
  title: string;
  goal: string;
  concepts: string[];
  targets: string[];
  hints: [string, string, string];
  prompt: string;
  editorial: string;
  legacy: WorkshopFile[];
  reference: WorkshopFile[];
  /** The visible green suite. */
  tests: WorkshopFile[];
  /** The hidden goal suite. */
  goalTests: WorkshopFile[];
  /** 1.5 × the reference diff (lines added + removed). */
  par: number;
  driver: ProjectFile;
}

export function toRefactorBundle(pkg: RefactorPackage, driver: ProjectFile): RefactorBundle {
  const { meta } = pkg;
  return {
    id: meta.id,
    title: meta.title,
    goal: meta.goal,
    concepts: meta.concepts,
    targets: meta.targets,
    hints: meta.hints,
    prompt: pkg.prompt,
    editorial: pkg.editorial,
    legacy: pkg.legacy,
    reference: pkg.reference,
    tests: pkg.tests,
    goalTests: pkg.goal,
    par: parFor(pkg.legacy, pkg.reference),
    driver,
  };
}

/** Flat names, because the browser compiler resolves `#include "payments.h"` relative to the including file: the visible suite is prefixed `tests_`, the hidden goal suite `goal_`. */
export const TESTS_DIR = "tests_";
export const GOAL_PREFIX = "goal_";

/** Read-only files the player sees: the green suite. */
export function visibleSuite(b: RefactorBundle): ProjectFile[] {
  return b.tests.map((f) => ({ path: `${TESTS_DIR}${f.path}`, content: f.content, readOnly: true }));
}

/** Added to the player's files when judging: Run adds only the driver (the visible suite is already in the tree). */
export function runExtras(b: RefactorBundle): ProjectFile[] {
  return [b.driver];
}

/** Submit adds the driver and the hidden goal tests; `splitSubmission` turns that into two programs. */
export function submitExtras(b: RefactorBundle): ProjectFile[] {
  return [b.driver, ...b.goalTests.map((f) => ({ path: `${GOAL_PREFIX}${f.path}`, content: f.content, readOnly: true }))];
}

const isGoal = (f: ProjectFile) => f.readOnly === true && f.path.startsWith(GOAL_PREFIX);
const isVisibleSuite = (f: ProjectFile) => f.readOnly === true && f.path.startsWith(TESTS_DIR);

/**
 * Splits the files of one Submit into the two programs judged separately: the green suite with the player's code,
 * and the goal suite with the player's code. Separate builds matter: goal tests usually do not compile against
 * code that has not reached the goal, and that must not hide whether behaviour is still green.
 * Returns `goal: null` for a Run (no goal files present).
 */
export function splitSubmission(files: ProjectFile[]): { behaviour: ProjectFile[]; goal: ProjectFile[] | null } {
  const hasGoal = files.some(isGoal);
  return {
    behaviour: files.filter((f) => !isGoal(f)),
    goal: hasGoal ? files.filter((f) => !isVisibleSuite(f)) : null,
  };
}

/**
 * One result for the editor's panel: tests of both suites, diagnostics of both builds, and the behaviour verdict
 * unless behaviour is green, in which case the goal verdict (so "Accepted" means both suites passed).
 */
export function mergeSuiteResults(behaviour: BrowserJudgeResult, goal: BrowserJudgeResult): BrowserJudgeResult {
  const verdict = behaviour.verdict !== "accepted" ? behaviour.verdict : goal.verdict;
  const crashed = behaviour.summary.crashed ?? goal.summary.crashed;
  return {
    verdict,
    diagnostics: [...behaviour.diagnostics, ...goal.diagnostics],
    summary: {
      tests: [...behaviour.summary.tests, ...goal.summary.tests],
      passed: behaviour.summary.passed + goal.summary.passed,
      failed: behaviour.summary.failed + goal.summary.failed,
      ...(crashed !== undefined ? { crashed } : {}),
    },
    stdout: [behaviour.stdout, goal.stdout].filter(Boolean).join("\n"),
    timings: { compileMs: behaviour.timings.compileMs + goal.timings.compileMs, runMs: behaviour.timings.runMs + goal.timings.runMs },
  };
}

/** Number of TEST(...) cases in a set of files (a compile error counts every one of them as failed). */
export function testCount(files: WorkshopFile[]): number {
  let n = 0;
  for (const f of files) n += (f.content.match(/^\s*TEST\s*\(/gm) ?? []).length;
  return n;
}

/** The player's own source files: everything that is neither a suite nor the driver. */
export function playerFiles(files: ProjectFile[]): ProjectFile[] {
  return files.filter((f) => !f.readOnly);
}
