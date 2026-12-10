#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "api.h"
#include "bp_test.h"

namespace {
class FakeClock : public wf::Clock {
 public:
  long long now() const override { return now_; }
  void set(long long tick) { now_ = tick; }

 private:
  long long now_ = 100;
};

using wf::StepStatus;

// Stands in for an engine the design refused to build, so such a design fails assertions instead of crashing.
class RefusedEngine : public wf::Engine {
 public:
  std::optional<wf::Task> next() override { return std::nullopt; }
  bool report(const wf::Task& /*task*/, bool /*succeeded*/) override { return false; }
  wf::StepStatus stepStatus(const std::string& /*step*/) const override { return wf::StepStatus::Waiting; }
  wf::RunStatus status() const override { return wf::RunStatus::Running; }
};

std::unique_ptr<wf::Engine> orRefused(std::unique_ptr<wf::Engine> engine) {
  if (engine) return engine;
  return std::make_unique<RefusedEngine>();
}

struct Fixture {
  explicit Fixture(std::vector<wf::StepSpec> steps) : run(orRefused(wf::makeEngine(clock, std::move(steps)).engine)) {}
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::unique_ptr<wf::Engine> run;

  wf::Engine& engine() { return *run; }
  // The name of the next step handed out, or "" when nothing is due.
  std::string take() {
    const auto task = run->next();
    return task ? task->step : "";
  }
  wf::Task task() {
    const auto task = run->next();
    return task ? *task : wf::Task{};
  }
  StepStatus status(const std::string& step) const { return run->stepStatus(step); }
  void succeed(const std::string& step, int attempt = 1) { run->report({step, attempt}, true); }
  void fail(const std::string& step, int attempt = 1) { run->report({step, attempt}, false); }
};

wf::Built build(std::vector<wf::StepSpec> steps) { return wf::makeEngine(std::make_shared<FakeClock>(), std::move(steps)); }
}  // namespace

TEST(Definition, RejectsBadSteps) {
  auto none = wf::makeEngine(nullptr, {{"a", {}, 1, 0}});
  EXPECT_TRUE(none.engine == nullptr);
  EXPECT_TRUE(none.error == wf::DefinitionError::NoClock);
  auto empty = build({{"a", {}, 1, 0}, {"", {}, 1, 0}});
  EXPECT_TRUE(empty.engine == nullptr);
  EXPECT_TRUE(empty.error == wf::DefinitionError::BadStep);
  EXPECT_EQ(empty.where, std::string(""));
  auto attempts = build({{"a", {}, 1, 0}, {"b", {}, 0, 0}});
  EXPECT_TRUE(attempts.error == wf::DefinitionError::BadStep);
  EXPECT_EQ(attempts.where, std::string("b"));
  auto delay = build({{"c", {}, 2, -1}});
  EXPECT_TRUE(delay.error == wf::DefinitionError::BadStep);
  EXPECT_EQ(delay.where, std::string("c"));
}

TEST(Definition, RejectsADuplicateStep) {
  auto built = build({{"load", {}, 1, 0}, {"clean", {"load"}, 1, 0}, {"load", {}, 1, 0}});
  EXPECT_TRUE(built.engine == nullptr);
  EXPECT_TRUE(built.error == wf::DefinitionError::DuplicateStep);
  EXPECT_EQ(built.where, std::string("load"));
}

TEST(Definition, ChecksTheStepsBeforeTheirDependencies) {
  auto built = build({{"a", {"nowhere"}, 1, 0}, {"b", {}, 1, 0}, {"b", {}, 1, 0}});
  EXPECT_TRUE(built.error == wf::DefinitionError::DuplicateStep);
  EXPECT_EQ(built.where, std::string("b"));
}

TEST(Definition, RejectsAnUnknownDependency) {
  auto built = build({{"a", {}, 1, 0}, {"b", {"a"}, 1, 0}, {"c", {"a", "missing"}, 1, 0}});
  EXPECT_TRUE(built.engine == nullptr);
  EXPECT_TRUE(built.error == wf::DefinitionError::UnknownDependency);
  EXPECT_EQ(built.where, std::string("c"));
}

TEST(Definition, RejectsACycle) {
  // "report" hangs off the loop and is defined first; the loop is extract -> clean -> merge -> extract.
  auto built = build({{"report", {"merge"}, 1, 0},
                      {"start", {}, 1, 0},
                      {"extract", {"start", "merge"}, 1, 0},
                      {"clean", {"extract"}, 1, 0},
                      {"merge", {"clean"}, 1, 0}});
  EXPECT_TRUE(built.engine == nullptr);
  EXPECT_TRUE(built.error == wf::DefinitionError::Cycle);
  const bool onLoop = built.where == "extract" || built.where == "clean" || built.where == "merge";
  EXPECT_TRUE(onLoop);
  auto self = build({{"a", {}, 1, 0}, {"b", {"a", "b"}, 1, 0}});
  EXPECT_TRUE(self.error == wf::DefinitionError::Cycle);
  EXPECT_EQ(self.where, std::string("b"));
}

