import { describe, expect, it } from "vitest";
import { splitKey, ttlCdn } from "@/lib/sim/cdn";
import { FIRST_WINDOW, SEGMENT_BYTES, firstByte, lastByte, slowStartRounds } from "@/lib/sim/connection";
import { longPolling, polling, stream } from "@/lib/sim/liveUpdates";
import { Rng } from "@/lib/sim/rng";
import { anyLoss, heldUp, serialRounds, type Carrier } from "@/lib/sim/streams";

describe("a new connection", () => {
  it("counts round trips until the first byte", () => {
    const trips = (h: Parameters<typeof firstByte>[0]) => firstByte(h, 1).total;
    expect([trips("tls12"), trips("tls13"), trips("quic"), trips("tls13-resumed"), trips("quic-resumed"), trips("warm")]).toEqual([4, 3, 2, 2, 1, 1]);
    expect(firstByte("tls13", 0.02, 0.13)).toEqual({ transport: 0.02, tls: 0.02, request: 0.15, total: 0.19 });
    expect(() => firstByte("warm", -1)).toThrow(RangeError);
  });
  it("needs as many rounds as sending packet by packet", () => {
    for (const bytes of [1, 14_600, 14_601, 43_800, 43_801, 100_000, 150_000, 1_000_000, 1_500_000]) {
      let left = Math.ceil(bytes / SEGMENT_BYTES), window = FIRST_WINDOW, rounds = 0;
      while (left > 0) { left -= window; window *= 2; rounds += 1; }
      expect(slowStartRounds(bytes), String(bytes)).toBe(rounds);
    }
    expect(lastByte("tls13", 0.15, 150_000)).toBeCloseTo(6 * 0.15, 12); // 2 to connect, 4 rounds
    expect(() => slowStartRounds(0)).toThrow(RangeError);
  });
});

describe("live updates", () => {
  const rng = new Rng(5);
  /** News at random moments; the client's requests are played one after another. */
  function play(rate: number, roundTrip: number, next: (arrived: number, news: number) => { answered: number; again: number }) {
    const end = 400_000, news: number[] = [];
    for (let t = rng.exp(rate); t < end; t += rng.exp(rate)) news.push(t);
    let i = 0, requests = 0, empty = 0, wait = 0;
    for (let at = 0; at < end;) {
      const { answered, again } = next(at, news[i] ?? Infinity);
      requests += 1;
      const before = i;
      for (; i < news.length && news[i] <= answered; i++) wait += answered - news[i];
      if (i === before) empty += 1;
      at = again;
    }
    return { requests: requests / end, empty: empty / end, delay: wait / i + roundTrip / 2 };
  }
  const close = (a: ReturnType<typeof play>, b: ReturnType<typeof play>) => {
    expect(Math.abs(a.requests / b.requests - 1)).toBeLessThan(0.02);
    expect(Math.abs(a.empty - b.empty)).toBeLessThan(0.02 * b.requests);
    expect(Math.abs(a.delay / b.delay - 1)).toBeLessThan(0.02);
  };
  it("polling matches a simulation", () => {
    for (const [rate, interval] of [[0.1, 10], [0.1, 2], [1, 5]]) close(play(rate, 0.1, (at) => ({ answered: at, again: at + interval })), polling({ rate, roundTrip: 0.1 }, interval));
  });
  it("long polling matches a simulation, also when news often falls into the gap", () => {
    for (const [rate, roundTrip, hold] of [[0.1, 0.1, 30], [0.02, 0.1, 30], [2, 1, 5]]) {
      close(play(rate, roundTrip, (at, news) => { const answered = Math.min(at + hold, Math.max(at, news)); return { answered, again: answered + roundTrip }; }), longPolling({ rate, roundTrip }, hold));
    }
  });
  it("a stream sends no requests and is the fastest", () => {
    const s = { rate: 0.1, roundTrip: 0.1 };
    expect(stream(s)).toEqual({ requests: 0, empty: 0, delay: 0.05 });
    expect(longPolling(s, 30).delay).toBeGreaterThan(0.05);
    expect(() => polling(s, 0)).toThrow(RangeError);
  });
});

describe("answers that share connections", () => {
  it("matches a packet by packet simulation", () => {
    const rng = new Rng(9), spec = { answers: 30, packets: 4, loss: 0.01 };
    const carriers: Carrier[] = [{ kind: "serial", connections: 6 }, { kind: "one-order" }, { kind: "own-order" }];
    for (const c of carriers) {
      let late = 0;
      const runs = 20_000;
      for (let k = 0; k < runs; k++) {
        const lost = Array.from({ length: spec.answers }, () => Array.from({ length: spec.packets }, () => rng.next() < spec.loss));
        if (c.kind === "own-order") late += lost.filter((a) => a.some(Boolean)).length;
        else if (c.kind === "serial") for (let line = 0; line < c.connections; line++) {
          let hit = false;
          for (let a = line; a < spec.answers; a += c.connections) { hit ||= lost[a].some(Boolean); if (hit) late += 1; }
        } else {
          let hit = false; // packet p of every answer, then packet p + 1 of every answer
          for (let p = 0; p < spec.packets; p++) for (let a = 0; a < spec.answers; a++) { hit ||= lost[a][p]; if (hit && p === spec.packets - 1) late += 1; }
        }
      }
      expect(Math.abs(late / runs / spec.answers - heldUp(c, spec)), c.kind).toBeLessThan(0.01);
    }
  });
  it("covers the edges", () => {
    expect(heldUp({ kind: "one-order" }, { answers: 5, packets: 2, loss: 0 })).toBe(0);
    expect(heldUp({ kind: "own-order" }, { answers: 5, packets: 2, loss: 1 })).toBe(1);
    expect(anyLoss({ answers: 1, packets: 1, loss: 0.3 })).toBeCloseTo(0.3, 12);
    expect([serialRounds(30, 6), serialRounds(31, 6), serialRounds(30, 1)]).toEqual([5, 6, 30]);
  });
});

describe("a cache key with too much in it", () => {
  it("acts like that many times the objects", () => {
    const popularity = [0.75, 0.25];
    expect(splitKey(popularity, 1)).toEqual(popularity);
    const split = splitKey(popularity, 5);
    expect(split.length).toBe(10);
    expect(split.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
    // One region, 10 views per second, kept 2 s: the sum of l / (1 + 2 l) over ten entries with 1.5 and 0.5 views per second.
    expect(ttlCdn([{ name: "one", rate: 10, popularity: split }], 2, false).originRate).toBeCloseTo(5 * (1.5 / 4) + 5 * (0.5 / 2), 12);
    expect(() => splitKey(popularity, 0)).toThrow(RangeError);
  });
});
