import { describe, expect, it } from "vitest";
import { Rng } from "@/lib/sim/rng";
import { hotKeyReport, movement } from "@/lib/sim/sharding";
import { hash32 } from "@/lib/sim/shardingSim";
import { hotShardLoad, minimalResizeMoved, modResizeMoved, scatterCapacity, shardsForHotKey } from "@/lib/sim/shardPlan";

describe("resizing a sharded store", () => {
  it("mod N matches a count over every residue, for all sizes up to 24", () => {
    for (let a = 1; a <= 24; a++) for (let b = 1; b <= 24; b++) {
      let moved = 0;
      for (let h = 0; h < a * b; h++) if (h % a !== h % b) moved++;
      expect(modResizeMoved(a, b), `${a} to ${b}`).toBeCloseTo(moved / (a * b), 12);
      expect(modResizeMoved(a, b)).toBeGreaterThanOrEqual(minimalResizeMoved(a, b) - 1e-12);
    }
  });
  it("agrees with the add-one model and with hashed keys", () => {
    for (const n of [4, 10, 100]) {
      expect(modResizeMoved(n, n + 1)).toBeCloseTo(movement("mod", n, "add").expected, 12);
      expect(minimalResizeMoved(n, n + 1)).toBeCloseTo(movement("ring", n, "add", 64).expected, 12);
    }
    const keys = 200_000;
    let moved = 0;
    for (let k = 0; k < keys; k++) if (hash32(k, 7) % 10 !== hash32(k, 7) % 20) moved++;
    expect(Math.abs(moved / keys - modResizeMoved(10, 20))).toBeLessThan(0.005);
  });
});

describe("hot keys", () => {
  it("agrees with the hot-key report", () => {
    const popularity = [0.05, ...new Array<number>(95).fill(0.01)];
    for (const salt of [1, 4, 10]) for (const n of [2, 10, 50]) expect(hotShardLoad({ total: 1, hottest: 0.05, salt }, n)).toBeCloseTo(hotKeyReport(popularity, n, salt).hotShare, 12);
  });
  it("finds the smallest number of shards that fits", () => {
    for (const salt of [1, 3, 10]) for (const limit of [5_500, 6_000, 9_000]) {
      const load = { total: 100_000, hottest: 0.05, salt };
      const n = shardsForHotKey(load, limit);
      expect(hotShardLoad(load, n)).toBeLessThanOrEqual(limit + 1e-6);
      if (n > salt) expect(hotShardLoad(load, n - 1)).toBeGreaterThan(limit);
    }
    expect(shardsForHotKey({ total: 100_000, hottest: 0.05 }, 5_000)).toBe(Infinity);
    expect(shardsForHotKey({ total: 200_000, hottest: 0.05, salt: 2 }, 8_000)).toBe(64); // 190 / 3
  });
});

describe("queries that ask every shard", () => {
  it("fills the busiest shard exactly at the computed capacity, in a random run", () => {
    const rng = new Rng(11);
    for (const [shards, fanOut] of [[16, 0.05], [16, 0], [50, 0.2]]) {
      const queries = 400_000, load = new Array<number>(shards).fill(0);
      for (let q = 0; q < queries; q++) {
        if (rng.next() < fanOut) for (let s = 0; s < shards; s++) load[s]++;
        else load[Math.floor(rng.next() * shards)]++;
      }
      // Time to serve the run on shards of 1,000 per second, by the mean shard.
      const mean = load.reduce((a, b) => a + b) / shards;
      expect(queries / (mean / 1_000) / scatterCapacity(1_000, shards, fanOut)).toBeCloseTo(1, 1);
      expect(Math.max(...load) / mean).toBeLessThan(1.03);
    }
  });
  it("has a ceiling of capacity / share", () => {
    expect(scatterCapacity(5_000, 16, 0)).toBeCloseTo(80_000, 6);
    expect(scatterCapacity(5_000, 1e6, 0.05)).toBeLessThan(100_000);
    expect(scatterCapacity(5_000, 1e6, 0.05)).toBeGreaterThan(99_900);
  });
});

it("rejects impossible inputs", () => {
  expect(() => modResizeMoved(0, 3)).toThrow(RangeError);
  expect(() => hotShardLoad({ total: 1, hottest: 2 }, 3)).toThrow(RangeError);
  expect(() => scatterCapacity(1, 3, -0.1)).toThrow(RangeError);
});
