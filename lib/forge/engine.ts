import type { Scenario, Step, Values } from "./types";

export const MAX_TRIES = 2;
export const TOLERANCE = { magnitude: 2, computed: 0.25 } as const;

export function variantCount(s: Scenario): number {
  return s.givens.reduce((n, g) => n * g.options.length, 1);
}

/** The givens of variant `seed` (mixed radix over the options, so consecutive seeds cover every combination). */
export function variant(s: Scenario, seed: number): Values {
  let rest = ((Math.floor(seed) % variantCount(s)) + variantCount(s)) % variantCount(s);
  const out: Record<string, number> = {};
  for (const g of s.givens) {
    out[g.key] = g.options[rest % g.options.length];
    rest = Math.floor(rest / g.options.length);
  }
  return out;
}

/** Givens plus every step's reference value, in order. */
export function solveAll(s: Scenario, givens: Values): Values {
  const v: Record<string, number> = { ...givens };
  for (const step of s.steps) v[step.key] = step.solve(v);
  return v;
}

/** The accepted range. Small whole-number answers also accept one more or one less, so rounding on the way is never punished. */
export function acceptedRange(step: Step, answer: number): [number, number] {
  if (step.precision === "magnitude") return [answer / TOLERANCE.magnitude, answer * TOLERANCE.magnitude];
  const slack = Math.max(answer * TOLERANCE.computed, step.quantity === "count" ? 1 : 0);
  return [answer - slack, answer + slack];
}

export interface Grade {
  hit: boolean;
  /** guess / answer. */
  ratio: number;
  /** The recognised mistake, when a miss lands on a known trap. */
  diagnosis?: string;
}

/** A miss this close to a trap's value is taken to be that mistake. */
const TRAP_MATCH = 0.12;

export function gradeStep(step: Step, v: Values, guess: number): Grade {
  const answer = step.solve(v);
  const [lo, hi] = acceptedRange(step, answer);
  const ratio = guess / answer;
  // A hair of slack so the documented edges ("exactly 2x") are inside despite rounding.
  if (guess >= lo * (1 - 1e-9) && guess <= hi * (1 + 1e-9)) return { hit: true, ratio };
  const distance = (t: number) => Math.abs(Math.log(guess / t));
  const best = step.traps
    .map((t) => ({ d: distance(t.solve(v)), diagnosis: t.diagnosis }))
    .sort((a, b) => a.d - b.d)[0];
  return { hit: false, ratio, diagnosis: best && best.d <= Math.log(1 + TRAP_MATCH) ? best.diagnosis : undefined };
}

/** Tries used on a step: 1 or 2 when it was hit, 0 when both tries missed. */
export type StepResult = 0 | 1 | 2;

/** 3 stars: all first try. 2: at least three quarters of the points (first try 2, second 1). 1: at least half. */
export function forgeStars(results: readonly StepResult[]): number {
  if (results.length === 0) return 0;
  const share = results.reduce((n: number, r) => n + (r === 1 ? 2 : r === 2 ? 1 : 0), 0) / (2 * results.length);
  return share === 1 ? 3 : share >= 0.75 ? 2 : share >= 0.5 ? 1 : 0;
}

/** Position 0..1 of a guess on a log ruler centred on the answer that spans `decades` each way (clamped at the ends). */
export function rulerPosition(ratio: number, decades = 2): number {
  return Math.min(1, Math.max(0, 0.5 + Math.log10(ratio) / (2 * decades)));
}
