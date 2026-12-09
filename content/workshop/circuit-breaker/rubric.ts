import type { Responsibility } from "@/lib/workshop/types";

export const rubric: Responsibility[] = [
  { id: "res-context", text: "Reads the clock, lets time move an open breaker to half-open, turns permits into tickets and performs the transitions; no rule of its own about when to open or for how long", phase: "base", owners: ["BreakerImpl", "CircuitBreakerImpl", "Breaker", "BreakerContext"] },
  { id: "res-states", text: "One class per state that answers admission and outcomes its own way and asks for a transition instead of making it (State pattern)", phase: "base", owners: ["BreakerPhase", "BreakerState", "StateBehaviour", "Phase"] },
  { id: "res-half", text: "Counts the trial calls of one half-open period: how many were let through, how many succeeded", phase: "base", owners: ["HalfOpenPhase", "HalfOpenState", "TrialGate"] },
  { id: "res-tickets", text: "Issues tickets that are never reused, redeems each once, and voids them all on a transition so late reports count for nothing", phase: "base", owners: ["TicketBook", "TicketLedger", "Tickets", "PermitBook"] },
  { id: "res-trip", text: "A common abstraction for 'should a closed breaker open now', with a reset hook for each new closed period", phase: "base", owners: ["TripPolicy", "TripRule", "FailurePolicy", "TripStrategy"] },
  { id: "res-rate", text: "Owns the failure-rate window: the last N outcomes, the minimum and the integer percentage test", phase: "storm1", owners: ["FailureRateWindow", "FailureRatePolicy", "RateWindow", "SlidingOutcomeWindow"] },
  { id: "res-duration", text: "Decides how long each opening lasts and forgets the history on close (fixed, or doubling with a cap)", phase: "storm2", owners: ["OpenDuration", "OpenPeriodPolicy", "BackoffPolicy", "DoublingOpenDuration"] },
];
