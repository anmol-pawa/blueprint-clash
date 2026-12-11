import { describe, expect, it } from "vitest";
import { REFACTOR_REGISTRY } from "@/content/refactor/registry";
import type { BrowserJudgeResult } from "@/lib/judge/browser/protocol";
import { DRIVER } from "@/lib/judge/native";
import { diffFiles, mergeSuiteResults, playerFiles, runExtras, splitSubmission, submitExtras, testCount, toRefactorBundle, visibleSuite } from "@/lib/refactor";
import { listRefactors, loadRefactor } from "@/lib/refactor/load";

async function bundle() {
  return toRefactorBundle(await loadRefactor("payment-switch", undefined, REFACTOR_REGISTRY["payment-switch"]), DRIVER);
}

const result = (over: Partial<BrowserJudgeResult>): BrowserJudgeResult => ({
  verdict: "accepted",
  diagnostics: [],
  summary: { tests: [], passed: 0, failed: 0 },
  stdout: "",
  timings: { compileMs: 1, runMs: 1 },
  ...over,
});

describe("refactor registry", () => {
  it("lists every module on disk", async () => {
    expect(Object.keys(REFACTOR_REGISTRY).sort()).toEqual(await listRefactors());
  });

  it("builds a playable bundle for every module (legacy files editable, suites present, par above zero)", async () => {
    for (const id of await listRefactors()) {
      const b = toRefactorBundle(await loadRefactor(id, undefined, REFACTOR_REGISTRY[id]), DRIVER);
      expect(b.legacy.length, id).toBeGreaterThan(0);
      expect(testCount(visibleSuite(b)), id).toBeGreaterThanOrEqual(5);
      expect(b.par, id).toBeGreaterThan(0);
    }
  });
});

describe("refactor bundle", () => {
  it("carries no wrong refactors and a par from the reference diff", async () => {
    const b = await bundle();
    expect(b).not.toHaveProperty("wrong");
    expect(b.par).toBe(Math.ceil(diffFiles(b.legacy, b.reference).total * 1.5));
    expect(b.legacy.map((f) => f.path)).toEqual(["payments.h"]);
    expect(testCount(b.tests)).toBe(7);
    expect(testCount(b.goalTests)).toBe(5);
  });

  it("shows the green suite read-only at a flat path so its includes resolve", async () => {
    const b = await bundle();
    const v = visibleSuite(b);
    expect(v.map((f) => f.path)).toEqual(["tests_behaviour.cpp"]);
    expect(v.every((f) => f.readOnly && !f.path.includes("/"))).toBe(true);
  });

  it("splits a Submit into a behaviour build and a goal build", async () => {
    const b = await bundle();
    const mine = b.legacy.map((f) => ({ ...f }));
    const all = [...visibleSuite(b), ...mine, ...submitExtras(b)];
    const { behaviour, goal } = splitSubmission(all);
    expect(behaviour.map((f) => f.path).sort()).toEqual(["driver.cpp", "payments.h", "tests_behaviour.cpp"]);
    expect(goal!.map((f) => f.path).sort()).toEqual(["driver.cpp", "goal_goal.cpp", "payments.h"]);
    expect(playerFiles(all).map((f) => f.path)).toEqual(["payments.h"]);
  });

  it("treats a Run as behaviour only, and never mistakes a player's file for a suite", async () => {
    const b = await bundle();
    const mine = [{ path: "goal_notes.h", content: "" }, { path: "tests_helpers.h", content: "" }, ...b.legacy];
    const { behaviour, goal } = splitSubmission([...visibleSuite(b), ...mine, ...runExtras(b)]);
    expect(goal).toBeNull();
    expect(behaviour).toHaveLength(mine.length + 2);
    const sub = splitSubmission([...visibleSuite(b), ...mine, ...submitExtras(b)]);
    expect(sub.goal!.map((f) => f.path)).toEqual(expect.arrayContaining(["goal_notes.h", "tests_helpers.h"]));
  });
});

describe("merging the two suites", () => {
  const t = (suite: string, status: "pass" | "fail") => ({ suite, name: "x", status, ms: 0, failures: [] });
  it("reports the behaviour verdict when behaviour is red", () => {
    const m = mergeSuiteResults(result({ verdict: "wrong_behaviour", summary: { tests: [t("Card", "fail")], passed: 0, failed: 1 } }), result({ verdict: "accepted", summary: { tests: [t("Goal", "pass")], passed: 1, failed: 0 } }));
    expect(m.verdict).toBe("wrong_behaviour");
    expect(m.summary).toEqual({ tests: [t("Card", "fail"), t("Goal", "pass")], passed: 1, failed: 1 });
  });
  it("reports the goal verdict when behaviour is green, and keeps both builds' diagnostics", () => {
    const d = { file: "goal_goal.cpp", line: 3, col: 1, severity: "error" as const, message: "no PaymentMethod" };
    const m = mergeSuiteResults(result({ summary: { tests: [t("Card", "pass")], passed: 1, failed: 0 } }), result({ verdict: "compile_error", diagnostics: [d] }));
    expect(m.verdict).toBe("compile_error");
    expect(m.diagnostics).toEqual([d]);
    expect(m.timings).toEqual({ compileMs: 2, runMs: 2 });
  });
  it("is accepted only when both suites are", () => {
    expect(mergeSuiteResults(result({}), result({})).verdict).toBe("accepted");
  });
});
