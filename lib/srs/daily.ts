// One question a day, spaced like a card (GDD §6): shared by the daily estimate and the past-design question.
import type { SrsCard } from "@/lib/save/schema";
import { DAY_MS, lastAnsweredAt } from ".";

type Srs = Readonly<Record<string, SrsCard>>;

/** Calendar day in the player's time zone; `offsetMinutes` is `Date.getTimezoneOffset()` (positive west of UTC). */
export function dayNumber(at: number, offsetMinutes: number): number {
  return Math.floor((at - offsetMinutes * 60_000) / DAY_MS);
}

/** True once any card whose id starts with `prefix` has been answered on the same calendar day. */
export function answeredToday(srs: Srs, prefix: string, now: number, offsetMinutes: number): boolean {
  const today = dayNumber(now, offsetMinutes);
  return Object.entries(srs).some(([id, c]) => id.startsWith(prefix) && dayNumber(lastAnsweredAt(c), offsetMinutes) === today);
}

/** Today's item: the most overdue one, else the first unseen in the given order, else the one due soonest. */
export function dailyPick<T extends { id: string }>(items: readonly T[], srs: Srs, now: number): T | null {
  const seen = items.filter((e) => srs[e.id]).sort((a, b) => srs[a.id].due - srs[b.id].due);
  return seen.find((e) => srs[e.id].due <= now) ?? items.find((e) => !srs[e.id]) ?? seen[0] ?? null;
}
