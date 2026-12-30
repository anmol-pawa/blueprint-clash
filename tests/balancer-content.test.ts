import { describe, expect, it } from "vitest";
import { BALANCER_JUNCTION_DECK } from "@/content/cards/balancer-junction";
import { systemLessonById } from "@/content/system-lessons/registry";
import { JUNCTION_FRAMES, JUNCTION_PALETTE, paintJunction } from "@/game/battle/junctionArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure } from "@/lib/lessons/system";
import { PLAYABLE_MODES } from "@/lib/siteInfo";

const byId = (id: string) => BALANCER_JUNCTION_DECK.find((c) => c.id === `bj-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-detect": "24 seconds", // 10 + 10 + 4
  "maths-lost": "10,000", // 500 x (10 + 5 + 5)
  "maths-mixed": "200", // 4 x 50
  "maths-target": "About 62 %", // 1 / 1.6
  "maths-pool": "2,000",
  "maths-n-plus": "13", // 9,000 / 750 + 1
  "maths-sticky": "1,125", // 4,000 / 4 + 1,000 / 8
  "maths-after-l": "From 100 % to about 68 %", // 50 + 50 / e
};

describe("Load Balancer Junction deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(BALANCER_JUNCTION_DECK)).toEqual([]);
    for (const c of BALANCER_JUNCTION_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    expect(BALANCER_JUNCTION_DECK.filter((c) => c.topic === "H3.maths").map((c) => c.id.slice(3)).sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all seven topics and all three levels, and the home tile counts it right", () => {
    for (const t of ["layer", "algo", "health", "sticky", "global", "scale", "maths"]) expect(BALANCER_JUNCTION_DECK.filter((c) => c.topic === `H3.${t}`).length, t).toBeGreaterThanOrEqual(5);
    for (const level of [1, 2, 3]) expect(BALANCER_JUNCTION_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
    expect(PLAYABLE_MODES.find((m) => m.href.endsWith("balancer-junction"))!.blurb).toContain(`${BALANCER_JUNCTION_DECK.length} cards`);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = BALANCER_JUNCTION_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / BALANCER_JUNCTION_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the load balancing lessons", () => {
  const table = (id: string, figure: number) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const matrix = (id: string, figure: number) => (lesson(id).figures[figure] as MatrixFigure).rows.map((r) => r.cells.map((c) => c.text));
  it("algorithms: a mixed group, and response times", () => {
    const l = lesson("balancer-algorithm");
    expect(l.requirement).toContain("1,600 per second"); // 6 x 200 + 4 x 100
    expect(l.predict.explain).toContain("Each server gets 120 requests per second. An old one manages only 100");
    const cells = matrix("balancer-algorithm", 0);
    expect(cells.slice(0, 2)).toEqual([["60 %", "120 %: overloaded"], ["75 %", "75 %"]]); // 120 / 200, 120 / 100; 1,200 / 1,600
    for (const row of cells.slice(2)) { // whatever the split, all the work is done: 6 x 200 x a + 4 x 100 x b = 1,200
      const [a, b] = row.map((t) => parseFloat(t) / 100);
      expect(b).toBeLessThan(0.9);
      expect(Math.abs(1_200 * a + 400 * b - 1_200)).toBeLessThan(20);
    }
    // Random is M/M/1: 50 ms / (1 - load).
    expect(table("balancer-algorithm", 1).map((r) => [r[0], r[1]])).toEqual([["50 %", "100"], ["70 %", "170"], ["80 %", "250"], ["90 %", "500"], ["95 %", "1,000"]]);
    for (const row of table("balancer-algorithm", 1)) {
      const ms = row.slice(1).map((t) => parseFloat(t.replace(",", "")));
      expect([...ms].sort((x, y) => y - x)).toEqual(ms); // each rule beats the one before it
    }
  });
  it("health checks: the gap, accidents and the magnet", () => {
    const l = lesson("balancer-health");
    expect(l.predict.options).toEqual(["About 24,000", "About 4,000", "About 240,000", "None: the balancer notices at once"]); // 800 x 30
    const rows = (l.figures[0] as BarsFigure).rows;
    expect(rows.map((r) => r.text)).toEqual(["24,000", "7,600", "3,200", "1,200"]); // 800 x 30, 9.5, 4, 1.5
    expect(rows.map((r) => /every (.+)$/.exec(r.note!)![1])).toEqual(["32 years", "5.8 days", "2.3 days", "100 seconds"]); // 10 s x 1.001e9 / 10; 5 s x 1.001e6 / 10; ...
    expect((l.figures[1] as BarsFigure).rows.map((r) => r.text)).toEqual(["10 %", "74 %"]); // 500 / (500 + 9 x 20)
    expect(l.atTenX).toContain("answer 500 checks per second in total, 5 per server");
  });
  it("sticky sessions: how slowly the load moves", () => {
    const l = lesson("balancer-sticky");
    expect(l.predict.options[0]).toBe("About 77 %"); // 45 + 45 / e^(1/3)
    expect(table("balancer-sticky", 0)).toEqual([
      ["0 min", "90 %", "90 %", "90 %"],
      ["10 min", "77 %", "64 %", "45 %"],
      ["20 min", "68 %", "46 %", "45 %"],
      ["30 min", "62 %", "45 %", "45 %"],
      ["60 min", "51 %", "45 %", "45 %"],
    ]);
    expect((l.figures[0] as CurveFigure).caption).toContain("even after 21 minutes"); // 30 ln 2
    expect(matrix("balancer-sticky", 1)).toEqual([["all", "none", "none"], ["all", "61 %", "0.7 %"], ["all", "98 %", "85 %"]]);
  });
  it("autoscaling: room, refusals and connections", () => {
    const l = lesson("balancer-autoscale"), rows = (l.figures[1] as BarsFigure).rows;
    expect(rows.map((r) => r.note)).toEqual([20, 17, 15, 13].map((n) => `${n} servers on a quiet day`)); // 10 / target, rounded up
    expect(rows[0].text).toBe("0");
    for (let i = 1; i < rows.length; i++) expect(rows[i].values[0]).toBeGreaterThan(rows[i - 1].values[0]);
    expect(l.predict.options[0]).toBe("About 5.6 minutes");
    expect(l.decidingFactor).toContain("at most 50 % busy");
    expect(l.atTenX).toContain("400 servers want 8,000 connections");
    expect(l.options[0].cost).toContain("20 servers at a target of 50 %, and 13 at 80 %");
  });
});

describe("Load Balancer Junction backdrop", () => {
  const frames = Array.from({ length: JUNCTION_FRAMES }, (_, f) => paintJunction(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < JUNCTION_PALETTE.length)).toBe(true);
      expect(paintJunction(f)).toEqual(px);
    });
    expect(paintJunction(JUNCTION_FRAMES)).toEqual(frames[0]);
  });
  it("moves the train, the signals and the smoke, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % JUNCTION_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(200);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
