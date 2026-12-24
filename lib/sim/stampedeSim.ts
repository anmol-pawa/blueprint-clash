// Event-by-event check of `stampede.ts`: one hot key, Poisson requests, seeded.
import { Rng } from "./rng";

export type StampedeGuard = { kind: "none" } | { kind: "coalesce"; servers: number } | { kind: "early"; beta: number };

export interface StampedeResult {
  /** Mean rebuilds per cycle (one cycle: from a stored value to its replacement). */
  rebuilds: number;
  /** Share of cycles in which a request found the key expired. */
  expiredCycles: number;
}

/** Each cycle starts with a fresh value and ends when the first rebuild that started in it is stored. */
export function simulateStampede(rate: number, rebuild: number, ttl: number, guard: StampedeGuard, cycles: number, seed: number): StampedeResult {
  const rng = new Rng(seed);
  let rebuilds = 0;
  let expired = 0;
  for (let c = 0; c < cycles; c++) {
    let storedAt = Infinity;
    let sawExpired = false;
    const busy = new Set<number>();
    // Without early refresh nothing happens before expiry, so the clock may start there (memoryless).
    let t = guard.kind === "early" ? 0 : ttl;
    for (t += rng.exp(rate); t < storedAt; t += rng.exp(rate)) {
      const left = ttl - t;
      if (left <= 0) sawExpired = true;
      let go = left <= 0;
      if (guard.kind === "early" && left > 0) go = -rebuild * guard.beta * Math.log(rng.next()) >= left;
      if (guard.kind === "coalesce") {
        const server = Math.floor(rng.next() * guard.servers);
        go = !busy.has(server);
        busy.add(server);
      }
      if (!go) continue;
      rebuilds += 1;
      if (storedAt === Infinity) storedAt = t + rebuild;
    }
    if (sawExpired) expired += 1;
  }
  return { rebuilds: rebuilds / cycles, expiredCycles: expired / cycles };
}
