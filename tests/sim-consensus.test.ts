import { describe, expect, it } from "vitest";
import { compareVectors, stampHistory, wrongOrderProbability, type ClockEvent } from "@/lib/sim/clocks";
import { meanLeaderless, needlessElections, rivalProbability } from "@/lib/sim/election";
import { atLeastAsNew, exploreRaft } from "@/lib/sim/raft";
import { Rng } from "@/lib/sim/rng";
import { SNOWFLAKE, UUID_V4_BITS, UUID_V7_BITS, duplicateProbability, idsUntil, layoutLimits } from "@/lib/sim/uniqueIds";

describe("the Raft checker", () => {
  it("finds a loss in each design that lacks a rule, and none in Raft", () => {
    expect(exploreRaft("leader-only").witness!.length).toBe(2);
    expect(exploreRaft("any-vote").witness!.length).toBe(3);
    expect(exploreRaft("count-old").witness!.length).toBe(6);
    const raft = exploreRaft("raft");
    expect(raft).toMatchObject({ losing: 0, witness: null });
    expect(raft.states).toBeGreaterThan(5_000);
  });
  it("still finds none with more terms and orders", () => {
    expect(exploreRaft("raft", { maxTerm: 5, maxOrders: 3 }).losing).toBe(0);
  }, 60_000);
  it("needs four terms for the loss by counting old entries", () => {
    expect(exploreRaft("count-old", { maxTerm: 3 }).losing).toBe(0); // the known scenario: terms 1, 2, 3 and then 4
  });
  it("reaches every loss through a leader that lacks the confirmed order", () => {
    for (const p of ["leader-only", "any-vote", "count-old"] as const) {
      const run = exploreRaft(p).witness!, end = run[run.length - 1], leader = end.nodes["ABC".indexOf(end.actor.slice(-1))];
      expect(leader.match).not.toBeNull();
      expect(end.confirmed.some((o) => !leader.log.some((e) => e.order === o))).toBe(true);
    }
  });
  it("compares logs by last term, then by length", () => {
    const log = (...terms: number[]) => terms.map((term) => ({ term, order: "x" }));
    expect(atLeastAsNew(log(1, 3), log(2, 2, 2))).toBe(true);
    expect(atLeastAsNew(log(2), log(2, 2))).toBe(false);
    expect(atLeastAsNew([], [])).toBe(true);
  });
});

describe("elections", () => {
  const rng = new Rng(11);
  it("rival probability and time without a leader match a simulation", () => {
    for (const [followers, spread, delay] of [[2, 0.1, 0.01], [4, 0.15, 0.005], [6, 0.3, 0.1]]) {
      let rivals = 0, first = 0;
      const runs = 100_000;
      for (let k = 0; k < runs; k++) {
        const w = Array.from({ length: followers }, () => rng.next() * spread).sort((a, b) => a - b);
        if (w[1] - w[0] < delay) rivals += 1;
        first += w[0];
      }
      expect(Math.abs(rivals / runs - rivalProbability({ followers, spread, delay }))).toBeLessThan(0.006);
      expect(meanLeaderless({ followers, timeout: 1, spread, delay }) - 1 - 2 * delay).toBeCloseTo(first / runs, 3);
    }
  });
  it("covers the edges", () => {
    expect(rivalProbability({ followers: 4, spread: 0, delay: 0.01 })).toBe(1); // equal waits
    expect(rivalProbability({ followers: 1, spread: 0.1, delay: 0.01 })).toBe(0);
    expect(needlessElections({ perDay: 1_000, meanSeconds: 1 }, Math.log(10))).toBeCloseTo(100, 9);
  });
});

