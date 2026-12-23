"use client";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Prose } from "@/components/Prose";
import { DesignBoard } from "@/components/DesignBoard";
import { WorkspaceEditor } from "@/components/WorkspaceEditor";
import { useWorkshopRecord } from "@/components/useWorkshopRecord";
import { MockScorecard } from "@/components/mock/MockScorecard";
import { ReviewConversation } from "@/components/mock/ReviewConversation";
import { LEVEL_LABEL } from "@/components/mock/labels";
import { boardToSkeleton, scoreBoard } from "@/lib/board";
import { judgeInBrowser } from "@/lib/judge/browser/client";
import type { BrowserJudgeResult } from "@/lib/judge/browser/protocol";
import type { ProjectFile } from "@/lib/judge/types";
import { MOCK_CONFIG } from "@/lib/mock/config";
import { mockScorecard } from "@/lib/mock/scorecard";
import { selectQuestions } from "@/lib/mock/select";
import { MOCK_STAGES, STAGE_LABEL, overtimeMinutes, pace, runSignals, workSample } from "@/lib/mock/session";
import type { ReviewAnswer, ReviewQuestion } from "@/lib/mock/types";
import { reviewFiles } from "@/lib/review";
import { isProvidedHeader } from "@/lib/review/score";
import { expectedTestCount, hiddenFiles, providedFiles, STARTER, visibleRequirements, type WorkshopBundle } from "@/lib/workshop/bundle";
import { initialFlow, knownRequirements, reduceFlow, type FlowEvent, type FlowState } from "@/lib/workshop/flow";
import { clarifyScore } from "@/lib/workshop/score";
import type { Level } from "@/lib/workshop/types";
import { PHASE_NAME, PhaseFooter, StormCard } from "../../workshop/[id]/WorkshopClient";

