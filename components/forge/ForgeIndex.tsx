"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ForgeRecord } from "@/lib/save/schema";
import { indexedDbSaveStore, loadSave } from "@/lib/save/store";

export function ForgeIndex({ scenarios }: { scenarios: { id: string; title: string; blurb: string; steps: number }[] }) {
  const [records, setRecords] = useState<Record<string, ForgeRecord>>({});
  useEffect(() => {
    let live = true;
    loadSave(indexedDbSaveStore(), Date.now()).then(
      ({ data }) => live && setRecords(data.forge),
      () => {
        /* stars are optional */
      },
    );
    return () => {
      live = false;
    };
  }, []);
  return (
    <ul className="flex flex-col gap-2">
      {scenarios.map((s) => {
        const stars = records[s.id]?.bestStars ?? 0;
        return (
          <li key={s.id}>
            <Link href={`/forge-estimates/${s.id}`} className="px-btn flex min-h-12 flex-col items-start gap-1 p-3 text-left" data-testid={`scenario-${s.id}`}>
              <span className="flex w-full items-baseline justify-between gap-2 text-sm text-[var(--accent-2)]">
                <span>{s.title}</span>
                <span aria-label={`${stars} of 3 stars`} className="shrink-0 text-[var(--accent)]">
                  {"★".repeat(stars)}
                  {"☆".repeat(3 - stars)}
                </span>
              </span>
              <span className="text-xs text-white/70">{s.blurb}</span>
              <span className="text-xs text-white/60">{s.steps} estimates</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
