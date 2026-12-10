#include <cstddef>
#include <deque>
#include <limits>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

#include "api_storm2.h"


namespace wf {

struct DefinitionCheck {
  DefinitionError error = DefinitionError::None;
  std::string where;
};

// The validated, immutable shape of a workflow: steps by index in definition order, with deduplicated edges.
// Built only from a definition that check() accepted.
class WorkflowGraph {
 public:
  explicit WorkflowGraph(std::vector<StepSpec> steps) : steps_(std::move(steps)) {
    for (std::size_t i = 0; i < steps_.size(); ++i) index_.emplace(steps_[i].name, i);
    children_.resize(steps_.size());
    parentCount_.assign(steps_.size(), 0);
    for (std::size_t child = 0; child < steps_.size(); ++child) {
      for (std::size_t parent : parentsOf(child)) {
        children_[parent].push_back(child);
        ++parentCount_[child];
      }
    }
  }

  std::size_t size() const { return steps_.size(); }
  const StepSpec& spec(std::size_t step) const { return steps_[step]; }
  const std::vector<std::size_t>& children(std::size_t step) const { return children_[step]; }
  std::size_t parentCount(std::size_t step) const { return parentCount_[step]; }

  // Every step that depends on `step`, directly or not, each once, nearest first.
  std::vector<std::size_t> downstreamOf(std::size_t step) const {
    std::vector<std::size_t> found;
    std::vector<bool> seen(steps_.size(), false);
    std::deque<std::size_t> todo(children_[step].begin(), children_[step].end());
    while (!todo.empty()) {
      const std::size_t next = todo.front();
      todo.pop_front();
      if (seen[next]) continue;
      seen[next] = true;
      found.push_back(next);
      todo.insert(todo.end(), children_[next].begin(), children_[next].end());
    }
    return found;
  }

  // The index of a step, or size() when there is no such step.
  std::size_t find(const std::string& name) const {
    const auto it = index_.find(name);
    return it == index_.end() ? steps_.size() : it->second;
  }

 private:
  // Distinct parents of a step, in the order they are first listed.
  std::vector<std::size_t> parentsOf(std::size_t child) const {
    std::vector<std::size_t> parents;
    std::unordered_set<std::size_t> seen;
    for (const auto& name : steps_[child].after) {
      const std::size_t parent = find(name);
      if (seen.insert(parent).second) parents.push_back(parent);
    }
    return parents;
  }

  std::vector<StepSpec> steps_;
  std::unordered_map<std::string, std::size_t> index_;
  std::vector<std::vector<std::size_t>> children_;
  std::vector<std::size_t> parentCount_;
};

}  // namespace wf

namespace wf {

// Validates a definition in the written order: each step on its own, then the names it depends on, then the shape.
class DefinitionChecker {
 public:
  static DefinitionCheck check(const std::vector<StepSpec>& steps) {
    DefinitionCheck result = checkSteps(steps);
    if (result.error == DefinitionError::None) result = checkDependencies(steps);
    if (result.error == DefinitionError::None) result = checkAcyclicByVisits(WorkflowGraph(steps));
    return result;
  }

 private:
  static DefinitionCheck checkSteps(const std::vector<StepSpec>& steps) {
    std::unordered_set<std::string> names;
    for (const auto& step : steps) {
      if (step.name.empty() || step.maxAttempts < 1 || step.retryDelay < 0) return {DefinitionError::BadStep, step.name};
      if (!names.insert(step.name).second) return {DefinitionError::DuplicateStep, step.name};
    }
    return {};
  }

  static DefinitionCheck checkDependencies(const std::vector<StepSpec>& steps) {
    std::unordered_set<std::string> names;
    for (const auto& step : steps) names.insert(step.name);
    for (const auto& step : steps) {
      for (const auto& parent : step.after) {
        if (names.count(parent) == 0) return {DefinitionError::UnknownDependency, step.name};
      }
    }
    return {};
  }

  // Kahn's algorithm: peel off steps whose parents are all peeled. Whatever is left sits on a cycle or downstream
  // of one, and every leftover step has a leftover parent, so walking parents size() times lands on a cycle.
  static DefinitionCheck checkAcyclic(const WorkflowGraph& graph) {
    std::vector<std::size_t> left(graph.size());
    std::deque<std::size_t> free;
    for (std::size_t i = 0; i < graph.size(); ++i) {
      left[i] = graph.parentCount(i);
      if (left[i] == 0) free.push_back(i);
    }
    while (!free.empty()) {
      const std::size_t step = free.front();
      free.pop_front();
      for (std::size_t child : graph.children(step)) {
        if (--left[child] == 0) free.push_back(child);
      }
    }
    for (std::size_t i = 0; i < graph.size(); ++i) {
      if (left[i] > 0) return {DefinitionError::Cycle, graph.spec(onCycleFrom(graph, left, i)).name};
    }
    return {};
  }

