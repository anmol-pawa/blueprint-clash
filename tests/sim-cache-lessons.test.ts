import { describe, expect, it } from "vitest";
import { patternLoad, simulatePattern, type CachePattern } from "@/lib/sim/cachePatterns";
import { canEndStale, exploreRaces, type RaceProtocol } from "@/lib/sim/cacheRace";
import { zipfPopularity } from "@/lib/sim/cache";

describe("cache races", () => {
  it("counts the runs worked by hand", () => {
    // Delete first, old value cached. The reader hits (1 run), or misses after the delete: then the commit can
    // fall in any of 4 places among its read and fill. It is stale when the read comes before the commit: 2 runs.
    expect(exploreRaces({ protocol: "delete-first", readers: 1, writers: 1, cached: true })).toMatchObject({ runs: 5, staleRuns: 2 });
    // Delete after, entry missing: C(5, 2) = 10 orders; only miss, read, commit, delete, fill is stale.
    expect(exploreRaces({ protocol: "delete-after", readers: 1, writers: 1, cached: false })).toMatchObject({ runs: 10, staleRuns: 1 });
    expect(exploreRaces({ protocol: "delete-after", readers: 1, writers: 1, cached: true }).staleRuns).toBe(0);
    // Two writers that store after the commit: C(4, 2) = 6 orders; stale when the stores swap: 2 runs.
    expect(exploreRaces({ protocol: "set-after", readers: 0, writers: 2, cached: true })).toMatchObject({ runs: 6, staleRuns: 2 });
  });
  it("shows a shortest stale run that ends with an older version in the cache", () => {
    const w = exploreRaces({ protocol: "delete-after", readers: 1, writers: 1, cached: false }).witness!;
    expect(w.map((e) => e.actor)).toEqual(["Reader", "Reader", "Writer", "Writer", "Reader"]);
    expect(w.at(-1)).toMatchObject({ db: 1, cache: 0 });
  });
  it("only leases and versions rule out stale entries, and nothing survives a crash", () => {
    const all: RaceProtocol[] = ["delete-first", "delete-after", "set-after", "lease", "versioned"];
    expect(all.filter((p) => !canEndStale(p))).toEqual(["lease", "versioned"]);
    expect(all.filter((p) => !canEndStale(p, true))).toEqual([]);
  });
  it("refuses casts too large to explore", () => {
    expect(() => exploreRaces({ protocol: "lease", readers: 3, writers: 2, cached: true })).toThrow(RangeError);
  });
});

describe("cache write patterns", () => {
  it("matches hand-worked values", () => {
    expect(patternLoad([1], 900, 100, { kind: "aside" })).toEqual({ reads: 90, writes: 100, atRisk: 0 });
    const like = patternLoad([1], 0, 5000, { kind: "back", flush: 1 });
    expect(like.writes).toBeCloseTo(1, 9);
    expect(like.atRisk).toBe(2500);
    expect(patternLoad([1], 1, 0, { kind: "around", ttl: 9 }).reads).toBeCloseTo(0.1, 12);
    expect(() => patternLoad([1], 1, 1, { kind: "back", flush: 0 })).toThrow(RangeError);
  });
  it("agrees with the event-by-event simulation", () => {
    const p = zipfPopularity(200, 1);
    const patterns: CachePattern[] = [{ kind: "none" }, { kind: "aside" }, { kind: "through" }, { kind: "back", flush: 2 }, { kind: "around", ttl: 5 }];
    for (const pattern of patterns) {
      const exact = patternLoad(p, 400, 100, pattern);
      const sim = simulatePattern(p, 400, 100, pattern, 1000, 23);
      for (const k of ["reads", "writes", "atRisk"] as const) {
        if (exact[k] === 0) expect(sim[k], `${pattern.kind} ${k}`).toBe(0);
        else expect(Math.abs(sim[k] / exact[k] - 1), `${pattern.kind} ${k}: ${sim[k]} vs ${exact[k]}`).toBeLessThan(0.03);
      }
    }
  });
});
