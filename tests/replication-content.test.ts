import { describe, expect, it } from "vitest";
import { REPLICATION_MIRRORS_DECK } from "@/content/cards/replication-mirrors";
import { systemLessonById } from "@/content/system-lessons/registry";
import { MIRRORS_FRAMES, MIRRORS_PALETTE, paintMirrors } from "@/game/battle/mirrorsArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure, RaceFigure } from "@/lib/lessons/system";

const byId = (id: string) => REPLICATION_MIRRORS_DECK.find((c) => c.id === `rm-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "quorum-even": "Still 1", // majority of 4 is 3
  "conflict-crdt-counter": "9", // 5 + 4
  "maths-lost": "About 100", // 2,000 x 0.05
  "maths-semi-sync": "About 62 ms",
  "maths-stale-one": "About 67 % of the time", // 2 of 3
  "maths-r-for-w": "4", // 5 - 2 + 1
  "maths-replica-count": "4", // 30,000 / 8,000 = 3.75
  "maths-miss-own": "About 41 % of the time", // e^-0.9 = 0.407
};

describe("Replication Mirrors deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(REPLICATION_MIRRORS_DECK)).toEqual([]);
    for (const c of REPLICATION_MIRRORS_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all six topics and all three levels", () => {
    for (const t of ["lag", "failover", "quorum", "conflict", "consistency", "maths"]) expect(REPLICATION_MIRRORS_DECK.filter((c) => c.topic === `H7.${t}`).length, t).toBeGreaterThanOrEqual(6);
    for (const level of [1, 2, 3]) expect(REPLICATION_MIRRORS_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
  });
  it("does not give the answer away by its length", () => {
    const longest = REPLICATION_MIRRORS_DECK.filter((c) => c.options.slice(1).every((o) => o.length < c.options[0].length));
    expect(longest.length / REPLICATION_MIRRORS_DECK.length, longest.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    const shortest = REPLICATION_MIRRORS_DECK.filter((c) => c.options.slice(1).every((o) => o.length > c.options[0].length));
    expect(shortest.length / REPLICATION_MIRRORS_DECK.length, shortest.map((c) => c.id).join(", ")).toBeLessThan(0.4);
  });
});

describe("numbers quoted in the replication lessons", () => {
  const table = (id: string) => {
    const f = lesson(id).figures[0] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const bars = (id: string, figure: number) => (lesson(id).figures[figure] as BarsFigure).rows.map((r) => r.text);
  it("match values worked by hand: lag", () => {
    expect(lesson("replica-lag").predict.options[0]).toBe("About 41 % of the time"); // e^(-10 x 0.09)
    expect(lesson("replica-lag").predict.explain).toContain("average lag is 110 ms. By day, with 200 to spare, it is 15 ms"); // 10 + 1000/10; 10 + 1000/200
    expect(lesson("replica-lag").decidingFactor).toContain("for 45 ms by day and for 700 ms during"); // 10 + 6.908 x 5; 10 + 6.908 x 100 = 701
    expect(lesson("replica-lag").atTenX).toContain("another **7 seconds every second**"); // (8,000 - 1,000) / 1,000
    expect(table("replica-lag")).toEqual([
      ["900", "under 0.1 %", "under 0.1 %", "under 0.1 %"], // e^-9
      ["950", "1.1 %", "under 0.1 %", "under 0.1 %"], // e^-4.5
      ["990", "41 %", "0.74 %", "under 0.1 %"], // e^-0.9, e^-4.9
      ["999", "91 %", "61 %", "14 %"], // e^-0.09, e^-0.49, e^-1.99
    ]);
  });
  it("match values worked by hand: failover", () => {
    expect(lesson("replica-failover").predict.options[0]).toBe("About 200"); // 5,000 x 0.04
    expect(bars("replica-failover", 0)).toEqual(["2.5", "0", "200", "0"]);
    expect(lesson("replica-failover").decidingFactor).toContain("costs 1 ms, and to send asynchronously to the other region, where waiting would cost 80 ms");
    expect(bars("replica-failover", 1)).toEqual(["2.3 ms", "3.9 ms", "6.3 ms", "12 ms"]); // any 1: 2 ms x ln(100) / 4; all 4: 1 - 0.99^(1/4)
    expect(lesson("replica-failover").atTenX).toContain("all 4 are up 99.6 % of the time. That is 35 hours a year"); // 0.004 x 8,760
  });
  it("match values worked by hand: split brain", () => {
    expect((lesson("replica-split-brain").figures[1] as MatrixFigure).rows.map((r) => r.cells.map((c) => c.ok))).toEqual([[false, false], [false, false], [true, false], [true, true]]);
    expect(lesson("replica-split-brain").atTenX).toContain("**2.7 times a day**"); // 1,000 / 365
    for (const r of (lesson("replica-split-brain").figures[0] as RaceFigure).runs) expect(r.events.map((e) => e.stores.some((s) => s.bad)).indexOf(true)).toBe(r.events.length - 1);
  });
  it("match values worked by hand: quorums", () => {
    expect(lesson("replica-quorums").predict.options.slice(0, 2)).toEqual(["About 67 % of the time", "About 33 % of the time"]);
    expect(table("replica-quorums")[0]).toEqual(["0 ms", "67 %", "33 %", "33 %", "0 %"]);
    // After one mean delay, q = 1 - 1/e = 0.632: R = W = 1 misses 2/3 (1 - q); R = 2, W = 1 misses (1 - q)^2 / 3.
    expect(table("replica-quorums")[1]).toEqual(["10 ms", "25 %", "12 %", "4.5 %", "0 %"]);
    expect((lesson("replica-quorums").figures[1] as MatrixFigure).rows.map((r) => r.cells.map((c) => c.ok))).toEqual([[false, true, true], [true, true, true], [true, true, false], [true, false, true]]);
    expect(lesson("replica-quorums").decidingFactor).toContain("after 65 ms"); // 10 ms x ln(667)
    expect(lesson("replica-quorums").atTenX).toContain("answer 99.97 % of the time, and three of five 99.999 %"); // 3 x 0.01^2; 10 x 0.01^3
  });
});

describe("Replication Mirrors backdrop", () => {
  it("paints every pixel from the palette, the same way every time", () => {
    for (let f = 0; f < MIRRORS_FRAMES; f++) {
      const px = paintMirrors(f);
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < MIRRORS_PALETTE.length)).toBe(true);
      expect(paintMirrors(f)).toEqual(px);
    }
  });
  it("animates the beacon, the water and the glass, and little else", () => {
    const a = paintMirrors(0), b = paintMirrors(1);
    const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
    expect(changed).toBeGreaterThan(200);
    expect(changed / a.length).toBeLessThan(0.15);
  });
});