  // Walks down from every root and calls any step reached twice a cycle.
  static DefinitionCheck checkAcyclicByVisits(const WorkflowGraph& graph) {
    std::vector<bool> seen(graph.size(), false);
    std::vector<std::size_t> todo;
    for (std::size_t i = 0; i < graph.size(); ++i) {
      if (graph.parentCount(i) == 0) todo.push_back(i);
    }
    while (!todo.empty()) {
      const std::size_t step = todo.back();
      todo.pop_back();
      if (seen[step]) return {DefinitionError::Cycle, graph.spec(step).name};
      seen[step] = true;
      for (std::size_t child : graph.children(step)) todo.push_back(child);
    }
    for (std::size_t i = 0; i < graph.size(); ++i) {
      if (!seen[i]) return {DefinitionError::Cycle, graph.spec(i).name};
    }
    return {};
  }

  static std::size_t onCycleFrom(const WorkflowGraph& graph, const std::vector<std::size_t>& left, std::size_t step) {
    for (std::size_t hop = 0; hop < graph.size(); ++hop) step = leftoverParent(graph, left, step);
    return step;
  }

  static std::size_t leftoverParent(const WorkflowGraph& graph, const std::vector<std::size_t>& left, std::size_t step) {
    for (const auto& name : graph.spec(step).after) {
      const std::size_t parent = graph.find(name);
      if (left[parent] > 0) return parent;
    }
    return step;  // unreachable for a leftover step
  }
};

}  // namespace wf

namespace wf {

// Strategy: when does an attempt handed out at `started` stop counting?
class AttemptTimeout {
 public:
  static constexpr long long kNever = std::numeric_limits<long long>::max();
  virtual ~AttemptTimeout() = default;
  virtual long long deadline(long long started) const = 0;
};

class NoTimeout final : public AttemptTimeout {
 public:
  long long deadline(long long /*started*/) const override { return kNever; }
};

class FixedTimeout final : public AttemptTimeout {
 public:
  explicit FixedTimeout(long long ticks) : ticks_(ticks) {}
  long long deadline(long long started) const override {
    return started > kNever - ticks_ ? kNever : started + ticks_;
  }

 private:
  long long ticks_;
};

}  // namespace wf

namespace wf {

// Steps ordered by a time, ties by definition order. Used twice: Ready steps by due time, Running attempts by deadline.
class TimedSteps {
 public:
  void add(long long at, std::size_t step) { entries_.emplace(at, step); }
  void remove(long long at, std::size_t step) { entries_.erase({at, step}); }
  bool empty() const { return entries_.empty(); }

  // Removes and returns the earliest step whose time is at most `now`.
  std::optional<std::pair<long long, std::size_t>> popDue(long long now) {
    if (entries_.empty() || entries_.begin()->first > now) return std::nullopt;
    const auto first = *entries_.begin();
    entries_.erase(entries_.begin());
    return first;
  }

 private:
  std::set<std::pair<long long, std::size_t>> entries_;
};

}  // namespace wf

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

namespace wf {

// The undo half of a saga: the steps to undo, most recently succeeded first, one undo out at a time.
class UndoPlan {
 public:
  // `stack` holds the steps to undo with the first to undo at the back.
  void begin(std::vector<std::size_t> stack) {
    stack_ = std::move(stack);
    begun_ = true;
  }
  bool begun() const { return begun_; }
  bool done() const { return begun_ && stack_.empty(); }

  // The step whose undo may be handed out at `now`, or nullopt.
  std::optional<std::size_t> due(long long now) const {
    if (stack_.empty() || out_ || dueAt_ > now) return std::nullopt;
    return stack_.back();
  }
  int handOut() {
    out_ = true;
    return ++attempt_;
  }

  bool isCurrent(std::size_t step, int attempt) const { return out_ && !stack_.empty() && stack_.back() == step && attempt_ == attempt; }

  void succeeded() {
    stack_.pop_back();
    out_ = false;
    attempt_ = 0;
    dueAt_ = 0;
  }
  void failed(long long retryAt) {
    out_ = false;
    dueAt_ = retryAt;
  }

 private:
  std::vector<std::size_t> stack_;
  bool begun_ = false;
  bool out_ = false;
  int attempt_ = 0;
  long long dueAt_ = 0;
};

}  // namespace wf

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
