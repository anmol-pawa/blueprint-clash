#pragma once
// Change Storm 2: the workflow is a saga. Everything from api.h and api_storm1.h still holds.
#include "api_storm1.h"

namespace wf {

// A run that undoes its finished work when it fails.
//
// Forward steps behave as in makeEngine() until a step fails for good. From that moment next() hands out nothing:
// steps that have not started are Skipped (including steps waiting for a retry). Attempts already out may still be
// reported: a success counts (the step will need undoing), a failure fails the step with no retry.
// Once no forward attempt is out (status() is Failed), the undo steps start: nextUndo() hands out, one at a time, an
// undo for each Succeeded step listed in `undoable`, the most recently succeeded first. The next undo is handed out
// only after the current one is reported as succeeded. A failed undo is tried again (no limit) once the step's
// retryDelay has passed; Task::attempt counts the undo's own attempts from 1. reportUndo() follows report()'s rules.
// undone() is true once the run has failed and every undo has succeeded (at once if there is nothing to undo).
// A run that succeeds is never undone.
class Saga : public Engine {
 public:
  virtual std::optional<Task> nextUndo() = 0;
  virtual bool reportUndo(const Task& task, bool succeeded) = 0;
  virtual bool undone() const = 0;
};

struct BuiltSaga {
  std::unique_ptr<Saga> saga;
  DefinitionError error = DefinitionError::None;
  std::string where;
};

// Same checks as makeEngine(), then: a name in `undoable` that is not a step gives BadStep with `where` = that name.
BuiltSaga makeSaga(std::shared_ptr<Clock> clock, std::vector<StepSpec> steps, std::vector<std::string> undoable);

}  // namespace wf
