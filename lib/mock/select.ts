import { Rng } from "@/lib/sim/rng";
import type { Severity } from "@/lib/review/model";
import type { Level } from "@/lib/workshop/types";
import { MOCK_CONFIG } from "./config";
import type { ProbeTrigger, ReviewQuestion } from "./types";

export const LEVEL_RANK: Record<Level, number> = { SDE2: 0, Senior: 1, Staff: 2 };

/** What the player's run looked like, as far as choosing probes goes. */
export interface RunSignals {
  findings: { rule: string; severity: Severity }[];
  baseFailed: boolean;
  stormFailed: boolean;
  meanOcp: number | null;
}

type WeakSpot = { kind: "finding"; rule: string } | { kind: "storm-failed" } | { kind: "base-failed" } | { kind: "low-ocp" };

/**
 * Weak spots in the order an interviewer goes after them: correctness-of-ownership blockers first (they are the
 * things that crash in production), then broken behaviour, then design that did not bend, then structural smells.
 * Minor findings are never probed: an interviewer does not spend a question on a magic number.
 */
export function weakSpots(s: RunSignals): WeakSpot[] {
  const rulesOf = (sev: Severity) => [...new Set(s.findings.filter((f) => f.severity === sev).map((f) => f.rule))];
  const out: WeakSpot[] = rulesOf("blocker").map((rule) => ({ kind: "finding" as const, rule }));
  if (s.baseFailed) out.push({ kind: "base-failed" });
  if (s.stormFailed) out.push({ kind: "storm-failed" });
  if (s.meanOcp !== null && s.meanOcp < 0.7) out.push({ kind: "low-ocp" });
  for (const rule of rulesOf("major")) out.push({ kind: "finding", rule });
  return out;
}

const matches = (t: ProbeTrigger, w: WeakSpot): boolean =>
  t.kind === "finding" ? w.kind === "finding" && t.rules.includes(w.rule) : t.kind === w.kind;

function shuffled<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1)) % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface Selection {
  questions: ReviewQuestion[];
  /** For each probe, the weak spot that triggered it (shown in the debrief: "asked because ..."). */
  reasons: Record<string, string>;
}

const reasonText = (w: WeakSpot): string =>
  w.kind === "finding"
    ? `Senior Review flagged ${w.rule}`
    : w.kind === "base-failed"
      ? "some base hidden tests failed"
      : w.kind === "storm-failed"
        ? "a Change Storm broke tests"
        : "the storms were absorbed by editing existing code (OCP below 0.7)";

/**
 * The five questions of the review conversation (GDD §5.9). Up to two probes go after the player's weak spots, like a
 * real interviewer reading your code. The rest come from the workshop's own bank, picked so that at least one sits at
 * the target level and as many dimensions as possible are covered, and never above the target unless the bank runs
 * short. Generic `always` questions fill any remaining gap. Deterministic for a given seed.
 */
export function selectQuestions(
  bank: ReviewQuestion[],
  generic: ReviewQuestion[],
  signals: RunSignals,
  target: Level,
  seed: number,
): Selection {
  const rng = new Rng(seed);
  const total = MOCK_CONFIG.questions;
  const probes: ReviewQuestion[] = [];
  const reasons: Record<string, string> = {};
  for (const w of weakSpots(signals)) {
    if (probes.length >= MOCK_CONFIG.maxProbes) break;
    const q = generic.find((g) => matches(g.trigger, w) && !probes.includes(g));
    if (q) {
      probes.push(q);
      reasons[q.id] = reasonText(w);
    }
  }

  const want = total - probes.length;
  const pool = shuffled(bank, rng);
  const atOrBelow = pool.filter((q) => LEVEL_RANK[q.level] <= LEVEL_RANK[target]);
  const above = pool.filter((q) => LEVEL_RANK[q.level] > LEVEL_RANK[target]).sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
  const picked: ReviewQuestion[] = [];
  const atTarget = atOrBelow.find((q) => q.level === target);
  if (atTarget) picked.push(atTarget);
  const covered = () => new Set([...picked, ...probes].map((q) => q.dimension));
  for (const q of atOrBelow) {
    if (picked.length >= want) break;
    if (!picked.includes(q) && !covered().has(q.dimension)) picked.push(q);
  }
  for (const q of [...atOrBelow, ...above]) {
    if (picked.length >= want) break;
    if (!picked.includes(q)) picked.push(q);
  }
  for (const q of shuffled(generic.filter((g) => g.trigger.kind === "always"), rng)) {
    if (picked.length >= want) break;
    if (!picked.includes(q) && !probes.includes(q)) picked.push(q);
  }
  // Warm up on the problem, easiest first; probes come last, as they do when an interviewer has read your code.
  picked.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
  return { questions: [...picked, ...probes], reasons };
}

/** Display order for a question's options: shuffled per question and seed so the strong answer is not always first. */
export function optionOrder(q: ReviewQuestion, seed: number): number[] {
  let h = seed >>> 0;
  for (const c of q.id) h = (Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0);
  return shuffled(
    q.options.map((_, i) => i),
    new Rng(h),
  );
}
