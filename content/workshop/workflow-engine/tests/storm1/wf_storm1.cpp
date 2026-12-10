#include <memory>
#include <string>
#include <vector>

#include "api_storm1.h"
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

// Attempts time out after 10 ticks.
struct Timed {
  explicit Timed(std::vector<wf::StepSpec> steps) : run(orRefused(wf::makeTimedEngine(clock, std::move(steps), 10).engine)) {}
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::unique_ptr<wf::Engine> run;

  wf::Engine& engine() { return *run; }
  wf::Task task() {
    const auto task = run->next();
    return task ? *task : wf::Task{};
  }
  StepStatus status(const std::string& step) const { return run->stepStatus(step); }
};
}  // namespace

TEST(Timeout, TheFactoryRejectsANonPositiveTimeout) {
  auto clock = std::make_shared<FakeClock>();
  auto zero = wf::makeTimedEngine(clock, {{"a", {}, 1, 0}}, 0);
  EXPECT_TRUE(zero.engine == nullptr);
  EXPECT_TRUE(zero.error == wf::DefinitionError::BadStep);
  EXPECT_EQ(zero.where, std::string(""));
  auto cycle = wf::makeTimedEngine(clock, {{"a", {"a"}, 1, 0}}, 5);
  EXPECT_TRUE(cycle.error == wf::DefinitionError::Cycle);
  EXPECT_TRUE(wf::makeTimedEngine(nullptr, {{"a", {}, 1, 0}}, 5).error == wf::DefinitionError::NoClock);
  EXPECT_TRUE(wf::makeTimedEngine(clock, {{"a", {}, 1, 0}}, 5).engine != nullptr);
}

TEST(Timeout, AnAttemptTimesOutAtExactlyItsDeadline) {
  Timed f({{"p", {}, 2, 5}});
  EXPECT_EQ(f.task().attempt, 1);
  f.clock->set(109);
  EXPECT_TRUE(f.status("p") == StepStatus::Running);
  f.clock->set(110);
  EXPECT_TRUE(f.status("p") == StepStatus::Ready);
}

TEST(Timeout, AReportAtTheDeadlineIsTooLate) {
  Timed f({{"p", {}, 2, 0}, {"q", {"p"}, 1, 0}});
  const wf::Task first = f.task();
  f.clock->set(110);
  EXPECT_FALSE(f.engine().report(first, true));
  EXPECT_TRUE(f.status("q") == StepStatus::Waiting);
  const wf::Task second = f.task();
  EXPECT_EQ(second.attempt, 2);
  f.clock->set(119);
  EXPECT_TRUE(f.engine().report(second, true));
  EXPECT_TRUE(f.status("q") == StepStatus::Ready);
}

TEST(Timeout, TheRetryIsDueFromTheDeadline) {
  // Timed out at 110 with a delay of 5: due at 115, even though nobody looked until 120.
  Timed f({{"p", {}, 2, 5}});
  f.task();
  f.clock->set(120);
  const auto retry = f.engine().next();
  ASSERT_TRUE(retry.has_value());
  EXPECT_EQ(retry->attempt, 2);
  // The retry's own deadline counts from when it was handed out (120), not from when it was due.
  f.clock->set(129);
  EXPECT_TRUE(f.status("p") == StepStatus::Running);
  f.clock->set(130);
  EXPECT_TRUE(f.status("p") == StepStatus::Failed);
}

TEST(Timeout, TheQueriesSeeTheDeadlineWithoutAnyCall) {
  Timed f({{"a", {}, 1, 0}, {"b", {"a"}, 1, 0}, {"c", {}, 1, 0}});
  f.task();
  f.task();
  f.clock->set(150);
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Failed);
  EXPECT_TRUE(f.status("a") == StepStatus::Failed);
  EXPECT_TRUE(f.status("b") == StepStatus::Skipped);
  EXPECT_TRUE(f.status("c") == StepStatus::Failed);
}

TEST(Timeout, ReportedAttemptsNeverTimeOut) {
  Timed f({{"a", {}, 1, 0}, {"b", {"a"}, 1, 0}});
  const wf::Task a = f.task();
  f.clock->set(105);
  EXPECT_TRUE(f.engine().report(a, true));
  const wf::Task b = f.task();
  EXPECT_EQ(b.step, std::string("b"));
  f.clock->set(114);
  EXPECT_TRUE(f.engine().report(b, true));
  f.clock->set(1000);
  EXPECT_TRUE(f.status("a") == StepStatus::Succeeded);
  EXPECT_TRUE(f.engine().status() == wf::RunStatus::Succeeded);
}

TEST(Timeout, OverdueRetriesKeepTheirDueOrder) {
  // Both attempts time out while nobody looks: q at 110 (due 112), p at 111 (due 111). p goes first.
  Timed f({{"q", {}, 2, 2}, {"p", {}, 2, 0}});
  EXPECT_EQ(f.task().step, std::string("q"));
  f.clock->set(101);
  EXPECT_EQ(f.task().step, std::string("p"));
  f.clock->set(200);
  EXPECT_EQ(f.task().step, std::string("p"));
  EXPECT_EQ(f.task().step, std::string("q"));
}

TEST(Timeout, ThePlainEngineNeverTimesOut) {
  auto clock = std::make_shared<FakeClock>();
  auto built = wf::makeEngine(clock, {{"a", {}, 2, 0}});
  ASSERT_TRUE(built.engine != nullptr);
  const auto task = built.engine->next();
  ASSERT_TRUE(task.has_value());
  clock->set(1000000000);
  EXPECT_TRUE(built.engine->stepStatus("a") == StepStatus::Running);
  EXPECT_TRUE(built.engine->report(*task, true));
}
