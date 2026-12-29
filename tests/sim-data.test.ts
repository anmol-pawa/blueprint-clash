import { describe, expect, it } from "vitest";
import { btreeLevels, coveringSeconds, entriesRead, entriesUntilFound, indexBreakEven, indexSeconds, pagesTouched, scanSeconds, tablePages, type OrdersIndex, type OrdersQuery } from "@/lib/sim/accessPath";
import { copyBreakEven, opsPerView } from "@/lib/sim/dataModel";
import { exploreIsolation } from "@/lib/sim/isolation";
import { Rng } from "@/lib/sim/rng";
import { bloomFalsePositive, btreeRandomWrites, loadLsm, lsmWritesFull } from "@/lib/sim/storageEngine";

describe("isolation levels", () => {
  const counts = (...a: Parameters<typeof exploreIsolation>) => {
    const r = exploreIsolation(...a);
    return [r.runs, r.brokenRuns, r.errorRuns];
  };
  it("matches runs counted by hand", () => {
    // Read r, write w, commit c. If A writes first, B's read has 4 places, and only the last sees the new value.
    expect(counts("last-seat", "read-committed")).toEqual([8, 6, 0]);
    expect(counts("last-seat", "read-committed", "one-statement")).toEqual([2, 0, 0]);
    // Two independent rows: C(6, 3) orders. Fine only if one has committed before the other reads.
    expect(counts("on-call", "read-committed")).toEqual([20, 18, 0]);
    // The report is wrong when the commit falls between its two reads: 3 places for the first read.
    expect(counts("report", "read-committed")).toEqual([20, 3, 0]);
    // With a snapshot step each: C(8, 4) orders, two of them one after the other.
    expect(counts("on-call", "snapshot")).toEqual([70, 68, 0]);
    expect(counts("report", "snapshot")).toEqual([70, 0, 0]);
  });
  it("a snapshot stops the lost update but not write skew; serializable stops both", () => {
    const seat = exploreIsolation("last-seat", "snapshot");
    expect([seat.brokenRuns, seat.errorRuns]).toEqual([0, 28]); // every run but the two serial ones
    for (const s of ["last-seat", "on-call", "report"] as const) expect(exploreIsolation(s, "serializable").brokenRuns).toBe(0);
  });
  it("locking the rows on reading makes every story safe on every level", () => {
    for (const s of ["last-seat", "on-call", "report"] as const) for (const l of ["read-committed", "snapshot", "serializable"] as const) expect(exploreIsolation(s, l, "lock-first").brokenRuns, `${s} ${l}`).toBe(0);
  });
  it("refuses stories that one statement cannot tell", () => {
    expect(() => exploreIsolation("on-call", "snapshot", "one-statement")).toThrow(RangeError);
  });
});

describe("access paths", () => {
  const T = { rows: 100_000_000, rowBytes: 200, pageBytes: 8_192, fanout: 400 }, D = { randomRead: 0.0001, scanRate: 1e9 };
  it("counts tree levels, also exactly at the limit", () => {
    expect([1, 400, 401, 160_000, 160_001].map((n) => btreeLevels(n, 400))).toEqual([1, 1, 2, 2, 3]);
    expect(btreeLevels(1e8, 2)).toBe(27);
  });
  it("touches as many pages as random placement does", () => {
    const rng = new Rng(5), pages = 500, rows = 400;
    let sum = 0;
    for (let i = 0; i < 400; i++) sum += new Set(Array.from({ length: rows }, () => Math.floor(rng.next() * pages))).size;
    expect(Math.abs(sum / 400 / pagesTouched(rows, pages) - 1)).toBeLessThan(0.01);
    expect(pagesTouched(1, 7)).toBeCloseTo(1, 12);
  });
  it("breaks even where index and scan take the same time", () => {
    const k = indexBreakEven(T, D), scan = scanSeconds(T, D);
    expect(tablePages(T)).toBe(2_500_000);
    expect(indexSeconds(T, D, k)).toBeLessThanOrEqual(scan);
    expect(indexSeconds(T, D, k + 1_000)).toBeGreaterThan(scan);
    expect(coveringSeconds(T, D, k)).toBeLessThan(indexSeconds(T, D, k));
  });
  it("finds the wanted entries after as many as a shuffled list needs", () => {
    const rng = new Rng(9), rows = 300, matches = 12, wanted = 4;
    let sum = 0;
    for (let run = 0; run < 20_000; run++) {
      let left = matches, found = 0, at = 0;
      while (found < wanted) {
        if (rng.next() < left / (rows - at)) {
          left -= 1;
          found += 1;
        }
        at += 1;
      }
      sum += at;
    }
    expect(Math.abs(sum / 20_000 / entriesUntilFound(rows, matches, wanted) - 1)).toBeLessThan(0.01);
  });
  it("reads as many index entries as a walk over a sorted list", () => {
    // 100 customers with one order a day for 40 days; the query asks for customer 37 and the last 10 days.
    const customers = 100, days = 40, last = 10, wanted = 5;
    const all = Array.from({ length: customers * days }, (_, i) => ({ customer: i % customers, day: Math.floor(i / customers) }));
    const shape = { rows: all.length, perCustomer: days, recent: last / days };
    const mine = (o: (typeof all)[number]) => o.customer === 37, recent = (o: (typeof all)[number]) => o.day >= days - last;
    const walk = (index: OrdersIndex, query: OrdersQuery) => {
      const byTime = index.startsWith("created");
      if (query === "all-recent") return byTime ? all.filter(recent).length : all.length;
      if (query === "customer-recent") return byTime ? all.filter(recent).length : all.filter((o) => mine(o) && (index === "customer" || recent(o))).length;
      if (!byTime) return index === "customer" ? all.filter(mine).length : wanted;
      let read = 0;
      for (let i = all.length - 1, found = 0; found < wanted; i--, read++) if (mine(all[i])) found += 1;
      return read;
    };
    for (const index of ["customer", "created", "customer-created", "created-customer"] as const) for (const query of ["latest", "customer-recent", "all-recent"] as const) {
      const expected = walk(index, query), got = entriesRead(index, query, shape, wanted);
      // The closed form is an average over random places; here each customer has a fixed place in the day.
      if (query === "latest" && index.startsWith("created")) expect(Math.abs(got - expected)).toBeLessThan(customers);
      else expect(got, `${index} ${query}`).toBe(expected);
    }
  });
});

