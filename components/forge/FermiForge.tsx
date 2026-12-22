"use client";
import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { SpriteCanvas } from "@/components/sprites/SpriteCanvas";
import { ASSUMPTION_NOTE } from "@/content/forge/shared";
import { FORGE_BY_ID } from "@/content/forge/registry";
import { DOVA_PORTRAIT } from "@/game/sprites/characters";
import { acceptedRange, forgeStars, type Grade, gradeStep, MAX_TRIES, solveAll, type StepResult, variant } from "@/lib/forge/engine";
import { formatQuantity, parseQuantity, UNIT_KEYS } from "@/lib/forge/quantity";
import type { Step, Values } from "@/lib/forge/types";
import { recordForge } from "@/lib/save/progress";
import { indexedDbSaveStore, loadSave, updateSave } from "@/lib/save/store";
import { Ruler } from "./Ruler";

const starText = (n: number) => `${"★".repeat(n)}${"☆".repeat(3 - n)}`;
const TOLERANCE_TEXT = { magnitude: "Order of magnitude: within a factor of 2 counts.", computed: "Computed: within 25 % counts." };
const EXAMPLE = { perSecond: "e.g. 12K", count: "e.g. 3M", bytes: "e.g. 1.5 TB", bitsPerSecond: "e.g. 40 Gbps", duration: "e.g. 4 h" };

async function saveStars(id: string, stars: number) {
  try {
    const store = indexedDbSaveStore();
    const { data, warning } = await loadSave(store, Date.now());
    if (!warning) await updateSave(store, data, (d) => recordForge(d, id, stars), Date.now());
  } catch {
    /* progress is optional; the result is still shown */
  }
}

export function FermiForge({ scenarioId }: { scenarioId: string }) {
  const [seed, setSeed] = useState<number | null>(null);
  const s = FORGE_BY_ID[scenarioId];
  if (seed === null) {
    return (
      <section className="panel space-y-3 p-4" aria-label="Introduction">
        <div className="flex items-start gap-3">
          <SpriteCanvas def={DOVA_PORTRAIT} anim="talk" scale={2} label="Dova Kiln, keeper of the forge" className="shrink-0 rounded border-2 border-[#060d20]" />
          <div className="min-w-0 flex-1 rounded border-2 border-slate-500 bg-[#0b1633] p-3">
            <p className="text-xs text-white/60">Dova Kiln</p>
            <p className="mt-1 leading-snug">{s.brief}</p>
          </div>
        </div>
        <p className="text-sm text-white/70">
          {s.steps.length} estimates, each built on the one before. Round hard and work on paper: two tries per estimate, and the first try is worth more.
        </p>
        <button className="px-btn px-btn-primary min-h-12 w-full text-lg" onClick={() => setSeed(Math.floor(Math.random() * 1e6))} data-testid="start">
          Light the forge
        </button>
      </section>
    );
  }
  return <Run key={seed} scenarioId={scenarioId} seed={seed} onAgain={() => setSeed(seed + 1)} />;
}

interface Attempt {
  guess: number;
  grade: Grade;
}

function Run({ scenarioId, seed, onAgain }: { scenarioId: string; seed: number; onAgain: () => void }) {
  const s = FORGE_BY_ID[scenarioId];
  const v = useMemo(() => solveAll(s, variant(s, seed)), [s, seed]);
  const [results, setResults] = useState<StepResult[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [index, setIndex] = useState(0);
  const step = s.steps[index];
  const settled = results.length > index;
  const finished = index >= s.steps.length;
  const stars = forgeStars(results);

  const strike = (guess: number) => {
    const grade = gradeStep(step, v, guess);
    const next = [...attempts, { guess, grade }];
    setAttempts(next);
    if (grade.hit) setResults([...results, next.length as StepResult]);
    else if (next.length >= MAX_TRIES) setResults([...results, 0]);
  };
  const advance = () => {
    setIndex(index + 1);
    setAttempts([]);
    if (index + 1 === s.steps.length) void saveStars(s.id, stars);
  };

  return (
    <div className="space-y-3">
      <section className="panel p-4" aria-label="Given numbers">
        <h2 className="font-display text-lg text-[var(--accent-2)]">What you know</h2>
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {s.givens.map((g) => (
            <div key={g.key} className="flex items-baseline justify-between gap-3 border-b border-white/10 py-1">
              <dt className="text-white/70">{g.label}</dt>
              <dd className="shrink-0 font-mono text-[var(--accent)]">{g.show(v[g.key])}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-white/60">{ASSUMPTION_NOTE}</p>
      </section>

      {s.steps.slice(0, index).map((x, i) => (
        <section key={x.key} className="panel flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm" aria-label={`Done: ${x.title}`}>
          <h3>
            <span className={results[i] ? "text-emerald-300" : "text-rose-300"}>{results[i] ? "✔" : "✘"}</span> {x.title}
          </h3>
          <p className="font-mono text-[var(--accent)]">{formatQuantity(v[x.key], x.quantity)}</p>
        </section>
      ))}

      {!finished && <StepCard key={step.key} step={step} number={index + 1} total={s.steps.length} v={v} attempts={attempts} settled={settled} onStrike={strike} onNext={advance} last={index + 1 === s.steps.length} />}

      {finished && (
        <section className="panel space-y-3 p-4" aria-label="Result" data-testid="result">
          <div className="flex items-start gap-3">
            <SpriteCanvas def={DOVA_PORTRAIT} anim="talk" scale={2} label="Dova Kiln, keeper of the forge" className="shrink-0 rounded border-2 border-[#060d20]" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-3xl text-[var(--accent-2)]" aria-label={`${stars} of 3 stars`} data-testid="stars">
                {starText(stars)}
              </p>
              <p className="text-sm text-white/70">
                {results.filter((r) => r === 1).length} of {results.length} on the first try, {results.filter((r) => r === 2).length} on the second.
              </p>
            </div>
          </div>
          <div>
            <h2 className="font-display text-lg text-[var(--accent-2)]">Say it in the interview</h2>
            <p className="mt-1 leading-snug">“{s.say(v)}”</p>
          </div>
          <div>
            <h2 className="font-display text-lg text-[var(--accent-2)]">What breaks at 10×</h2>
            <p className="mt-1 text-sm leading-snug text-white/80">{s.atTenX}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <button className="px-btn px-btn-primary min-h-12" onClick={onAgain} data-testid="again">
              Again, new numbers
            </button>
            <Link href="/forge-estimates" className="px-btn flex min-h-12 items-center justify-center">
              All scenarios
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

function StepCard({ step, number, total, v, attempts, settled, onStrike, onNext, last }: { step: Step; number: number; total: number; v: Values; attempts: Attempt[]; settled: boolean; onStrike: (guess: number) => void; onNext: () => void; last: boolean }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);
  const guess = parseQuantity(text, step.quantity);
  const answer = v[step.key];
  const latest = attempts[attempts.length - 1];
  const band = acceptedRange(step, answer).map((x) => x / answer) as [number, number];

  useEffect(() => {
    if (number > 1) card.current?.scrollIntoView({ block: "nearest" });
  }, [number]);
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
          Estimate {number} of {total}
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
            {last ? "Finish" : "Next estimate"}
          </button>
        </div>
      )}
    </section>
  );
}
