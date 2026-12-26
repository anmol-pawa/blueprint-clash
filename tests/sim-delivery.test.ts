import { describe, expect, it } from "vitest";
import { consumersToKeepUp, groupLoad } from "@/lib/sim/consumerGroup";
import { exploreConsumer, explorePublisher, type ConsumerProtocol, type PublisherProtocol } from "@/lib/sim/delivery";

describe("a consumer that may crash or be replaced", () => {
  const seen = (p: ConsumerProtocol) => {
    const r = exploreConsumer(p);
    return { lost: r.lost > 0, twice: r.twice > 0 };
  };
  it("visits every order of the steps, counted by hand", () => {
    // Nothing goes wrong: 1. A crashes before its mark: 1 (then B does both steps). A crashes after its mark: 1, payment
    // lost. Hand-over at the start: A's refused mark fits in 3 places around B's two steps.
    expect(exploreConsumer("mark-first")).toMatchObject({ runs: 6, lost: 1, twice: 0 });
    // Nothing goes wrong: 1. Crash before or after the payment: 2. Hand-over at the start: two steps each, 6 orders.
    // Hand-over after the payment: A's refused mark fits in 3 places. All but the good run and the early crash pay twice.
    expect(exploreConsumer("pay-first")).toMatchObject({ runs: 12, lost: 0, twice: 10 });
    expect(exploreConsumer("one-transaction")).toMatchObject({ runs: 12, lost: 0, twice: 0 });
  });
  it("finds what each protocol can do wrong", () => {
    expect(seen("mark-first")).toEqual({ lost: true, twice: false }); // at most once
    expect(seen("pay-first")).toEqual({ lost: false, twice: true }); // at least once
    expect(seen("look-up")).toEqual({ lost: false, twice: true }); // the check and the payment are separate steps
    expect(seen("one-transaction")).toEqual({ lost: false, twice: false });
  });
  it("shows shortest bad runs", () => {
    expect(exploreConsumer("mark-first").lostWitness!.map((e) => e.text)).toEqual(["marks the message as done", "crashes"]);
    const twice = exploreConsumer("look-up").twiceWitness!;
    expect(twice.at(-1)!.payments).toBe(2);
    expect(twice.filter((e) => e.text === "makes the payment")).toHaveLength(2);
    expect(exploreConsumer("one-transaction").twiceWitness).toBeNull();
  });
});

describe("saving an order and publishing an event about it", () => {
  const counts = (p: PublisherProtocol) => {
    const r = explorePublisher(p);
    return [r.runs, r.missing, r.ghost, r.twice];
  };
  it("finds what one crash can do, counted by hand", () => {
    expect(counts("save-first")).toEqual([3, 1, 0, 0]);
    expect(counts("publish-first")).toEqual([3, 0, 1, 0]);
    expect(counts("publish-inside")).toEqual([4, 0, 1, 0]); // published, then rolled back
    expect(counts("outbox")).toEqual([4, 0, 0, 1]); // published, but not yet marked as sent
  });
  it("shows the run with the repeated event", () => {
    expect(explorePublisher("outbox").twiceWitness!.map((e) => e.actor)).toEqual(["Order service", "Relay", "Relay", "Relay", "Relay"]);
    expect(explorePublisher("outbox").twiceWitness!.at(-1)).toMatchObject({ saved: true, published: 2 });
  });
});

describe("a consumer group", () => {
  const topic = { rate: 12_000, perConsumer: 500 };
  it("matches values worked by hand", () => {
    // 32 partitions of 375: 8 consumers read two (750, too many), 16 read one. 8 x 500 + 16 x 375 = 10,000.
    expect(groupLoad({ ...topic, partitions: 32, consumers: 24 })).toEqual({ idle: 0, busiest: 750, processed: 10_000, lagGrowth: 2_000 });
    expect(groupLoad({ ...topic, partitions: 48, consumers: 24 })).toMatchObject({ busiest: 500, lagGrowth: 0 });
    expect(groupLoad({ ...topic, partitions: 16, consumers: 40 })).toEqual({ idle: 24, busiest: 750, processed: 8_000, lagGrowth: 4_000 });
    // A key with 10 % of the events: 1,200 on one partition, next to 10,800 / 48 = 225 of the others.
    expect(groupLoad({ ...topic, partitions: 48, consumers: 48, hottest: 0.1 })).toEqual({ idle: 0, busiest: 1_425, processed: 47 * 225 + 500, lagGrowth: 925 });
    expect([16, 32, 48].map((partitions) => consumersToKeepUp({ ...topic, partitions }))).toEqual([Infinity, 32, 24]);
  });
  it("agrees with dealing out the partitions one by one", () => {
    for (let partitions = 1; partitions <= 20; partitions++) for (let consumers = 1; consumers <= 24; consumers++) {
      const load = Array(consumers).fill(0);
      for (let p = 0; p < partitions; p++) load[p % consumers] += 900 / partitions;
      const g = groupLoad({ partitions, consumers, rate: 900, perConsumer: 100 });
      expect(g.processed).toBeCloseTo(load.reduce((s, v) => s + Math.min(v, 100), 0), 6);
      expect(g.busiest).toBeCloseTo(Math.max(...load), 6);
      expect(g.idle).toBe(load.filter((v) => v === 0).length);
    }
  });
});
