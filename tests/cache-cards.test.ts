import { describe, expect, it } from "vitest";
import { CACHE_CAVERNS_DECK } from "@/content/cards/cache-caverns";
import { CAVERNS_FRAMES, CAVERNS_PALETTE, paintCaverns } from "@/game/battle/cavernsArt";
import { SCENE_H, SCENE_W } from "@/game/battle/paint";
import { validateCards } from "@/lib/battle/cards";
import { zipfPopularity } from "@/lib/sim/cache";
import { simulateLru } from "@/lib/sim/cacheSim";

const byId = (id: string) => CACHE_CAVERNS_DECK.find((c) => c.id === `cc-${id}`)!;

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "where-layers": "2 %", // 0.2 x 0.1
  "where-hot-copies": "5", // 300 / 60
  "patterns-cache-down": "20 times its usual read load", // 1 / 0.05
  "stampede-count": "About 1,000", // 1 + 2,000 x 0.5
  "stampede-per-server": "Up to 40", // 25 expected requests per server: all of them miss
  "stampede-early": "About 3, however busy the key is", // e
  "eviction-bloom": "About 120 MB", // 9.585 bits x 10^8 / 8
  "maths-mean": "6 ms", // 0.9 + 5.1
};

describe("Cache Caverns deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(CACHE_CAVERNS_DECK)).toEqual([]);
    for (const c of CACHE_CAVERNS_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every computed card", () => {
    for (const [id, answer] of Object.entries(ANSWERS)) expect(byId(id).options[byId(id).answer[0]], id).toBe(answer);
  });
  it("quotes hit ratios that an exact LRU simulation reproduces", () => {
    const p = zipfPopularity(20_000, 1);
    const sim = (capacity: number) => {
      const r = simulateLru(p, capacity, 400_000, 5, 100_000);
      return (100 * r.hits) / r.requests;
    };
    const quoted = (id: string) => [...byId(id).options[0].matchAll(/(\d+) %/g)].map((m) => Number(m[1]));
    expect(Math.abs(quoted("maths-small-cache")[0] - sim(200))).toBeLessThan(1.5);
    const [ten, twenty] = quoted("maths-double");
    expect(Math.abs(ten - sim(2000))).toBeLessThan(1.5);
    expect(Math.abs(twenty - sim(4000))).toBeLessThan(1.5);
  });
  it("covers all six topics and all three levels", () => {
    for (const t of ["where", "patterns", "invalidation", "stampede", "eviction", "maths"]) expect(CACHE_CAVERNS_DECK.filter((c) => c.topic === `H4.${t}`).length, t).toBeGreaterThanOrEqual(5);
    for (const level of [1, 2, 3]) expect(CACHE_CAVERNS_DECK.filter((c) => c.level === level).length).toBeGreaterThanOrEqual(8);
  });
  it("does not give the answer away by its length", () => {
    const longest = CACHE_CAVERNS_DECK.filter((c) => {
      const right = Math.max(...c.answer.map((i) => c.options[i].length));
      return c.options.every((o, i) => c.answer.includes(i) || o.length < right);
    });
    expect(longest.length / CACHE_CAVERNS_DECK.length, longest.map((c) => c.id).join(", ")).toBeLessThan(0.4);
  });
});

describe("Cache Caverns backdrop", () => {
  it("paints every pixel from the palette, the same way every time", () => {
    for (let f = 0; f < CAVERNS_FRAMES; f++) {
      const px = paintCaverns(f);
      expect(px.length).toBe(SCENE_W * SCENE_H);
      expect(px.every((v) => v < CAVERNS_PALETTE.length)).toBe(true);
      expect(paintCaverns(f)).toEqual(px);
    }
  });
  it("animates only a small part of the scene", () => {
    const a = paintCaverns(0), b = paintCaverns(1);
    const changed = a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);
    expect(changed).toBeGreaterThan(50);
    expect(changed / a.length).toBeLessThan(0.05);
  });
});
