"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SpriteCanvas } from "@/components/sprites/SpriteCanvas";
import { ADA_PORTRAIT } from "@/game/sprites/characters/ada-portrait";
import { dailyQuestion, isRemembered, questionedToday, type DailyQuestion as Daily } from "@/lib/mock/daily";
import { optionOrder } from "@/lib/mock/select";
import { DIMENSION_LABEL, GRADE_VALUE } from "@/lib/mock/types";
import type { SrsCard } from "@/lib/save/schema";
import { dayNumber } from "@/lib/srs/daily";
import { GRADE_STYLE, LEVEL_LABEL } from "./labels";
import { Ticks } from "./Ticks";

type Banks = typeof import("@/content/mock/registry");

/** The Daily Review's question about a design the player has already built. One answer; only a strong one is remembered. */
export function DailyQuestion({
  srs,
  passed,
  titles,
  now,
  onAnswer,
}: {
  srs: Readonly<Record<string, SrsCard>>;
  /** Workshop ids the player has passed. */
  passed: string[];
  titles: Readonly<Record<string, string>>;
  now: number;
  onAnswer: (id: string, correct: boolean) => void;
}) {
  const [banks, setBanks] = useState<Banks | null>(null);
  const [open, setOpen] = useState<Daily | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const offset = new Date(now).getTimezoneOffset();
  const unlocked = passed.length > 0;

  // The banks are a large chunk of prose: fetched only for players who can be asked.
  useEffect(() => {
    if (!unlocked) return;
    let live = true;
    void import("@/content/mock/registry").then(
      (m) => live && setBanks(m),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [unlocked]);

  if (!open) {
    const done = questionedToday(srs, now, offset);
    const today = banks && !done ? dailyQuestion(passed, banks.REVIEW_BANKS, banks.genericQuestions, srs, now, offset) : null;
    const line = !unlocked
      ? "Pass the first round of a Workshop problem and Ada will ask about it here."
      : done
        ? "Done for today. A new one tomorrow."
        : today
          ? `Ada has a question about your ${titles[today.workshopId]} design.`
          : "Ada is reading your code...";
    return (
      <section className="panel flex flex-wrap items-center justify-between gap-2 p-3" aria-label="A past design" data-testid="daily-question">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xs text-[var(--accent-2)]">A PAST DESIGN</h2>
          <p className="text-sm">{line}</p>
        </div>
        {today && (
          <button className="px-btn px-btn-primary min-h-11 px-4" onClick={() => setOpen(today)} data-testid="question-start">
            Answer
          </button>
        )}
        {(!unlocked || done) && (
          <Link href={unlocked ? "/mock" : "/workshop/parking-lot"} className="px-btn flex min-h-11 items-center px-4">
            {unlocked ? "Full mocks" : "Workshop"}
          </Link>
        )}
      </section>
    );
  }

  const q = open.question;
  const answer = picked === null ? null : q.options[picked];
  const order = optionOrder(q, dayNumber(now, offset));
  return (
    <section className="panel space-y-3 p-4" aria-label="A past design" data-testid="daily-question">
      <h2 className="font-display text-xl text-[var(--accent-2)]">Your {titles[open.workshopId]} design</h2>
      <div className="flex items-start gap-3">
        <SpriteCanvas def={ADA_PORTRAIT} anim="talk" scale={2} label="Ada Lintwell, the interviewer" className="shrink-0 rounded border-2 border-[#060d20]" />
        <div className="min-w-0 flex-1 rounded border-2 border-slate-500 bg-[#0b1633] p-3">
          <p className="text-xs text-white/60">
            {LEVEL_LABEL[q.level]} · {DIMENSION_LABEL[q.dimension]}
          </p>
          <p className="mt-1 text-base leading-snug" data-testid="prompt">
            <Ticks text={q.prompt} />
          </p>
        </div>
      </div>
      {answer === null ? (
        <>
          <p className="text-xs text-white/60">Say your own answer aloud first, then pick the closest one. You get one try.</p>
          <ol className="space-y-2">
            {order.map((idx, n) => (
              <li key={idx}>
                <button
                  className="min-h-11 w-full rounded border border-slate-500 px-3 py-2 text-left text-sm hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  onClick={() => {
                    setPicked(idx);
                    onAnswer(open.id, isRemembered(q.options[idx]));
                  }}
                  data-testid="answer"
                >
                  <span className="mr-2 font-display text-[var(--accent-2)]">{String.fromCharCode(65 + n)}</span>“<Ticks text={q.options[idx].text} />”
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <div className="space-y-3" aria-live="polite" data-testid="question-feedback">
          <p className="text-sm">
            {isRemembered(answer) ? "That is the answer that gets hired. It comes back after a longer gap." : "Not the strongest answer, so this one comes back tomorrow."}
          </p>
          <ol className="space-y-2 text-sm">
            {[...q.options.keys()]
              .sort((a, b) => GRADE_VALUE[q.options[b].grade] - GRADE_VALUE[q.options[a].grade])
              .map((idx) => {
                const o = q.options[idx];
                return (
                  <li key={idx} className={`rounded border p-2 ${idx === picked ? "border-[var(--accent)]" : "border-slate-600"}`}>
                    <p>
                      <span className={`mr-2 rounded px-1 text-xs uppercase ${GRADE_STYLE[o.grade].cls}`}>{GRADE_STYLE[o.grade].label}</span>
                      {idx === picked && <b className="mr-1 text-[var(--accent)]">You said:</b>}“<Ticks text={o.text} />”
                    </p>
                    <p className="mt-1 text-white/70">
                      <Ticks text={o.why} />
                    </p>
                    {o.detail && (
                      <p className="mt-1 border-l-2 border-emerald-500 pl-2 text-emerald-200">
                        <b>In full:</b> <Ticks text={o.detail} />
                      </p>
                    )}
                  </li>
                );
              })}
          </ol>
          <button
            className="px-btn px-btn-primary min-h-11 px-4"
            onClick={() => {
              setOpen(null);
              setPicked(null);
            }}
            data-testid="question-close"
          >
            Back to the cards
          </button>
        </div>
      )}
    </section>
  );
}
