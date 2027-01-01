import { describe, expect, it } from "vitest";
import { DECKS, deckForTopic } from "@/content/decks";
import { ALL_LESSONS } from "@/content/lessons/registry";
import { lruShareFor } from "@/content/system-lessons/cache-caverns";
import { ALL_SYSTEM_LESSONS, systemLessonById } from "@/content/system-lessons/registry";
import { parseBlocks } from "@/components/Prose";
import { rotationFor, validateSystemLessons, type CurveFigure } from "@/lib/lessons/system";
import { zipfPopularity } from "@/lib/sim/cache";
import { simulateLru } from "@/lib/sim/cacheSim";

const lesson = (id: string) => systemLessonById(id)!;

describe("system design lessons", () => {
  it("are well-formed, with ids no other lesson uses", () => {
    expect(validateSystemLessons(ALL_SYSTEM_LESSONS)).toEqual([]);
    const ids = [...ALL_LESSONS, ...ALL_SYSTEM_LESSONS].map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("survive the trip from the server page to the browser", () => {
    for (const l of ALL_SYSTEM_LESSONS) expect(structuredClone(l)).toEqual(l);
  });
  it("cover the Network Heights topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H2").map((l) => l.id)).toEqual(["network-connection", "network-live", "network-cdn", "network-http"]);
  });
  it("cover the Consensus Citadel topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H10").map((l) => l.id)).toEqual(["consensus-log", "consensus-election", "consensus-time", "consensus-ids"]);
  });
  it("cover the Load Balancer Junction topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H3").map((l) => l.id)).toEqual(["balancer-algorithm", "balancer-health", "balancer-sticky", "balancer-autoscale"]);
  });
  it("cover the Cache Caverns topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H4").map((l) => l.id)).toEqual(["cache-patterns", "cache-invalidation-races", "cache-stampede", "cache-hit-ratio"]);
  });
  it("cover the Data Vaults topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H5").map((l) => l.id)).toEqual(["data-isolation", "data-index", "data-engine", "data-model"]);
  });
  it("cover the API Forge topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H9").map((l) => l.id)).toEqual(["api-idempotency", "api-paging", "api-rate-limit", "api-sessions"]);
  });
  it("cover the Shard Archipelago topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H6").map((l) => l.id)).toEqual(["shard-partition-key", "shard-rebalancing", "shard-hot-key", "shard-cross-shard"]);
  });
  it("cover the Replication Mirrors topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H7").map((l) => l.id)).toEqual(["replica-lag", "replica-failover", "replica-split-brain", "replica-quorums"]);
  });
  it("cover the Message Harbor topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H8").map((l) => l.id)).toEqual(["message-burst", "message-order", "message-delivery", "message-outbox"]);
  });
  it("cover the Reliability Ramparts topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H11").map((l) => l.id)).toEqual(["reliability-slow-dependency", "reliability-retry-storm", "reliability-breaker", "reliability-failover"]);
  });
  it("cover the Observatory and Security Gate topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H12").map((l) => l.id)).toEqual(["observe-alerts", "observe-signals", "observe-traces", "security-tenants"]);
  });
  it("cover the Platform Port and Big Data Badlands topics", () => {
    expect(ALL_SYSTEM_LESSONS.filter((l) => l.level === "H13").map((l) => l.id)).toEqual(["platform-split", "data-nearby", "data-sketches", "data-windows"]);
  });
  it("every lesson of both kinds drills a deck that has its topic", () => {
    for (const l of [...ALL_LESSONS, ...ALL_SYSTEM_LESSONS]) expect(deckForTopic(l.cardTopic).cards.some((c) => c.topic.startsWith(l.cardTopic)), l.id).toBe(true);
    expect(deckForTopic("H4.stampede").id).toBe("cache-caverns");
    expect(deckForTopic("L3.builder").id).toBe("creational-foundry");
    expect(deckForTopic("nothing")).toBe(DECKS[0]);
  });
  it("describe levels for all three interview grades", () => {
    for (const l of ALL_SYSTEM_LESSONS) {
      const items = parseBlocks(l.interviewSignal).flatMap((b) => (b.kind === "ul" ? b.items : []));
      expect(items.map((t) => /^\*\*(.+?):\*\*/.exec(t)?.[1]), l.id).toEqual(["SDE II", "Senior", "Staff"]);
    }
  });
  it("do not always show the right prediction first", () => {
    expect(new Set(ALL_SYSTEM_LESSONS.map((l) => rotationFor(l.id, l.predict.options.length))).size).toBeGreaterThan(1);
    for (const level of new Set(ALL_SYSTEM_LESSONS.map((l) => l.level))) {
      const turns = ALL_SYSTEM_LESSONS.filter((l) => l.level === level).map((l) => rotationFor(l.id, l.predict.options.length));
      expect(turns.filter((t) => t === 0).length, level).toBeLessThanOrEqual(turns.length / 2);
    }
    for (let i = 0; i < 500; i++) expect([0, 1, 2, 3]).toContain(rotationFor(`lesson-${i}`, 4)); // never negative
  });
  it("validateSystemLessons catches problems", () => {
    const l = lesson("cache-stampede");
    const bad = { ...l, level: "H5", requirement: "Make it fast.", options: l.options.slice(0, 2), figures: [], mistakes: " " };
    expect(validateSystemLessons([l, bad])).toHaveLength(6);
    expect(validateSystemLessons([{ ...l, predict: { ...l.predict, explain: "This is **bold**." } }])).toHaveLength(1);
  });
});

describe("numbers quoted in the caching lessons", () => {
  it("match values worked by hand", () => {
    expect(lesson("cache-stampede").predict.options[0]).toBe("About 1,000 times"); // 2,000 x 0.5
    expect(lesson("cache-stampede").atTenX).toContain("about 10,000 rebuilds"); // 20,000 x 0.5
    expect(lesson("cache-patterns").atTenX).toContain("909 reads per second"); // 10,000 x 1,000 / 11,000
    expect(lesson("cache-hit-ratio").decidingFactor).toContain("at least 80 %"); // 1 - 2,000 / 10,000
    expect(lesson("cache-hit-ratio").atTenX).toContain("hit ratio of 98 %"); // 1 - 2,000 / 100,000
    const table = lesson("cache-stampede").figures[0] as CurveFigure;
    expect(table.tableRows.map((r) => [table.readouts[r].x, ...table.readouts[r].ys])).toEqual([
      ["100", "51", "29", "2.7", "1"], // 1 + 39 (1 - e^-1.25) = 28.8
      ["1 K", "501", "40", "2.7", "1"],
      ["10 K", "5,001", "40", "2.7", "1"],
      ["100 K", "50,001", "40", "2.7", "1"],
    ]);
  });
  it("the cache sizes reach their hit ratios in an exact LRU simulation", () => {
    const p = zipfPopularity(20_000, 1);
    for (const target of [0.8, 0.98]) {
      const r = simulateLru(p, Math.round(lruShareFor(target) * 20_000), 600_000, 3, 300_000);
      expect(Math.abs(r.hits / r.requests - target), `${target}`).toBeLessThan(0.01);
    }
  });
});