TEST(Definition, AcceptsDiamondsAndSharedAncestors) {
  // Two diamonds stacked: a -> {b, c} -> d -> {e, f} -> g, plus g also after a directly.
  auto built = build({{"a", {}, 1, 0},
                      {"b", {"a"}, 1, 0},
                      {"c", {"a"}, 1, 0},
                      {"d", {"b", "c"}, 1, 0},
                      {"e", {"d"}, 1, 0},
                      {"f", {"d", "a"}, 1, 0},
                      {"g", {"e", "f", "a"}, 1, 0}});
  EXPECT_TRUE(built.error == wf::DefinitionError::None);
  ASSERT_TRUE(built.engine != nullptr);
  EXPECT_TRUE(built.engine->status() == wf::RunStatus::Running);
  auto empty = build({});
  ASSERT_TRUE(empty.engine != nullptr);
  EXPECT_TRUE(empty.engine->status() == wf::RunStatus::Succeeded);
}

TEST(Definition, ARepeatedDependencyCountsOnce) {
  Fixture f({{"a", {}, 1, 0}, {"b", {"a", "a"}, 1, 0}});
  EXPECT_EQ(f.take(), std::string("a"));
  f.succeed("a");
  EXPECT_TRUE(f.status("b") == StepStatus::Ready);
  EXPECT_EQ(f.take(), std::string("b"));
}

TEST(Order, RootsGoFirstInDefinitionOrder) {
  Fixture f({{"zeta", {}, 1, 0}, {"alpha", {}, 1, 0}, {"mid", {"zeta"}, 1, 0}, {"beta", {}, 1, 0}});
  EXPECT_TRUE(f.status("mid") == StepStatus::Waiting);
  EXPECT_TRUE(f.status("alpha") == StepStatus::Ready);
  EXPECT_EQ(f.take(), std::string("zeta"));
  EXPECT_EQ(f.take(), std::string("alpha"));
  EXPECT_EQ(f.take(), std::string("beta"));
  EXPECT_EQ(f.take(), std::string(""));
  EXPECT_TRUE(f.status("zeta") == StepStatus::Running);
}

TEST(Order, AJoinWaitsForEveryParent) {
  Fixture f({{"a", {}, 1, 0}, {"b", {"a"}, 1, 0}, {"c", {"a"}, 1, 0}, {"d", {"b", "c"}, 1, 0}});
  f.take();
  f.succeed("a");
  EXPECT_EQ(f.take(), std::string("b"));
  EXPECT_EQ(f.take(), std::string("c"));
  f.succeed("b");
  EXPECT_TRUE(f.status("d") == StepStatus::Waiting);
  EXPECT_EQ(f.take(), std::string(""));
  f.succeed("c");
  EXPECT_EQ(f.take(), std::string("d"));
}

TEST(Order, TheEarliestDueStepGoesFirst) {
  // p is defined first but its retry is due at 110; q became ready at 105.
  Fixture f({{"p", {}, 2, 10}, {"q", {"s"}, 1, 0}, {"s", {}, 1, 0}});
  EXPECT_EQ(f.take(), std::string("p"));
  EXPECT_EQ(f.take(), std::string("s"));
  f.fail("p");
  f.clock->set(105);
  f.succeed("s");
  f.clock->set(120);
  EXPECT_EQ(f.take(), std::string("q"));
  EXPECT_EQ(f.take(), std::string("p"));
}

TEST(Retry, WaitsForTheDelay) {
  Fixture f({{"p", {}, 3, 10}});
  const wf::Task first = f.task();
  EXPECT_EQ(first.attempt, 1);
  EXPECT_TRUE(f.engine().report(first, false));
  EXPECT_TRUE(f.status("p") == StepStatus::Ready);
  f.clock->set(109);
  EXPECT_EQ(f.take(), std::string(""));
  f.clock->set(110);
  const wf::Task second = f.task();
  EXPECT_EQ(second.step, std::string("p"));
  EXPECT_EQ(second.attempt, 2);
}

