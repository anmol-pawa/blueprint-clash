import { describe, expect, it } from "vitest";
import { OBSERVATORY_GATE_DECK } from "@/content/cards/observatory-gate";
import { systemLessonById } from "@/content/system-lessons/registry";
import { OBSERVATORY_FRAMES, OBSERVATORY_PALETTE, paintObservatory } from "@/game/battle/observatoryArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure, RaceFigure } from "@/lib/lessons/system";
import { PLAYABLE_MODES } from "@/lib/siteInfo";

const byId = (id: string) => OBSERVATORY_GATE_DECK.find((c) => c.id === `og-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-budget": "About 43 minutes", // 43,200 / 1,000
  "maths-burn": "After 6 days", // 30 / 5
  "maths-page": "After about 52 seconds", // 3,600 x 0.0144
  "maths-series": "40,000",
  "maths-logs": "About 430 GB", // 5 MB x 86,400 = 432 GB
  "maths-sample": "About 63 %", // 1 - 0.99^100
};

describe("Observatory and Security Gate deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(OBSERVATORY_GATE_DECK)).toEqual([]);
    for (const c of OBSERVATORY_GATE_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    expect(OBSERVATORY_GATE_DECK.filter((c) => c.topic === "H12.maths").map((c) => c.id.slice(3)).sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all seven topics and all three levels, and the home tile counts it right", () => {
    for (const t of ["signals", "alerts", "incidents", "access", "secrets", "abuse", "maths"]) expect(OBSERVATORY_GATE_DECK.filter((c) => c.topic === `H12.${t}`).length, t).toBeGreaterThanOrEqual(5);
    for (const level of [1, 2, 3]) expect(OBSERVATORY_GATE_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
    expect(PLAYABLE_MODES.find((m) => m.href.endsWith("observatory-gate"))!.blurb).toContain(`${OBSERVATORY_GATE_DECK.length} cards`);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = OBSERVATORY_GATE_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / OBSERVATORY_GATE_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the observatory lessons", () => {
  const table = (id: string, figure: number) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const bars = (id: string, figure: number) => (lesson(id).figures[figure] as BarsFigure).rows;
  const cells = (id: string) => (lesson(id).figures[0] as MatrixFigure).rows.map((r) => r.cells.map((c) => `${c.ok ? "+" : "-"}${c.text}`));
  it("alarms", () => {
    const l = lesson("observe-alerts");
    expect(l.predict.options[0]).toBe("After about 3 days");
    expect(cells("observe-alerts")).toEqual([
      ["-after 6 s", "+silent", "+silent", "+silent", "+silent"], // 300 x 0.1 / 5
      ["+after 300 ms", "+after 52 s", "+after 2.2 min", "+after 4.3 min", "+after 52 s"], // 21,600 x 0.006 = 130 s; 259,200 x 0.001 = 259 s
      ["+after 30 s", "-silent", "+after 3.6 h", "+after 7.2 h", "+after 3.6 h"], // 130 s and 259 s, each divided by 1 %
      ["+after 1.7 min", "-silent", "-silent", "+after 24 h", "+after 24 h"], // 259.2 / 0.003 = 86,400
    ]);
    const spent = (l.figures[0] as MatrixFigure).rows.map((r) => /\((.*)\)/.exec(r.label)![1]);
    expect(spent).toEqual(["0.12 % of the budget", "more than all of the budget", "33 % of the budget", "all of the budget"]); // 0.05 / 43.2; 60 / 43.2; 1 x 10 / 30; 10 x 3 / 30
    expect(table("observe-alerts", 1)[1]).toEqual(["1 %", "3 days", "3.6 h", "30 s"]);
    expect(l.options[2].how).toContain("That is 2 % of the month's budget"); // 14.4 / 720
    expect(l.decidingFactor).toContain("still looks bad for 59 min"); // 3,600 - 52 s
    expect(l.decidingFactor).toContain("stops after 4.9 min"); // 300 - 4.3 s
    expect(l.atTenX).toContain("**5.8 %**"); // 1 - 0.9998^300
  });
  it("metrics, logs and traces", () => {
    const l = lesson("observe-signals");
    // 600 million possible label sets, 7.2 million requests: 7.157 million sets x 12 buckets.
    expect(l.predict.options.slice(0, 2)).toEqual(["About 86 million", "About 172,000"]);
    expect(l.predict.explain).toContain("340 GB instead of 290 MB");
    // 72,000 x 5,760 x 2; 86 million x 5,760 x 2; 172.8 million x 500; x 8; / 100
    expect(bars("observe-signals", 0).map((r) => r.text)).toEqual(["830 MB", "990 GB", "86 GB", "690 GB", "6.9 GB"]);
    // Exponential: 0.02 x ln 100 = 0.092; 0.95 x 0.092 + 0.05 x 1.842 = 0.18. The fast servers hardly count above that, so 0.05 e^(-t / 0.4) = 0.01 gives 0.4 x ln 5 = 0.644.
    expect(bars("observe-signals", 2).map((r) => r.text)).toEqual(["92 ms", "180 ms", "640 ms"]);
    expect(l.atTenX).toContain("**860 GB** and full traces to **6.9 TB**");
  });
  it("sampled traces", () => {
    const l = lesson("observe-traces");
    expect(l.predict.options[0]).toBe("About 18 %"); // 1 - 0.99^20
    expect(l.options[2].cost).toContain("240 MB"); // 2,000 x 8 x 500 x 30
    expect(l.decidingFactor).toContain("1.5 % of all traces, or **10 GB per day** instead of 6.9 GB"); // 0.005 + 0.995 x 0.01
    expect(table("observe-traces", 0)[1]).toEqual(["20", "2 %", "18 %", "88 %", "100 %"]);
    expect(l.atTenX).toContain("160,000 spans per second and hold 2.4 GB");
    expect(l.mistakes).toContain("under 0.01 %"); // 0.1^8
  });
  it("customers apart", () => {
    const l = lesson("security-tenants");
    expect(l.options[2].cost).toContain("400,000 pooled connections instead of 200"); // 2,000 x 40 x 5
    expect(l.options[2].cost).toContain("17 h"); // 60,000 s
    expect(l.atTenX).toContain("6.9 days"); // 600,000 s
    expect(cells("security-tenants").map((r) => r.map((c) => c[0]).join(""))).toEqual(["++++", "-+++", "--++", "----"]);
    // Each of the two runs ends when somebody sees foreign data, and not before.
    for (const run of (l.figures[1] as RaceFigure).runs) expect(run.events.map((e) => e.stores.some((s) => s.bad))).toEqual([false, true]);
  });
});

describe("Observatory backdrop", () => {
  const frames = Array.from({ length: OBSERVATORY_FRAMES }, (_, f) => paintObservatory(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < OBSERVATORY_PALETTE.length)).toBe(true);
      expect(paintObservatory(f)).toEqual(px);
    });
    expect(paintObservatory(OBSERVATORY_FRAMES)).toEqual(frames[0]);
  });
  it("moves the beams, the lamps, the rune and the comet, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % OBSERVATORY_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(150);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
