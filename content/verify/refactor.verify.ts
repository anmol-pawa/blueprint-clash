import { describe, expect, it } from "vitest";
import { listRefactors, loadRefactor } from "@/lib/refactor/load";
import { failedTests, judgeRefactor } from "@/lib/refactor/verify";
import { parFor, diffFiles, scoreRefactor, validateRefactor, type RefactorPackage } from "@/lib/refactor";
import { reviewFiles } from "@/lib/review";

const ids = await listRefactors();

describe.each(ids)("refactor/%s", (id) => {
  let pkg: RefactorPackage;
  it("loads and is structurally valid", async () => {
    pkg = await loadRefactor(id);
    expect(pkg.meta.id).toBe(id);
    expect(validateRefactor(pkg)).toEqual([]);
  });

  it("legacy passes the green suite and fails the goal tests", async () => {
    const behaviour = await judgeRefactor(pkg, pkg.legacy, "behaviour");
    expect(behaviour.verdict, `${JSON.stringify(behaviour.diagnostics.slice(0, 3))} ${failedTests(behaviour).join(",")}`).toBe("accepted");
    expect((await judgeRefactor(pkg, pkg.legacy, "goal")).verdict).not.toBe("accepted");
  });

  it("legacy triggers every targeted Senior Review rule", () => {
    const rules = new Set(reviewFiles(pkg.legacy).findings.map((f) => f.rule));
    for (const t of pkg.meta.targets) expect(rules, t).toContain(t);
  });

  it("the reference passes both suites", async () => {
    for (const suite of ["behaviour", "goal"] as const) {
      const r = await judgeRefactor(pkg, pkg.reference, suite);
      expect(r.verdict, `${suite}: ${JSON.stringify(r.diagnostics.slice(0, 3))} ${failedTests(r).join(",")}`).toBe("accepted");
    }
  });

  it("the reference is review-clean and scores three stars", () => {
    const after = reviewFiles(pkg.reference).findings;
    expect(after.filter((f) => f.severity !== "minor").map((f) => `${f.rule}@${f.file}:${f.line}`)).toEqual([]);
    const score = scoreRefactor({
      behaviourGreen: true,
      goalMet: true,
      before: reviewFiles(pkg.legacy).findings,
      after,
      targets: pkg.meta.targets,
      diffLines: diffFiles(pkg.legacy, pkg.reference).total,
      par: parFor(pkg.legacy, pkg.reference),
    });
    expect(score.notes).toEqual([]);
    expect(score.stars).toBe(3);
  });

  it("every wrong refactor is rejected by the documented suite", async () => {
    for (const w of pkg.meta.wrong) {
      if (w.fails === "goal") {
        const kept = await judgeRefactor(pkg, pkg.wrong[w.dir], "behaviour");
        expect(kept.verdict, `wrong/${w.dir} keeps behaviour: ${failedTests(kept).join(",")}`).toBe("accepted");
      }
      const r = await judgeRefactor(pkg, pkg.wrong[w.dir], w.fails);
      expect(r.verdict, `wrong/${w.dir} must compile`).not.toBe("compile_error");
      expect(r.verdict, `wrong/${w.dir} must be rejected`).not.toBe("accepted");
      for (const t of w.failingTests) expect(failedTests(r), `wrong/${w.dir}`).toContain(t);
    }
  });
});
