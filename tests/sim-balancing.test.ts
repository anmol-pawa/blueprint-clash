import { describe, expect, it } from "vitest";
import type { AutoscaleSpec } from "@/lib/sim/autoscale";
import { simulateBalancer } from "@/lib/sim/balancerSim";
import { detectionTime, equalConnectionShares, requestsToDeadServer, secondsToFalseRemoval, type HealthCheckSpec } from "@/lib/sim/healthCheck";
import { Rng } from "@/lib/sim/rng";
import { highestSafeTarget, runScaler } from "@/lib/sim/scaleRun";
import { cutOff, secondsToEven, sessionsPerServer, type NewSessionRule, type StickySpec } from "@/lib/sim/stickyLoad";

const CHECK: HealthCheckSpec = { interval: 10, timeout: 5, failures: 3 };

describe("health checks", () => {
  it("takes a dead server out after the hand-worked time", () => {
    expect(detectionTime(CHECK)).toEqual({ min: 25, mean: 30, max: 35 });
    expect(requestsToDeadServer(CHECK, 1_000, 10)).toBe(3_000);
  });
  it("agrees with checks played one by one", () => {
    const rng = new Rng(4);
    let sum = 0;
    for (let i = 0; i < 20_000; i++) {
      const crash = rng.next() * CHECK.interval; // checks start at 0, 10, 20, ...
      let failed = 0;
      for (let at = 0; ; at += CHECK.interval) {
        if (at < crash) continue;
        if (++failed === CHECK.failures) { sum += at + CHECK.timeout - crash; break; }
      }
    }
    expect(Math.abs(sum / 20_000 - detectionTime(CHECK).mean)).toBeLessThan(0.1);
  });
  it("counts accidental removals as a simulation does", () => {
    const rng = new Rng(9), p = 0.2;
    for (const failures of [1, 2, 3]) {
      let checks = 0;
      for (let i = 0; i < 20_000; i++) for (let row = 0; row < failures; checks++) row = rng.next() < p ? row + 1 : 0;
      const mean = (checks / 20_000) * CHECK.interval, model = secondsToFalseRemoval({ ...CHECK, failures }, p);
      expect(Math.abs(mean / model - 1), String(failures)).toBeLessThan(0.03);
    }
  });
  it("predicts how much a server that fails fast attracts under least connections", () => {
    const seconds = [0.002, ...new Array<number>(9).fill(0.05)];
    const model = equalConnectionShares(seconds);
    expect(model[0]).toBeCloseTo(500 / 680, 10);
    // The formula is the limit of many open requests: with more load the simulation comes closer, from below.
    const gaps = [2_000, 8_000, 32_000].map((load) => model[0] - simulateBalancer("least-connections", seconds.map((s) => ({ servers: 2_000, serviceRate: 1 / s })), load, 60_000, 5).shares[0]);
    expect(gaps[0]).toBeGreaterThan(gaps[1]);
    expect(gaps[1]).toBeGreaterThan(gaps[2]);
    expect(gaps[1]).toBeLessThan(0.05);
    expect(Math.abs(gaps[2])).toBeLessThan(0.02);
    const rr = simulateBalancer("round-robin", seconds.map((s) => ({ servers: 64, serviceRate: 1 / s })), 8_000, 20_000, 5);
    expect(rr.shares[0]).toBeCloseTo(0.1, 3);
  });
  it("refuses impossible settings", () => {
    expect(() => detectionTime({ ...CHECK, timeout: 11 })).toThrow(RangeError);
    expect(() => detectionTime({ ...CHECK, failures: 0 })).toThrow(RangeError);
    expect(() => equalConnectionShares([1, 0])).toThrow(RangeError);
  });
});

/** Sessions one by one: exponential lengths, and each new session picks a server by the rule. */
function playSessions(s: StickySpec, rule: NewSessionRule, at: number, seed: number): { old: number; added: number } {
  const rng = new Rng(seed), open = Array.from({ length: s.after }, (_, i) => (i < s.before ? s.sessions / s.before : 0));
  let t = 0, turn = 0, total = s.sessions;
  for (;;) {
    const start = s.sessions / s.length, end = total / s.length;
    t += rng.exp(start + end);
    if (t > at) break;
    if (rng.next() * (start + end) < start) {
      const i = rule === "round-robin" ? turn++ % s.after : open.indexOf(Math.min(...open));
      open[i]++;
      total++;
    } else {
      let k = Math.floor(rng.next() * total), i = 0;
      while (k >= open[i]) k -= open[i++];
      open[i]--;
      total--;
    }
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return { old: mean(open.slice(0, s.before)), added: mean(open.slice(s.before)) };
}

describe("sessions that stay on their server", () => {
  const spec: StickySpec = { sessions: 8_000, length: 1_800, before: 4, after: 8 };
  it("starts with everything on the old servers and keeps the total", () => {
    for (const rule of ["round-robin", "least-connections"] as const) {
      expect(sessionsPerServer(spec, rule, 0)).toEqual({ old: 2_000, added: 0 });
      for (const t of [60, 600, 5_000]) {
        const r = sessionsPerServer(spec, rule, t);
        expect(4 * r.old + 4 * r.added).toBeCloseTo(8_000, 6);
      }
    }
    expect(secondsToEven(spec)).toBeCloseTo(1_800 * Math.LN2, 9);
    expect(sessionsPerServer(spec, "least-connections", secondsToEven(spec)).old).toBeCloseTo(1_000, 6);
  });
  it("agrees with sessions played one by one", () => {
    for (const rule of ["round-robin", "least-connections"] as const) for (const at of [600, 1_800]) {
      const sim = playSessions(spec, rule, at, 11), model = sessionsPerServer(spec, rule, at);
      expect(Math.abs(sim.old / model.old - 1), `${rule} ${at}`).toBeLessThan(0.05);
      expect(Math.abs(sim.added / model.added - 1), `${rule} ${at}`).toBeLessThan(0.05);
    }
  });
  it("cuts off what outlives the drain", () => {
    expect(cutOff(0, 60)).toBe(1);
    expect(cutOff(60, 60)).toBeCloseTo(0.3679, 4);
  });
});

describe("autoscaler against a jump in traffic", () => {
  const spec = (target: number, initial: number): AutoscaleSpec => ({ policy: "tracking", min: 2, max: 50, initial, target, interval: 10, window: 10, delay: 100, warmup: 0, scaleInWindow: 300 });
  const jump = (t: number) => (t < 100 ? 500 : 1_000);
  it("refuses exactly what is above the running servers until new ones are ready", () => {
    // 7 servers of 100 each: 300 per second are refused from second 100 until the decision at second 110 plus 100 s of booting.
    const r = runScaler(spec(0.75, 7), 100, jump, 600);
    expect(r.capacity[99]).toBe(700);
    expect(r.capacity[209]).toBe(700);
    expect(r.capacity[210]).toBe(1_000); // it only saw 700 served: 7 / 0.75 rounded up
    expect(r.refused).toBe(110 * 300);
    expect(r.secondsShort).toBe(110);
    expect(r.paid).toBe(r.servers.reduce((a, b) => a + b, 0));
  });
  it("refuses nothing if the target leaves room for the jump", () => {
    expect(highestSafeTarget(2)).toBe(0.5);
    expect(runScaler(spec(0.5, 10), 100, jump, 600).refused).toBe(0);
    expect(runScaler(spec(0.55, 10), 100, (t) => 1.12 * jump(t), 600).refused).toBeGreaterThan(0);
  });
});
