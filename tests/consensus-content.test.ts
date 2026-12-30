import { describe, expect, it } from "vitest";
import { CONSENSUS_CITADEL_DECK } from "@/content/cards/consensus-citadel";
import { systemLessonById } from "@/content/system-lessons/registry";
import { CITADEL_FRAMES, CITADEL_PALETTE, paintCitadel } from "@/game/battle/citadelArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure, RaceFigure } from "@/lib/lessons/system";
import { PLAYABLE_MODES } from "@/lib/siteInfo";

const byId = (id: string) => CONSENSUS_CITADEL_DECK.find((c) => c.id === `cz-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-majority-7": "3", // majority 4
  "maths-latency": "2 ms", // itself and the two fastest
  "maths-avail": "About 0.03 % of the time", // 3 x 0.01^2
  "maths-rival": "About 13 %", // 1 - (29/30)^4 = 0.127
  "maths-flake": "About 4 million", // 4,096 x 1,000
  "maths-birthday": "5 billion", // 1.177 x 2^32 = 5.06e9
};

describe("Consensus Citadel deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(CONSENSUS_CITADEL_DECK)).toEqual([]);
    for (const c of CONSENSUS_CITADEL_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    expect(CONSENSUS_CITADEL_DECK.filter((c) => c.topic === "H10.maths").map((c) => c.id.slice(3)).sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
    expect(byId("maths-birthday").prompt).toContain("reach 50 %?");
  });
  it("covers all seven topics and all three levels, and the home tile counts it right", () => {
    for (const t of ["failure", "raft", "election", "time", "coord", "ids", "maths"]) expect(CONSENSUS_CITADEL_DECK.filter((c) => c.topic === `H10.${t}`).length, t).toBeGreaterThanOrEqual(5);
    for (const level of [1, 2, 3]) expect(CONSENSUS_CITADEL_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
    expect(PLAYABLE_MODES.find((m) => m.href.endsWith("consensus-citadel"))!.blurb).toContain(`${CONSENSUS_CITADEL_DECK.length} cards`);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = CONSENSUS_CITADEL_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / CONSENSUS_CITADEL_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the consensus lessons", () => {
  const table = (id: string, figure: number) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  it("Raft: only the full set of rules is safe, and each run ends with the loss", () => {
    const l = lesson("consensus-log");
    expect((l.figures[1] as MatrixFigure).rows.map((r) => r.cells[0].ok)).toEqual([false, false, false, true]);
    for (const r of (l.figures[0] as RaceFigure).runs) expect(r.events.map((e) => e.stores.some((s) => s.bad)).indexOf(true)).toBe(r.events.length - 1);
    // The verdict of the third run names these nodes.
    expect((l.figures[0] as RaceFigure).runs[2].events.at(-1)).toMatchObject({ actor: "Node B", text: expect.stringContaining("with the vote of A, without x") });
    expect((l.figures[0] as RaceFigure).runs[1].events.at(-1)).toMatchObject({ actor: "Node C", text: expect.stringContaining("with the vote of A, without x") });
    expect(l.atTenX).toContain("only 500 fit into a second"); // 1 / 2 ms
    expect(l.atTenX).toContain("at least 4 at a time"); // 2,000 / 500
  });
  it("elections", () => {
    const l = lesson("consensus-election");
    const rows = (l.figures[0] as BarsFigure).rows;
    expect(rows.map((r) => r.text)).toEqual(["190 ms", "610 ms", "1.2 s", "6 s"]); // t + t / 5 + 10 ms
    expect(rows.map((r) => r.note!.split(": ")[1])).toEqual(["about 320 a day", "about 10 a day", "about one in 15 days", "practically none"]); // 1,440 x e^-1.5, e^-5, e^-10
    expect(table("consensus-election", 1)).toEqual([
      ["10 ms", "75 %", "94 %", "98 %"], // 1 - 0.5^2, ^4, ^6
      ["50 ms", "19 %", "34 %", "47 %"], // 0.9
      ["100 ms", "9.8 %", "19 %", "26 %"], // 0.95
      ["300 ms", "3.3 %", "6.5 %", "9.6 %"],
    ]);
    expect(l.atTenX).toContain("a rival in 80 %"); // 1 - (2/3)^4
  });
  it("clocks", () => {
    const l = lesson("consensus-time");
    expect(l.predict.options[0]).toBe("About 32 % of the time"); // 0.8^2 / 2
    expect(table("consensus-time", 0)[1]).toEqual(["20 ms", "0 %", "13 %", "32 %", "41 %"]); // 0, 0.5^2 / 2, 0.8^2 / 2, 0.9^2 / 2
    const runs = (l.figures[1] as RaceFigure).runs.map((r) => r.events.at(-1)!.stores.map((s) => s.value));
    expect(runs).toEqual([
      ["clock 140, counter 1, vector (1, 0)", "clock 120, counter 3, vector (1, 2)"],
      ["clock 145, counter 2, vector (2, 0)", "clock 110, counter 1, vector (0, 1)"],
    ]);
  });
  it("ids", () => {
    const l = lesson("consensus-ids");
    expect(l.predict.options[0]).toBe("About 64 %"); // 1 - e^(-(4.32e9)^2 / 2^64) = 1 - e^-1.01
    expect(l.predict.explain).toContain("after about 2.4 hours"); // sqrt(0.0201 x 2^63) = 4.3e8, at 50,000 per second
    expect(table("consensus-ids", 0)).toEqual([
      ["100,000", "69 %", "under 0.1 %", "under 0.1 %"], // 1 - e^(-5e9 / 4.29e9)
      ["1 billion", "over 99 %", "5.3 %", "under 0.1 %"],
      ["10 billion", "over 99 %", "over 99 %", "under 0.1 %"],
      ["1 billion billion", "over 99 %", "over 99 %", "9 %"], // 5e35 / 5.3e36
    ]);
    expect(l.atTenX).toContain("makes 2,500 ids per second. The counter allows 4,096,000");
    expect(l.atTenX).toContain("last 69 years");
  });
});

describe("Consensus Citadel backdrop", () => {
  const frames = Array.from({ length: CITADEL_FRAMES }, (_, f) => paintCitadel(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < CITADEL_PALETTE.length)).toBe(true);
      expect(paintCitadel(f)).toEqual(px);
    });
    expect(paintCitadel(CITADEL_FRAMES)).toEqual(frames[0]);
  });
  it("moves the light and the snow, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % CITADEL_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(200);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
