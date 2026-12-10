#pragma once
// Public API for the Workflow engine problem. The hidden tests only use what is declared here.
// You implement wf::makeEngine() (in any of your .cpp files); everything behind it is your design.
#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace wf {

// A source of time in whole ticks. It never goes backwards. The engine reads time only through this interface.
class Clock {
 public:
  virtual ~Clock() = default;
  virtual long long now() const = 0;
};

// One step of a workflow.
//   name        unique and non-empty.
//   after       steps that must succeed before this one may start (repeats count once).
//   maxAttempts how many times the step may be tried in total (at least 1).
//   retryDelay  ticks to wait after a failed attempt before the next one may start (0 or more).
struct StepSpec {
  std::string name;
  std::vector<std::string> after;
  int maxAttempts = 1;
  long long retryDelay = 0;
};

// One attempt handed to a worker: run `step`, then report this Task back. `attempt` counts from 1.
struct Task {
  std::string step;
  int attempt = 0;
};

enum class StepStatus {
  Waiting,    // some step it depends on has not succeeded yet
  Ready,      // may be handed out (now, or once its retry delay has passed)
  Running,    // an attempt is out with a worker
  Succeeded,
  Failed,     // its last allowed attempt failed
  Skipped,    // it can never run: a step it depends on, directly or not, failed
};

enum class RunStatus { Running, Succeeded, Failed };

// Drives one run of a workflow (a directed acyclic graph of steps). Workers pull attempts with next() and report
// them with report(); several attempts may be out at once.
//
// next(): among the Ready steps whose due time has come, hands out the one with the earliest due time, ties going to
//   the step defined first. A step with no dependencies is due at tick 0; a step whose last dependency succeeds is due
//   at that tick; a failed attempt with attempts left makes its step due again at failure tick + retryDelay.
//   Returns nullopt when nothing is due.
// report(): only the attempt currently out for that step counts. Unknown steps, other attempt numbers and steps that
//   are not Running are ignored and return false. A success may make steps that depend on it Ready. A failure either
//   schedules the next attempt or, if it was the last one, fails the step and skips everything downstream of it.
//   Steps that do not depend on the failed step carry on.
// status(): Succeeded when every step has succeeded; Failed when a step has failed and nothing is left that could
//   still run; Running otherwise.
class Engine {
 public:
  virtual ~Engine() = default;
  virtual std::optional<Task> next() = 0;
  virtual bool report(const Task& task, bool succeeded) = 0;
  virtual StepStatus stepStatus(const std::string& step) const = 0;  // step must be a step of this workflow
  virtual RunStatus status() const = 0;
};

enum class DefinitionError {
  None,
  NoClock,            // the clock is null
  BadStep,            // empty name, maxAttempts < 1 or retryDelay < 0
  DuplicateStep,      // a name defined twice
  UnknownDependency,  // `after` names a step that does not exist
  Cycle,              // the steps depend on each other in a loop (a step depending on itself included)
};

// engine is null exactly when error != None. Checks run in this order: the clock; then the steps in definition order
// (BadStep or DuplicateStep for the first offender); then unknown dependencies, in definition order; then cycles.
// `where` names the offending step (for Cycle: a step on the cycle); it is empty for NoClock.
struct Built {
  std::unique_ptr<Engine> engine;
  DefinitionError error = DefinitionError::None;
  std::string where;
};

Built makeEngine(std::shared_ptr<Clock> clock, std::vector<StepSpec> steps);

}  // namespace wf
