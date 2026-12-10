import type { Responsibility } from "@/lib/workshop/types";

export const rubric: Responsibility[] = [
  { id: "res-graph", text: "Holds the validated, immutable shape of the workflow: steps by index in definition order, deduplicated parents and children", phase: "base", owners: ["WorkflowGraph", "Dag", "StepGraph", "Graph"] },
  { id: "res-validate", text: "Validates a definition in the written order and finds cycles without mistaking diamonds for them (Kahn's algorithm or a three-colour DFS)", phase: "base", owners: ["DefinitionChecker", "DefinitionValidator", "GraphValidator", "Validator"] },
  { id: "res-run", text: "Owns the mutable state of one run: each step's status, attempt and outstanding parents; makes children Ready, schedules retries, skips downstream on a final failure, answers the run status", phase: "base", owners: ["RunCore", "Run", "WorkflowRun", "RunState"] },
  { id: "res-queue", text: "Orders Ready steps by due time, then definition order, and hands out only the ones that are due", phase: "base", owners: ["TimedSteps", "ReadyQueue", "DueQueue", "Schedule"] },
  { id: "res-facade", text: "Implements the public interface: reads the clock once per call and delegates; no rules of its own", phase: "base", owners: ["EngineImpl", "Engine", "WorkflowEngine"] },
  { id: "res-timeout", text: "Decides when an attempt stops counting (never, or a fixed number of ticks after it was handed out), and the run settles overdue attempts at their own deadline before every call", phase: "storm1", owners: ["AttemptTimeout", "FixedTimeout", "TimeoutPolicy", "Deadline"] },
  { id: "res-undo", text: "Plans and drives the undo half of a saga: the undoable steps in reverse order of success, one at a time, retried after the step's delay", phase: "storm2", owners: ["UndoPlan", "Compensator", "CompensationPlan", "SagaImpl"] },
];
