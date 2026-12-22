"use client";
import { useMemo, useState } from "react";
import { MockScorecard } from "@/components/mock/MockScorecard";
import { ReviewConversation } from "@/components/mock/ReviewConversation";
import { REVIEW_BANKS, genericQuestions } from "@/content/mock/registry";
import { mockScorecard, type WorkSample } from "@/lib/mock/scorecard";
import { selectQuestions, type RunSignals } from "@/lib/mock/select";
import type { ReviewAnswer } from "@/lib/mock/types";

// A canned run for reviewing the conversation and scorecard UI without compiling: base passes, one storm broke a test
// and was absorbed by editing old code, and Senior Review found an owning raw `new`.
const SIGNALS: RunSignals = { findings: [{ rule: "raw-new", severity: "blocker" }], baseFailed: false, stormFailed: true, meanOcp: 0.55 };
const WORK: WorkSample = { tests: 1, baseAllPassed: true, storms: 0.66, stormsAllPassed: false, meanOcp: 0.55, board: 0.75, review: 0.61, blockingFindings: 1, clarify: 0.7 };
const SEED = 11;

/** Review page for the mock's review conversation and scorecard (C14b), driven by a canned run. Pick a bank to read all of
 * its questions in order (no probes), which is how a new bank is proofread on a phone-sized screen. */
export default function DevMockPage() {
  const [bankId, setBankId] = useState("");
  const [answers, setAnswers] = useState<ReviewAnswer[] | null>(null);
  const sel = useMemo(
    () =>
      bankId
        ? { questions: REVIEW_BANKS[bankId].questions, reasons: {} }
        : selectQuestions(REVIEW_BANKS["lru-lfu-cache"].questions, genericQuestions, SIGNALS, "Senior", SEED),
    [bankId],
  );
  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl space-y-3 p-4">
      <h1 className="font-display text-2xl text-[var(--accent)]">Mock review: {bankId ? `bank ${bankId}` : "canned run (LRU / LFU cache, Senior)"}</h1>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Questions
        <select
          className="min-h-11 rounded border border-white/20 bg-black/40 px-2"
          value={bankId}
          onChange={(e) => {
            setBankId(e.target.value);
            setAnswers(null);
          }}
        >
          <option value="">Canned run with probes</option>
          {Object.keys(REVIEW_BANKS).map((id) => (
            <option key={id} value={id}>
              Whole bank: {id}
            </option>
          ))}
        </select>
      </label>
      {answers ? (
        <MockScorecard card={mockScorecard({ target: "Senior", asked: sel.questions, answers, work: WORK })} target="Senior" answers={answers} reasons={sel.reasons} overtime={4} />
      ) : (
        <ReviewConversation key={bankId} questions={sel.questions} seed={SEED} onDone={setAnswers} />
      )}
    </main>
  );
}
