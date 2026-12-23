"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { SpriteCanvas } from "@/components/sprites/SpriteCanvas";
import { FORGE_BY_ID } from "@/content/forge/registry";
import { DOVA_PORTRAIT } from "@/game/sprites/characters";
import { forgeStars, gradeStep, MAX_TRIES, solveAll, type StepResult, variant } from "@/lib/forge/engine";
import { formatQuantity } from "@/lib/forge/quantity";
import { recordForge } from "@/lib/save/progress";
import { indexedDbSaveStore, loadSave, updateSave } from "@/lib/save/store";
import { type Attempt, Givens, StepCard } from "./StepCard";

const starText = (n: number) => `${"★".repeat(n)}${"☆".repeat(3 - n)}`;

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
      <Givens scenario={s} values={v} />

      {s.steps.slice(0, index).map((x, i) => (
        <section key={x.key} className="panel flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm" aria-label={`Done: ${x.title}`}>
          <h3>
            <span className={results[i] ? "text-emerald-300" : "text-rose-300"}>{results[i] ? "✔" : "✘"}</span> {x.title}
          </h3>
          <p className="font-mono text-[var(--accent)]">{formatQuantity(v[x.key], x.quantity)}</p>
        </section>
      ))}

      {!finished && <StepCard key={step.key} step={step} counter={`Estimate ${index + 1} of ${s.steps.length}`} scrollIn={index > 0} v={v} attempts={attempts} settled={settled} onStrike={strike} onNext={advance} nextLabel={index + 1 === s.steps.length ? "Finish" : "Next estimate"} />}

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
