import { describe, expect, it } from "vitest";
import { budgetSpent, burnRate, clearsAfter, falseAlarm, firesAfter, type AlarmRule } from "@/lib/sim/alerting";
import { Rng } from "@/lib/sim/rng";
import { averagedQuantile, fleetQuantile, groupQuantile, metricBytesPerDay, possibleSeries, recordBytesPerDay, touchedSeries } from "@/lib/sim/telemetry";
import { exploreTenants, type TenantDesign, type TenantMistake } from "@/lib/sim/tenants";
import { chanceToSee, completeIfIndependent, tailBuffer, tailKept } from "@/lib/sim/traceSampling";

const HOUR = 3_600, MONTH = 30 * 24 * HOUR;

describe("alarms on an error budget", () => {
  const rules: AlarmRule[] = [{ window: 300, burn: 1 }, { window: HOUR, burn: 14.4 }, { window: HOUR, burn: 14.4, short: 300 }, { window: 6 * HOUR, burn: 6, short: 1_800 }];
  it("agree with a second-by-second replay", () => {
    for (const r of rules) for (const errors of [0.003, 0.02, 0.1, 1]) for (const length of [120, 2_700, 5 * HOUR]) {
      const over = (window: number, now: number) => {
        const failing = Math.max(0, Math.min(now, length) - Math.max(0, now - window)); // seconds of the incident in view
        return (failing * errors) / window >= r.burn * 0.001 * (1 - 1e-9);
      };
      let fired: number | undefined, cleared: number | undefined;
      for (let t = 1; t <= length + r.window + 1 && cleared === undefined; t++) {
        const on = over(r.window, t) && over(r.short ?? r.window, t);
        if (on && t <= length) fired ??= t;
        if (!on && fired !== undefined && t > length) cleared = t - length;
      }
      const label = JSON.stringify([r, errors, length]), at = firesAfter(r, 0.999, errors);
      if (fired === undefined) expect(at, label).toBeGreaterThan(length);
      else {
        expect(Math.abs(at - fired), label).toBeLessThan(1.001);
        expect(Math.abs(clearsAfter(r, 0.999, errors, length)! - cleared!), label).toBeLessThan(1.001);
      }
    }
  });
  it("spend what the rule was built to spend", () => {
    // 14.4 times too fast for one hour of 720 is 2 % of the budget, whatever the share of errors.
    for (const errors of [0.02, 0.3, 1]) expect(budgetSpent(0.999, MONTH, errors, firesAfter(rules[1], 0.999, errors))).toBeCloseTo(0.02, 12);
    expect(burnRate(0.999, 0.01)).toBeCloseTo(10, 9);
    expect(firesAfter(rules[1], 0.999, 0.0144)).toBeCloseTo(HOUR, 6); // exactly at the limit
    expect(firesAfter(rules[1], 0.999, 0.0143)).toBe(Infinity);
    expect(firesAfter(rules[1], 0.999, 0)).toBe(Infinity);
    expect(clearsAfter(rules[1], 0.999, 0.01, HOUR)).toBeUndefined();
    expect(() => firesAfter({ window: 60, burn: 1, short: 300 }, 0.999, 0.1)).toThrow(RangeError);
  });
  it("false alarms match a simulation", () => {
    const rng = new Rng(11), rounds = 20_000;
    for (const [n, p, limit] of [[300, 0.0002, 0.001], [200, 0.01, 0.02]]) {
      let loud = 0;
      for (let i = 0; i < rounds; i++) { let bad = 0; for (let k = 0; k < n; k++) if (rng.next() < p) bad += 1; if (bad / n > limit) loud += 1; }
      expect(Math.abs(loud / rounds - falseAlarm(n, p, limit))).toBeLessThan(0.008);
    }
    expect(falseAlarm(300, 0.0002, 0.001)).toBeCloseTo(1 - 0.9998 ** 300, 12); // one failure is already too many
    expect(falseAlarm(10, 0.5, 1)).toBeCloseTo(0, 12);
  });
});

