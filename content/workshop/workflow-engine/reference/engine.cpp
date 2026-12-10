#include <memory>
#include <string>
#include <utility>
#include <vector>

#include "definition_check.h"
#include "engines.h"

namespace {

// Checks the clock and the definition; on success builds the run.
std::unique_ptr<wf::RunCore> buildRun(const std::shared_ptr<wf::Clock>& clock, std::vector<wf::StepSpec> steps,
                                      std::unique_ptr<wf::AttemptTimeout> timeout, wf::AfterFailure afterFailure,
                                      wf::DefinitionCheck& check) {
  if (clock == nullptr) {
    check = {wf::DefinitionError::NoClock, ""};
    return nullptr;
  }
  check = wf::DefinitionChecker::check(steps);
  if (check.error != wf::DefinitionError::None) return nullptr;
  return std::make_unique<wf::RunCore>(wf::WorkflowGraph(std::move(steps)), std::move(timeout), afterFailure);
}

wf::Built plainEngine(std::shared_ptr<wf::Clock> clock, std::vector<wf::StepSpec> steps,
                      std::unique_ptr<wf::AttemptTimeout> timeout) {
  wf::DefinitionCheck check;
  auto run = buildRun(clock, std::move(steps), std::move(timeout), wf::AfterFailure::KeepIndependentWork, check);
  if (run == nullptr) return {nullptr, check.error, check.where};
  return {std::make_unique<wf::EngineImpl>(std::move(clock), std::move(run)), wf::DefinitionError::None, ""};
}

}  // namespace

wf::Built wf::makeEngine(std::shared_ptr<Clock> clock, std::vector<StepSpec> steps) {
  return plainEngine(std::move(clock), std::move(steps), std::make_unique<NoTimeout>());
}

wf::Built wf::makeTimedEngine(std::shared_ptr<Clock> clock, std::vector<StepSpec> steps, long long attemptTimeout) {
  if (clock != nullptr && attemptTimeout <= 0) return {nullptr, DefinitionError::BadStep, ""};
  return plainEngine(std::move(clock), std::move(steps), std::make_unique<FixedTimeout>(attemptTimeout));
}

wf::BuiltSaga wf::makeSaga(std::shared_ptr<Clock> clock, std::vector<StepSpec> steps, std::vector<std::string> undoable) {
  DefinitionCheck check;
  auto run = buildRun(clock, std::move(steps), std::make_unique<NoTimeout>(), AfterFailure::StartNothingNew, check);
  if (run == nullptr) return {nullptr, check.error, check.where};
  std::vector<bool> marks(run->graph().size(), false);
  for (const auto& name : undoable) {
    const std::size_t step = run->graph().find(name);
    if (step == run->graph().size()) return {nullptr, DefinitionError::BadStep, name};
    marks[step] = true;
  }
  return {std::make_unique<SagaImpl>(std::move(clock), std::move(run), std::move(marks)), DefinitionError::None, ""};
}
