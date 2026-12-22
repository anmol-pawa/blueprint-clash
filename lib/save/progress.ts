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
