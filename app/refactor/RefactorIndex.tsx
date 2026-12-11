"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { indexedDbSaveStore, loadSave } from "@/lib/save/store";
import type { RefactorRecord } from "@/lib/save/schema";

interface Row {
  id: string;
  title: string;
  goal: string;
  concepts: string[];
}

/** First sentence of the goal, without Markdown code ticks, for a one-line card. */
const firstSentence = (s: string) => s.replace(/`/g, "").split(/(?<=\.)\s/)[0];

export function RefactorIndex({ modules }: { modules: Row[] }) {
  const [records, setRecords] = useState<Record<string, RefactorRecord>>({});
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { data } = await loadSave(indexedDbSaveStore(), Date.now());
        if (live) setRecords(data.refactor);
      } catch {
        /* stars are optional */
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-3 p-3">
      <header className="flex items-center justify-between gap-2">
        <div>
          <p className="font-display text-xs tracking-[0.3em] text-[var(--accent-2)]">L9 · TRANSFORMATION</p>
          <h1 className="font-display text-2xl text-[var(--accent)]">Refactor Arena</h1>
        </div>
        <Link href="/" className="px-btn flex min-h-11 items-center px-3 text-sm">Home</Link>
      </header>
      <p className="text-sm text-white/70">
        Each module is legacy C++ that works and has a green test suite. Restructure it toward the stated goal without changing a single output.
        Stars: <b>1</b> suite green and goal tests pass, <b>2</b> the targeted review findings are gone with nothing serious added, <b>3</b> the diff is within par.
      </p>
      <ul className="flex flex-col gap-2">
        {modules.map((m) => {
          const r = records[m.id];
          const stars = r?.bestStars ?? 0;
          return (
            <li key={m.id}>
              <Link href={`/refactor/${m.id}`} className="px-btn flex min-h-12 flex-col items-start gap-1 p-3 text-left" data-testid={`module-${m.id}`}>
                <span className="flex w-full items-baseline justify-between gap-2 text-sm text-[var(--accent-2)]">
                  <span>{m.title}</span>
                  <span aria-label={`${stars} of 3 stars`} className="shrink-0 text-[var(--accent)]">{"★".repeat(stars)}{"☆".repeat(3 - stars)}</span>
                </span>
                <span className="text-xs text-white/70">{firstSentence(m.goal)}</span>
                <span className="text-xs text-white/50">{m.concepts.slice(0, 3).join(" · ")}{r ? ` · ${r.attempts} submit${r.attempts === 1 ? "" : "s"}` : ""}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
