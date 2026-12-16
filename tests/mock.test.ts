import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REVIEW_BANKS, genericQuestions } from "@/content/mock/registry";
import { MOCK_CONFIG, hiddenSummary, minutesLeft, mockPhases, stageDeadlines } from "@/lib/mock/config";
import { mockScorecard, type WorkSample } from "@/lib/mock/scorecard";
import { optionOrder, selectQuestions, weakSpots, type RunSignals } from "@/lib/mock/select";
import type { ReviewAnswer, ReviewQuestion } from "@/lib/mock/types";
import { evidenceProblems, questionProblems } from "@/lib/mock/validate";

const clean: RunSignals = { findings: [], baseFailed: false, stormFailed: false, meanOcp: 0.9 };
const strongIdx = (q: ReviewQuestion) => q.options.findIndex((o) => o.grade === "strong");
const gradeIdx = (q: ReviewQuestion, g: string) => q.options.findIndex((o) => o.grade === g);
const answerAll = (qs: ReviewQuestion[], pick: (q: ReviewQuestion) => number): ReviewAnswer[] => qs.map((q) => ({ questionId: q.id, option: pick(q) }));
const goodWork: WorkSample = { tests: 1, baseAllPassed: true, storms: 0.9, stormsAllPassed: true, meanOcp: 0.8, board: 0.9, review: 0.95, blockingFindings: 0, clarify: 0.9 };

describe("mock config", () => {
  it("budgets add up to the 90-minute round", () => {
    expect(Object.values(MOCK_CONFIG.budgets).reduce((a, b) => a + b, 0)).toBe(MOCK_CONFIG.totalMinutes);
    expect(stageDeadlines().review).toBe(90);
    expect(stageDeadlines().code).toBe(60);
  });
  it("plays base plus the first two storms and refuses workshops with fewer", () => {
    expect(mockPhases(["base", "storm1", "storm2"])).toEqual(["base", "storm1", "storm2"]);
    expect(mockPhases(["base", "storm1", "storm2", "storm3"])).toEqual(["base", "storm1", "storm2"]);
    expect(mockPhases(["base", "storm1"])).toBeNull();
  });
  it("summarises hidden tests as counts only", () => {
    expect(hiddenSummary({ passed: 7, total: 9 })).toBe("7 of 9 hidden tests pass");
    expect(hiddenSummary({ passed: 9, total: 9 })).toBe("All 9 hidden tests pass");
    expect(hiddenSummary({ passed: 0, total: 0 })).toMatch(/compile/);
  });
  it("counts the clock down and stops at zero", () => {
    expect(minutesLeft(0, 0)).toBe(90);
    expect(minutesLeft(0, 30 * 60000 + 1)).toBe(60);
    expect(minutesLeft(0, 200 * 60000)).toBe(0);
  });
});

describe("question banks", () => {
  const all = [...genericQuestions, ...Object.values(REVIEW_BANKS).flatMap((b) => b.questions)];
  it("every question is well formed and ids are unique", () => {
    expect(all.flatMap(questionProblems)).toEqual([]);
    expect(new Set(all.map((q) => q.id)).size).toBe(all.length);
  });
  it("every bank belongs to a workshop with at least two storms and has enough questions to fill a conversation", async () => {
    for (const [id, bank] of Object.entries(REVIEW_BANKS)) {
      expect(bank.workshopId).toBe(id);
      const phases = (await readdir(join("content", "workshop", id, "tests"))).sort();
      expect(mockPhases(phases as never)).not.toBeNull();
      expect(bank.questions.length).toBeGreaterThanOrEqual(MOCK_CONFIG.questions);
      expect(new Set(bank.questions.map((q) => q.dimension)).size).toBeGreaterThanOrEqual(4);
      expect(new Set(bank.questions.map((q) => q.level))).toEqual(new Set(["SDE2", "Senior", "Staff"]));
    }
  });
  it("every workshop question's claims about the reference hold in the reference code", async () => {
    for (const [id, bank] of Object.entries(REVIEW_BANKS)) {
      const dir = join("content", "workshop", id, "reference");
      const reference = await Promise.all((await readdir(dir)).map(async (path) => ({ path, content: await readFile(join(dir, path), "utf8") })));
      for (const q of bank.questions) {
        expect(q.evidence?.length ?? 0, q.id).toBeGreaterThan(0);
        expect(evidenceProblems(q, reference)).toEqual([]);
      }
    }
  });
  it("the strong option is not given away by length: it is the longest in at most half the questions", () => {
    const longest = all.filter((q) => {
      const max = Math.max(...q.options.map((o) => o.text.length));
      return q.options[strongIdx(q)].text.length === max;
    });
    expect(longest.length).toBeLessThanOrEqual(all.length / 2);
  });
  it("an evidence pattern that is not in the reference is reported", () => {
    const q = { ...genericQuestions[0], evidence: [{ file: "x.h", pattern: "class Nope" }] };
    expect(evidenceProblems(q, [{ path: "x.h", content: "class Yes {};" }])).toHaveLength(1);
    expect(evidenceProblems(q, [])).toHaveLength(1);
  });
  it("every finding probe targets a real Senior Review rule", async () => {
    const rules = await readFile(join("lib", "review", "rules.ts"), "utf8");
    for (const q of genericQuestions) if (q.trigger.kind === "finding") for (const r of q.trigger.rules) expect(rules, r).toContain(`rule: "${r}"`);
  });
});

