"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Prose } from "@/components/Prose";
import { WorkspaceEditor } from "@/components/WorkspaceEditor";
import { judgeInBrowser } from "@/lib/judge/browser/client";
import type { BrowserJudgeResult } from "@/lib/judge/browser/protocol";
import type { ProjectFile } from "@/lib/judge/types";
import { mergeSuiteResults, runExtras, splitSubmission, submitExtras, testCount, visibleSuite, type RefactorBundle } from "@/lib/refactor/bundle";
import { diffFiles } from "@/lib/refactor/diff";
import { scoreRefactor, type RefactorScore } from "@/lib/refactor/score";
import { reviewFiles } from "@/lib/review";
import { recordRefactor } from "@/lib/save/progress";
import { indexedDbSaveStore, loadSave, updateSave } from "@/lib/save/store";

const JUDGE_TIMEOUT_MS = 10000;

interface SuiteOutcome {
  behaviour: BrowserJudgeResult;
  goal: BrowserJudgeResult;
}

const stars = (n: number) => `${"★".repeat(n)}${"☆".repeat(3 - n)}`;

export function RefactorClient({ bundle }: { bundle: RefactorBundle }) {
  const [files, setFiles] = useState<ProjectFile[]>(bundle.legacy);
  const [score, setScore] = useState<{ score: RefactorScore; outcome: SuiteOutcome } | null>(null);
  const [best, setBest] = useState<number | null>(null);
  const [hints, setHints] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const lastSuites = useRef<SuiteOutcome | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { data } = await loadSave(indexedDbSaveStore(), Date.now());
        if (live) setBest(data.refactor[bundle.id]?.bestStars ?? 0);
      } catch {
        /* stars are optional */
      }
    })();
    return () => {
      live = false;
    };
  }, [bundle.id]);

  const before = useMemo(() => reviewFiles(bundle.legacy).findings, [bundle.legacy]);
  const after = useMemo(() => reviewFiles(files).findings, [files]);
  const diff = useMemo(() => diffFiles(bundle.legacy, files), [bundle.legacy, files]);
  // A provisional score with both suites assumed green: shows the review and diff conditions live, before any Submit.
  const live = useMemo(
    () => scoreRefactor({ behaviourGreen: true, goalMet: true, before, after, targets: bundle.targets, diffLines: diff.total, par: bundle.par }),
    [before, after, bundle.targets, bundle.par, diff.total],
  );

  const judge = useCallback(async (all: ProjectFile[]): Promise<BrowserJudgeResult> => {
    const split = splitSubmission(all);
    const behaviour = await judgeInBrowser(split.behaviour, JUDGE_TIMEOUT_MS);
    if (!split.goal) {
      lastSuites.current = null;
      return behaviour;
    }
    const goal = await judgeInBrowser(split.goal, JUDGE_TIMEOUT_MS);
    lastSuites.current = { behaviour, goal };
    return mergeSuiteResults(behaviour, goal);
  }, []);

  const onJudged = useCallback(
    (mode: "run" | "submit", _res: BrowserJudgeResult, mine: ProjectFile[]) => {
      const outcome = lastSuites.current;
      if (mode !== "submit" || !outcome) return;
      const s = scoreRefactor({
        behaviourGreen: outcome.behaviour.verdict === "accepted",
        goalMet: outcome.goal.verdict === "accepted",
        before,
        after: reviewFiles(mine).findings,
        targets: bundle.targets,
        diffLines: diffFiles(bundle.legacy, mine).total,
        par: bundle.par,
      });
      setScore({ score: s, outcome });
      setBest((b) => Math.max(b ?? 0, s.stars));
      void (async () => {
        try {
          const store = indexedDbSaveStore();
          const { data, warning } = await loadSave(store, Date.now());
          if (!warning) await updateSave(store, data, (d) => recordRefactor(d, bundle.id, s.stars), Date.now());
        } catch {
          /* progress is optional; the score is still shown */
        }
      })();
    },
    [before, bundle.id, bundle.legacy, bundle.par, bundle.targets],
  );

  const provided = useMemo(() => visibleSuite(bundle), [bundle]);
  const run = useMemo(() => runExtras(bundle), [bundle]);
  const submit = useMemo(() => submitExtras(bundle), [bundle]);
  const greenCount = testCount(bundle.tests);
  const goalCount = testCount(bundle.goalTests);
  const parPct = Math.min(100, Math.round((diff.total / Math.max(1, bundle.par)) * 100));

  return (
    <main className="mx-auto w-full min-w-0 max-w-5xl space-y-3 p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-xs tracking-[0.3em] text-[var(--accent-2)]">REFACTOR ARENA · L9</p>
          <h1 className="font-display text-2xl text-[var(--accent)] sm:text-3xl">{bundle.title}</h1>
        </div>
        <div className="flex items-center gap-3 text-sm text-white/70">
          {best !== null && (
            <p aria-label={`Best: ${best} of 3 stars`} data-testid="best">
              Best <span className="text-[var(--accent)]">{stars(best)}</span>
            </p>
          )}
          <Link href="/refactor" className="px-btn flex min-h-11 items-center px-3">
            Modules
          </Link>
        </div>
      </header>

      <section className="panel space-y-2 p-4" aria-label="Brief">
        <Prose md={bundle.prompt} />
        <p className="text-xs text-white/60">
          Run builds your code with the {greenCount} visible tests in <code>tests_*.cpp</code>. Submit also runs {goalCount} hidden goal tests in a separate build, then scores the attempt.
        </p>
      </section>

      <section className="panel grid gap-3 p-3 text-sm sm:grid-cols-2" aria-label="Live meters" data-testid="meters">
        <div className="space-y-1">
          <h2 className="font-display text-lg text-[var(--accent-2)]">Diff size</h2>
          <p data-testid="diff">
            <b>{diff.total}</b> lines (+{diff.added} / −{diff.removed}) against a par of <b>{bundle.par}</b>
          </p>
          <div className="h-3 w-full overflow-hidden rounded border border-slate-600 bg-black/30" role="meter" aria-valuemin={0} aria-valuemax={bundle.par} aria-valuenow={Math.min(diff.total, bundle.par)} aria-label="Diff size against par">
            <div className={`h-full ${diff.total <= bundle.par ? "bg-emerald-500" : "bg-red-500"}`} style={{ width: `${parPct}%` }} />
          </div>
          <p className="text-xs text-white/60">Blank lines and trailing spaces are free. A moved line counts twice, as in <code>git diff</code>.</p>
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-lg text-[var(--accent-2)]">Senior Review delta</h2>
          <ul className="space-y-0.5" data-testid="review-delta">
            {live.targets.map((t) => (
              <li key={t.rule}>
                {t.after === 0 ? "✅" : "🎯"} <code>{t.rule}</code>: {t.before} → <b>{t.after}</b>
              </li>
            ))}
            {live.introduced.map((t) => (
              <li key={t.rule} className="text-red-300">
                ⚠ new <code>{t.rule}</code>: {t.before} → <b>{t.after}</b>
              </li>
            ))}
          </ul>
          <p className="text-xs text-white/60">
            {after.length} finding{after.length === 1 ? "" : "s"} now, {before.length} in the legacy code. Targeted findings must reach zero with no new blocker or major one.
          </p>
        </div>
      </section>

      <WorkspaceEditor
        id={`refactor-${bundle.id}`}
        provided={provided}
        starter={bundle.legacy}
        runExtras={run}
        submitExtras={submit}
        judge={judge}
        onJudged={onJudged}
        onFilesChange={setFiles}
      />

      {score && <Scorecard score={score.score} outcome={score.outcome} greenCount={greenCount} goalCount={goalCount} />}

      <section className="panel space-y-2 p-4" aria-label="Hints">
        <h2 className="font-display text-lg text-[var(--accent-2)]">Hints</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          {bundle.hints.slice(0, hints).map((h, i) => (
            <li key={i}>
              <Prose md={h} />
            </li>
          ))}
        </ol>
        {hints < 3 && (
          <button className="px-btn min-h-11 px-4 text-sm" onClick={() => setHints(hints + 1)}>
            {["Show a nudge", "Show the direction", "Show the near-solution"][hints]}
          </button>
        )}
      </section>

      <section className="panel space-y-2 p-4" aria-label="Editorial">
        <button className="px-btn min-h-11 px-4 text-sm" aria-expanded={showAnswer} onClick={() => setShowAnswer(!showAnswer)}>
          {showAnswer ? "Hide" : "Show"} the editorial and the reference refactor
        </button>
        {!showAnswer && !score && <p className="text-xs text-white/60">Try a Submit first: the editorial walks through the safe order of steps and gives away the answer.</p>}
        {showAnswer && (
          <>
            <Prose md={bundle.editorial} />
            {bundle.reference.map((f) => (
              <details key={f.path} className="text-sm">
                <summary className="min-h-8 cursor-pointer font-mono">reference/{f.path}</summary>
                <pre className="overflow-x-auto rounded border border-slate-600 bg-black/30 p-2 font-mono text-xs">{f.content}</pre>
              </details>
            ))}
          </>
        )}
      </section>
    </main>
  );
}

