// Pure Refactor Arena logic, safe for the app bundle (no Node imports).
export type { RefactorMeta, RefactorPackage, WrongRefactor } from "./types";
export { diffFiles, diffText, lcsLength, parFor, PAR_SLACK, significantLines, type DiffSize } from "./diff";
export { scoreRefactor, type RefactorAttempt, type RefactorScore, type RuleDelta } from "./score";
export { validateRefactor } from "./validate";
export { GOAL_PREFIX, mergeSuiteResults, playerFiles, runExtras, splitSubmission, submitExtras, testCount, TESTS_DIR, toRefactorBundle, visibleSuite, type RefactorBundle } from "./bundle";
