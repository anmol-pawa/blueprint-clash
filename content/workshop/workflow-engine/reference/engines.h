#pragma once
#include <cstddef>
#include <memory>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "api_storm2.h"
#include "run_core.h"
#include "undo_plan.h"

namespace wf {

// The plain engine: reads the clock once per call and hands it to the run.
// The const queries settle overdue attempts first. That is a logically const catch-up (it applies only what the
// clock already decided), so the run lives behind a pointer the queries may update.
class EngineImpl final : public Engine {
 public:
  EngineImpl(std::shared_ptr<Clock> clock, std::unique_ptr<RunCore> run) : clock_(std::move(clock)), run_(std::move(run)) {}

  std::optional<Task> next() override { return run_->next(clock_->now()); }
  bool report(const Task& task, bool succeeded) override { return run_->report(task, succeeded, clock_->now()); }
  StepStatus stepStatus(const std::string& step) const override {
    return run_->stepStatus(run_->graph().find(step), clock_->now());
  }
  RunStatus status() const override { return run_->status(clock_->now()); }

 private:
  std::shared_ptr<Clock> clock_;
  std::unique_ptr<RunCore> run_;
};

// A saga: the forward run stops starting work after a final failure, then the undo plan walks back what succeeded.
class SagaImpl final : public Saga {
 public:
  SagaImpl(std::shared_ptr<Clock> clock, std::unique_ptr<RunCore> run, std::vector<bool> undoable)
      : clock_(std::move(clock)), run_(std::move(run)), undoable_(std::move(undoable)), plan_(std::make_unique<UndoPlan>()) {}

  std::optional<Task> next() override { return run_->next(clock_->now()); }
  bool report(const Task& task, bool succeeded) override { return run_->report(task, succeeded, clock_->now()); }
  StepStatus stepStatus(const std::string& step) const override {
    return run_->stepStatus(run_->graph().find(step), clock_->now());
  }
  RunStatus status() const override { return run_->status(clock_->now()); }

  std::optional<Task> nextUndo() override {
    const long long now = clock_->now();
    beginUndoIfFailed(now);
    const auto step = plan_->due(now);
    if (!step) return std::nullopt;
    const int attempt = plan_->handOut();
    return Task{run_->graph().spec(*step).name, attempt};
  }

  bool reportUndo(const Task& task, bool succeeded) override {
    const long long now = clock_->now();
    beginUndoIfFailed(now);
    const std::size_t step = run_->graph().find(task.step);
    if (!plan_->isCurrent(step, task.attempt)) return false;
    if (succeeded) plan_->succeeded();
    else plan_->failed(now + run_->graph().spec(step).retryDelay);
    return true;
  }

  bool undone() const override {
    beginUndoIfFailed(clock_->now());
    return plan_->done();
  }

 private:
  // The undo starts once the forward run has failed and nothing forward is still out.
  void beginUndoIfFailed(long long now) const {
    if (plan_->begun() || run_->status(now) != RunStatus::Failed) return;
    std::vector<std::size_t> stack;
    for (std::size_t step : run_->successOrder()) {
      if (undoable_[step]) stack.push_back(step);
    }
    plan_->begin(std::move(stack));
  }

  std::shared_ptr<Clock> clock_;
  std::unique_ptr<RunCore> run_;
  std::vector<bool> undoable_;
  std::unique_ptr<UndoPlan> plan_;
};

}  // namespace wf
