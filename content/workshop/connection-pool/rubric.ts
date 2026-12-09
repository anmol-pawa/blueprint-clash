import type { Responsibility } from "@/lib/workshop/types";

export const rubric: Responsibility[] = [
  { id: "res-lease", text: "An RAII lease that owns the connection while it is lent, gives it back in its destructor, and holds the pool weakly so it can outlive it", phase: "base", owners: ["LeaseImpl", "PooledLease", "ConnectionLease", "LeaseHandle"] },
  { id: "res-core", text: "One owner of the pool's state and rules (lend, give back, maintain), shared with leases only weakly", phase: "base", owners: ["PoolCore", "PoolState", "PoolImpl", "ConnectionPoolImpl"] },
  { id: "res-conn", text: "Owns one connection with its opening time and last give-back time, so idleness and age are two separate measurements", phase: "base", owners: ["PooledConnection", "PooledEntry", "Slot", "IdleConnection"] },
  { id: "res-idle", text: "Keeps idle connections in lending order (most recent on top) and lets maintenance walk them longest idle first", phase: "base", owners: ["IdleStack", "IdleSet", "IdleList", "IdleConnections"] },
  { id: "res-retire", text: "A single rule for 'too old' and 'too idle' used by lending, giving back and maintenance alike (Strategy)", phase: "base", owners: ["RetirePolicy", "EvictionPolicy", "RetirementRule", "TimeLimits"] },
  { id: "res-waiters", text: "Queues waiting requests in arrival order with deadlines, and hands overdue ones back so they are answered outside the queue's own update", phase: "storm1", owners: ["WaiterQueue", "WaitQueue", "PendingRequests", "WaitList"] },
  { id: "res-floor", text: "Bends the idle rule at a floor of open connections while leaving lifetime alone, and tells maintenance how far to top up", phase: "storm2", owners: ["TimeLimitsWithFloor", "FloorPolicy", "WarmPolicy", "MinOpenPolicy"] },
];