describe("clocks", () => {
  it("wrong order matches a simulation", () => {
    const rng = new Rng(5);
    for (const [gap, error] of [[0, 1], [0.4, 1], [1.2, 1], [2, 1]]) {
      let wrong = 0;
      for (let k = 0; k < 100_000; k++) if ((rng.next() - rng.next()) * 2 * error > gap) wrong += 1;
      expect(Math.abs(wrong / 100_000 - wrongOrderProbability(gap, error))).toBeLessThan(0.006);
    }
  });
  it("on random histories: Lamport and hybrid clocks respect causes, vectors decide them, wall clocks do neither", () => {
    const rng = new Rng(3), errors = [40, 0, -25];
    let wallWrong = 0, hiddenByLamport = 0;
    for (let round = 0; round < 60; round++) {
      const events: ClockEvent[] = [], open: { name: string; from: number }[] = [];
      for (let k = 0; k < 25; k++) {
        const node = Math.floor(rng.next() * 3), at = 1_000 + k * 7;
        const i = open.findIndex((m) => m.from !== node);
        if (i >= 0 && rng.next() < 0.5) events.push({ node, at, message: open.splice(i, 1)[0].name });
        else if (rng.next() < 0.6) { open.push({ name: `m${k}`, from: node }); events.push({ node, at, message: `m${k}` }); }
        else events.push({ node, at });
      }
      // What really led to what, from the definition: same node, or a message, or a chain of those.
      const n = events.length, causes = events.map(() => new Array<boolean>(n).fill(false));
      for (let b = 0; b < n; b++) for (let a = b - 1; a >= 0; a--) if (events[a].node === events[b].node || (events[a].message !== undefined && events[a].message === events[b].message)) {
        causes[a][b] = true;
        for (let c = 0; c < a; c++) if (causes[c][a]) causes[c][b] = true;
      }
      const s = stampHistory(events, errors);
      for (let a = 0; a < n; a++) {
        expect(s[a].hybrid[0] - events[a].at).toBeLessThanOrEqual(40); // never ahead of the fastest clock
        expect(s[a].hybrid[0]).toBeGreaterThanOrEqual(s[a].wall);
        for (let b = a + 1; b < n; b++) {
          expect(compareVectors(s[a].vector, s[b].vector)).toBe(causes[a][b] ? "before" : "independent");
          if (causes[a][b]) {
            expect(s[a].lamport).toBeLessThan(s[b].lamport);
            expect(s[a].hybrid[0] - s[b].hybrid[0] || s[a].hybrid[1] - s[b].hybrid[1]).toBeLessThan(0);
            if (s[a].wall > s[b].wall) wallWrong += 1;
          } else if (s[a].lamport !== s[b].lamport) hiddenByLamport += 1;
        }
      }
    }
    expect(wallWrong).toBeGreaterThan(0);
    expect(hiddenByLamport).toBeGreaterThan(0);
  });
});

describe("unique ids", () => {
  it("the duplicate estimate matches the exact product and a simulation", () => {
    let none = 1;
    for (let i = 1; i < 300; i++) none *= 1 - i / 65_536;
    expect(duplicateProbability(300, 16)).toBeCloseTo(1 - none, 2);
    const rng = new Rng(9);
    let hit = 0;
    for (let k = 0; k < 5_000; k++) {
      const seen = new Set<number>();
      for (let i = 0; i < 300; i++) seen.add(Math.floor(rng.next() * 65_536));
      if (seen.size < 300) hit += 1;
    }
    expect(Math.abs(hit / 5_000 - duplicateProbability(300, 16))).toBeLessThan(0.025);
    expect(duplicateProbability(idsUntil(0.01, 63), 63)).toBeCloseTo(0.01, 6);
  });
  it("layouts add up", () => {
    expect(layoutLimits(SNOWFLAKE)).toMatchObject({ bits: 63, machines: 1_024, perMachinePerSecond: 4_096_000 });
    expect(layoutLimits(SNOWFLAKE).years).toBeCloseTo(69.7, 1);
    expect(UUID_V4_BITS).toBe(128 - 4 - 2); // version and variant
    expect(UUID_V7_BITS).toBe(128 - 48 - 4 - 2);
  });
});
