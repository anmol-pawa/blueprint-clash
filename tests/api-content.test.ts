import { describe, expect, it } from "vitest";
import { API_FORGE_DECK } from "@/content/cards/api-forge";
import { systemLessonById } from "@/content/system-lessons/registry";
import { FORGE_FRAMES, FORGE_PALETTE, paintForge } from "@/game/battle/forgeArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure, RaceFigure } from "@/lib/lessons/system";

const byId = (id: string) => API_FORGE_DECK.find((c) => c.id === `af-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-window": "200",
  "maths-drain": "About 2", // 60 / (50 - 20)
  "maths-repeats": "20", // 5 turns x 4
  "maths-offset": "100,000", // 2,000 x 50
  "maths-export": "About 501 million", // 1,000 x 1,000 x 1,001 / 2 = 500.5 M
  "maths-refresh": "About 5,000", // 3 M / 601
  "maths-key-storage": "About 4 GB", // 4.32 M x 1 KB
  "maths-polling": "1,000",
};

describe("API Forge deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(API_FORGE_DECK)).toEqual([]);
    for (const c of API_FORGE_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    expect(API_FORGE_DECK.filter((c) => c.topic === "H9.maths").map((c) => c.id.slice(3)).sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all nine topics and all three levels", () => {
    for (const t of ["rest", "error", "page", "key", "limit", "auth", "async", "version", "maths"]) expect(API_FORGE_DECK.filter((c) => c.topic === `H9.${t}`).length, t).toBeGreaterThanOrEqual(5);
    for (const level of [1, 2, 3]) expect(API_FORGE_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = API_FORGE_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / API_FORGE_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the API lessons", () => {
  const table = (id: string, figure: number) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const matrix = (id: string, figure: number) => (lesson(id).figures[figure] as MatrixFigure).rows.map((r) => r.cells.map((c) => c.text));
  it("idempotency: which design fails, and how the runs end", () => {
    const l = lesson("api-idempotency"), no = "never", yes = "can happen";
    expect(matrix("api-idempotency", 1)).toEqual([[yes, no], [yes, no], [no, yes], [yes, no], [no, no], [no, no]]);
    const [twice, stuck] = (l.figures[0] as RaceFigure).runs;
    expect(twice.events.at(-1)!.stores.map((s) => s.value)).toEqual(["2", "with result", "yes"]);
    expect(stuck.events.at(-1)!.stores.map((s) => s.value)).toEqual(["0", "no result yet", "no"]);
    expect(stuck.events.at(-1)!.stores[2].bad).toBe(true);
    expect(l.predict.explain).toContain("17,280 lost answers per day"); // 100 / 500 x 86,400
    expect(l.atTenX).toContain("86 million rows");
    expect(l.atTenX).toContain("86 GB");
  });
  it("paging: repeats, losses and entries", () => {
    const l = lesson("api-paging");
    expect(l.predict.options[0]).toBe("54"); // 9 x 6
    expect(new Set(l.predict.options).size).toBe(4);
    expect(matrix("api-paging", 0)).toEqual([
      ["54 shown twice", "45 missed", "all fine"],
      ["all fine", "all fine", "36 missed"], // 9 borders x 4
      ["all fine", "all fine", "all fine"],
    ]);
    expect(table("api-paging", 1)).toEqual([["1", "20", "20"], ["10", "200", "20"], ["100", "2,000", "20"], ["1,000", "20,000", "20"], ["10,000", "200,000", "20"]]);
    expect(l.atTenX).toContain("**50 billion index entries**"); // 10,000 pages x 5 M on average
  });
  it("rate limits: bursts, memory and refusals", () => {
    const l = lesson("api-rate-limit");
    expect(l.predict.options).toEqual(["200", "100", "2", "6,000"]);
    // 100 + 100 / 60 rounded up; 20 + 1 whole token in a second.
    expect((l.figures[0] as BarsFigure).rows.map((r) => r.text)).toEqual(["200", "102", "100", "21"]);
    expect(l.options[1].cost).toContain("800 MB"); // 1 M x 100 x 8 bytes
    expect(l.decidingFactor).toContain("6.4 % of the time with a bucket of 5, and 0.19 % with a bucket of 20");
    // At 1.5 times the limit, at least a third has to be refused.
    const overload = table("api-rate-limit", 1).at(-1)!;
    for (const v of overload.slice(1)) expect(parseFloat(v)).toBeGreaterThanOrEqual(33);
  });
  it("sessions: calls to the login service", () => {
    const l = lesson("api-sessions");
    expect(l.predict.options[0]).toBe("About 2,200"); // 2 M / 910
    expect(l.predict.options[1]).toBe("About 200,000");
    expect(l.predict.options[2]).toBe("About 36,000"); // 40 M copies / (900 + 200)
    expect(l.options[3].gain).toContain("about 1,400 entries"); // 3 x 450 = 1,350
    expect(l.atTenX).toContain("about 22,000 calls per second");
    expect(table("api-sessions", 0).map((r) => r[3])).toEqual(["100,000", "29,000", "2,200", "550", "23"]);
  });
});

describe("API Forge backdrop", () => {
  const frames = Array.from({ length: FORGE_FRAMES }, (_, f) => paintForge(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < FORGE_PALETTE.length)).toBe(true);
      expect(paintForge(f)).toEqual(px);
    });
    expect(paintForge(FORGE_FRAMES)).toEqual(frames[0]);
  });
  it("moves the wheel, the water and the fire, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % FORGE_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(200);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