describe("storage engines", () => {
  /** Real sorted runs with real keys, merged entry by entry. */
  const merge = (batches: number, ratio: number, how: "levelled" | "tiered", batchSize = 8) => {
    const rng = new Rng(3), levels: number[][][] = [], arrivals: number[] = [];
    let written = 0;
    for (let n = 0; n < batches; n++) {
      let moving = Array.from({ length: batchSize }, () => rng.next()).sort((a, b) => a - b), level = 0;
      while ((arrivals[level] ?? 0) === ratio - 1) {
        moving = [...moving, ...levels[level].flat()].sort((a, b) => a - b);
        levels[level] = [];
        arrivals[level++] = 0;
      }
      levels[level] ??= [];
      if (how === "levelled") moving = [...moving, ...levels[level].flat()].sort((a, b) => a - b);
      levels[level] = how === "levelled" ? [moving] : [...levels[level], moving];
      arrivals[level] = (arrivals[level] ?? 0) + 1;
      written += moving.length;
    }
    return { writes: written / (batches * batchSize), runs: levels.reduce((s, l) => s + l.length, 0) };
  };
  it("the counter writes exactly what merging real runs writes", () => {
    for (const how of ["levelled", "tiered"] as const) for (const [batches, ratio] of [[1, 2], [63, 4], [100, 3], [257, 10]]) {
      const real = merge(batches, ratio, how), model = loadLsm(batches, ratio, how);
      expect(model.writes, `${how} ${batches} ${ratio}`).toBeCloseTo(real.writes, 10);
      expect(model.runs).toBe(real.runs);
    }
  });
  it("comes close to the closed form in a full tree", () => {
    for (const how of ["levelled", "tiered"] as const) expect(Math.abs(loadLsm(10 ** 4 - 1, 10, how).writes / lsmWritesFull(4, 10, how) - 1)).toBeLessThan(0.04);
    expect(loadLsm(9_999, 10, "tiered").maxRuns).toBe(36);
    expect(loadLsm(9_999, 10, "levelled").maxRuns).toBe(4);
  });
  it("Bloom filters err as often as a real one", () => {
    const keys = 4_000, bits = 10, hashes = 7, rng = new Rng(11);
    let maybe = 0;
    const m = keys * bits, filter = new Uint8Array(m), probe = () => Array.from({ length: hashes }, () => Math.floor(rng.next() * m));
    for (let i = 0; i < keys; i++) for (const b of probe()) filter[b] = 1;
    for (let i = 0; i < 200_000; i++) if (probe().every((b) => filter[b] === 1)) maybe += 1;
    expect(Math.abs(maybe / 200_000 / bloomFalsePositive(bits) - 1)).toBeLessThan(0.1);
  });
  it("a B-tree writes one page per row when rows are few, and full pages when they are many", () => {
    const o = { pages: 1e6, pageBytes: 8_000, rowBytes: 100 };
    expect(btreeRandomWrites({ ...o, rowsPerCheckpoint: 1 })).toBeCloseTo(80, 6);
    expect(btreeRandomWrites({ ...o, rowsPerCheckpoint: 80e6 })).toBeCloseTo(1, 6);
  });
});

describe("data models", () => {
  it("break even where both need the same operations", () => {
    const s = { comments: 20, copiesPerUser: 200 };
    for (const looked of ["separate", "comments-inside"] as const) {
      const v = copyBreakEven("all-inside", looked, s);
      expect(opsPerView("all-inside", s, v)).toBeCloseTo(opsPerView(looked, s, v), 9);
      expect(opsPerView("all-inside", s, 2 * v)).toBeLessThan(opsPerView(looked, s, 2 * v));
    }
  });
});
