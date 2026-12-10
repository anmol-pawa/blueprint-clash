import { describe, expect, it } from "vitest";
import { diffFiles, diffText, lcsLength, parFor, PAR_SLACK, scoreRefactor, significantLines, validateRefactor, type RefactorAttempt, type RefactorPackage } from "@/lib/refactor";
import type { Finding } from "@/lib/review/model";

const f = (rule: string, severity: Finding["severity"] = "major"): Finding => ({ rule, severity, file: "a.h", line: 1, message: "", fix: "", lesson: "" }) as Finding;

describe("refactor diff", () => {
  it("ignores trailing whitespace, CRLF and blank lines", () => {
    expect(significantLines("a  \r\n\r\n  b\n\n")).toEqual(["a", "  b"]);
    expect(diffText("int x;\n\nint y;\n", "int x;   \r\nint y;").total).toBe(0);
  });

  it("LCS length matches small hand cases", () => {
    expect(lcsLength([], ["a"])).toBe(0);
    expect(lcsLength(["a", "b", "c", "d"], ["a", "c", "d", "b"])).toBe(3);
    expect(lcsLength(["x", "y"], ["y", "x"])).toBe(1);
  });

  it("an edited line is one removal plus one addition; a moved line costs two", () => {
    expect(diffText("a\nb\nc", "a\nB\nc")).toEqual({ added: 1, removed: 1, total: 2 });
    expect(diffText("a\nb\nc", "b\nc\na")).toEqual({ added: 1, removed: 1, total: 2 });
  });

  it("counts new and deleted files in full", () => {
    const before = [{ path: "a.h", content: "1\n2\n3" }];
    const after = [
      { path: "a.h", content: "1\n2\n3" },
      { path: "b.h", content: "x\ny" },
    ];
    expect(diffFiles(before, after)).toEqual({ added: 2, removed: 0, total: 2 });
    expect(diffFiles(after, before)).toEqual({ added: 0, removed: 2, total: 2 });
  });

  it("par is the reference diff with slack, rounded up", () => {
    const legacy = [{ path: "a.h", content: "a\nb\nc" }];
    const ref = [{ path: "a.h", content: "a\nB\nc" }];
    expect(parFor(legacy, ref)).toBe(Math.ceil(2 * PAR_SLACK));
  });
});

describe("refactor scoring", () => {
  const base: RefactorAttempt = {
    behaviourGreen: true,
    goalMet: true,
    before: [f("type-tag-switch"), f("type-tag-switch"), f("magic-number", "minor")],
    after: [],
    targets: ["type-tag-switch"],
    diffLines: 100,
    par: 150,
  };

  it("three stars: green, goal met, targets gone, within par", () => {
    const s = scoreRefactor(base);
    expect(s.stars).toBe(3);
    expect(s.notes).toEqual([]);
    expect(s.removedCount).toBe(3);
    expect(s.targets).toEqual([{ rule: "type-tag-switch", before: 2, after: 0 }]);
  });

  it("a red suite is zero stars whatever else is true", () => {
    const s = scoreRefactor({ ...base, behaviourGreen: false });
    expect(s.stars).toBe(0);
    expect(s.notes[0]).toMatch(/rewrite/);
  });

  it("a missed goal is zero stars", () => {
    expect(scoreRefactor({ ...base, goalMet: false }).stars).toBe(0);
  });

  it("a remaining target caps at one star and says which", () => {
    const s = scoreRefactor({ ...base, after: [f("type-tag-switch")] });
    expect(s.stars).toBe(1);
    expect(s.notes.join(" ")).toMatch(/type-tag-switch ×1/);
  });

  it("a new serious finding caps at one star; new minors do not", () => {
    const worse = scoreRefactor({ ...base, after: [f("raw-new", "blocker")] });
    expect(worse.stars).toBe(1);
    expect(worse.introduced).toEqual([{ rule: "raw-new", before: 0, after: 1 }]);
    expect(scoreRefactor({ ...base, after: [f("magic-number", "minor"), f("magic-number", "minor")] }).stars).toBe(3);
  });

  it("an existing serious finding that did not grow is not 'introduced'", () => {
    const s = scoreRefactor({ ...base, before: [...base.before, f("god-class")], after: [f("god-class")] });
    expect(s.introduced).toEqual([]);
    expect(s.stars).toBe(3);
  });

  it("over par is two stars with a note", () => {
    const s = scoreRefactor({ ...base, diffLines: 151 });
    expect(s.stars).toBe(2);
    expect(s.withinPar).toBe(false);
    expect(s.notes.join(" ")).toMatch(/151 lines against a par of 150/);
  });
});

describe("refactor validation", () => {
  const file = (path: string, content: string) => ({ path, content });
  const tests = (n: number, suite = "S") => [file("t.cpp", Array.from({ length: n }, (_, i) => `TEST(${suite}, T${i}) {}`).join("\n"))];
  const good: RefactorPackage = {
    meta: {
      id: "x",
      title: "X",
      goal: "do it",
      concepts: ["c"],
      targets: ["type-tag-switch"],
      hints: ["a", "b", "c"],
      wrong: [
        { dir: "w1", fails: "behaviour", failingTests: ["S.T0"], reason: "r" },
        { dir: "w2", fails: "goal", failingTests: ["G.T1"], reason: "r" },
      ],
    },
    prompt: "p",
    editorial: "e",
    legacy: [file("m.h", "x")],
    reference: [file("m.h", "y")],
    tests: tests(5),
    goal: tests(3, "G"),
    wrong: { w1: [file("m.h", "z")], w2: [file("m.h", "z")] },
  };

  it("accepts a complete package", () => {
    expect(validateRefactor(good)).toEqual([]);
  });

  it("reports missing suites, renamed files, unknown cited tests and a missing goal-wrong", () => {
    const bad: RefactorPackage = {
      ...good,
      reference: [file("other.h", "TODO")],
      tests: tests(4),
      goal: tests(2, "G"),
      meta: { ...good.meta, targets: [], wrong: [{ dir: "w1", fails: "behaviour", failingTests: ["S.Nope"], reason: "" }] },
    };
    const errs = validateRefactor(bad).join("\n");
    for (const m of ["keep legacy's file names", "TODO", "only 4 behaviour", "only 2 goal", "no targeted", "at least 2 wrong", "misses the goal", "unknown behaviour test S.Nope", "w1 has no reason"]) {
      expect(errs).toContain(m);
    }
  });
});
