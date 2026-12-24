import { describe, expect, it } from "vitest";
import { coalescedRebuilds, earlyRefreshLateProbability, earlyRefreshRebuilds, stampedeRebuilds } from "@/lib/sim/stampede";
import { simulateStampede } from "@/lib/sim/stampedeSim";

const close = (sim: number, exact: number, tolerance: number) => expect(Math.abs(sim / exact - 1), `sim ${sim} vs ${exact}`).toBeLessThan(tolerance);

describe("cache stampede", () => {
  it("matches hand-worked values and limits", () => {
    expect(stampedeRebuilds(2000, 0.5)).toBe(1001);
    expect(stampedeRebuilds(0, 0.5)).toBe(1);
    expect(coalescedRebuilds(2000, 0.5, 1)).toBe(1);
    expect(coalescedRebuilds(2000, 0.5, 40)).toBeCloseTo(40, 6);
    expect(coalescedRebuilds(10, 0.1, 1e6)).toBeCloseTo(stampedeRebuilds(10, 0.1), 4); // one request per server: no help
    expect(earlyRefreshRebuilds(1)).toBeCloseTo(2.71828, 4);
    expect(() => stampedeRebuilds(-1, 1)).toThrow(RangeError);
    expect(() => coalescedRebuilds(1, 1, 0)).toThrow(RangeError);
    expect(() => earlyRefreshLateProbability(1, 2, 1)).toThrow(RangeError);
  });
  it("no protection: simulation agrees with 1 + rate x rebuild", () => {
    for (const [rate, d] of [[20, 0.1], [200, 0.5], [1000, 0.2]]) close(simulateStampede(rate, d, 10, { kind: "none" }, 4000, 7).rebuilds, stampedeRebuilds(rate, d), 0.03);
  });
  it("coalescing per server: simulation agrees, and never exceeds the server count", () => {
    for (const [rate, d, s] of [[20, 0.1, 8], [200, 0.1, 40], [1000, 0.2, 10]]) {
      const sim = simulateStampede(rate, d, 10, { kind: "coalesce", servers: s }, 4000, 11).rebuilds;
      close(sim, coalescedRebuilds(rate, d, s), 0.03);
      expect(sim).toBeLessThanOrEqual(s);
    }
  });
  it("early refresh: about e rebuilds whatever the traffic, and expiry is rarely seen", () => {
    for (const rate of [200, 2000]) {
      const sim = simulateStampede(rate, 0.1, 5, { kind: "early", beta: 1 }, 6000, 13);
      close(sim.rebuilds, earlyRefreshRebuilds(1), 0.05);
    }
    close(simulateStampede(1000, 0.1, 5, { kind: "early", beta: 2 }, 6000, 17).rebuilds, earlyRefreshRebuilds(2), 0.05);
  });
  it("early refresh on a quiet key still expires as often as predicted", () => {
    // A request must also land in the short gap before the late refresh is stored, so the simulated
    // share can only be lower than the probability that the refresh is late.
    const [rate, d, ttl] = [40, 0.1, 5];
    const sim = simulateStampede(rate, d, ttl, { kind: "early", beta: 1 }, 20000, 19).expiredCycles;
    const late = earlyRefreshLateProbability(rate, d, ttl);
    expect(sim).toBeLessThanOrEqual(late + 0.01);
    expect(sim).toBeGreaterThan(late / 3);
  });
});