TEST(Retry, StopsAfterMaxAttempts) {
  Fixture f({{"p", {}, 2, 0}, {"after", {"p"}, 1, 0}});
  f.take();
  f.fail("p", 1);
  EXPECT_TRUE(f.status("p") == StepStatus::Ready);
  EXPECT_EQ(f.task().attempt, 2);
  f.fail("p", 2);
  EXPECT_TRUE(f.status("p") == StepStatus::Failed);
  EXPECT_EQ(f.take(), std::string(""));
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Failed);
}

TEST(Retry, ASuccessfulRetryCarriesOn) {
  Fixture f({{"p", {}, 3, 0}, {"q", {"p"}, 1, 0}});
  f.take();
  f.fail("p", 1);
  EXPECT_EQ(f.task().attempt, 2);
  f.succeed("p", 2);
  EXPECT_TRUE(f.status("p") == StepStatus::Succeeded);
  EXPECT_EQ(f.take(), std::string("q"));
}

TEST(Failure, SkipsEverythingDownstream) {
  Fixture f({{"a", {}, 1, 0}, {"b", {"a"}, 1, 0}, {"c", {"b"}, 1, 0}, {"d", {"c", "x"}, 1, 0}, {"x", {}, 1, 0}});
  EXPECT_EQ(f.take(), std::string("a"));
  EXPECT_EQ(f.take(), std::string("x"));
  f.fail("a");
  EXPECT_TRUE(f.status("a") == StepStatus::Failed);
  EXPECT_TRUE(f.status("b") == StepStatus::Skipped);
  EXPECT_TRUE(f.status("c") == StepStatus::Skipped);
  EXPECT_TRUE(f.status("d") == StepStatus::Skipped);
  f.succeed("x");
  EXPECT_TRUE(f.status("d") == StepStatus::Skipped);
  EXPECT_EQ(f.take(), std::string(""));
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Failed);
}

TEST(Failure, IndependentBranchesKeepRunning) {
  Fixture f({{"a", {}, 1, 0}, {"d", {}, 1, 0}, {"e", {"d"}, 1, 0}, {"later", {}, 2, 50}});
  EXPECT_EQ(f.take(), std::string("a"));
  EXPECT_EQ(f.take(), std::string("d"));
  f.fail("a");
  EXPECT_TRUE(f.status("d") == StepStatus::Running);
  EXPECT_TRUE(f.status("e") == StepStatus::Waiting);
  EXPECT_TRUE(f.status("later") == StepStatus::Ready);
  f.succeed("d");
  EXPECT_EQ(f.take(), std::string("later"));  // due since tick 0
  EXPECT_EQ(f.take(), std::string("e"));      // due since d succeeded at 100
}

TEST(Status, RunningUntilNothingCanRun) {
  Fixture f({{"a", {}, 1, 0}, {"b", {}, 1, 0}, {"c", {"b"}, 1, 0}});
  f.take();
  f.take();
  f.fail("a");
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Running);
  f.succeed("b");
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Running);
  f.take();
  f.succeed("c");
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Failed);
}

TEST(Status, SucceedsWhenEveryStepSucceeds) {
  Fixture f({{"a", {}, 1, 0}, {"b", {"a"}, 2, 0}});
  f.take();
  f.succeed("a");
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Running);
  f.take();
  f.fail("b", 1);
  f.take();
  f.succeed("b", 2);
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Succeeded);
}

TEST(Reports, AStaleAttemptIsIgnored) {
  Fixture f({{"p", {}, 3, 0}});
  const wf::Task first = f.task();
  EXPECT_TRUE(f.engine().report(first, false));
  const wf::Task second = f.task();
  EXPECT_FALSE(f.engine().report(first, true));
  EXPECT_TRUE(f.status("p") == StepStatus::Running);
  EXPECT_FALSE(f.engine().report({"p", 3}, true));
  EXPECT_TRUE(f.engine().report(second, true));
  EXPECT_TRUE(f.status("p") == StepStatus::Succeeded);
}

TEST(Reports, RepeatedAndUnknownReportsAreIgnored) {
  Fixture f({{"a", {}, 2, 0}, {"b", {"a"}, 1, 0}});
  EXPECT_FALSE(f.engine().report({"b", 1}, true));
  EXPECT_FALSE(f.engine().report({"a", 1}, true));  // not handed out yet
  EXPECT_FALSE(f.engine().report({"ghost", 1}, true));
  const wf::Task a = f.task();
  EXPECT_TRUE(f.engine().report(a, true));
  EXPECT_FALSE(f.engine().report(a, false));
  EXPECT_TRUE(f.status("a") == StepStatus::Succeeded);
  EXPECT_TRUE(f.status("b") == StepStatus::Ready);
  EXPECT_FALSE(f.engine().report(a, true));
  EXPECT_EQ(f.take(), std::string("b"));
  EXPECT_EQ(f.take(), std::string(""));
}
