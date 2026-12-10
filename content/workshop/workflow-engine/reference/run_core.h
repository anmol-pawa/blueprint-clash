#pragma once
#include <cstddef>
#include <memory>
#include <optional>
#include <utility>
#include <vector>

#include "attempt_timeout.h"
#include "step_queues.h"
#include "workflow_graph.h"

namespace wf {

// What a final failure does to work that does not depend on the failed step.
enum class AfterFailure { KeepIndependentWork, StartNothingNew };

struct StepRun {
  StepStatus status = StepStatus::Waiting;
  int attempt = 0;             // attempts handed out so far
  long long dueAt = 0;         // while Ready
  long long deadline = 0;      // while Running
  std::size_t parentsLeft = 0; // parents that have not succeeded yet
};

// The forward run: step states, the ready queue and the running attempts. Every public call first settles the
// attempts whose deadline has passed, so the state is always what the clock says it is.
class RunCore {
 public:
  RunCore(WorkflowGraph graph, std::unique_ptr<AttemptTimeout> timeout, AfterFailure afterFailure)
      : graph_(std::move(graph)), timeout_(std::move(timeout)), afterFailure_(afterFailure), steps_(graph_.size()) {
    for (std::size_t i = 0; i < steps_.size(); ++i) {
      steps_[i].parentsLeft = graph_.parentCount(i);
      if (steps_[i].parentsLeft == 0) makeReady(i, 0);
    }
  }

  const WorkflowGraph& graph() const { return graph_; }
  const std::vector<std::size_t>& successOrder() const { return successOrder_; }

  std::optional<Task> next(long long now) {
    settle(now);
    const auto due = ready_.popDue(now);
    if (!due) return std::nullopt;
    StepRun& run = steps_[due->second];
    run.status = StepStatus::Running;
    run.attempt += 1;
    run.deadline = timeout_->deadline(now);
    running_.add(run.deadline, due->second);
    return Task{graph_.spec(due->second).name, run.attempt};
  }

  bool report(const Task& task, bool succeeded, long long now) {
    settle(now);
    const std::size_t step = graph_.find(task.step);
    if (step == graph_.size() || steps_[step].status != StepStatus::Running || steps_[step].attempt != task.attempt) {
      return false;
    }
    running_.remove(steps_[step].deadline, step);
    if (succeeded) succeed(step, now);
    else fail(step, now);
    return true;
  }

  StepStatus stepStatus(std::size_t step, long long now) {
    settle(now);
    return steps_[step].status;
  }

  RunStatus status(long long now) {
    settle(now);
    if (finished_ < steps_.size()) return RunStatus::Running;
    return anyFailed_ ? RunStatus::Failed : RunStatus::Succeeded;
  }

 private:
  void settle(long long now) {
    while (const auto overdue = running_.popDue(now)) fail(overdue->second, overdue->first);
  }

  void makeReady(std::size_t step, long long dueAt) {
    steps_[step].status = StepStatus::Ready;
    steps_[step].dueAt = dueAt;
    ready_.add(dueAt, step);
  }

  void finish(std::size_t step, StepStatus status) {
    if (steps_[step].status == StepStatus::Ready) ready_.remove(steps_[step].dueAt, step);
    steps_[step].status = status;
    ++finished_;
  }

  void succeed(std::size_t step, long long now) {
    finish(step, StepStatus::Succeeded);
    successOrder_.push_back(step);
    for (std::size_t child : graph_.children(step)) {
      if (--steps_[child].parentsLeft == 0 && steps_[child].status == StepStatus::Waiting) makeReady(child, now);
    }
  }

  // An attempt failed at tick `at` (its report, or its deadline).
  void fail(std::size_t step, long long at) {
    const StepRun& run = steps_[step];
    if (!halted_ && run.attempt < graph_.spec(step).maxAttempts) {
      makeReady(step, at + graph_.spec(step).retryDelay);
      return;
    }
    finish(step, StepStatus::Failed);
    anyFailed_ = true;
    // Everything downstream is still Waiting (it needed this step) or already Skipped through another path.
    for (std::size_t later : graph_.downstreamOf(step)) {
      if (steps_[later].status == StepStatus::Waiting) finish(later, StepStatus::Skipped);
    }
    if (afterFailure_ == AfterFailure::StartNothingNew) halt();
  }

  // Skips every step that has not started; attempts already out are left to report.
  void halt() {
    halted_ = true;
    for (std::size_t i = 0; i < steps_.size(); ++i) {
      const StepStatus status = steps_[i].status;
      if (status == StepStatus::Waiting || status == StepStatus::Ready) finish(i, StepStatus::Skipped);
    }
  }

  WorkflowGraph graph_;
  std::unique_ptr<AttemptTimeout> timeout_;
  AfterFailure afterFailure_;
  std::vector<StepRun> steps_;
  TimedSteps ready_;
  TimedSteps running_;
  std::vector<std::size_t> successOrder_;
  std::size_t finished_ = 0;
  bool anyFailed_ = false;
  bool halted_ = false;
};

}  // namespace wf
