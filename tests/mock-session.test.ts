import { describe, expect, it } from "vitest";
import { REVIEW_BANKS, genericQuestions } from "@/content/mock/registry";
import { mockScorecard } from "@/lib/mock/scorecard";
import { selectQuestions } from "@/lib/mock/select";
import { currentStage, eligibleMocks, overtimeMinutes, pace, runSignals, workSample } from "@/lib/mock/session";
import { initialFlow, reduceFlow, type FlowEvent, type FlowState, type PhaseResult } from "@/lib/workshop/flow";
import type { WorkshopFile } from "@/lib/workshop/types";

const PHASES = ["base", "storm1", "storm2"] as const;
const v1: WorkshopFile[] = [{ path: "cache.h", content: "class Cache {\n  int a;\n  int b;\n};\n" }];
// Storms absorbed by adding a file: OCP 1.
const v2: WorkshopFile[] = [...v1, { path: "policy.h", content: "class Policy {};\n" }];
const v3: WorkshopFile[] = [...v2, { path: "listener.h", content: "class Listener {};\n" }];
// Storm absorbed by rewriting the old class: OCP 0.
const v2edit: WorkshopFile[] = [{ path: "cache.h", content: "class Cache {\n  long a;\n  long b;\n};\n" }];

function play(results: PhaseResult[], snaps: WorkshopFile[][], upTo = 3): FlowState {
  const events: FlowEvent[] = [{ type: "START", nowMs: 0 }, { type: "BEGIN_DESIGN" }, { type: "FINISH_BOARD", board: null }];
  for (let i = 0; i < upTo; i++) {
    if (i > 0) events.push({ type: "ACCEPT_STORM" });
    events.push({ type: "SUBMIT", result: results[i] }, { type: "LOCK", files: snaps[i], nowMs: (i + 1) * 60000 });
  }
  return events.reduce((s, e) => reduceFlow(s, e), initialFlow([...PHASES]));
}

const all = (n: number): PhaseResult => ({ passed: n, total: n });

describe("mock session glue", () => {
  it("lists only workshops with two storms, banked ones first", () => {
    const list = eligibleMocks(
      [
        { id: "parking", title: "Parking lot", phases: ["base", "storm1"] },
        { id: "atm", title: "ATM", phases: ["base", "storm1", "storm2"] },
        { id: "lru", title: "LRU", phases: ["base", "storm1", "storm2", "storm3"] },
      ],
      ["lru"],
    );
    expect(list.map((m) => m.id)).toEqual(["lru", "atm"]);
    expect(list[0].hasBank).toBe(true);
  });

  it("maps the flow onto the 90-minute plan", () => {
    let f = initialFlow([...PHASES]);
    expect(currentStage(f, false)).toBe("clarify");
    f = reduceFlow(reduceFlow(f, { type: "START", nowMs: 0 }), { type: "BEGIN_DESIGN" });
    expect(currentStage(f, false)).toBe("design");
    f = reduceFlow(f, { type: "FINISH_BOARD", board: null });
    expect(currentStage(f, false)).toBe("code");
    const s1 = play([all(5), all(3), all(2)], [v1, v2, v3], 1);
    expect(s1.stage).toBe("storm");
    expect(currentStage(s1, false)).toBe("storm1");
    expect(currentStage(play([all(5), all(3), all(2)], [v1, v2, v3], 2), false)).toBe("storm2");
    expect(currentStage(play([all(5), all(3), all(2)], [v1, v2, v3]), false)).toBe("review");
    expect(currentStage(f, true)).toBe("review");
  });

  it("reports pace against the stage deadline and the clock", () => {
    const f = initialFlow([...PHASES]);
    expect(pace(f, false, 3 * 60000)).toEqual({ stage: "clarify", deadline: 5, overBy: 0, left: 87 });
    const late = pace(f, false, 8 * 60000);
    expect(late.overBy).toBeCloseTo(3);
    expect(pace(f, true, 95 * 60000).left).toBe(-5);
    expect(overtimeMinutes(95 * 60000)).toBe(5);
    expect(overtimeMinutes(80 * 60000)).toBe(0);
  });

  it("derives probe signals from tests and OCP", () => {
    const good = play([all(5), all(3), all(2)], [v1, v2, v3]);
    expect(runSignals(good, [])).toEqual({ findings: [], baseFailed: false, stormFailed: false, meanOcp: 1 });
    const bad = play([{ passed: 3, total: 5 }, { passed: 1, total: 3 }, all(2)], [v1, v2edit, v2edit]);
    const s = runSignals(bad, [{ rule: "raw-owning-pointer", severity: "blocker" }]);
    expect(s.baseFailed).toBe(true);
    expect(s.stormFailed).toBe(true);
    expect(s.meanOcp).not.toBeNull();
    expect(s.meanOcp!).toBeLessThan(0.7);
    expect(s.findings).toEqual([{ rule: "raw-owning-pointer", severity: "blocker" }]);
  });

  it("builds the work sample the scorecard reads", () => {
    const good = play([all(5), all(3), all(2)], [v1, v2, v3]);
    const w = workSample(good, { counts: { blocker: 0, major: 0, minor: 1 } }, 0.8, 0.75);
    expect(w).toMatchObject({ tests: 1, baseAllPassed: true, stormsAllPassed: true, meanOcp: 1, board: 0.8, blockingFindings: 0, clarify: 0.75 });
    expect(w.storms).toBe(1);
    expect(w.review).toBeGreaterThan(0.9);
    const noReview = workSample(good, null, null, 0.5);
    expect(noReview.review).toBeNull();
    expect(noReview.blockingFindings).toBeNull();
  });

  it("a clean run with strong answers reaches Strong Hire at the workshop's bank", () => {
    const flow = play([all(5), all(3), all(2)], [v1, v2, v3]);
    const sel = selectQuestions(REVIEW_BANKS["lru-lfu-cache"].questions, genericQuestions, runSignals(flow, []), "Senior", 7);
    expect(sel.questions).toHaveLength(5);
    const answers = sel.questions.map((q) => ({ questionId: q.id, option: q.options.findIndex((o) => o.grade === "strong") }));
    const card = mockScorecard({ target: "Senior", asked: sel.questions, answers, work: workSample(flow, { counts: { blocker: 0, major: 0, minor: 0 } }, 0.9, 0.9) });
    expect(card.outcome).toBe("Strong Hire");
    expect(card.downLevelled).toBe(false);
  });

  it("a workshop without a bank still gets five questions from the generic pool", () => {
    const flow = play([all(5), all(3), all(2)], [v1, v2, v3]);
    const sel = selectQuestions([], genericQuestions, runSignals(flow, []), "SDE2", 1);
    expect(sel.questions.length).toBeGreaterThanOrEqual(4);
  });
});
