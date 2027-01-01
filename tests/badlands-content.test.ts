import { describe, expect, it } from "vitest";
import { PLATFORM_BADLANDS_DECK } from "@/content/cards/platform-badlands";
import { systemLessonById } from "@/content/system-lessons/registry";
import { BADLANDS_FRAMES, BADLANDS_PALETTE, paintBadlands } from "@/game/battle/badlandsArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure } from "@/lib/lessons/system";
import { PLAYABLE_MODES } from "@/lib/siteInfo";

const byId = (id: string) => PLATFORM_BADLANDS_DECK.find((c) => c.id === `pb-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-train": "About 64 %", // 1 - 0.95^20 = 1 - 0.358
  "maths-fanout": "About 39 %", // 1 - 0.99^50 = 1 - 0.605
  "maths-hll": "About 12 KB", // 16,384 x 6 / 8
  "maths-bloom": "About 1.2 GB", // 9.585 bits x 1e9 / 8
  "maths-scan": "About 1 hour", // 36e12 / 1e10
  "maths-positions": "About 3.5 billion", // 40,000 x 86,400
};

describe("Platform Port and Big Data Badlands deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(PLATFORM_BADLANDS_DECK)).toEqual([]);
    for (const c of PLATFORM_BADLANDS_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    expect(PLATFORM_BADLANDS_DECK.filter((c) => c.topic === "H13.maths").map((c) => c.id.slice(3)).sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all eight topics and all three levels, and the home tile counts it right", () => {
    for (const t of ["services", "containers", "cost", "search", "geo", "sketches", "pipelines", "maths"]) expect(PLATFORM_BADLANDS_DECK.filter((c) => c.topic === `H13.${t}`).length, t).toBeGreaterThanOrEqual(6);
    for (const level of [1, 2, 3]) expect(PLATFORM_BADLANDS_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(10);
    expect(PLAYABLE_MODES.find((m) => m.href.endsWith("platform-badlands"))!.blurb).toContain(`${PLATFORM_BADLANDS_DECK.length} cards`);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = PLATFORM_BADLANDS_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / PLATFORM_BADLANDS_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the badlands lessons", () => {
  const table = (id: string, figure: number) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const bars = (id: string, figure: number) => (lesson(id).figures[figure] as BarsFigure).rows;
  it("one program or many services", () => {
    const l = lesson("platform-split");
    expect(l.predict.options[0]).toBe("On about 22 % of the days"); // 1 - 0.98^12 = 0.215
    expect(l.decidingFactor).toContain("holds up 2.3 good changes"); // 12 x 0.98 - 12 x 0.785
    expect(l.decidingFactor).toContain("on 91 % of the days"); // 1 - 0.98^120
    expect(table("platform-split", 1)).toEqual([["1", "1 %", "0.1 %"], ["6", "5.9 %", "0.6 %"], ["25", "22 %", "2.5 %"], ["100", "63 %", "9.5 %"]]);
    expect(l.atTenX).toContain("takes 60 ms");
    expect(l.atTenX).toContain("takes 72 ms"); // 60 + 6 x 2
  });
  it("what is near", () => {
    const l = lesson("data-nearby");
    expect(l.predict.options[0]).toBe("About 69 %"); // 8 / (3 pi) - 1 / (2 pi) = 0.849 - 0.159
    expect(l.decidingFactor).toContain("every 94 s"); // pi / (4 x 30) h
    expect(l.decidingFactor).toContain("4.2 % of the updates"); // 4 / 94.2
    // pi x 4 + 4 x 2 x s + s^2, over s^2 and times 20
    expect(table("data-nearby", 1)[2]).toEqual(["1 km", "22", "430"]); // 12.57 + 8 + 1 = 21.6
    expect(table("data-nearby", 1)[4]).toEqual(["10 km", "2", "3,900"]); // 192.6 / 100 = 1.9, printed as a whole number
    const rows = bars("data-nearby", 0);
    expect(new Set(rows.map((r) => r.values[0])).size).toBe(1); // every way finds the same drivers
    const read = rows.map((r) => r.values[0] + r.values[1]);
    expect(read[0]).toBe(50_000);
    expect(read[1]).toBeGreaterThan(2 * read[2]);
    expect(l.mistakes).toContain("`gcpuzg` and `u10hb5`: not one letter is the same");
  });
  it("sketches", () => {
    const l = lesson("data-sketches");
    expect(l.options[2].cost).toContain("at most 50,000 of 500 million here, with 99 % certainty"); // e / 27,183 = 1e-4; 1 - e^-5
    expect(l.decidingFactor).toContain("**25 GB per day**"); // 2 million x 12,288
    expect(l.decidingFactor).toContain("take **4 GB** at most"); // 500 million x 8
    expect(l.decidingFactor).toContain("up to 1,536 viewers"); // 12,288 / 8
    expect(bars("data-sketches", 1).map((r) => r.text)).toEqual(["280 million", "97 million", "97 million"]); // 100 x (1 - 0.6^7)
  });
  it("windows", () => {
    const l = lesson("data-windows");
    expect(l.predict.options[0]).toBe("About 2.4 h"); // 0.01297 e^(-W / 30 min) = 0.0001: W = 30 x ln 129.7 = 146 min
    expect(l.predict.explain).toContain("1.4 % are missing"); // 0.03 x 0.5 x (1 - e^-2) + 0.97 x 2 / 3,600
    const cells = (l.figures[0] as MatrixFigure).rows.map((r) => r.cells.map((c) => (c.ok ? "+" : "-")).join(""));
    expect(cells).toEqual(["+--", "+-+", "-++", "+++", "-++"]);
    expect((l.figures[0] as MatrixFigure).rows[2].cells[1].text).toBe("0.01 % missing");
    expect(table("data-windows", 1).map((r) => r[0])).toEqual(["1 s", "60 s", "10 min", "60 min", "3 h"]);
    expect(l.decidingFactor).toContain("350 GB here"); // 20,000 x 86,400 x 200
    expect(l.decidingFactor).toContain("through in 58 min"); // 3,456 s
    expect(l.atTenX).toContain("for 9.6 h, and 50 machines for 12 min");
  });
});

describe("Badlands backdrop", () => {
  const frames = Array.from({ length: BADLANDS_FRAMES }, (_, f) => paintBadlands(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < BADLANDS_PALETTE.length)).toBe(true);
      expect(paintBadlands(f)).toEqual(px);
    });
    expect(paintBadlands(BADLANDS_FRAMES)).toEqual(frames[0]);
  });
  it("moves the load, the arms, the smoke and the birds, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % BADLANDS_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(150);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
