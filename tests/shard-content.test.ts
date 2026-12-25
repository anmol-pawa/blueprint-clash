import { describe, expect, it } from "vitest";
import { SHARD_ARCHIPELAGO_DECK } from "@/content/cards/shard-archipelago";
import { shardsForScatter } from "@/content/system-lessons/shard-archipelago";
import { systemLessonById } from "@/content/system-lessons/registry";
import { ARCHIPELAGO_FRAMES, ARCHIPELAGO_PALETTE, paintArchipelago } from "@/game/battle/archipelagoArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure } from "@/lib/lessons/system";
import { shardsForHotKey } from "@/lib/sim/shardPlan";
import { Ring, place } from "@/lib/sim/shardingSim";
import { Rng } from "@/lib/sim/rng";

const byId = (id: string) => SHARD_ARCHIPELAGO_DECK.find((c) => c.id === `sa-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "ring-mod-add": "80 %", // 4 of 20 hash values stay
  "cross-pagination": "20,200", // 20 x 1,010
  "maths-count": "15", // max(30 / 2, 40 / 5)
  "maths-double": "50 %",
  "maths-hot-load": "14.5 K/s", // 10,000 + 90,000 / 20
  "maths-hot-impossible": "No number is enough", // 10,000 > 8,000
  "maths-scatter-cap": "10,000 queries per second", // 1,000 / 0.1
  "maths-tail": "About 63 % of the time", // 1 - 0.99^100 = 1 - 0.366
};

describe("Shard Archipelago deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(SHARD_ARCHIPELAGO_DECK)).toEqual([]);
    for (const c of SHARD_ARCHIPELAGO_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("is right that a key above the limit cannot be helped by more shards", () => {
    expect(shardsForHotKey({ total: 200_000, hottest: 0.05 }, 8_000)).toBe(Infinity);
  });
  it("covers all six topics and all three levels", () => {
    for (const t of ["key", "ring", "hot", "cross", "reshard", "maths"]) expect(SHARD_ARCHIPELAGO_DECK.filter((c) => c.topic === `H6.${t}`).length, t).toBeGreaterThanOrEqual(6);
    for (const level of [1, 2, 3]) expect(SHARD_ARCHIPELAGO_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
  });
  it("does not give the answer away by its length", () => {
    const longest = SHARD_ARCHIPELAGO_DECK.filter((c) => c.options.slice(1).every((o) => o.length < c.options[0].length));
    expect(longest.length / SHARD_ARCHIPELAGO_DECK.length, longest.map((c) => c.id).join(", ")).toBeLessThan(0.4);
  });
});

describe("numbers quoted in the sharding lessons", () => {
  const bars = (id: string) => (lesson(id).figures[0] as BarsFigure).rows.map((r) => r.text);
  const table = (id: string, figure = 0) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  it("match values worked by hand", () => {
    expect(bars("shard-partition-key")).toEqual(["20,000", "8,750", "1,625", "1,250"]); // 8,000 + 12,000 / 16; 400 + 19,600 / 16
    expect(bars("shard-rebalancing")).toEqual(["9.1 TB", "0.91 TB", "5 TB", "5 TB"]);
    expect(lesson("shard-rebalancing").predict.options[0]).toBe("About 91 %"); // 10 / 11
    expect(lesson("shard-rebalancing").decidingFactor).toContain("about 13 hours, and 0.91 TB about 1.3"); // 9.09e12 / 2e8 / 3,600 = 12.6
    expect(lesson("shard-hot-key").predict.options).toEqual(["95", "17", "18", "34"]); // 95,000 / 1,000
    expect(lesson("shard-hot-key").decidingFactor).toContain("needs 18 shards instead of 95"); // 95,000 / 5,500 = 17.3
    expect(lesson("shard-hot-key").atTenX).toContain("10 pieces you need 950 shards, into 100 pieces 173"); // 950,000 / 1,000; / 5,500
    expect(lesson("shard-cross-shard").predict.options).toEqual(["About 46,000", "About 76,000", "About 80,000", "About 10,000"]); // 80,000 x 100 / 175
    expect(lesson("shard-cross-shard").predict.explain).toContain("175 lookups");
    expect(lesson("shard-cross-shard").decidingFactor).toContain("48,000, which is 60 %");
    expect(shardsForScatter(60_000, 0.05)).toBe(29); // 0.95 / (1/12 - 0.05) = 28.5
    expect(shardsForScatter(600_000, 0.05)).toBe(Infinity);
    expect(table("shard-hot-key")).toEqual([
      ["10", "14.5 K", "10.8 K", "10 K", "10 K"],
      ["100", "5.95 K", "2.2 K", "1.45 K", "1 K"],
      ["1 K", "5.1 K", "1.35 K", "595", "100"],
    ]);
  });
  it("the uneven ring is what randomly built rings show", () => {
    const quoted = Object.fromEntries(table("shard-rebalancing", 1).map(([x, , ten]) => [x, Number.parseFloat(ten)]));
    expect(quoted["1"]).toBeCloseTo(2.93, 2); // 1 + 1/2 + ... + 1/10
    const rng = new Rng(5), ids = Array.from({ length: 10 }, (_, i) => i);
    for (const v of [8, 64]) {
      let sum = 0;
      const runs = 60, keys = 20_000;
      for (let r = 0; r < runs; r++) {
        const ring = new Ring(ids.flatMap((node) => Array.from({ length: v }, () => ({ node, position: rng.next() }))));
        sum += (Math.max(...place("ring", keys, ids, { seed: r + 1, ring }).counts) * 10) / keys;
      }
      expect(Math.abs(sum / runs / quoted[String(v)] - 1), `${v} positions`).toBeLessThan(0.07);
    }
  });
});

describe("Shard Archipelago backdrop", () => {
  it("paints every pixel from the palette, the same way every time", () => {
    for (let f = 0; f < ARCHIPELAGO_FRAMES; f++) {
      const px = paintArchipelago(f);
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < ARCHIPELAGO_PALETTE.length)).toBe(true);
      expect(paintArchipelago(f)).toEqual(px);
    }
  });
  it("animates the sea and little else", () => {
    const a = paintArchipelago(0), b = paintArchipelago(1);
    const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
    expect(changed).toBeGreaterThan(200);
    expect(changed / a.length).toBeLessThan(0.15);
  });
});
