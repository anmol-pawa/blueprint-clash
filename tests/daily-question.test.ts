import { describe, expect, it } from "vitest";
import { REVIEW_BANKS, genericQuestions } from "@/content/mock/registry";
import { WORKSHOP_REGISTRY } from "@/content/workshop/registry";
import { dailyQuestion, isRemembered, passedWorkshops, questionedToday } from "@/lib/mock/daily";
import { memorySaveStore, loadSave } from "@/lib/save/store";
import { persist } from "@/lib/save/persist";
import { recordWorkshop, recordWorkshopScore } from "@/lib/save/progress";
import { newSave, validateSave, type SrsCard } from "@/lib/save/schema";
import { DAY_MS, recordAnswer } from "@/lib/srs";
import { initialFlow, passedPhase, reduceFlow, type FlowState } from "@/lib/workshop/flow";

const T = Date.UTC(2026, 11, 23, 12);
const ask = (passed: string[], srs: Record<string, SrsCard> = {}, now = T) => dailyQuestion(passed, REVIEW_BANKS, genericQuestions, srs, now, 0);

/** Plays rounds with the given (passed, total) results, locking each. */
function play(...rounds: [number, number][]): FlowState {
  let s = initialFlow(["base", "storm1", "storm2"]);
  s = reduceFlow(s, { type: "START", nowMs: T });
  s = reduceFlow(s, { type: "BEGIN_CODING" });
  for (const [passed, total] of rounds) {
    s = reduceFlow(s, { type: "SUBMIT", result: { passed, total } });
    s = reduceFlow(s, { type: "LOCK", files: [], nowMs: T });
    s = reduceFlow(s, { type: "ACCEPT_STORM" });
  }
  return s;
}

describe("which workshops count as passed", () => {
  it("needs every hidden test, in an unbroken run of locked rounds", () => {
    expect(passedPhase(play())).toBe(-1);
    expect(passedPhase(play([0, 0]))).toBe(-1);
    expect(passedPhase(play([4, 5], [9, 9]))).toBe(-1);
    expect(passedPhase(play([5, 5]))).toBe(0);
    expect(passedPhase(play([5, 5], [8, 9], [12, 12]))).toBe(0);
    expect(passedPhase(play([5, 5], [9, 9], [12, 12]))).toBe(2);
  });
  it("does not count a passing round that is not locked in yet", () => {
    let s = play([5, 5]);
    s = reduceFlow(s, { type: "SUBMIT", result: { passed: 9, total: 9 } });
    expect(passedPhase(s)).toBe(0);
  });
  it("keeps the furthest phase and the best score, and stays a valid save", () => {
    const d = newSave(T);
    recordWorkshop(d, "parking-lot", -1, true);
    expect(passedWorkshops(d.workshop)).toEqual([]);
    recordWorkshop(d, "parking-lot", 1, true);
    recordWorkshop(d, "parking-lot", 0, false);
    recordWorkshopScore(d, "parking-lot", 0.834);
    recordWorkshopScore(d, "parking-lot", 0.5);
    expect(d.workshop["parking-lot"]).toEqual({ bestPhase: 1, bestScore: 83, attempts: 2 });
    expect(passedWorkshops(d.workshop)).toEqual(["parking-lot"]);
    expect(validateSave(d)).toEqual([]);
  });
  it("applies updates fired together one after the other", async () => {
    const store = memorySaveStore();
    await Promise.all([persist((d) => recordWorkshop(d, "chess", 2, true), store), persist((d) => recordWorkshopScore(d, "chess", 0.9), store)]);
    expect((await loadSave(store, T)).data.workshop.chess).toEqual({ bestPhase: 2, bestScore: 90, attempts: 1 });
  });
  it("reports failure instead of overwriting a save it cannot read, and keeps working", async () => {
    const newer = { ...newSave(T), version: 999 };
    const store = memorySaveStore(newer);
    expect(await persist((d) => recordWorkshop(d, "chess", 0, true), store)).toBeNull();
    expect(await store.read()).toEqual(newer);
    expect(await persist(() => undefined, memorySaveStore())).not.toBeNull();
  });
});

describe("the daily question on a past design", () => {
  it("asks nothing until a workshop is passed", () => {
    expect(ask([])).toBeNull();
  });
  it("starts at SDE II level and alternates between the passed problems", () => {
    const srs: Record<string, SrsCard> = {};
    const passed = ["splitwise", "rate-limiter"];
    const first = ask(passed)!;
    expect(first.question.level).toBe("SDE2");
    recordAnswer(srs, first.id, true, T);
    expect(ask(passed, srs, T + 3_600_000)!.workshopId).not.toBe(first.workshopId);
  });
  it("is done for the day after one answer, and a miss returns the next day before anything new", () => {
    const srs: Record<string, SrsCard> = {};
    recordAnswer(srs, "forge:chat.x", true, T);
    expect(questionedToday(srs, T, 0)).toBe(false);
    const first = ask(["splitwise"])!;
    recordAnswer(srs, first.id, false, T);
    expect(questionedToday(srs, T + 3_600_000, 0)).toBe(true);
    expect(questionedToday(srs, T + DAY_MS, 0)).toBe(false);
    expect(ask(["splitwise"], srs, T + DAY_MS)!.id).toBe(first.id);
  });
  it("uses only the general questions that any design can answer when a problem has no bank", () => {
    const unbanked = Object.keys(WORKSHOP_REGISTRY).find((id) => !REVIEW_BANKS[id]);
    if (!unbanked) return;
    const srs: Record<string, SrsCard> = {};
    const always = genericQuestions.filter((q) => q.trigger.kind === "always").map((q) => `review:general.${q.id}`);
    const seen = new Set<string>();
    for (let d = 0; d < 60; d++) {
      const q = ask([unbanked], srs, T + d * DAY_MS)!;
      expect(q.workshopId).toBe(unbanked);
      seen.add(q.id);
      recordAnswer(srs, q.id, true, T + d * DAY_MS);
    }
    expect([...seen].sort()).toEqual(always.sort());
  });
  it("reaches every question of every bank, under ids of its own", () => {
    const passed = Object.keys(REVIEW_BANKS);
    const total = passed.reduce((n, id) => n + REVIEW_BANKS[id].questions.length, 0);
    const srs: Record<string, SrsCard> = {};
    for (let d = 0; d < 1500 && Object.keys(srs).length < total; d++) recordAnswer(srs, ask(passed, srs, T + d * DAY_MS)!.id, true, T + d * DAY_MS);
    expect(Object.keys(srs)).toHaveLength(total);
  });
  it("remembers the strong answer only", () => {
    for (const q of [...genericQuestions, ...Object.values(REVIEW_BANKS).flatMap((b) => b.questions)]) expect(q.options.filter(isRemembered)).toHaveLength(1);
  });
});