const mmss = (ms: number) => {
  const s = Math.floor(Math.abs(ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The machine-coding mock (GDD §5.9): the Workshop in Interview mode, then the review conversation and the scorecard. */
export function MockClient({ bundle, bank, generic }: { bundle: WorkshopBundle; bank: ReviewQuestion[]; generic: ReviewQuestion[] }) {
  const [flow, dispatch] = useReducer((s: FlowState, e: FlowEvent) => reduceFlow(s, e, bundle.clarify), bundle.phases, initialFlow);
  const [target, setTarget] = useState<Level>(bundle.level);
  const [seed, setSeed] = useState(1);
  const [answers, setAnswers] = useState<ReviewAnswer[] | null>(null);
  const [finishedAtMs, setFinishedAtMs] = useState<number | null>(null);
  const lastSubmitted = useRef<ProjectFile[]>([]);
  const [now, setNow] = useState(0);
  useWorkshopRecord(bundle.id, flow);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const reviewing = flow.stage === "debrief";
  const elapsed = flow.startedAtMs === null ? 0 : (finishedAtMs ?? Math.max(now, flow.startedAtMs)) - flow.startedAtMs;
  const p = pace(flow, reviewing, elapsed);
  const known = useMemo(() => knownRequirements(bundle.requirements, bundle.clarify, flow.asked), [bundle, flow.asked]);
  const skeleton = useMemo(() => {
    if (!flow.board) return undefined;
    try {
      return boardToSkeleton(flow.board);
    } catch {
      return undefined;
    }
  }, [flow.board]);

  // Once the last storm is locked in: review the final code, pick the five questions, and (after the answers) score.
  const review = useMemo(() => {
    if (!reviewing) return null;
    const last = flow.records[flow.phases[flow.phases.length - 1]].snapshot;
    return last ? reviewFiles(last.filter((f) => !isProvidedHeader(f.path))) : null;
  }, [reviewing, flow]);
  const selection = useMemo(() => (reviewing ? selectQuestions(bank, generic, runSignals(flow, review?.findings ?? []), target, seed) : null), [reviewing, bank, generic, flow, review, target, seed]);
  const card = useMemo(() => {
    if (!selection || !answers) return null;
    const board = flow.board ? scoreBoard(flow.board, bundle.rubric, flow.phases[flow.phases.length - 1]).score : null;
    const work = workSample(flow, review, board, clarifyScore(bundle.clarify, flow.asked).score);
    return mockScorecard({ target, asked: selection.questions, answers, work });
  }, [selection, answers, flow, review, bundle, target]);

  const btn = "px-btn min-h-11 px-4 text-sm";
  const started = flow.startedAtMs !== null;
  const over = p.overBy > 0 && !card;

  return (
    <main className="mx-auto w-full min-w-0 max-w-5xl space-y-3 p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-xs tracking-[0.3em] text-[var(--accent-2)]">MACHINE-CODING MOCK · {LEVEL_LABEL[target]}</p>
          <h1 className="font-display text-3xl text-[var(--accent)]">{bundle.title}</h1>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <p aria-label="Time left" className={`rounded border-2 px-2 py-1 font-display text-lg tabular-nums ${p.left < 0 ? "border-red-500 text-red-300" : over ? "border-amber-400 text-amber-200" : "border-slate-500"}`}>
            ⏱ <span data-testid="clock">{p.left < 0 || elapsed > MOCK_CONFIG.totalMinutes * 60000 ? `+${mmss(elapsed - MOCK_CONFIG.totalMinutes * 60000)}` : mmss(MOCK_CONFIG.totalMinutes * 60000 - elapsed)}</span>
          </p>
          <a href="../" className="px-btn flex min-h-11 items-center px-3">
            Mocks
          </a>
        </div>
      </header>

      <PlanBar current={started ? p.stage : null} elapsedMin={elapsed / 60000} done={!!card} />
      {over && started && (
        <p className="rounded border border-amber-500/50 bg-amber-900/20 p-2 text-sm" data-testid="pace">
          {STAGE_LABEL[p.stage]} is {Math.ceil(p.overBy)} min past its budget. An interviewer would be nudging you on now.
        </p>
      )}

      {flow.stage === "brief" && (
        <section className="panel space-y-3 p-4" aria-label="Brief">
          <Prose md={bundle.brief} />
          <div className="rounded border border-slate-600 p-3 text-sm">
            <h2 className="font-display text-lg text-[var(--accent-2)]">Interview rules</h2>
            <ul className="list-disc space-y-0.5 pl-5">
              <li>90 minutes: clarify 5, design 10, code 45, two Change Storms of 10, review 10. The clock is a guide; running over is noted on the scorecard.</li>
              <li>No hints and no reference. The hidden suite reports counts only (“7 of 9 hidden tests pass”).</li>
              <li>Then the interviewer asks {MOCK_CONFIG.questions} questions about your code{bank.length === 0 ? " (this problem uses the general question pool)" : ""}, up to {MOCK_CONFIG.maxProbes} of them aimed at its weak spots.</li>
              <li>Graded on design, extensibility, code quality, testing and communication, with SDE II / Senior / Staff signals.</li>
            </ul>
          </div>
          <fieldset className="space-y-1">
            <legend className="text-sm text-white/70">Interviewing for</legend>
            <div className="flex flex-wrap gap-2">
              {(["SDE2", "Senior", "Staff"] as Level[]).map((l) => (
                <button key={l} className={`${btn} ${target === l ? "border-[var(--accent)] text-[var(--accent)]" : ""}`} aria-pressed={target === l} onClick={() => setTarget(l)}>
                  {LEVEL_LABEL[l]}
                </button>
              ))}
            </div>
          </fieldset>
          <button
            className={`${btn} px-btn-primary`}
            onClick={() => {
              const t = Date.now();
              setSeed((t % 2147483646) + 1);
              dispatch({ type: "START", nowMs: t });
            }}
          >
            Start the 90-minute clock
          </button>
        </section>
      )}

      {flow.stage === "clarify" && (
        <section className="panel space-y-3 p-4" aria-label="Clarify">
          <h2 className="font-display text-xl text-[var(--accent-2)]">Ask the interviewer</h2>
          <p className="text-sm text-white/70">Five minutes. Ask what would change your design; skip what would not.</p>
          <ul className="space-y-2">
            {bundle.clarify.map((q) => {
              const asked = flow.asked.includes(q.id);
              return (
                <li key={q.id}>
                  <button className={`min-h-11 w-full rounded border px-3 py-2 text-left text-sm ${asked ? "border-emerald-500/60 bg-emerald-900/20" : "border-slate-500 hover:bg-white/5"}`} aria-pressed={asked} onClick={() => dispatch({ type: "ASK", questionId: q.id })}>
                    <span className="block">❓ {q.text}</span>
                    {asked && <span className="mt-1 block text-emerald-300">💬 {q.answer}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          <button className={`${btn} px-btn-primary`} onClick={() => dispatch({ type: "BEGIN_DESIGN" })}>
            Sketch the design ({flow.asked.length} asked)
          </button>
        </section>
      )}

      {flow.stage === "design" && <DesignBoard rubric={bundle.rubric} draftId={`mock-${bundle.id}`} finishLabel="Lock the sketch and start coding" onFinish={(board) => dispatch({ type: "FINISH_BOARD", board: board.classes.length > 0 ? board : null })} />}

      {flow.stage === "storm" && <StormCard bundle={bundle} flow={flow} onAccept={() => dispatch({ type: "ACCEPT_STORM" })} />}

      {flow.stage === "code" && (
        <section className="space-y-2" aria-label="Code">
          <div className="panel space-y-1 p-3 text-sm">
            <h2 className="font-display text-lg text-[var(--accent-2)]">{PHASE_NAME[flow.phase]}</h2>
            <ul className="list-disc space-y-0.5 pl-5">
              {visibleRequirements(bundle, flow.phase, known).map((r) => (
                <li key={r.id}>{r.text}</li>
              ))}
            </ul>
            <p className="text-xs text-white/60">Run and Submit execute the hidden tests and report counts only. Your best Submit counts.</p>
          </div>
          <WorkspaceEditor
            key={flow.phase}
            id={`mock-${bundle.id}`}
            skeleton={skeleton}
            provided={providedFiles(bundle, flow.phase)}
            starter={STARTER}
            runExtras={hiddenFiles(bundle, flow.phase)}
            submitExtras={hiddenFiles(bundle, flow.phase)}
            judge={(files) => judgeInBrowser(files, 10000)}
            countsOnly
            onJudged={(mode, res: BrowserJudgeResult, files) => {
              if (mode !== "submit") return;
              lastSubmitted.current = files;
              const total = Math.max(res.summary.tests.length, expectedTestCount(bundle, flow.phase));
              dispatch({ type: "SUBMIT", result: { passed: res.summary.passed, total } });
            }}
          />
          <PhaseFooter bundle={bundle} flow={flow} countsOnly lastLabel="Lock in and face the review" onLock={() => dispatch({ type: "LOCK", files: lastSubmitted.current, nowMs: Date.now() })} />
        </section>
      )}

      {reviewing && selection && !answers && (
        <ReviewConversation
          questions={selection.questions}
          seed={seed}
          onDone={(a) => {
            setAnswers(a);
            setFinishedAtMs(Date.now());
          }}
        />
      )}

      {card && answers && selection && (
        <>
          <MockScorecard card={card} target={target} answers={answers} reasons={selection.reasons} overtime={overtimeMinutes(elapsed)} />
          <div className="panel flex flex-wrap gap-2 p-4">
            <a href={`../../workshop/${bundle.id}/`} className={`${btn} flex items-center`}>
              Practise it in the Workshop (full debrief and reference)
            </a>
            <a href="../" className={`${btn} flex items-center`}>
              Another mock
            </a>
          </div>
        </>
      )}
    </main>
  );
}

/** The 90-minute plan as six segments sized by budget; the current one is highlighted, finished ones ticked. */
function PlanBar({ current, elapsedMin, done }: { current: (typeof MOCK_STAGES)[number] | null; elapsedMin: number; done: boolean }) {
  const at = current === null ? -1 : MOCK_STAGES.indexOf(current);
  const fill = Math.min(100, (elapsedMin / MOCK_CONFIG.totalMinutes) * 100);
  return (
    <div className="space-y-1" aria-label="Interview plan">
      <ol className="flex w-full gap-0.5 text-[10px] sm:text-[11px]">
        {MOCK_STAGES.map((s, i) => {
          const past = done || i < at;
          const now = !done && i === at;
          return (
            <li
              key={s}
              style={{ flexGrow: MOCK_CONFIG.budgets[s], flexBasis: 0 }}
              aria-current={now ? "step" : undefined}
              className={`min-w-0 truncate rounded border px-0.5 py-1 sm:px-1 text-center ${now ? "border-[var(--accent)] text-[var(--accent)]" : past ? "border-emerald-600/60 text-emerald-300" : "border-slate-600 text-white/50"}`}
            >
              {past ? "✓ " : ""}
              {STAGE_LABEL[s]} <span className="hidden opacity-70 sm:inline">{MOCK_CONFIG.budgets[s]}</span>
            </li>
          );
        })}
      </ol>
      <div className="h-1.5 w-full rounded bg-white/10" aria-hidden>
        <div className="h-full rounded bg-[var(--accent)]" style={{ width: `${fill}%` }} />
      </div>
    </div>
  );
}
