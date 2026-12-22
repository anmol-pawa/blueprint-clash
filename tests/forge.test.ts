import { describe, expect, it } from "vitest";
import { FORGE_BY_ID, FORGE_SCENARIOS } from "@/content/forge/registry";
import { fanOutPerSecond, missTraffic } from "@/lib/estimation";
import { acceptedRange, forgeStars, gradeStep, rulerPosition, solveAll, variant, variantCount } from "@/lib/forge/engine";
import { formatQuantity, parseQuantity, UNIT_KEYS } from "@/lib/forge/quantity";
import type { Quantity } from "@/lib/forge/types";

describe("new solvers", () => {
  it("fan-out: 100M posts x 200 followers is about 231K inserts a second", () => {
    expect(fanOutPerSecond(100e6, 200)).toBeCloseTo(231_481.48, 1);
  });
  it("only misses pass a cache, and a ratio outside 0..1 is refused", () => {
    expect(missTraffic(100, 0.95)).toBeCloseTo(5, 9);
    expect(missTraffic(100, 1)).toBe(0);
    expect(() => missTraffic(1, 1.1)).toThrow(RangeError);
  });
});

describe("reading and showing quantities", () => {
  it.each<[string, Quantity, number]>([
    ["1,200", "count", 1200],
    ["12k", "perSecond", 12_000],
    ["1.2 M", "count", 1.2e6],
    ["5 million", "count", 5e6],
    ["3 billion", "count", 3e9],
    ["3e5", "perSecond", 3e5],
    ["40K/s", "perSecond", 40_000],
    ["40k qps", "perSecond", 40_000],
    ["900 / s", "perSecond", 900],
    [".5 TB", "bytes", 5e11],
    ["3.5tb", "bytes", 3.5e12],
    ["1 KiB", "bytes", 1024],
    ["2 GiB", "bytes", 2 * 1024 ** 3],
    ["500 bytes", "bytes", 500],
    ["8 Gbps", "bitsPerSecond", 8e9],
    ["8 Gbit/s", "bitsPerSecond", 8e9],
    ["8 Gb/s", "bitsPerSecond", 8e9],
    ["1 GB/s", "bitsPerSecond", 8e9],
    ["1 MBps", "bitsPerSecond", 8e6],
    ["8.76 h", "duration", 31_536],
    ["5 min", "duration", 300],
    ["90", "duration", 90],
    ["2 days", "duration", 172_800],
  ])("reads %s as %s", (text, q, value) => {
    expect(parseQuantity(text, q)).toBeCloseTo(value, 6);
  });
  it.each<[string, Quantity]>([["", "count"], ["abc", "count"], ["0", "count"], ["-5", "count"], ["5 GB", "count"], ["5 h", "bytes"], ["1.2.3", "count"], ["1,2", "count"], ["5 Gbps", "bytes"], ["3 ib", "bytes"]])("refuses %s for %s", (text, q) => {
    expect(parseQuantity(text, q)).toBeNull();
  });
  it("every unit key is readable for its quantity", () => {
    for (const [q, keys] of Object.entries(UNIT_KEYS)) for (const k of keys) expect(parseQuantity(`2 ${k}`, q as Quantity), `${q} ${k}`).not.toBeNull();
  });
  it("shows three significant digits and never 1000 of a unit", () => {
    expect(formatQuantity(1157.4, "perSecond")).toBe("1.16 K/s");
    expect(formatQuantity(999_999, "count")).toBe("1 million");
    expect(formatQuantity(999_999, "bytes")).toBe("1 MB");
    expect(formatQuantity(7.4e11, "bitsPerSecond")).toBe("740 Gbit/s");
    expect(formatQuantity(31_536, "duration")).toBe("8.76 h");
    expect(formatQuantity(3, "count")).toBe("3");
  });
  it("what the forge shows can be typed back in", () => {
    const amounts: [Quantity, number][] = [["perSecond", 23_148], ["count", 4.2e7], ["bytes", 2.7e15], ["bitsPerSecond", 3e13], ["duration", 200]];
    for (const [q, n] of amounts) expect(parseQuantity(formatQuantity(n, q), q)! / n).toBeCloseTo(1, 1);
  });
});

describe("grading", () => {
  const step = FORGE_BY_ID["url-shortener"].steps;
  const v = solveAll(FORGE_BY_ID["url-shortener"], variant(FORGE_BY_ID["url-shortener"], 0));
  it("a magnitude step accepts exactly 2x either way, not more", () => {
    for (const r of [0.5, 1, 2]) expect(gradeStep(step[0], v, v.writeQps * r).hit).toBe(true);
    for (const r of [0.49, 2.02]) expect(gradeStep(step[0], v, v.writeQps * r).hit).toBe(false);
  });
  it("a computed step accepts 25 percent either way, not more", () => {
    for (const r of [0.75, 1, 1.25]) expect(gradeStep(step[1], v, v.readQps * r).hit).toBe(true);
    for (const r of [0.74, 1.26]) expect(gradeStep(step[1], v, v.readQps * r).hit).toBe(false);
  });
  it("names a known mistake, and stays quiet about an unknown one", () => {
    expect(gradeStep(step[1], v, v.readQps / v.peak).diagnosis).toMatch(/average/);
    expect(gradeStep(step[1], v, v.readQps * 50).diagnosis).toBeUndefined();
  });
  it("a small whole-number answer accepts one either side", () => {
    expect(acceptedRange({ ...step[1], quantity: "count" }, 3)).toEqual([2, 4]);
  });
  it("stars follow the points", () => {
    expect(forgeStars([1, 1, 1, 1])).toBe(3);
    expect(forgeStars([1, 1, 1, 2])).toBe(2);
    expect(forgeStars([1, 1, 1, 0])).toBe(2);
    expect(forgeStars([1, 1, 0, 0])).toBe(1);
    expect(forgeStars([2, 2, 2, 2])).toBe(1);
    expect(forgeStars([1, 0, 0, 0])).toBe(0);
    expect(forgeStars([])).toBe(0);
  });
  it("the ruler centres the answer and clamps far misses", () => {
    expect(rulerPosition(1)).toBe(0.5);
    expect(rulerPosition(10)).toBeCloseTo(0.75, 9);
    expect(rulerPosition(1e9)).toBe(1);
    expect(rulerPosition(1e-9)).toBe(0);
  });
});

