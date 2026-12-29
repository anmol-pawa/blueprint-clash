import { describe, expect, it } from "vitest";
import { DATA_VAULTS_DECK } from "@/content/cards/data-vaults";
import { systemLessonById } from "@/content/system-lessons/registry";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { VAULTS_FRAMES, VAULTS_PALETTE, paintVaults } from "@/game/battle/vaultsArt";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure, RaceFigure } from "@/lib/lessons/system";

const byId = (id: string) => DATA_VAULTS_DECK.find((c) => c.id === `dv-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-levels": "4", // 400^3 = 64 M < 100 M <= 400^4
  "maths-latest": "20",
  "maths-index-size": "About 10 GB", // 5e8 x 20
  "maths-vector-memory": "About 31 GB", // 1e7 x 3,072 = 30.7e9
  "maths-break-even": "About 10", // 200 / 21 = 9.5
  "maths-row-lock": "250", // 1 / 0.004
  "maths-bloom": "About 0.2", // 25 x 0.008
};

describe("Data Vaults deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(DATA_VAULTS_DECK)).toEqual([]);
    for (const c of DATA_VAULTS_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
    expect(byId("maths-bloom").prompt).toContain("about 0.8 %");
  });
  it("covers all seven topics and all three levels", () => {
    for (const t of ["choice", "index", "engine", "txn", "model", "vector", "maths"]) expect(DATA_VAULTS_DECK.filter((c) => c.topic === `H5.${t}`).length, t).toBeGreaterThanOrEqual(6);
    for (const level of [1, 2, 3]) expect(DATA_VAULTS_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = DATA_VAULTS_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / DATA_VAULTS_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the data lessons", () => {
  const table = (id: string, figure = 0) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const matrix = (id: string) => (lesson(id).figures[1] as MatrixFigure).rows.map((r) => r.cells.map((c) => c.text));
  it("isolation: who can break which rule", () => {
    const no = "never", retry = "never, but may end in an error", yes = "can happen";
    const cells = matrix("data-isolation");
    expect(cells[0]).toEqual([yes, yes, yes]);
    expect(cells[1].slice(0, 2)).toEqual([no, no]);
    expect(cells[2]).toEqual([retry, yes, no]);
    expect(cells[3]).toEqual([retry, retry, retry]);
    expect(lesson("data-isolation").atTenX).toContain("200 sales per second"); // 1 / 5 ms
  });
  it("isolation: step-through runs end in the state that the text describes", () => {
    const [seat, duty] = (lesson("data-isolation").figures[0] as RaceFigure).runs;
    expect(seat.events.at(-1)!.stores.map((s) => s.value)).toEqual(["0", "Ada, Bo"]);
    expect(duty.events.at(-1)!.stores.map((s) => s.value)).toEqual(["0", "0", "Ada, Bo"]);
    for (const run of [seat, duty]) for (const e of run.events.slice(0, -1)) expect(e.stores.some((s) => s.bad)).toBe(false);
  });
  it("index: times and entries", () => {
    const l = lesson("data-index");
    // 40 rows on a page: 2.5 M pages, 20.48 GB. 200,000 orders lie on 2.5 M (1 - e^-0.08) = 192,209 pages.
    expect(l.requirement).toContain("about 20 GB");
    expect(l.predict.question).toContain("about 5.4 ms"); // 3 levels + 1 leaf + 50 pages
    expect(l.predict.options[0]).toBe("About 19 s");
    expect(l.predict.explain).toContain("would take 20 s");
    expect(table("data-index").map((r) => r.slice(0, 3))).toEqual([["50", "20 s", "5.4 ms"], ["10 K", "20 s", "1 s"], ["200 K", "20 s", "19 s"], ["10 M", "20 s", "250 s"]]);
    expect(l.options[2].gain).toContain("2.4 ms"); // 3 + 1 + 20
    expect(l.options[3].gain).toContain("50 ms"); // 3 + 500 leaves
    expect(l.decidingFactor).toContain("**0.2 % of the table**");
    expect(matrix("data-index")).toEqual([
      ["50", "50", "100 M"],
      ["39 M", "137 K", "137 K"], // 20 x 1e8 / 51; 1e8 / 730 = 136,986
      ["20", "1", "100 M"],
      ["39 M", "137 K", "137 K"],
    ]);
  });
  it("storage engines: bytes written", () => {
    const l = lesson("data-engine");
    // 15 M receipts on 122 M pages touch 14.1 M of them: 77 times the data, plus the log.
    expect(l.predict.options[0]).toBe("About 390 MB");
    const bars = (l.figures[0] as BarsFigure).rows;
    expect(bars.map((r) => r.text)).toEqual(["390 MB/s", "95 MB/s", "26 MB/s", "10 MB/s"]);
    expect(bars.map((r) => r.values[0])).toEqual([5, 5, 5, 5]);
    expect(l.decidingFactor).toContain("wrong in 0.82 % of cases");
    expect(l.decidingFactor).toContain("about 0.1 useless reads"); // 17.5 x 0.0082 = 0.14
    expect(l.atTenX).toContain("946 MB of writes");
    expect(table("data-engine", 1)[0]).toEqual(["2", "7.1", "6.9", "7.1", "6.9"]);
  });
  it("modelling: operations", () => {
    const l = lesson("data-model");
    expect(l.predict.options[0]).toBe("About 10");
    expect(l.predict.explain).toContain("Each view saves 21 lookups");
    expect(l.predict.explain).toContain("2,500 views per change");
    expect(l.decidingFactor).toContain("507,500 operations per second, against 112,500 with lookups"); // 5,000 + 2,500 x 201; 110,000 + 2,500
    expect(l.atTenX).toContain("2.1 M row reads per second"); // 50,000 x 42
    expect(l.atTenX).toContain("about 54,020 operations"); // 10 x (5,000 + 2 x 201)
    expect(table("data-model")).toEqual([["1", "43", "23", "200"], ["10", "42", "22", "21"], ["100", "42", "22", "3"], ["1,000", "42", "22", "1.2"]]);
  });
});

describe("Data Vaults backdrop", () => {
  const frames = Array.from({ length: VAULTS_FRAMES }, (_, f) => paintVaults(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < VAULTS_PALETTE.length)).toBe(true);
      expect(paintVaults(f)).toEqual(px);
    });
    expect(paintVaults(VAULTS_FRAMES)).toEqual(frames[0]);
  });
  it("moves the wheel, the capsules and a drawer's light, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % VAULTS_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(200);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
