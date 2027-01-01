import { describe, expect, it } from "vitest";
import { hllStdError } from "@/lib/estimation";
import { batchScan, missingShare, simulateMissing, waitFor, type DelayMix } from "@/lib/sim/eventTime";
import { cellChanges, cellsTouched, cityPoints, geohash, Grid, QuadTree, scanAll, sharedPrefix, shareInOwnCell, strip } from "@/lib/sim/geo";
import { Rng } from "@/lib/sim/rng";
import { anyOf, goodChangesHeldUp, pageTime, releaseTakenBack } from "@/lib/sim/serviceSplit";
import { countMinBound, CountMin, differentUsers, HyperLogLog, hllBytes } from "@/lib/sim/sketches";
import { InvertedIndex } from "@/lib/sim/textSearch";

describe("one program or many services", () => {
  it("matches hand counts and a simulation of joint releases", () => {
    expect(releaseTakenBack(1, 0.02)).toBeCloseTo(0.02, 12);
    expect(anyOf(2, 0.5)).toBeCloseTo(0.75, 12);
    const rng = new Rng(4);
    let back = 0, held = 0;
    const days = 40_000, changes = 12;
    for (let d = 0; d < days; d++) {
      let bad = 0;
      for (let c = 0; c < changes; c++) if (rng.next() < 0.02) bad++;
      if (bad) { back++; held += changes - bad; }
    }
    expect(back / days).toBeCloseTo(releaseTakenBack(changes, 0.02), 2);
    expect(Math.abs(held / days - goodChangesHeldUp(changes, 0.02))).toBeLessThan(0.06);
  });
  it("adds a hop per call in turn and only one at once", () => {
    const p = { work: 0.06, hop: 0.002, calls: 6 };
    expect(pageTime(p, "inside")).toBe(0.06);
    expect(pageTime(p, "in turn")).toBeCloseTo(0.072, 12);
    expect(pageTime(p, "at once")).toBeCloseTo(0.012, 12);
  });
});

describe("what is near", () => {
  const points = cityPoints(11, 6_000, 40, 0.6, 4);
  it("every index finds exactly what a full scan finds", () => {
    const rng = new Rng(8), tree = QuadTree.over(points, 40, 50), grids = [0.7, 2, 9].map((s) => new Grid(points, s));
    for (let k = 0; k < 60; k++) {
      const q = { x: rng.next() * 40, y: rng.next() * 40 }, r = 0.3 + rng.next() * 4, truth = scanAll(points, q, r).found;
      for (const s of [strip(points, q, r), tree.search(q, r), ...grids.map((g) => g.search(q, r))]) {
        expect(s.found).toEqual(truth);
        expect(s.read).toBeGreaterThanOrEqual(truth.length);
      }
    }
  });
  it("the formulas for touched cells and for the own cell match even points", () => {
    const even = cityPoints(3, 40_000, 40, 0, 1), rng = new Rng(21), g = new Grid(even, 2), r = 1.5;
    let cells = 0, own = 0, all = 0;
    for (let k = 0; k < 3_000; k++) {
      const q = { x: 4 + rng.next() * 32, y: 4 + rng.next() * 32 }, s = g.search(q, r);
      cells += s.lookups;
      all += s.found.length;
      own += g.search(q, r, true).found.length;
    }
    expect(Math.abs(cells / 3_000 / cellsTouched(r, 2) - 1)).toBeLessThan(0.02);
    expect(Math.abs(own / all / shareInOwnCell(r, 2) - 1)).toBeLessThan(0.02);
    expect(() => shareInOwnCell(3, 2)).toThrow();
  });
  it("a car changes its cell as often as the formula says", () => {
    const rng = new Rng(5), s = 1;
    let changes = 0;
    for (let k = 0; k < 20_000; k++) {
      const a = 2 * Math.PI * rng.next(), x = rng.next(), y = rng.next();
      // Lines crossed on a straight way of 10 cells.
      changes += Math.abs(Math.floor((x + 10 * Math.cos(a)) / s)) + Math.abs(Math.floor((y + 10 * Math.sin(a)) / s));
    }
    expect(Math.abs(changes / 20_000 / (10 * cellChanges(1, s)) - 1)).toBeLessThan(0.01);
  });
  it("encodes geohashes as published, and neighbours may share nothing", () => {
    expect(geohash(57.64911, 10.40744, 11)).toBe("u4pruydqqvj");
    expect(geohash(42.605, -5.603, 5)).toBe("ezs42");
    expect(sharedPrefix(geohash(51.48, -0.0001, 8), geohash(51.48, 0.0001, 8))).toBe(0);
    expect(sharedPrefix("abcd", "abxd")).toBe(2);
  });
});