describe("worked examples pinned by hand", () => {
  const solve = (id: string, givens: Record<string, number>) => solveAll(FORGE_BY_ID[id], givens);
  it("URL shortener: 100M a day, 100 clicks, peak 3", () => {
    const v = solve("url-shortener", { links: 100e6, readRatio: 100, peak: 3, record: 500, years: 5, copies: 3, hot: 0.01 });
    expect(v.writeQps).toBeCloseTo(1157.4, 1);
    expect(v.readQps).toBeCloseTo(347_222, 0);
    expect(v.storage).toBeCloseTo(273.75e12, -6);
    expect(v.cache).toBeCloseTo(1.18625e12, -6);
  });
  it("photo sharing: 100M users", () => {
    const v = solve("photo-sharing", { dau: 100e6, uploads: 0.5, original: 2e6, views: 100, resized: 200e3, peak: 2, copies: 3, hit: 0.95 });
    expect(v.uploadQps).toBeCloseTo(578.7, 1);
    expect(v.yearly).toBeCloseTo(109.5e15, -9);
    expect(v.egress / 1e9).toBeCloseTo(370.37, 1);
    expect(v.origin / 1e9).toBeCloseTo(18.52, 1);
  });
  it("chat: 10M connections at 50K x 0.7 is 286 gateways", () => {
    const v = solve("chat", { dau: 100e6, messages: 40, bytes: 200, copies: 3, online: 0.1, perServer: 50e3, fill: 0.7 });
    expect(v.sendQps).toBeCloseTo(46_296, 0);
    expect(v.yearly).toBeCloseTo(876e12, -6);
    expect(v.gateways).toBe(286);
  });
  it("news feed: a 100M-follower post takes 200 s", () => {
    const v = solve("news-feed", { posts: 100e6, followers: 200, dau: 100e6, opens: 10, peak: 3, entries: 500, entry: 16, copies: 2, celebrity: 100e6, capacity: 500e3 });
    expect(v.fanOut).toBeCloseTo(231_481, 0);
    expect(v.readQps).toBeCloseTo(34_722, 0);
    expect(v.memory).toBe(1.6e12);
    expect(v.celebrityTime).toBe(200);
  });
  it("live final: 10M viewers at 5 Mbit/s for 2 h", () => {
    const v = solve("live-stream", { viewers: 10e6, bitrate: 5e6, server: 25e9, fill: 0.6, length: 7200, hit: 0.99 });
    expect(v.egress).toBe(50e12);
    expect(v.edges).toBe(3334);
    expect(v.delivered).toBe(45e15);
    expect(v.origin / 1e9).toBeCloseTo(500, 6);
  });
  it("nines: 99.9 % is 8.76 h; three services at 99.95 % cost 13.1 h; two replicas at 99 % leave 53 min", () => {
    const v = solve("nines", { slo: 0.999, deps: 3, dep: 0.9995, node: 0.99 });
    expect(v.budget / 3600).toBeCloseTo(8.76, 2);
    expect(v.chain / 3600).toBeCloseTo(13.13, 2);
    expect(v.pair / 60).toBeCloseTo(52.56, 2);
  });
});

describe.each(FORGE_SCENARIOS.map((s) => [s.id, s] as const))("scenario %s", (_id, s) => {
  const all = Array.from({ length: variantCount(s) }, (_, seed) => solveAll(s, variant(s, seed)));
  it("has several variants, all different, and unique keys", () => {
    expect(all.length).toBeGreaterThanOrEqual(8);
    expect(new Set(all.map((v) => JSON.stringify(v))).size).toBe(all.length);
    const keys = [...s.givens, ...s.steps].map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("in every variant each trap is a real miss with its own diagnosis", () => {
    for (const v of all)
      for (const step of s.steps)
        for (const trap of step.traps) {
          const g = gradeStep(step, v, trap.solve(v));
          expect(g.hit, `${step.key}: ${trap.diagnosis}`).toBe(false);
          expect(g.diagnosis, step.key).toBe(trap.diagnosis);
        }
  });
  it("in every variant the shown answer, typed back, is accepted", () => {
    for (const v of all)
      for (const step of s.steps) {
        const shown = formatQuantity(v[step.key], step.quantity);
        expect(gradeStep(step, v, parseQuantity(shown, step.quantity)!).hit, `${step.key} ${shown}`).toBe(true);
      }
  });
  it("renders clean text for every variant", () => {
    for (const v of all)
      for (const text of [s.say(v), ...s.givens.map((g) => g.show(v[g.key])), ...s.steps.flatMap((x) => [x.working(v), x.soWhat(v)])]) expect(text).not.toMatch(/NaN|undefined|Infinity|\d\.\d{5,}/);
  });
});
