import { describe, expect, it } from "vitest";
import { PATTERNLING_SPRITES } from "@/game/sprites/patternlings";
import { TRANSPARENT, hexToRgb, validateSprite } from "@/game/sprites/pixel";
import { rusted } from "@/game/sprites/rust";
import { DESIGN_PROBLEMS, PATTERNLINGS, duelCardId, patternlingRust, polishProblem, recordDuel, rustyPatternlings } from "@/lib/patterns";
import type { SrsCard } from "@/lib/save/schema";
import { DAY_MS } from "@/lib/srs";

const OWNED = PATTERNLINGS.map((p) => p.id);
const T = Date.UTC(2026, 11, 23, 12);

describe("rust on Patternlings", () => {
  it("gathers dust, then rust, and a right first pick polishes it off", () => {
    const srs: Record<string, SrsCard> = {};
    expect(patternlingRust(srs, "chamelstrat", T)).toBe(0);
    recordDuel(srs, "switch-on-type", "chamelstrat", T);
    expect(patternlingRust(srs, "chamelstrat", T + DAY_MS)).toBe(0);
    expect(patternlingRust(srs, "chamelstrat", T + 1.5 * DAY_MS)).toBe(1);
    expect(patternlingRust(srs, "chamelstrat", T + 2 * DAY_MS)).toBe(2);
    recordDuel(srs, "switch-on-type", "chamelstrat", T + 2 * DAY_MS);
    expect(patternlingRust(srs, "chamelstrat", T + 2 * DAY_MS)).toBe(0);
    expect(srs[duelCardId("chamelstrat")].intervalDays).toBe(3);
  });
  it("does not stretch the interval when a duel is replayed before it is due", () => {
    const srs: Record<string, SrsCard> = {};
    for (let i = 0; i < 10; i++) recordDuel(srs, "switch-on-type", "chamelstrat", T + i * 1000);
    expect(srs[duelCardId("chamelstrat")]).toMatchObject({ reps: 1, intervalDays: 1 });
  });
  it("counts a wrong first pick against the Patternling that fitted, not the one picked", () => {
    const srs: Record<string, SrsCard> = {};
    recordDuel(srs, "switch-on-type", "solo", T);
    expect(Object.keys(srs)).toEqual([duelCardId("chamelstrat")]);
    expect(srs[duelCardId("chamelstrat")]).toMatchObject({ reps: 0, lapses: 1 });
  });
  it("stays rusty after a miss, and offers the rematch only once it can count", () => {
    const srs: Record<string, SrsCard> = {};
    recordDuel(srs, "switch-on-type", "chamelstrat", T);
    recordDuel(srs, "switch-on-type", "solo", T + 5 * DAY_MS);
    const soon = T + 5 * DAY_MS + 60_000;
    expect(patternlingRust(srs, "chamelstrat", soon)).toBe(2);
    expect(polishProblem(srs, OWNED, soon)).toBeNull();
    expect(polishProblem(srs, OWNED, soon + 600_000)!.id).toBe("switch-on-type");
    expect(rustyPatternlings(srs, ["solo"], soon)).toEqual([]);
    recordDuel(srs, "switch-on-type", "chamelstrat", soon + 600_000);
    expect(patternlingRust(srs, "chamelstrat", soon + 600_000)).toBe(0);
  });
  it("offers a duel the most overdue Patternling wins", () => {
    const srs: Record<string, SrsCard> = {};
    expect(polishProblem(srs, OWNED, T)).toBeNull();
    recordDuel(srs, "wrong-interface", "axolink", T);
    recordDuel(srs, "switch-on-type", "chamelstrat", T + DAY_MS);
    const later = T + 5 * DAY_MS;
    expect(rustyPatternlings(srs, OWNED, later)).toEqual(["axolink", "chamelstrat"]);
    expect(polishProblem(srs, OWNED, later)!.best).toContain("axolink");
  });
  it("has a duel for every Patternling, and no brief gives the pattern or the creature away", () => {
    expect(new Set(DESIGN_PROBLEMS.flatMap((p) => p.best))).toEqual(new Set(OWNED));
    for (const p of DESIGN_PROBLEMS) {
      expect(p.heavy.filter((id) => p.best.includes(id)), p.id).toEqual([]);
      for (const id of [...p.heavy, ...Object.keys(p.failure).filter((k) => k !== "default")]) expect(OWNED, p.id).toContain(id);
      for (const id of p.best) {
        const c = PATTERNLINGS.find((x) => x.id === id)!;
        for (const word of [c.name, ...c.pattern.split(" / ")]) expect(p.brief.toLowerCase(), p.id).not.toContain(word.toLowerCase());
      }
    }
  });
  it("can always offer a duel for a Patternling that can rust", () => {
    for (const p of DESIGN_PROBLEMS)
      for (const id of p.best) {
        const srs: Record<string, SrsCard> = {};
        recordDuel(srs, p.id, id, T);
        expect(polishProblem(srs, OWNED, T + 9 * DAY_MS)!.best).toContain(id);
      }
  });
});

describe("rusted sprites", () => {
  const lum = (hex: string) => {
    const [r, g, b] = hexToRgb(hex);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };
  it("covers the whole roster", () => {
    expect(Object.keys(PATTERNLING_SPRITES).sort()).toEqual(PATTERNLINGS.map((p) => p.id).sort());
    for (const [id, def] of Object.entries(PATTERNLING_SPRITES)) expect(def.id).toBe(id);
  });
  it("stays a valid sprite with the same silhouette and outlines, and rusts more at level 2", () => {
    for (const def of Object.values(PATTERNLING_SPRITES)) {
      const share = ([1, 2] as const).map((level) => {
        const r = rusted(def, level);
        expect(validateSprite(r)).toEqual([]);
        let changed = 0;
        let body = 0;
        def.anims.idle.forEach((f, i) =>
          f.forEach((row, y) =>
            [...row].forEach((c, x) => {
              const now = r.anims.idle[i][y][x];
              if (c === TRANSPARENT || lum(def.palette[c]) < 45) {
                if (now !== c) throw new Error(`${def.id}: outline or gap changed at ${x},${y}`);
                return;
              }
              body++;
              if (now !== c) changed++;
            }),
          ),
        );
        return changed / body;
      });
      expect(share[0], def.id).toBeLessThan(0.3);
      expect(share[1], def.id).toBeGreaterThan(share[0]);
      expect(share[1], def.id).toBeLessThan(0.75);
    }
  });
});
