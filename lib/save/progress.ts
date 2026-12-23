import type { SaveData } from "./schema";

/** Adds a district badge once (idempotent). Mutates `d`; call inside `updateSave`. */
export function awardBadge(d: SaveData, badge: string): void {
  if (!d.badges.includes(badge)) d.badges.push(badge);
}

/** Records one judged Refactor Arena submit, keeping the best stars (clamped to 0..3). Mutates `d`; call inside `updateSave`. */
export function recordRefactor(d: SaveData, id: string, stars: number): void {
  const prev = d.refactor[id] ?? { bestStars: 0, attempts: 0 };
  const s = Math.max(0, Math.min(3, Math.floor(stars)));
  d.refactor[id] = { bestStars: Math.max(prev.bestStars, s), attempts: prev.attempts + 1 };
}

/** Records one finished Fermi Forge chain, keeping the best stars (clamped to 0..3). Mutates `d`; call inside `updateSave`. */
export function recordForge(d: SaveData, id: string, stars: number): void {
  const prev = d.forge[id] ?? { bestStars: 0, attempts: 0 };
  const s = Math.max(0, Math.min(3, Math.floor(stars)));
  d.forge[id] = { bestStars: Math.max(prev.bestStars, s), attempts: prev.attempts + 1 };
}

/**
 * Records that a Workshop (or mock) round was locked in, keeping the furthest phase reached. `passedPhase` comes from
 * `passedPhase()`: -1 when the base tests did not all pass. An attempt is counted once, when the base round is locked.
 * Mutates `d`; call inside `updateSave`.
 */
export function recordWorkshop(d: SaveData, id: string, passedPhase: number, newAttempt: boolean): void {
  const prev = d.workshop[id] ?? { bestPhase: -1, bestScore: 0, attempts: 0 };
  d.workshop[id] = { ...prev, bestPhase: Math.max(prev.bestPhase, passedPhase), attempts: prev.attempts + (newAttempt ? 1 : 0) };
}

/** Keeps the best debrief score (0..1 in, stored as 0..100). Mutates `d`; call inside `updateSave`. */
export function recordWorkshopScore(d: SaveData, id: string, score: number): void {
  const prev = d.workshop[id] ?? { bestPhase: -1, bestScore: 0, attempts: 0 };
  d.workshop[id] = { ...prev, bestScore: Math.max(prev.bestScore, Math.round(Math.max(0, Math.min(1, score)) * 100)) };
}