describe("sketches", () => {
  it("HyperLogLog stays within its error, ignores repeats and merges without counting twice", () => {
    let squares = 0;
    const runs = 40;
    for (let k = 0; k < runs; k++) {
      const h = new HyperLogLog(10);
      for (let i = 0; i < 20_000; i++) h.add(k * 1e7 + i);
      squares += (h.count() / 20_000 - 1) ** 2;
    }
    const spread = Math.sqrt(squares / runs);
    expect(spread / hllStdError(10)).toBeGreaterThan(0.7);
    expect(spread / hllStdError(10)).toBeLessThan(1.35);
    const a = new HyperLogLog(12), b = new HyperLogLog(12), both = new HyperLogLog(12);
    for (let i = 0; i < 30_000; i++) { a.add(i); both.add(i); }
    const once = a.count();
    for (let i = 0; i < 30_000; i++) a.add(i);
    expect(a.count()).toBe(once);
    for (let i = 20_000; i < 50_000; i++) { b.add(i); both.add(i); }
    expect(a.merge(b).registers).toEqual(both.registers);
    expect(Math.abs(a.merge(b).count() / 50_000 - 1)).toBeLessThan(3 * hllStdError(12));
    const few = new HyperLogLog(12);
    for (let i = 0; i < 100; i++) few.add(i);
    expect(Math.abs(few.count() - 100)).toBeLessThan(5);
    expect(hllBytes(16_384)).toBe(12_288);
  });
  it("count-min never counts too little, and seldom more than its bound", () => {
    const s = new CountMin(272, 4), truth = new Map<number, number>(), rng = new Rng(2);
    let events = 0;
    for (let i = 0; i < 60_000; i++) {
      const v = Math.floor(1 / rng.next()); // few values come often, many come once
      s.add(v);
      truth.set(v, (truth.get(v) ?? 0) + 1);
      events++;
    }
    const { tooMuch, unless } = countMinBound(272, 4, events);
    expect(tooMuch).toBeCloseTo(600, -1);
    let over = 0;
    for (const [v, n] of truth) {
      expect(s.count(v)).toBeGreaterThanOrEqual(n);
      if (s.count(v) - n > tooMuch) over++;
    }
    expect(over / truth.size).toBeLessThan(unless);
  });
  it("counts the different users of several days", () => {
    const rng = new Rng(6);
    let seen = 0;
    for (let u = 0; u < 50_000; u++) if (Array.from({ length: 7 }, () => rng.next() < 0.3).some(Boolean)) seen++;
    expect(Math.abs(seen / differentUsers(50_000, 0.3, 7) - 1)).toBeLessThan(0.01);
  });
});

describe("windows by event time", () => {
  const mix: DelayMix = [{ share: 0.9, mean: 2 }, { share: 0.1, mean: 600 }];
  it("the closed form matches events played one by one", () => {
    for (const [window, wait] of [[60, 0], [60, 30], [3_600, 0], [3_600, 600]]) {
      const exact = missingShare(mix, window, wait);
      expect(Math.abs(simulateMissing(mix, window, wait, 400_000, window + wait) / exact - 1), `${window} ${wait}`).toBeLessThan(0.04);
    }
  });
  it("finds the wait for a wanted share", () => {
    const wait = waitFor(mix, 3_600, 0.001);
    expect(missingShare(mix, 3_600, wait)).toBeCloseTo(0.001, 9);
    expect(waitFor(mix, 3_600, 0.5)).toBe(0);
    expect(batchScan(1e12, 10, 1e8)).toBe(1_000);
  });
});

describe("text search", () => {
  const docs = ["red shoes for running", "red wine", "running shoes, running socks and running shirts for every season of the year", "blue shoes"];
  const index = new InvertedIndex(docs);
  it("finds the documents with all the words", () => {
    expect(index.all("running shoes")).toEqual([0, 2]);
    expect(index.all("red boots")).toEqual([]);
    expect(index.all("")).toEqual([]);
    expect([...index.postings.get("running")!]).toEqual([[0, 1], [2, 3]]);
  });
  it("ranks rare words above common ones and short texts above long ones", () => {
    expect(index.rank("running shoes")[0].doc).toBe(0);
    expect(index.rank("red shoes")[0].doc).toBe(0);
    expect(index.rank("wine shoes")[0].doc).toBe(1);
  });
});