function suiteLine(res: BrowserJudgeResult, total: number): string {
  if (res.verdict === "compile_error") return `does not compile (0/${total})`;
  if (res.verdict === "time_limit") return `timed out (${res.summary.passed}/${total})`;
  if (res.verdict === "runtime_error") return `crashed (${res.summary.passed}/${total})`;
  return `${res.summary.passed}/${Math.max(total, res.summary.tests.length)} pass`;
}

function Scorecard({ score, outcome, greenCount, goalCount }: { score: RefactorScore; outcome: SuiteOutcome; greenCount: number; goalCount: number }) {
  const rows: [string, string, boolean][] = [
    ["Green suite", suiteLine(outcome.behaviour, greenCount), outcome.behaviour.verdict === "accepted"],
    ["Goal tests", suiteLine(outcome.goal, goalCount), outcome.goal.verdict === "accepted"],
    ["Targeted findings", score.targets.map((t) => `${t.rule} ${t.before} → ${t.after}`).join(", ") || "none", score.targets.every((t) => t.after === 0) && score.introduced.length === 0],
    ["Diff within par", score.withinPar ? "yes" : "no", score.withinPar],
  ];
  return (
    <section className="panel space-y-2 p-4" aria-label="Score" data-testid="scorecard">
      <h2 className="font-display text-2xl text-[var(--accent)]">
        <span aria-label={`${score.stars} of 3 stars`} data-testid="stars">{stars(score.stars)}</span>
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([k, v, ok]) => (
          <div key={k} className="contents">
            <dt className="text-white/70">{ok ? "✅" : "❌"} {k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {score.notes.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-yellow-200" data-testid="notes">
          {score.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-emerald-300">Clean refactor: same behaviour, the goal reached, the smell gone, and a diff a reviewer can read in one sitting.</p>
      )}
      {outcome.goal.verdict === "compile_error" && outcome.behaviour.verdict === "accepted" && (
        <p className="text-xs text-white/60">The goal tests use the interface from the brief. They do not compile yet, so some of the names or signatures they need are missing.</p>
      )}
    </section>
  );
}
