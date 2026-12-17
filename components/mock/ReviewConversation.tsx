"use client";
import { useMemo, useState } from "react";
import { SpriteCanvas } from "@/components/sprites/SpriteCanvas";
import { ADA_PORTRAIT } from "@/game/sprites/characters";
import { optionOrder } from "@/lib/mock/select";
import type { ReviewAnswer, ReviewQuestion } from "@/lib/mock/types";
import { LEVEL_LABEL } from "./labels";
import { Ticks } from "./Ticks";

/**
 * The review conversation (GDD §5.9): the interviewer asks one question at a time and the player answers by picking
 * what they would say. No feedback until the scorecard, as in a real room.
 */
export function ReviewConversation({ questions, seed, onDone }: { questions: ReviewQuestion[]; seed: number; onDone: (answers: ReviewAnswer[]) => void }) {
  const [answers, setAnswers] = useState<ReviewAnswer[]>([]);
  const i = answers.length;
  const q = questions[i];
  const order = useMemo(() => (q ? optionOrder(q, seed) : []), [q, seed]);
  if (!q) return null;
  const pick = (option: number) => {
    const next = [...answers, { questionId: q.id, option }];
    setAnswers(next);
    if (next.length === questions.length) onDone(next);
  };
  return (
    <section className="panel space-y-3 p-4" aria-label="Review conversation" data-testid="conversation">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-xl text-[var(--accent-2)]">The review conversation</h2>
        <p className="text-xs text-white/60" data-testid="question-count">
          Question {i + 1} of {questions.length}
        </p>
      </div>
      <div className="flex items-start gap-3">
        <SpriteCanvas def={ADA_PORTRAIT} anim="talk" scale={2} label="Ada Lintwell, the interviewer" className="shrink-0 rounded border-2 border-[#060d20]" />
        <div className="min-w-0 flex-1 rounded border-2 border-slate-500 bg-[#0b1633] p-3">
          <p className="text-xs text-white/60">
            Ada Lintwell · {LEVEL_LABEL[q.level]} question
          </p>
          <p className="mt-1 text-base leading-snug" data-testid="prompt">
            <Ticks text={q.prompt} />
          </p>
        </div>
      </div>
      <p className="text-xs text-white/60">Pick what you would say. The interviewer does not react until the debrief.</p>
      <ol className="space-y-2">
        {order.map((idx, n) => (
          <li key={`${q.id}-${idx}`}>
            <button className="min-h-11 w-full rounded border border-slate-500 px-3 py-2 text-left text-sm hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]" onClick={() => pick(idx)} data-testid="answer">
              <span className="mr-2 font-display text-[var(--accent-2)]">{String.fromCharCode(65 + n)}</span>“<Ticks text={q.options[idx].text} />”
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
