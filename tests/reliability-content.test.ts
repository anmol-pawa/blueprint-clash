import { describe, expect, it } from "vitest";
import { RELIABILITY_RAMPARTS_DECK } from "@/content/cards/reliability-ramparts";
import { systemLessonById } from "@/content/system-lessons/registry";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { RAMPARTS_FRAMES, RAMPARTS_PALETTE, paintRamparts } from "@/game/battle/rampartsArt";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, RaceFigure } from "@/lib/lessons/system";
import { CircuitBreaker, windowTrips } from "@/lib/sim/circuitBreaker";
import { Rng } from "@/lib/sim/rng";

const byId = (id: string) => RELIABILITY_RAMPARTS_DECK.find((c) => c.id === `rr-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-series": "About 99.7 %", // 0.999^3 = 0.997003
  "maths-parallel": "99.99 %", // 1 - 0.01^2
  "maths-downtime": "About 9 hours", // 8.76
  "maths-zones": "150 %", // 3 / 2
  "maths-layers": "27", // 3^3
  "maths-amplify": "1.75", // 1 + 1/2 + 1/4
  "maths-safe": "400 per second", // 1,200 / 3
};

describe("Reliability Ramparts deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(RELIABILITY_RAMPARTS_DECK)).toEqual([]);
    for (const c of RELIABILITY_RAMPARTS_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all seven topics and all three levels", () => {
    for (const t of ["timeout", "retry", "breaker", "overload", "redundancy", "release", "maths"]) expect(RELIABILITY_RAMPARTS_DECK.filter((c) => c.topic === `H11.${t}`).length, t).toBeGreaterThanOrEqual(6);
    for (const level of [1, 2, 3]) expect(RELIABILITY_RAMPARTS_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = RELIABILITY_RAMPARTS_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / RELIABILITY_RAMPARTS_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
  it("quotes chances that hold", () => {
    expect(1 / windowTrips({ window: 4, threshold: 0.5 }, 0.1)).toBeCloseTo(19.1, 1); // "about 1 of 20 windows"
  });
});

describe("numbers quoted in the reliability lessons", () => {
  const table = (id: string, figure = 0) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const bars = (id: string, figure: number) => (lesson(id).figures[figure] as BarsFigure).rows.map((r) => r.values.map((v) => Number(v.toFixed(3))));
  it("match values worked by hand: a slow dependency", () => {
    const l = lesson("reliability-slow-dependency");
    expect(l.predict.options[0]).toBe("About 7.4 %"); // a little under 200 / 2,710.5
    expect(l.predict.explain).toContain("90 x 30 = 2,700 threads");
    expect(l.decidingFactor).toContain("that is 45 of 200 threads. With 2 s it would be 180");
    expect(bars("reliability-slow-dependency", 1)).toEqual([[900, 10.5], [450, 10.5], [180, 10.5], [90, 10.5], [45, 10.5]]);
    const rows = table("reliability-slow-dependency");
    expect(rows.map((r) => r[0])).toEqual(["0.5 s", "2 s", "5 s", "30 s"]);
    expect(rows.map((r) => r[2])).toEqual(["100 %", "100 %", "100 %", "100 %"]);
    expect(rows[0][1]).toBe("100 %");
    expect(rows[2][1]).toBe("43 %"); // 200 / 460.5 = 0.434
    expect(l.atTenX).toContain("9.6 % of pages"); // 1 - 0.99^10
    expect(l.atTenX).toContain("it is 39 %"); // 1 - 0.99^50
  });
  it("match values worked by hand: retry storm", () => {
    const l = lesson("reliability-retry-storm");
    expect(l.predict.options).toContain("About 13 seconds after the repair"); // without retries: (6,000 - 1,000) / 400
    expect(l.predict.explain).toContain("1,800 per second arrive and 1,000 are handled");
    expect(l.decidingFactor).toContain("**333 calls per second**");
    expect(l.decidingFactor).toContain("the limit is 909"); // 1,000 / 1.1
    expect((l.figures[0] as CurveFigure).caption).toContain("12.5 s after the repair, and with the budget after 16.5 s"); // (6,000 + 600 - 1,000) / 340
    expect(table("reliability-retry-storm")).toEqual([
      ["4 s", "600", "600", "600", "600"],
      ["10 s", "0", "0", "0", "0"],
      ["16 s", "0", "0", "0", "600"],
      ["25 s", "0", "0", "0", "600"],
      ["28 s", "0", "600", "0", "600"],
      ["35 s", "0", "600", "600", "600"],
    ]);
    expect(bars("reliability-retry-storm", 1)).toEqual([[1, 2], [1, 8], [1, 26], [1, 0.331]]);
  });
  it("match values worked by hand: circuit breaker", () => {
    const l = lesson("reliability-breaker");
    expect(l.predict.explain).toContain("in 3.3 % of windows"); // 1 - P(at most 4 of 10 at 0.2) = 0.0328
    expect(table("reliability-breaker", 1).map((r) => r.slice(0, 2))).toEqual([["10 %", "0.16 %"], ["20 %", "3.3 %"], ["40 %", "37 %"], ["50 %", "62 %"], ["60 %", "83 %"]]);
    const [[two], [none], [open]] = bars("reliability-breaker", 2);
    expect(none).toBe(12_000); // 200 x 60
    expect(two).toBe(35_400); // three rounds, the last two start 1 s and 2 s later
    expect(open).toBeLessThan(700);
  });
  it("the small breaker really opens within seconds on a bad day", () => {
    const rng = new Rng(17);
    let calls = 0;
    const days = 2_000;
    for (let d = 0; d < days; d++) {
      const b = new CircuitBreaker({ window: 10, threshold: 0.5, openFor: 5, probes: 1 });
      while (b.trips === 0) {
        b.record(0, b.allow(0)!, rng.next() > 0.2);
        calls += 1;
      }
    }
    expect(calls / days / 200).toBeLessThan(1.5); // seconds at 200 calls per second
  });
  it("step-through runs end in the state that the text describes", () => {
    const [back, down] = (lesson("reliability-breaker").figures[0] as RaceFigure).runs;
    const states = (r: typeof back) => r.events.map((e) => e.stores[0].value);
    expect(states(back)).toEqual(["closed", "closed", "closed", "open", "open", "open", "closed", "closed"]);
    expect(back.events.filter((e) => e.stores[1].value === "refused")).toHaveLength(2);
    expect(states(down)).toEqual(["closed", "closed", "closed", "open", "open", "open", "open", "closed"]);
  });
  it("match values worked by hand: failover", () => {
    const l = lesson("reliability-failover");
    expect(l.predict.question).toContain("down from 8.5 hours"); // 4 x 2 + 0.25 x 2
    expect(l.predict.options.slice(0, 3)).toEqual(["About 58 minutes", "About 26 seconds", "About 4 minutes"]); // 3.8 + 24 + 30; (8 / 8,760)^2 of a year
    expect(bars("reliability-failover", 0)).toEqual([[0, 480, 30], [108, 48, 30], [3.8, 24, 30], [0.653, 9.6, 30]]);
    expect(bars("reliability-failover", 1)).toEqual([[100, 100], [100, 50], [100, 33.333]]);
    expect(l.decidingFactor).toContain("75 % of the remaining downtime"); // 30 / 40.25
  });
});

describe("Reliability Ramparts backdrop", () => {
  const frames = Array.from({ length: RAMPARTS_FRAMES }, (_, f) => paintRamparts(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < RAMPARTS_PALETTE.length)).toBe(true);
      expect(paintRamparts(f)).toEqual(px);
    });
    expect(paintRamparts(RAMPARTS_FRAMES)).toEqual(frames[0]);
  });
  it("moves the fires, banners and rain, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % RAMPARTS_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(200);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
