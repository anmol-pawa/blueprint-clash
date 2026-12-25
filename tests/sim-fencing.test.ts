import { describe, expect, it } from "vitest";
import { exploreFailover, type FencingProtocol } from "@/lib/sim/fencing";

describe("failover with a leader that does not know it was replaced", () => {
  it("visits every order of the steps, counted by hand", () => {
    // Failover, read, write in a fixed order; the old leader's single write fits in 4 places.
    expect(exploreFailover("none").runs).toBe(4);
    expect(exploreFailover("fence-writes").runs).toBe(4);
    expect(exploreFailover("fence-announce").runs).toBe(5); // one more step to fit around
    // Check before the failover: the write goes in 4 places. Check after it (3 places): it stops.
    expect(exploreFailover("lease").runs).toBe(7);
  });
  it("finds which confirmed orders each protocol can lose", () => {
    const lost = (p: FencingProtocol) => {
      const r = exploreFailover(p);
      return [r.oldLost, r.newLost];
    };
    expect(lost("none")).toEqual([1, 1]);
    expect(lost("lease")).toEqual([1, 1]); // a pause between the check and the write
    expect(lost("fence-writes")).toEqual([1, 0]); // accepted between the new leader's read and write
    expect(lost("fence-announce")).toEqual([0, 0]);
  });
  it("shows a run that ends with the order missing", () => {
    const over = exploreFailover("lease").newWitness!;
    expect(over.map((e) => e.actor)).toEqual(["Old leader", "Failover", "New leader", "New leader", "Old leader"]);
    expect(over.at(-1)!.list).toEqual(["#1", "#2"]);
    const between = exploreFailover("fence-writes").oldWitness!;
    expect(between.map((e) => e.actor)).toEqual(["Failover", "New leader", "Old leader", "New leader"]);
    expect(between.at(-1)!.list).toEqual(["#1", "#3"]);
    expect(exploreFailover("fence-announce").newWitness).toBeNull();
  });
});
