# Workflow engine

Your team runs nightly data jobs as shell scripts that call each other, and when one step fails at 3 a.m. somebody has to work out by hand what already ran and what to rerun. You are writing the small engine at the heart of a replacement: a workflow is a set of named steps with "runs after" dependencies, and workers ask the engine what to run next and tell it how each attempt went.

What you know so far:

- Steps form a dependency graph; a step can start only once the steps it depends on have succeeded. Independent steps may run at the same time on different workers.
- A step may fail and be retried a few times.
- The engine does not run anything itself and must not read the system clock: workers pull attempts, and time arrives through a `Clock` the caller supplies.

Your task: design and implement it behind `wf::makeEngine()` and the `wf::Engine` interface in `api.h`. The hidden tests call only that interface. Ask the interviewer questions first: "which definitions are invalid, which step goes first, and what happens to the rest of the run when a step gives up?" is where first drafts go wrong.
