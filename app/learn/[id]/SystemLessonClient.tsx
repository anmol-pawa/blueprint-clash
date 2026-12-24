"use client";
import Link from "next/link";
import { useState } from "react";
import { LessonFigureView } from "@/components/lessons/LessonFigure";
import { SceneBanner } from "@/components/lessons/SceneBanner";
import { useLessonDone } from "@/components/lessons/useLessonDone";
import { Prose } from "@/components/Prose";
import { rotationFor, type SystemLesson } from "@/lib/lessons/system";

function Panel({ title, md }: { title: string; md: string }) {
  return (
    <section className="panel p-3">
      <h2 className="font-display text-lg text-[var(--accent-2)]">{title}</h2>
      <Prose md={md} className="mt-1" />
    </section>
  );
}

function Predict({ lesson, picked, onPick }: { lesson: SystemLesson; picked: number | null; onPick: (i: number) => void }) {
  const { question, options, explain } = lesson.predict;
  const turn = rotationFor(lesson.id, options.length);
  const order = options.map((_, i) => (i + turn) % options.length);
  return (
    <section className="panel p-3" data-testid="predict">
      <h2 className="font-display text-lg text-[var(--accent-2)]">Your prediction first</h2>
      <p className="mt-1 text-sm">{question}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {order.map((i) => {
          const tone = picked === null ? "" : i === 0 ? "outline-2 outline-emerald-400 !opacity-100" : i === picked ? "outline-2 outline-red-400 !opacity-100" : "";
          return (
            <button key={i} disabled={picked !== null} onClick={() => onPick(i)} className={`px-btn min-h-11 px-3 py-2 text-left text-sm ${tone}`}>
              {picked !== null && i === 0 ? "✓ " : picked === i ? "✗ " : ""}{options[i]}
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        {picked !== null && (
          <p className="mt-3 text-sm leading-relaxed">
            <strong className={picked === 0 ? "text-emerald-300" : "text-red-300"}>{picked === 0 ? "Right. " : "Not this time. "}</strong>
            {explain}
          </p>
        )}
      </div>
    </section>
  );
}

export function SystemLessonClient({ lesson, deckId, nextId }: { lesson: SystemLesson; deckId: string; nextId: string | null }) {
  const { done, persist, markDone } = useLessonDone(lesson.id);
  const [picked, setPicked] = useState<number | null>(null);
  const [skipped, setSkipped] = useState(false);
  const open = picked !== null || skipped || done;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-4 p-3">
      <header className="flex items-center justify-between gap-2">
        <Link href="/learn" className="px-btn flex min-h-11 items-center px-3 text-sm">All lessons</Link>
        <span className="text-xs text-white/60">{lesson.level} · System design</span>
      </header>
      <SceneBanner level={lesson.level} />
      <div>
        <h1 className="font-display text-2xl text-[var(--accent)]">{lesson.title}</h1>
        <p className="mt-1 text-sm text-[var(--accent-2)]">“{lesson.oneLiner}”</p>
      </div>
      <Panel title="The requirement" md={lesson.requirement} />
      <Predict lesson={lesson} picked={picked} onPick={setPicked} />
      {!open && <button onClick={() => setSkipped(true)} className="min-h-11 self-center px-3 text-sm text-white/70 underline">Skip the prediction and read on</button>}
      {open && (
        <>
          {lesson.figures.map((f) => <LessonFigureView key={f.title} figure={f} />)}
          <section className="flex flex-col gap-2">
            <h2 className="font-display text-lg text-[var(--accent-2)]">Your options</h2>
            {lesson.options.map((o) => (
              <article key={o.name} className="panel p-3 text-sm leading-relaxed">
                <h3 className="font-display text-base text-[var(--accent)]">{o.name}</h3>
                <p className="mt-1">{o.how}</p>
                <dl className="mt-2 grid gap-x-3 gap-y-1 sm:grid-cols-[6.5rem_1fr]">
                  <dt className="font-semibold text-emerald-300">You gain</dt><dd>{o.gain}</dd>
                  <dt className="font-semibold text-red-300">You pay</dt><dd>{o.cost}</dd>
                  <dt className="font-semibold text-[var(--accent-2)]">Pick it when</dt><dd>{o.pickWhen}</dd>
                </dl>
              </article>
            ))}
          </section>
          <Panel title="What decides it" md={lesson.decidingFactor} />
          <Panel title="What breaks at 10x" md={lesson.atTenX} />
          <Panel title="Say it in the interview" md={lesson.interviewSignal} />
          <Panel title="Common mistakes" md={lesson.mistakes} />
          {lesson.furtherReading && <p className="text-xs text-white/60">Further reading: {lesson.furtherReading}</p>}
          <footer className="flex flex-col gap-2 pb-6 sm:flex-row">
            <button onClick={() => void markDone()} disabled={done} className="px-btn px-btn-primary min-h-12 flex-1 px-3">{done ? "Learned ✓" : "Mark as learned"}</button>
            <Link href={`/battle?deck=${deckId}`} className="px-btn flex min-h-12 flex-1 items-center justify-center px-3 text-center">Drill with cards</Link>
            {nextId && <Link href={`/learn/${nextId}`} className="px-btn flex min-h-12 flex-1 items-center justify-center px-3">Next lesson</Link>}
          </footer>
          {!persist && <p className="text-xs text-white/50">Progress is not being saved in this browser.</p>}
        </>
      )}
    </main>
  );
}