describe("telemetry", () => {
  it("counts series and bytes", () => {
    expect(possibleSeries([40, 30, 5, 12])).toBe(72_000);
    expect(() => possibleSeries([3, 0])).toThrow(RangeError);
    expect(metricBytesPerDay(100, 15, 2)).toBe(100 * 5_760 * 2);
    expect(recordBytesPerDay(2, 3, 500)).toBe(3_000 * 86_400);
  });
  it("touched series match random draws", () => {
    const rng = new Rng(3);
    for (const [possible, requests] of [[1_000, 500], [1_000, 5_000], [50_000, 20_000]]) {
      const seen = new Set<number>();
      for (let i = 0; i < requests; i++) seen.add(Math.floor(rng.next() * possible));
      expect(Math.abs(seen.size / touchedSeries(possible, requests) - 1)).toBeLessThan(0.04);
    }
    expect(touchedSeries(1, 10)).toBe(1);
    expect(touchedSeries(1e12, 1_000)).toBeCloseTo(1_000, 3);
  });
  it("the fleet's quantile matches sampled requests, and the average of quantiles does not", () => {
    const groups = [{ share: 0.95, mean: 0.02 }, { share: 0.05, mean: 0.4 }], rng = new Rng(9);
    const times = Array.from({ length: 200_000 }, () => rng.exp(1 / groups[rng.next() < 0.95 ? 0 : 1].mean)).sort((a, b) => a - b);
    const p99 = fleetQuantile(groups, 0.99);
    expect(Math.abs(times[198_000] / p99 - 1)).toBeLessThan(0.03);
    expect(averagedQuantile(groups, 0.99)).toBeLessThan(0.4 * p99);
    expect(fleetQuantile([{ share: 1, mean: 0.1 }], 0.99)).toBeCloseTo(groupQuantile({ share: 1, mean: 0.1 }, 0.99), 9);
    expect(() => fleetQuantile([{ share: 0.5, mean: 1 }], 0.99)).toThrow(RangeError);
  });
});

describe("trace sampling", () => {
  it("matches a simulation", () => {
    const rng = new Rng(21), rounds = 40_000;
    let seen = 0, whole = 0, kept = 0;
    for (let i = 0; i < rounds; i++) {
      if (Array.from({ length: 20 }, () => rng.next() < 0.05).some(Boolean)) seen += 1;
      if (Array.from({ length: 3 }, () => rng.next() < 0.5).every(Boolean)) whole += 1;
      if (rng.next() < 0.1 || rng.next() < 0.2) kept += 1;
    }
    expect(Math.abs(seen / rounds - chanceToSee(20, 0.05))).toBeLessThan(0.01);
    expect(Math.abs(whole / rounds - completeIfIndependent(3, 0.5))).toBeLessThan(0.01);
    expect(Math.abs(kept / rounds - tailKept(0.1, 0.2))).toBeLessThan(0.01);
    expect([chanceToSee(0, 1), chanceToSee(3, 1), chanceToSee(3, 0)]).toEqual([0, 1, 0]);
    expect(tailBuffer({ requestsPerSecond: 10, spans: 4, bytesPerSpan: 500, wait: 30 })).toBe(600_000);
    expect(() => chanceToSee(3, 2)).toThrow(RangeError);
  });
});

describe("keeping customers apart", () => {
  const leaks = (d: TenantDesign, m: TenantMistake) => exploreTenants(d, m).leak;
  it("no design leaks when the program makes no mistake", () => {
    for (const d of ["filter", "policy-session", "policy-transaction", "database"] as const) expect(exploreTenants(d, "none")).toEqual({ runs: 4 + 16 + 64 });
  });
  it("finds which mistake gets through which design", () => {
    const row = (m: TenantMistake) => (["filter", "policy-session", "policy-transaction", "database"] as const).map((d) => leaks(d, m)?.length ?? 0);
    expect(row("no-filter")).toEqual([1, 0, 0, 0]);
    expect(row("no-tenant")).toEqual([1, 2, 0, 0]); // the setting of the last customer is still there
    expect(row("cache-key")).toEqual([2, 2, 2, 2]); // the cache stands in front of all of them
  });
  it("the leftover setting is that of the customer before", () => {
    const [first, second] = leaks("policy-session", "no-tenant")!;
    expect([first.request.by, first.setting, second.request.by, second.shown, second.from]).toEqual(["A", "A", "B", "A", "database"]);
    expect(leaks("database", "cache-key")![1].from).toBe("cache");
  });
});
