import { describe, expect, it } from "vitest";
import { FERMI_NUMBERS_DECK } from "@/content/cards/fermi-numbers";
import { FORGE_SCENARIOS } from "@/content/forge/registry";
import { validateCards } from "@/lib/battle/cards";
import { LATENCY, NEW_YORK_LONDON_KM, anySlow, diskRandomReadSeconds, fibreRoundTripSeconds, formatLatency, transferSeconds } from "@/lib/estimation/latency";
import { dailyEstimate, dayNumber, estimatedToday } from "@/lib/forge/daily";
import { gradeStep } from "@/lib/forge/engine";
import type { SrsCard } from "@/lib/save/schema";
import { DAY_MS, lastAnsweredAt, recordAnswer, reviewCard } from "@/lib/srs";

describe("latency solvers", () => {
  it("match hand-worked values", () => {
    expect(diskRandomReadSeconds(8e-3, 7200)).toBeCloseTo(0.0121667, 6);
    expect(fibreRoundTripSeconds(NEW_YORK_LONDON_KM)).toBeCloseTo(0.05455, 4);
    expect(transferSeconds(10e12, 10e9)).toBe(8000);
    expect(anySlow(100, 0.01)).toBeCloseTo(0.63397, 4);
    expect(() => diskRandomReadSeconds(0, 0)).toThrow(RangeError);
  });
  it("formats across units, rounding before choosing one", () => {
    expect([100e-9, 100e-6, 0.5e-3, 0.99999e-3, 0.05455, 1.234].map(formatLatency)).toEqual(["100 ns", "100 µs", "500 µs", "1 ms", "54.6 ms", "1.23 s"]);
  });
  it("keeps the ladder in order", () => {
    const s = [LATENCY.memory, LATENCY.ssd, LATENCY.zone, LATENCY.crossZone].map((x) => x.seconds);
    expect([...s].sort((a, b) => a - b)).toEqual(s);
  });
});

/** Worked by hand, independently of the solvers the deck is built from. */
const ANSWERS: Record<string, string> = {
  "fn-powers-30": "1.07 billion",
  "fn-powers-u32": "4.29 billion",
  "fn-powers-id-runway": "After 24.9 days",
  "fn-powers-base62": "3.52 trillion",
  "fn-powers-bits-for-million": "20 bits",
  "fn-powers-tib": "About 10 %",
  "fn-method-million-a-day": "11.6/s",
  "fn-method-billion-kb": "1 TB",
  "fn-method-gigabit": "125 MB/s",
  "fn-method-copy-10tb": "2.22 h",
  "fn-method-little": "100",
  "fn-method-miss-doubles": "It grows to 2x",
  "fn-method-tail-fanout": "About 63 % of the time",
  "fn-latency-ladder": "Memory read, NVMe read, Trip to another zone, Trip across the Atlantic",
  "fn-latency-ram-vs-ssd": "1,000x",
  "fn-latency-remote-cache": "The network round trip",
  "fn-latency-n-plus-one": "50 ms",
  "fn-latency-hdd": "About 82",
  "fn-latency-atlantic-floor": "About 54.5 ms",
  "fn-latency-handshakes": "240 ms",
  "fn-latency-hot-row": "At most about 1,000 updates per second",
  "fn-nines-three-year": "8.76 h",
  "fn-nines-four-year": "52.6 min",
  "fn-nines-three-month": "43.8 min",
  "fn-nines-chain": "About 99.5 %",
  "fn-nines-pair": "99.99 %",
  "fn-nines-requests": "5 K",
  "fn-nines-slow-rollback": "8 per year, with nothing else going wrong",
};

describe("numbers deck", () => {
  it("is well-formed, with four distinct options per card", () => {
    expect(validateCards(FERMI_NUMBERS_DECK)).toEqual([]);
    for (const c of FERMI_NUMBERS_DECK) expect(new Set(c.options).size, c.id).toBe(4);
  });
  it("has the hand-worked answer on every card", () => {
    expect(Object.fromEntries(FERMI_NUMBERS_DECK.map((c) => [c.id, c.options[c.answer[0]]]))).toEqual(ANSWERS);
  });
  it("covers every topic, and dates each card that quotes an approximate latency", () => {
    for (const t of ["powers", "method", "latency", "nines"]) expect(FERMI_NUMBERS_DECK.filter((c) => c.topic === `H1.${t}`).length).toBeGreaterThanOrEqual(6);
    for (const id of ["ladder", "ram-vs-ssd", "remote-cache"]) expect(FERMI_NUMBERS_DECK.find((c) => c.id === `fn-latency-${id}`)!.explain).toMatch(/Approximate figures, checked \w+ \d{4}/);
  });
});

describe("daily estimate", () => {
  const T = Date.UTC(2026, 11, 23, 12);
  it("reads the time of the last answer back from the schedule", () => {
    let c: SrsCard | undefined;
    for (const [i, ok] of [true, true, true, false, true].entries()) {
      c = reviewCard(c, ok, T + i * DAY_MS);
      expect(lastAnsweredAt(c)).toBe(T + i * DAY_MS);
    }
  });
  it("counts days in the player's time zone", () => {
    const lateEvening = Date.UTC(2026, 11, 23, 20);
    expect(dayNumber(lateEvening, -330) - dayNumber(T, -330)).toBe(1);
    expect(dayNumber(lateEvening, 0)).toBe(dayNumber(T, 0));
  });
  it("is done for the day after one answer, right or wrong, and open again the next day", () => {
    for (const ok of [true, false]) {
      const srs: Record<string, SrsCard> = {};
      recordAnswer(srs, "some-card", ok, T);
      expect(estimatedToday(srs, T, 0)).toBe(false);
      recordAnswer(srs, dailyEstimate(FORGE_SCENARIOS, srs, T, 0).id, ok, T);
      expect(estimatedToday(srs, T + 3_600_000, 0)).toBe(true);
      expect(estimatedToday(srs, T + DAY_MS, 0)).toBe(false);
    }
  });
  it("keeps its numbers all day and changes them the next", () => {
    const at = (t: number) => dailyEstimate(FORGE_SCENARIOS, {}, t, 0);
    expect(at(T).values).toEqual(at(T + 3_600_000).values);
    expect(at(T).values).not.toEqual(at(T + DAY_MS).values);
  });
  it("brings a miss back the next day, before anything new", () => {
    const srs: Record<string, SrsCard> = {};
    const first = dailyEstimate(FORGE_SCENARIOS, srs, T, 0);
    recordAnswer(srs, first.id, false, T);
    expect(dailyEstimate(FORGE_SCENARIOS, srs, T + DAY_MS, 0).id).toBe(first.id);
  });
  it("starts with every scenario's first step, reaches every estimate, and is solvable each day", () => {
    const srs: Record<string, SrsCard> = {};
    const order: string[] = [];
    for (let d = 0; d < 400; d++) {
      const now = T + d * DAY_MS;
      const e = dailyEstimate(FORGE_SCENARIOS, srs, now, 0);
      if (!srs[e.id]) order.push(e.id);
      expect(gradeStep(e.step, e.values, e.values[e.step.key]).hit).toBe(true);
      recordAnswer(srs, e.id, true, now);
    }
    const n = FORGE_SCENARIOS.length;
    expect(new Set(order.slice(0, n).map((id) => id.split(".")[0])).size).toBe(n);
    expect(order).toHaveLength(FORGE_SCENARIOS.reduce((s, x) => s + x.steps.length, 0));
  });
});
