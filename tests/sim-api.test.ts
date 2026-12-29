import { describe, expect, it } from "vitest";
import { exploreIdempotency, type KeyDesign } from "@/lib/sim/idempotency";
import { entriesForExport, entriesForPage, walkPages, type Paging } from "@/lib/sim/pagination";
import { Rng } from "@/lib/sim/rng";
import { denyListSize, loginCalls } from "@/lib/sim/tokenLife";

describe("idempotency keys, every order of the steps", () => {
  const can = (d: KeyDesign) => {
    const r = exploreIdempotency(d);
    return [r.twiceRuns > 0, r.stuckRuns > 0];
  };
  it("finds which design can charge twice, and which can leave the client without an answer", () => {
    expect(can("none")).toEqual([true, false]);
    expect(can("check-first")).toEqual([true, false]);
    expect(can("claim")).toEqual([false, true]);
    expect(can("claim-expires")).toEqual([true, false]);
    expect(can("claim-expires-pass-key")).toEqual([false, false]);
    expect(can("one-transaction")).toEqual([false, false]);
  });
  it("gives shortest runs that a person can replay", () => {
    // Look, resend, look, charge, charge, store and answer twice.
    const twice = exploreIdempotency("check-first").twice!;
    expect(twice.filter((e) => e.text === "charges the card")).toHaveLength(2);
    expect(twice.at(-1)).toMatchObject({ charges: 2, answered: true });
    // Insert the key, crash, two more tries that are both told to wait.
    const stuck = exploreIdempotency("claim").stuck!;
    expect(stuck.map((e) => e.actor)).toEqual(["First try", "First try", "Client", "Second try", "Client", "Last try"]);
    expect(stuck.at(-1)).toMatchObject({ key: "claimed", answered: false, charges: 0 });
  });
  it("counts the runs of the smallest design as worked by hand", () => {
    // One transaction, then an answer. T = transact or find, A = answer, S = resend, X = crash. Checked by a second walk below.
    const walk = (left: number[], sent: number, answered: boolean, crashed: boolean): number => {
      const busy = left.flatMap((n, i) => (n > 0 ? [i] : []));
      if (busy.length === 0 && (answered || sent === 3)) return 1;
      let n = 0;
      for (const i of busy) {
        n += walk(left.map((v, j) => (j === i ? v - 1 : v)), sent, answered || left[i] === 1, crashed);
        if (!crashed && i < 2) n += walk(left.map((v, j) => (j === i ? 0 : v)), sent, answered, true);
      }
      if (!answered && (sent === 1 || (sent === 2 && busy.length === 0))) n += walk([...left, 2], sent + 1, answered, crashed);
      return n;
    };
    expect(exploreIdempotency("one-transaction").runs).toBe(walk([2], 1, false, false));
  });
});

describe("paging through a list that changes", () => {
  const base = { rows: 1_000, page: 20, pages: 10 };
  it("shows everything once while nothing changes", () => {
    for (const how of ["offset", "cursor-time", "cursor-time-id"] as Paging[]) expect(walkPages(how, base)).toMatchObject({ shown: 200, repeated: 0, missed: 0 });
  });
  it("offset repeats a row per arrival and misses one per deletion; a cursor does neither", () => {
    // Nine page turns.
    expect(walkPages("offset", { ...base, arrivals: 6 })).toMatchObject({ repeated: 54, missed: 0 });
    expect(walkPages("offset", { ...base, deletions: 5 })).toMatchObject({ repeated: 0, missed: 45 });
    for (const change of [{ arrivals: 6 }, { deletions: 5 }, { arrivals: 3, deletions: 7 }]) expect(walkPages("cursor-time-id", { ...base, ...change })).toMatchObject({ shown: 200, repeated: 0, missed: 0 });
  });
  it("a cursor on the time alone loses rows of the same time at a page border", () => {
    // Times cover 8 rows, pages 20: a page ends in the middle of a group.
    const r = walkPages("cursor-time", { ...base, sameTime: 8 });
    expect(r.repeated).toBe(0);
    expect(r.missed).toBe(9 * 4); // 24 is the next multiple of 8, so each turn drops 4
    expect(walkPages("cursor-time-id", { ...base, sameTime: 8 }).missed).toBe(0);
    expect(walkPages("offset", { ...base, sameTime: 8 }).missed).toBe(0);
  });
  it("counts the entries that are read as the walk does", () => {
    for (const how of ["offset", "cursor-time-id"] as Paging[]) {
      const sum = Array.from({ length: 10 }, (_, i) => entriesForPage(how, i + 1, 20)).reduce((a, b) => a + b, 0);
      expect(walkPages(how, base).entriesRead).toBe(sum);
      expect(entriesForExport(how, 1_000, 20)).toBe(walkPages(how, { ...base, pages: 50 }).entriesRead);
      expect(entriesForExport(how, 1_010, 20)).toBe(walkPages(how, { rows: 1_010, page: 20, pages: 51 }).entriesRead);
    }
    expect(() => walkPages("offset", { ...base, page: 0 })).toThrow(RangeError);
  });
});

describe("sessions and tokens", () => {
  it("calls to the login service agree with a simulation", () => {
    for (const [hold, copies] of [[60, 1], [60, 20], [900, 20], [5, 4]]) {
      const rng = new Rng(7 + hold + copies), rate = 0.1, end = 4e6;
      const until = new Array<number>(copies).fill(-1);
      let calls = 0;
      for (let t = rng.exp(rate); t < end; t += rng.exp(rate)) {
        const c = Math.floor(rng.next() * copies);
        if (t < until[c]) continue;
        calls += 1;
        until[c] = t + hold;
      }
      const exact = loginCalls({ users: 1, requestsPerUser: rate, hold, copies });
      expect(Math.abs(calls / end / exact - 1)).toBeLessThan(0.03);
    }
    expect(loginCalls({ users: 2e6, requestsPerUser: 0.1, hold: 0 })).toBe(200_000);
  });
  it("the deny list agrees with a simulation", () => {
    const rng = new Rng(3), life = 900, locks = 2, end = 200_000;
    let area = 0;
    for (let t = rng.exp(locks); t < end; t += rng.exp(locks)) area += rng.next() * life;
    expect(area / end / denyListSize(locks, life)).toBeCloseTo(1, 1);
  });
});
