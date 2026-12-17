"use client";
import { useState } from "react";
import { LEVEL_SIGNALS, type Scorecard } from "@/lib/mock/scorecard";
import { DIMENSIONS, DIMENSION_LABEL, type ReviewAnswer } from "@/lib/mock/types";
import type { Level } from "@/lib/workshop/types";
import { GRADE_STYLE, LEVEL_LABEL, OUTCOME_COLOR } from "./labels";
import { Ticks } from "./Ticks";

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** A pixel meter: 10 cells, filled by the score. */
function Meter({ value }: { value: number | null }) {
  const filled = value === null ? 0 : Math.round(value * 10);
  return (
    <span className="flex gap-0.5" aria-hidden>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`h-3 w-2.5 border border-[#060d20] ${i < filled ? (value! >= 0.7 ? "bg-emerald-400" : value! >= 0.5 ? "bg-amber-400" : "bg-red-400") : "bg-white/10"}`} />
      ))}
    </span>
  );
}

export function MockScorecard({
  card,
  target,
  answers,
  reasons,
  overtime,
}: {
  card: Scorecard;
  target: Level;
  answers: ReviewAnswer[];
  /** Why each probe was asked (question id → reason). */
  reasons: Record<string, string>;
  /** Minutes past 90 when the run ended. */
  overtime: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="space-y-3" aria-label="Scorecard" data-testid="scorecard">
      <div className="panel space-y-2 p-4">
        <p className="font-display text-xs tracking-[0.3em] text-[var(--accent-2)]">INTERVIEWER SCORECARD · TARGET {LEVEL_LABEL[target].toUpperCase()}</p>
        <p className="font-display text-4xl" style={{ color: OUTCOME_COLOR[card.outcome] }} data-testid="outcome">
          {card.outcome}
        </p>
        <p className="text-sm">
          Overall <b>{pct(card.overall)}</b> · level shown: <b data-testid="level-shown">{card.levelShown ? LEVEL_LABEL[card.levelShown] : "below SDE II"}</b>
          {card.downLevelled && <span className="text-amber-300"> (down-level from {LEVEL_LABEL[target]})</span>}
        </p>
        {card.caps.map((c) => (
          <p key={c} className="rounded border border-amber-500/50 bg-amber-900/20 p-2 text-sm">
            ⚖ {c}
          </p>
        ))}
        {overtime > 0 && <p className="rounded border border-red-500/50 bg-red-900/20 p-2 text-sm">⏱ Interviewer note: the round ran {overtime} min past 90. In a real loop you would have been stopped mid-storm; the clock here is advisory and does not change the grade.</p>}
      </div>

      <div className="panel space-y-2 p-4">
        <h3 className="font-display text-lg text-[var(--accent-2)]">Dimensions</h3>
        <p className="text-xs text-white/60">Each blends the work sample (60 %) with what you said in the review (40 %).</p>
        <dl className="space-y-1.5 text-sm">
          {DIMENSIONS.map((d) => (
            <div key={d} className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-white/80">{DIMENSION_LABEL[d]}</dt>
              <dd className="flex items-center gap-2">
                <Meter value={card.dimensions[d]} />
                <span className="w-10 text-right tabular-nums">{card.dimensions[d] === null ? "n/a" : pct(card.dimensions[d]!)}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="panel space-y-2 p-4 text-sm">
        <h3 className="font-display text-lg text-[var(--accent-2)]">Level signals</h3>
        <ul className="space-y-1">
          {(["SDE2", "Senior", "Staff"] as Level[]).map((l) => {
            const shown = card.levelShown !== null && ["SDE2", "Senior", "Staff"].indexOf(card.levelShown) >= ["SDE2", "Senior", "Staff"].indexOf(l);
            return (
              <li key={l} className={shown ? "" : "text-white/60"}>
                {shown ? "✅" : "▫"} <b>{LEVEL_LABEL[l]}</b>: {LEVEL_SIGNALS[l]}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="panel space-y-2 p-4 text-sm">
        <h3 className="font-display text-lg text-[var(--accent-2)]">The conversation, replayed</h3>
        <ol className="space-y-2">
          {card.answered.map((a, n) => {
            const picked = answers.find((x) => x.questionId === a.question.id);
            const opt = picked ? a.question.options[picked.option] : undefined;
            const g = GRADE_STYLE[a.grade ?? "red-flag"];
            const isOpen = open === a.question.id;
            return (
              <li key={a.question.id} className="rounded border border-slate-600 p-2">
                <button className="min-h-11 w-full text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.question.id)}>
                  <span className={`mr-2 rounded px-1 text-xs uppercase ${g.cls}`}>{a.grade ? g.label : "No answer"}</span>
                  <span className="mr-2 rounded border border-slate-500 px-1 text-xs">{LEVEL_LABEL[a.question.level]} · {DIMENSION_LABEL[a.question.dimension]}</span>
                  {n + 1}. <Ticks text={a.question.prompt} />
                </button>
                {reasons[a.question.id] && <p className="text-xs text-white/60">Asked because {reasons[a.question.id]}.</p>}
                {isOpen && (
                  <div className="mt-1 space-y-1 border-l-2 border-[var(--accent-2)] pl-3">
                    {opt && (
                      <p>
                        <b>You said:</b> “<Ticks text={opt.text} />” <span className="text-white/70"><Ticks text={opt.why} /></span>
                      </p>
                    )}
                    {a.strongAnswer && (
                      <p className="text-emerald-200">
                        <b>What a strong candidate said:</b> <Ticks text={a.strongAnswer} />
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
