import { describe, expect, it } from "vitest";
import { MESSAGE_HARBOR_DECK } from "@/content/cards/message-harbor";
import { systemLessonById } from "@/content/system-lessons/registry";
import { HARBOR_FRAMES, HARBOR_PALETTE, paintHarbor } from "@/game/battle/harborArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure, MatrixFigure, RaceFigure } from "@/lib/lessons/system";

const byId = (id: string) => MESSAGE_HARBOR_DECK.find((c) => c.id === `mh-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "retry-layers": "9", // 3 x 3
  "maths-backlog": "About 48,000", // (1,100 - 300) x 60
  "maths-drain": "About 4 minutes", // 48,000 / (300 - 100) = 240 s
  "maths-partitions": "8", // 20 - 12
  "maths-uneven": "12 consumers", // 750 per partition: nobody may hold two
  "maths-backoff": "15 seconds", // 1 + 2 + 4 + 8
  "maths-dead": "About 1,000", // 0.1^3 of a million
};

describe("Message Harbor deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(MESSAGE_HARBOR_DECK)).toEqual([]);
    for (const c of MESSAGE_HARBOR_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all seven topics and all three levels", () => {
    for (const t of ["flow", "log", "delivery", "retry", "outbox", "stream", "maths"]) expect(MESSAGE_HARBOR_DECK.filter((c) => c.topic === `H8.${t}`).length, t).toBeGreaterThanOrEqual(6);
    for (const level of [1, 2, 3]) expect(MESSAGE_HARBOR_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = MESSAGE_HARBOR_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / MESSAGE_HARBOR_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the messaging lessons", () => {
  const table = (id: string) => {
    const f = lesson(id).figures[0] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const verdicts = (id: string) => (lesson(id).figures[1] as MatrixFigure).rows.map((r) => r.cells.map((c) => c.ok));
  it("match values worked by hand: bursts", () => {
    const l = lesson("message-burst");
    expect(l.predict.options[0]).toBe("About 20 minutes"); // 1,600 x 300 / 400 = 1,200 s
    expect(l.predict.explain).toContain("480,000 tickets, and 480,000 / 400 = 1,200 seconds. Clearing the queue takes even longer, 40 minutes"); // 480,000 / 200
    expect(l.decidingFactor).toContain("**100 workers**"); // (2,000 / D - 1) x 300 = 300 at D = 1,000
    expect(table("message-burst")).toEqual([
      ["40", "4 min", "10 min", "20 min"], // (2,000 / 400 - 1) = 4 times the burst
      ["60", "2.3 min", "5.8 min", "12 min"], // 2.33 times
      ["100", "1 min", "2.5 min", "5 min"],
      ["200", "0 min", "0 min", "0 min"],
    ]);
    expect((l.figures[1] as BarsFigure).rows.map((r) => r.values)).toEqual([[480_000, 0], [240_000, 240_000], [0, 480_000]]);
    expect(l.atTenX).toContain("reaches 5.9 million tickets, and the last one waits 4.1 hours"); // 19,600 x 300; / 400 / 3,600
  });
  it("match values worked by hand: order", () => {
    const l = lesson("message-order");
    expect(l.predict.options[0]).toBe("No, they fall behind by 2,000 scans every second"); // 12,000 - (8 x 500 + 16 x 375)
    expect(l.decidingFactor).toContain("48 partitions and 24 consumers just manage");
    expect(table("message-order")).toEqual([
      ["8", "4,000", "4,000", "4,000"],
      ["16", "8,000", "8,000", "8,000"],
      ["24", "8,000", "10,000", "12,000"],
      ["32", "8,000", "12,000", "12,000"],
      ["48", "8,000", "12,000", "12,000"],
    ]);
    expect(l.atTenX).toContain("at least 240 consumers");
    expect(l.atTenX).toContain("**90 % of the parcels**"); // 1 - 48 / 480
  });
  it("match values worked by hand: delivery", () => {
    expect(verdicts("message-delivery")).toEqual([[false, true], [true, false], [true, false], [true, true]]);
    expect(lesson("message-delivery").atTenX).toContain("200 a day now, and **2,000 a day**"); // 2 million / 10,000
  });
  it("match values worked by hand: outbox", () => {
    expect(verdicts("message-outbox")).toEqual([[false, true, true], [true, false, true], [true, false, true], [true, true, false]]);
    // 5.787 orders per second / 10 instances x 0.005 s x 40 x 365 = 42.2; 500,000 / 1,440 = 347.
    expect(lesson("message-outbox").decidingFactor).toContain("about 42 times a year");
    expect(lesson("message-outbox").decidingFactor).toContain("loses about 347 events");
  });
  it("mark something as wrong only at the end of a run", () => {
    for (const id of ["message-delivery", "message-outbox"]) for (const r of (lesson(id).figures[0] as RaceFigure).runs) expect(r.events.map((e) => e.stores.some((s) => s.bad)).indexOf(true), r.label).toBe(r.events.length - 1);
  });
});

describe("Message Harbor backdrop", () => {
  const frames = Array.from({ length: HARBOR_FRAMES }, (_, f) => paintHarbor(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < HARBOR_PALETTE.length)).toBe(true);
      expect(paintHarbor(f)).toEqual(px);
    });
  });
  it("moves the crate, the belt and the water, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % HARBOR_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(200);
      expect(changed / a.length).toBeLessThan(0.15);
    });
    // The belt runs on without a jump, also from the last frame to the first: what is drawn moves 8 pixels per frame.
    const row = 92 * SCENE_W, parcel = [19, 23]; // outlines and paper, colours the sea does not use
    frames.forEach((a, f) => {
      const drawn = Array.from({ length: 100 }, (_, i) => 20 + i).filter((x) => parcel.includes(a[row + x]));
      expect(drawn.length).toBeGreaterThan(20);
      for (const x of drawn) expect(frames[(f + 1) % HARBOR_FRAMES][row + x + 8], `frame ${f}, x ${x}`).toBe(a[row + x]);
    });
  });
});
