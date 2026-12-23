"use client";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ASSUMPTION_NOTE } from "@/content/forge/shared";
import { acceptedRange, type Grade, MAX_TRIES } from "@/lib/forge/engine";
import { formatQuantity, parseQuantity, UNIT_KEYS } from "@/lib/forge/quantity";
import type { Scenario, Step, Values } from "@/lib/forge/types";
import { Ruler } from "./Ruler";

const TOLERANCE_TEXT = { magnitude: "Order of magnitude: within a factor of 2 counts.", computed: "Computed: within 25 % counts." };
const EXAMPLE = { perSecond: "e.g. 12K", count: "e.g. 3M", bytes: "e.g. 1.5 TB", bitsPerSecond: "e.g. 40 Gbps", duration: "e.g. 4 h" };

export interface Attempt {
  guess: number;
  grade: Grade;
}

/** The scenario's numbers. `children` adds rows, such as results already worked out. */
export function Givens({ scenario, values, children }: { scenario: Scenario; values: Values; children?: ReactNode }) {
  return (
    <section className="panel p-4" aria-label="Given numbers">
      <h2 className="font-display text-lg text-[var(--accent-2)]">What you know</h2>
      <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {scenario.givens.map((g) => (
          <div key={g.key} className="flex items-baseline justify-between gap-3 border-b border-white/10 py-1">
            <dt className="text-white/70">{g.label}</dt>
            <dd className="shrink-0 font-mono text-[var(--accent)]">{g.show(values[g.key])}</dd>
          </div>
        ))}
        {children}
      </dl>
      <p className="mt-2 text-xs text-white/60">{ASSUMPTION_NOTE}</p>
    </section>
  );
}

interface StepCardProps {
  step: Step;
  /** Shown beside the title, e.g. "Estimate 2 of 4". */
  counter: string;
  /** Bring the card into view when it appears (every step after the first). */
  scrollIn?: boolean;
  v: Values;
  attempts: Attempt[];
  settled: boolean;
  onStrike: (guess: number) => void;
  onNext: () => void;
  nextLabel: string;
}

/** One estimate: the question, the typed amount with unit keys, the first miss, then the working and what it means. */
export function StepCard({ step, counter, scrollIn = false, v, attempts, settled, onStrike, onNext, nextLabel }: StepCardProps) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);
  const guess = parseQuantity(text, step.quantity);
  const answer = v[step.key];
  const latest = attempts[attempts.length - 1];
  const band = acceptedRange(step, answer).map((x) => x / answer) as [number, number];

  useEffect(() => {
    if (scrollIn) card.current?.scrollIntoView({ block: "nearest" });
  }, [scrollIn]);
  useEffect(() => {
    if (settled) next.current?.focus();
  }, [settled]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (guess === null) return;
    onStrike(guess);
    setText("");
  };
  /** Puts the unit after the number, replacing a unit that is already there. */
  const setUnit = (unit: string) => {
    const digits = /^[\d.,_]+/.exec(text.trim())?.[0];
    if (digits) setText(`${digits} ${unit}`);
    input.current?.focus();
  };

  return (
    <section ref={card} className="panel space-y-3 p-4" aria-label={step.title} data-testid="step">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-xl text-[var(--accent-2)]">{step.title}</h2>
        <p className="shrink-0 text-xs text-white/60">
          {counter}
        </p>
      </div>
      <p className="leading-snug">{step.prompt}</p>

      {!settled && (
        <form onSubmit={submit} className="space-y-2">
          <label className="block text-xs text-white/60" htmlFor={`guess-${step.key}`}>
            {TOLERANCE_TEXT[step.precision]} {MAX_TRIES - attempts.length === 1 ? "Last try." : ""}
          </label>
          <div className="flex gap-2">
            <input
              id={`guess-${step.key}`}
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={EXAMPLE[step.quantity]}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className="min-h-12 w-full min-w-0 flex-1 rounded border-2 border-slate-500 bg-[#0b1633] px-3 font-mono text-lg focus-visible:border-[var(--accent)] focus-visible:outline-none"
              data-testid="guess"
            />
            <button className="px-btn px-btn-primary min-h-12 shrink-0 px-5" disabled={guess === null} data-testid="strike">
              Strike
            </button>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Units">
            {UNIT_KEYS[step.quantity].map((u) => (
              <button key={u} type="button" className="px-btn min-w-12 px-3 text-sm" onClick={() => setUnit(u)}>
                {u}
              </button>
            ))}
          </div>
          <p className="min-h-5 text-sm text-white/70" aria-live="polite" data-testid="reading">
            {text.trim() === "" ? "" : guess === null ? "Type a number and a unit from the keys above." : `Read as ${formatQuantity(guess, step.quantity)}`}
          </p>
        </form>
      )}

      {latest && !settled && (
        <div className="rounded border-2 border-amber-600 bg-amber-950/40 p-3 text-sm" role="status" data-testid="miss">
          <p>
            {formatQuantity(latest.guess, step.quantity)} is too {latest.grade.ratio > 1 ? "high" : "low"}. {latest.grade.diagnosis}
          </p>
          <p className="mt-1 text-white/80">Method: {step.hint}</p>
        </div>
      )}

      {settled && latest && (
        <div className="space-y-3" role="status" data-testid="settled">
          <p className={`font-display text-lg ${latest.grade.hit ? "text-emerald-300" : "text-rose-300"}`}>{latest.grade.hit ? (attempts.length === 1 ? "Clean strike!" : "Struck on the second blow.") : "The metal cooled. Here is how it goes."}</p>
          {!latest.grade.hit && latest.grade.diagnosis && <p className="text-sm">{latest.grade.diagnosis}</p>}
          <Ruler ratios={attempts.map((a) => a.grade.ratio)} band={band} />
          <p className="rounded bg-black/30 p-3 font-mono text-sm [overflow-wrap:anywhere]" data-testid="working">
            {step.working(v)}
          </p>
          <p className="text-sm leading-snug">
            <b className="text-[var(--accent-2)]">So what?</b> {step.soWhat(v)}
          </p>
          <button ref={next} className="px-btn px-btn-primary min-h-12 w-full" onClick={onNext} data-testid="next">
            {nextLabel}
          </button>
        </div>
      )}
    </section>
  );
}
