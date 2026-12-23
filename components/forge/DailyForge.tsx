"use client";
import Link from "next/link";
import { useState } from "react";
import { FORGE_SCENARIOS } from "@/content/forge/registry";
import { dailyEstimate, estimatedToday, type DailyEstimate } from "@/lib/forge/daily";
import { gradeStep, MAX_TRIES } from "@/lib/forge/engine";
import { formatQuantity } from "@/lib/forge/quantity";
import type { SrsCard } from "@/lib/save/schema";
import { type Attempt, Givens, StepCard } from "./StepCard";

/** The Daily Review's one estimation. Only a first-try hit counts as remembered; anything else brings it back soon. */
export function DailyForge({ srs, now, onAnswer }: { srs: Readonly<Record<string, SrsCard>>; now: number; onAnswer: (id: string, correct: boolean) => void }) {
  const [open, setOpen] = useState<DailyEstimate | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const offset = new Date(now).getTimezoneOffset();

  if (!open) {
    const done = estimatedToday(srs, now, offset);
    const today = done ? null : dailyEstimate(FORGE_SCENARIOS, srs, now, offset);
    return (
      <section className="panel flex flex-wrap items-center justify-between gap-2 p-3" aria-label="Today's estimate" data-testid="daily-estimate">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xs text-[var(--accent-2)]">TODAY&apos;S ESTIMATE</h2>
          <p className="text-sm">{today ? `${today.scenario.title}: ${today.step.title}` : "Done for today. A new one tomorrow."}</p>
        </div>
        {today ? (
          <button className="px-btn px-btn-primary min-h-11 px-4" onClick={() => setOpen(today)} data-testid="daily-start">
            Estimate
          </button>
        ) : (
          <Link href="/forge-estimates" className="px-btn flex min-h-11 items-center px-4">
            Fermi Forge
          </Link>
        )}
      </section>
    );
  }

  const { scenario, step, index, values } = open;
  const settled = attempts.some((a) => a.grade.hit) || attempts.length >= MAX_TRIES;
  const strike = (guess: number) => {
    const next = [...attempts, { guess, grade: gradeStep(step, values, guess) }];
    setAttempts(next);
    const hit = next[next.length - 1].grade.hit;
    if (hit || next.length >= MAX_TRIES) onAnswer(open.id, hit && next.length === 1);
  };
  return (
    <div className="space-y-3" data-testid="daily-estimate">
      <section className="panel p-4" aria-label="Brief">
        <h2 className="font-display text-xl text-[var(--accent)]">{scenario.title}</h2>
        <p className="mt-1 text-sm leading-snug">{scenario.brief}</p>
      </section>
      <Givens scenario={scenario} values={values}>
        {scenario.steps.slice(0, index).map((x) => (
          <div key={x.key} className="flex items-baseline justify-between gap-3 border-b border-white/10 py-1">
            <dt className="text-white/70">Worked out: {x.title}</dt>
            <dd className="shrink-0 font-mono text-[var(--accent)]">{formatQuantity(values[x.key], x.quantity)}</dd>
          </div>
        ))}
      </Givens>
      <StepCard
        step={step}
        counter="Today's estimate"
        v={values}
        attempts={attempts}
        settled={settled}
        onStrike={strike}
        onNext={() => {
          setOpen(null);
          setAttempts([]);
        }}
        nextLabel="Back to the cards"
      />
    </div>
  );
}