describe("selectQuestions", () => {
  const bank = REVIEW_BANKS["rate-limiter"].questions;
  it("asks five questions, deterministic for a seed, none twice", () => {
    const a = selectQuestions(bank, genericQuestions, clean, "Senior", 7);
    const b = selectQuestions(bank, genericQuestions, clean, "Senior", 7);
    expect(a.questions.map((q) => q.id)).toEqual(b.questions.map((q) => q.id));
    expect(a.questions).toHaveLength(MOCK_CONFIG.questions);
    expect(new Set(a.questions.map((q) => q.id)).size).toBe(MOCK_CONFIG.questions);
  });
  it("a clean run gets only workshop questions, one at the target level, never above it when the bank suffices", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = selectQuestions(bank, genericQuestions, clean, "Senior", seed);
      expect(s.questions.every((q) => bank.includes(q))).toBe(true);
      expect(s.questions.some((q) => q.level === "Senior")).toBe(true);
      expect(s.questions.some((q) => q.level === "Staff")).toBe(false);
      expect(new Set(s.questions.map((q) => q.dimension)).size).toBeGreaterThanOrEqual(3);
    }
  });
  it("probes go after blockers first, then broken tests, capped at two, and say why", () => {
    const s = selectQuestions(
      bank,
      genericQuestions,
      { findings: [{ rule: "god-class", severity: "major" }, { rule: "raw-new", severity: "blocker" }, { rule: "magic-number", severity: "minor" }], baseFailed: false, stormFailed: true, meanOcp: 0.3 },
      "SDE2",
      3,
    );
    const probes = s.questions.slice(-2).map((q) => q.id);
    expect(probes).toEqual(["g-ownership", "g-storm-failed"]);
    expect(s.reasons["g-ownership"]).toMatch(/raw-new/);
    expect(s.questions).toHaveLength(5);
  });
  it("never probes a minor finding", () => {
    expect(weakSpots({ ...clean, findings: [{ rule: "magic-number", severity: "minor" }] })).toEqual([]);
  });
  it("tops up from generic questions when a bank is short, and goes above target before that", () => {
    const s = selectQuestions(bank.slice(0, 2), genericQuestions, clean, "SDE2", 1);
    expect(s.questions).toHaveLength(5);
    expect(s.questions.filter((q) => q.trigger.kind === "always" && genericQuestions.includes(q))).toHaveLength(3);
  });
  it("shuffles option order per question so the strong answer moves around", () => {
    const firsts = new Set(bank.map((q) => optionOrder(q, 11)[0] === strongIdx(q)));
    expect(firsts.size).toBe(2);
    for (const q of bank) expect([...optionOrder(q, 5)].sort()).toEqual(q.options.map((_, i) => i));
  });
});

describe("mockScorecard", () => {
  const asked = selectQuestions(REVIEW_BANKS["lru-lfu-cache"].questions, genericQuestions, clean, "Senior", 2).questions;
  it("a strong run with strong answers is a Strong Hire showing Senior signals", () => {
    const card = mockScorecard({ target: "Senior", asked, answers: answerAll(asked, strongIdx), work: goodWork });
    expect(card.outcome).toBe("Strong Hire");
    expect(card.levelShown).toBe("Senior");
    expect(card.downLevelled).toBe(false);
    expect(card.answered.every((a) => a.strongAnswer === null)).toBe(true);
  });
  it("the same code with red-flag answers drops and is down-levelled, and the debrief shows what a strong candidate said", () => {
    const card = mockScorecard({ target: "Senior", asked, answers: answerAll(asked, (q) => (gradeIdx(q, "red-flag") >= 0 ? gradeIdx(q, "red-flag") : gradeIdx(q, "weak"))), work: goodWork });
    expect(card.overall).toBeLessThan(0.7);
    expect(card.levelShown).toBeNull();
    expect(["Lean Hire", "Lean No Hire", "No Hire"]).toContain(card.outcome);
    expect(card.answered.every((a) => a.strongAnswer !== null)).toBe(true);
  });
  it("code that mostly fails is capped at Lean No Hire whatever the conversation", () => {
    const card = mockScorecard({ target: "SDE2", asked, answers: answerAll(asked, strongIdx), work: { ...goodWork, tests: 0.4, baseAllPassed: false } });
    expect(card.outcome).toBe("Lean No Hire");
    expect(card.caps.join(" ")).toMatch(/half/);
  });
  it("a Staff target without a Staff answer is down-levelled to at best Lean Hire", () => {
    const noStaff = asked.filter((q) => q.level !== "Staff");
    const card = mockScorecard({ target: "Staff", asked: noStaff, answers: answerAll(noStaff, strongIdx), work: goodWork });
    expect(card.levelShown).toBe("Senior");
    expect(card.downLevelled).toBe(true);
    expect(card.outcome).toBe("Lean Hire");
  });
  it("unanswered questions count as red flags and missing board/review renormalise", () => {
    const card = mockScorecard({ target: "SDE2", asked, answers: [], work: { ...goodWork, board: null, review: null, blockingFindings: null } });
    expect(card.dimensions.codeQuality).toBe(0);
    expect(card.dimensions.design).toBe(0);
    expect(card.dimensions.testing).toBeCloseTo(0.6);
  });
});
