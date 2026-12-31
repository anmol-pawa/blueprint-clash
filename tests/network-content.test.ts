import { describe, expect, it } from "vitest";
import { NETWORK_HEIGHTS_DECK } from "@/content/cards/network-heights";
import { systemLessonById } from "@/content/system-lessons/registry";
import { HEIGHTS_FRAMES, HEIGHTS_PALETTE, paintHeights } from "@/game/battle/heightsArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import type { BarsFigure, CurveFigure } from "@/lib/lessons/system";
import { PLAYABLE_MODES } from "@/lib/siteInfo";

const byId = (id: string) => NETWORK_HEIGHTS_DECK.find((c) => c.id === `nh-${id}`)!;
const lesson = (id: string) => systemLessonById(id)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "maths-tls12": "After 200 ms", // 4 x 50
  "maths-edge": "After 120 ms", // 10 + 10 + 100
  "maths-slow-start": "3", // 69 packets; 10 + 20 + 40
  "maths-poll": "10,000",
  "maths-h1-rounds": "400 ms", // 8 x 50
  "maths-loss": "About 10 %", // 1 - 0.99^10 = 0.0956
};

describe("Network Heights deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(NETWORK_HEIGHTS_DECK)).toEqual([]);
    for (const c of NETWORK_HEIGHTS_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    expect(NETWORK_HEIGHTS_DECK.filter((c) => c.topic === "H2.maths").map((c) => c.id.slice(3)).sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("covers all seven topics and all three levels, and the home tile counts it right", () => {
    for (const t of ["dns", "transport", "http", "live", "cdn", "proxy", "maths"]) expect(NETWORK_HEIGHTS_DECK.filter((c) => c.topic === `H2.${t}`).length, t).toBeGreaterThanOrEqual(5);
    for (const level of [1, 2, 3]) expect(NETWORK_HEIGHTS_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(7);
    expect(PLAYABLE_MODES.find((m) => m.href.endsWith("network-heights"))!.blurb).toContain(`${NETWORK_HEIGHTS_DECK.length} cards`);
  });
  it("does not give the answer away by its length", () => {
    for (const sign of [1, -1]) {
      const odd = NETWORK_HEIGHTS_DECK.filter((c) => c.options.slice(1).every((o) => sign * (c.options[0].length - o.length) > 0));
      expect(odd.length / NETWORK_HEIGHTS_DECK.length, odd.map((c) => c.id).join(", ")).toBeLessThan(0.4);
    }
  });
});

describe("numbers quoted in the network lessons", () => {
  const table = (id: string, figure: number) => {
    const f = lesson(id).figures[figure] as CurveFigure;
    return f.tableRows.map((r) => [f.readouts[r].x, ...f.readouts[r].ys]);
  };
  const bars = (id: string) => (lesson(id).figures[0] as BarsFigure).rows;
  it("a new connection", () => {
    const l = lesson("network-connection");
    expect(l.predict.options).toEqual(["After about 450 ms", "After about 150 ms", "After about 300 ms", "After about 75 ms"]);
    expect(bars("network-connection").map((r) => r.text)).toEqual(["600 ms", "450 ms", "300 ms", "150 ms", "190 ms", "60 ms"]); // 20 + 20 + (20 + 130)
    expect(table("network-connection", 1)).toEqual([
      ["10 KB", "450 ms", "190 ms", "60 ms"], // 1 round
      ["50 KB", "750 ms", "230 ms", "100 ms"], // 35 packets, 3 rounds
      ["150 KB", "900 ms", "250 ms", "120 ms"], // 103 packets, 4 rounds
      ["1,000 KB", "1.35 s", "310 ms", "180 ms"], // 685 packets, 7 rounds: 9 x 150 = 1,350
    ]);
    expect(l.atTenX).toContain("**2,000 new ones per second**");
    expect(l.atTenX).toContain("**120,000** open"); // 2,000 x 60
    expect(l.atTenX).toContain("to 1.5 MB, it takes 7 rounds instead of 4"); // 1,028 packets; 6 rounds send 630, 7 send 1,270
  });
  it("live updates", () => {
    const l = lesson("network-live");
    expect(l.predict.options[0]).toBe("About 37 %"); // e^-1
    expect(l.predict.explain).toContain("waits 5.05 s on average");
    expect(bars("network-live").map((r) => [r.text, r.note!.split(" ").slice(3, 5).join(" ")])).toEqual([
      ["100,000 per second", "1.05 s"], // half the interval and half a round trip
      ["20,000 per second", "5.05 s"],
      ["21,000 per second", "50.5 ms"], // one per 0.1 + 0.99 x 0.95 x 10 = 9.5 s
      ["20,000 per second", "50 ms"],
    ]);
    expect(bars("network-live")[0].values[1] / 100_000).toBeCloseTo(Math.exp(-0.2), 9);
    expect(table("network-live", 1)).toEqual([
      ["1 s", "20,000", "200,000", "200,000"],
      ["10 s", "20,000", "21,000", "20,000"],
      ["60 s", "20,000", "8,400", "3,300"],
      ["600 s", "20,000", "6,800", "330"],
    ]);
    expect(l.atTenX).toContain("need about 20 servers");
    expect(l.atTenX).toContain("about 3,300 per second"); // 100,000 / 30
  });
  it("CDN", () => {
    const l = lesson("network-cdn");
    // Checked against a direct sum over the pages: 5 regions with 400 views per second each, kept for 60 s.
    const weights = Array.from({ length: 5_000 }, (_, i) => (i + 1) ** -0.9), total = weights.reduce((a, b) => a + b);
    const origin = (variants: number) => weights.reduce((s, w) => { const r = (400 * w) / total / variants; return s + (5 * variants * r) / (1 + 60 * r); }, 0);
    bars("network-cdn").forEach((r, i) => expect(r.values[0]).toBeCloseTo(origin([1, 4, 50][i]), 6));
    expect(bars("network-cdn").map((r) => r.text.split(" ")[0])).toEqual(["260", "570", "1,200"]);
    expect(l.predict.options.slice(0, 2)).toEqual(["About 1,200", "About 260"]);
    // The servers build 300 pages per second: enough for the right key, and far too few for the wrong one.
    expect(origin(1)).toBeLessThan(300);
    expect(l.decidingFactor).toContain("With 4 languages, 570 views per second get through");
    expect(l.decidingFactor).toContain("down to about 230"); // one fetch per page, language and lifetime for the whole world
    expect(weights.reduce((s, w) => { const r = (500 * w) / total; return s + (4 * r) / (1 + 60 * r); }, 0)).toBeCloseTo(227, 0);
    const rows = table("network-cdn", 1);
    expect(rows[2]).toEqual(["60 s", "260", "74"]);
  });
  it("HTTP versions", () => {
    const l = lesson("network-http");
    expect(bars("network-http").map((r) => r.text)).toEqual(["2.4 s", "400 ms", "80 ms"]);
    expect(l.predict.options.slice(0, 2)).toEqual(["About 65 %", "About 3.9 %"]); // about 1 - 0.99^105.5, and 1 - 0.99^4
    expect(l.decidingFactor).toContain("lost in 70 % of the cases"); // 1 - 0.99^120
    expect(table("network-http", 1)[1]).toEqual(["1 %", "11 %", "65 %", "3.9 %"]);
    expect(l.atTenX).toContain("HTTP/1.1 needs 50 rounds");
    expect(l.atTenX).toContain("so it takes 3 rounds");
  });
});

describe("Network Heights backdrop", () => {
  const frames = Array.from({ length: HEIGHTS_FRAMES }, (_, f) => paintHeights(f));
  it("paints every pixel from the palette, the same way every time", () => {
    frames.forEach((px, f) => {
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < HEIGHTS_PALETTE.length)).toBe(true);
      expect(paintHeights(f)).toEqual(px);
    });
    expect(paintHeights(HEIGHTS_FRAMES)).toEqual(frames[0]);
  });
  it("moves the cable cars, the waves and the clouds, and little else, also from the last frame to the first", () => {
    frames.forEach((a, f) => {
      const b = frames[(f + 1) % HEIGHTS_FRAMES];
      const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
      expect(changed).toBeGreaterThan(200);
      expect(changed / a.length).toBeLessThan(0.15);
    });
  });
});
