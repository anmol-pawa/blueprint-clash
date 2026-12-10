#include <memory>
#include <string>
#include <vector>

#include "api_storm2.h"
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

// Stands in for a saga the design refused to build, so such a design fails assertions instead of crashing.
class RefusedSaga : public wf::Saga {
 public:
  std::optional<wf::Task> next() override { return std::nullopt; }
  bool report(const wf::Task& /*task*/, bool /*succeeded*/) override { return false; }
  wf::StepStatus stepStatus(const std::string& /*step*/) const override { return wf::StepStatus::Waiting; }
  wf::RunStatus status() const override { return wf::RunStatus::Running; }
  std::optional<wf::Task> nextUndo() override { return std::nullopt; }
  bool reportUndo(const wf::Task& /*task*/, bool /*succeeded*/) override { return false; }
  bool undone() const override { return false; }
};

struct SagaFixture {
  SagaFixture(std::vector<wf::StepSpec> steps, std::vector<std::string> undoable)
      : run(wf::makeSaga(clock, std::move(steps), std::move(undoable)).saga) {
    if (!run) run = std::make_unique<RefusedSaga>();
  }
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::unique_ptr<wf::Saga> run;

  wf::Saga& saga() { return *run; }
  std::string take() {
    const auto task = run->next();
    return task ? task->step : "";
  }
  std::string takeUndo() {
    const auto task = run->nextUndo();
    return task ? task->step : "";
  }
  void succeed(const std::string& step, int attempt = 1) { run->report({step, attempt}, true); }
  void fail(const std::string& step, int attempt = 1) { run->report({step, attempt}, false); }
  void undo(const std::string& step, int attempt = 1) { run->reportUndo({step, attempt}, true); }
  StepStatus status(const std::string& step) const { return run->stepStatus(step); }
};

// reserve hotel, reserve flight and charge card run in parallel; email waits for all three.
std::vector<wf::StepSpec> trip() {
  return {{"hotel", {}, 1, 0}, {"flight", {}, 1, 0}, {"charge", {}, 1, 0}, {"email", {"hotel", "flight", "charge"}, 1, 0}};
}
}  // namespace

TEST(Saga, TheFactoryChecksTheUndoList) {
  auto clock = std::make_shared<FakeClock>();
  auto bad = wf::makeSaga(clock, trip(), {"hotel", "taxi"});
  EXPECT_TRUE(bad.saga == nullptr);
  EXPECT_TRUE(bad.error == wf::DefinitionError::BadStep);
  EXPECT_EQ(bad.where, std::string("taxi"));
  auto dup = wf::makeSaga(clock, {{"a", {}, 1, 0}, {"a", {}, 1, 0}}, {});
  EXPECT_TRUE(dup.error == wf::DefinitionError::DuplicateStep);
  EXPECT_TRUE(wf::makeSaga(nullptr, trip(), {}).error == wf::DefinitionError::NoClock);
}

TEST(Saga, ASucceededRunIsNeverUndone) {
  SagaFixture f(trip(), {"hotel", "flight", "charge"});
  f.take();
  f.take();
  f.take();
  f.succeed("hotel");
  f.succeed("flight");
  f.succeed("charge");
  EXPECT_EQ(f.take(), std::string("email"));
  f.succeed("email");
  EXPECT_TRUE(f.saga().status() == wf::RunStatus::Succeeded);
  EXPECT_EQ(f.takeUndo(), std::string(""));
  EXPECT_FALSE(f.saga().undone());
}

TEST(Saga, NothingNewStartsAfterAFailure) {
  SagaFixture f({{"a", {}, 1, 0}, {"r", {}, 3, 50}, {"later", {}, 1, 0}}, {"a"});
  EXPECT_EQ(f.take(), std::string("a"));
  EXPECT_EQ(f.take(), std::string("r"));
  f.fail("r", 1);  // r now waits for its retry at 150
  f.fail("a");
  EXPECT_TRUE(f.status("r") == StepStatus::Skipped);
  EXPECT_TRUE(f.status("later") == StepStatus::Skipped);
  f.clock->set(200);
  EXPECT_EQ(f.take(), std::string(""));
  EXPECT_TRUE(f.saga().status() == wf::RunStatus::Failed);
}

TEST(Saga, UndoWaitsForAttemptsStillOut) {
  SagaFixture f(trip(), {"hotel", "flight", "charge"});
  f.take();
  f.take();
  f.take();
  f.succeed("hotel");
  f.fail("flight");
  EXPECT_TRUE(f.saga().status() == wf::RunStatus::Running);
  EXPECT_EQ(f.takeUndo(), std::string(""));
  EXPECT_FALSE(f.saga().undone());
  f.succeed("charge");  // a late success still counts: the card was charged and must be refunded
  EXPECT_TRUE(f.status("charge") == StepStatus::Succeeded);
  EXPECT_TRUE(f.saga().status() == wf::RunStatus::Failed);
  EXPECT_EQ(f.takeUndo(), std::string("charge"));
}

TEST(Saga, UndoesInReverseOrderOfSuccess) {
  SagaFixture f({{"s1", {}, 1, 0}, {"s2", {}, 1, 0}, {"s3", {}, 1, 0}, {"last", {"s1", "s2", "s3"}, 1, 0}},
                {"s1", "s2", "s3"});
  f.take();
  f.take();
  f.take();
  f.succeed("s3");
  f.succeed("s1");
  f.succeed("s2");
  EXPECT_EQ(f.take(), std::string("last"));
  f.fail("last");
  EXPECT_EQ(f.takeUndo(), std::string("s2"));
  f.undo("s2");
  EXPECT_EQ(f.takeUndo(), std::string("s1"));
  f.undo("s1");
  EXPECT_EQ(f.takeUndo(), std::string("s3"));
  EXPECT_FALSE(f.saga().undone());
  f.undo("s3");
  EXPECT_EQ(f.takeUndo(), std::string(""));
  EXPECT_TRUE(f.saga().undone());
}

TEST(Saga, OnlyUndoableStepsThatSucceededAreUndone) {
  // email cannot be unsent; flight failed so there is nothing to cancel.
  SagaFixture f({{"hotel", {}, 1, 0}, {"email", {"hotel"}, 1, 0}, {"flight", {"email"}, 1, 0}}, {"hotel", "flight"});
  f.take();
  f.succeed("hotel");
  f.take();
  f.succeed("email");
  f.take();
  f.fail("flight");
  EXPECT_EQ(f.takeUndo(), std::string("hotel"));
  f.undo("hotel");
  EXPECT_EQ(f.takeUndo(), std::string(""));
  EXPECT_TRUE(f.saga().undone());
}

TEST(Saga, OneUndoAtATimeRetriedAfterTheDelay) {
  SagaFixture f({{"a", {}, 1, 20}, {"b", {}, 1, 0}, {"c", {"a", "b"}, 1, 0}}, {"a", "b"});
  f.take();
  f.take();
  f.succeed("b");
  f.succeed("a");
  f.take();
  f.fail("c");
  const auto first = f.saga().nextUndo();
  ASSERT_TRUE(first.has_value());
  EXPECT_EQ(first->step, std::string("a"));
  EXPECT_EQ(first->attempt, 1);
  EXPECT_EQ(f.takeUndo(), std::string(""));  // one at a time
  EXPECT_TRUE(f.saga().reportUndo(*first, false));
  f.clock->set(119);
  EXPECT_EQ(f.takeUndo(), std::string(""));
  f.clock->set(120);
  const auto second = f.saga().nextUndo();
  ASSERT_TRUE(second.has_value());
  EXPECT_EQ(second->step, std::string("a"));
  EXPECT_EQ(second->attempt, 2);
  EXPECT_FALSE(f.saga().reportUndo(*first, true));  // stale
  EXPECT_TRUE(f.saga().reportUndo(*second, true));
  const auto next = f.saga().nextUndo();
  ASSERT_TRUE(next.has_value());
  EXPECT_EQ(next->step, std::string("b"));
  EXPECT_EQ(next->attempt, 1);
}

TEST(Saga, AFailureStillOutFailsWithoutRetry) {
  SagaFixture f({{"a", {}, 1, 0}, {"b", {}, 3, 0}}, {"b"});
  f.take();
  f.take();
  f.fail("a");
  f.fail("b");
  EXPECT_TRUE(f.status("b") == StepStatus::Failed);
  EXPECT_EQ(f.take(), std::string(""));
  EXPECT_TRUE(f.saga().status() == wf::RunStatus::Failed);
  EXPECT_TRUE(f.saga().undone());  // nothing succeeded, so there is nothing to undo
}

TEST(Saga, UndoReportsFollowTheReportRules) {
  SagaFixture f({{"a", {}, 1, 0}, {"b", {"a"}, 1, 0}}, {"a"});
  f.take();
  f.succeed("a");
  EXPECT_FALSE(f.saga().reportUndo({"a", 1}, true));  // nothing is being undone yet
  f.take();
  f.fail("b");
  EXPECT_FALSE(f.saga().reportUndo({"a", 1}, true));  // not handed out yet
  const auto undo = f.saga().nextUndo();
  ASSERT_TRUE(undo.has_value());
  EXPECT_FALSE(f.saga().reportUndo({"b", 1}, true));
  EXPECT_TRUE(f.saga().reportUndo(*undo, true));
  EXPECT_FALSE(f.saga().reportUndo(*undo, true));
  EXPECT_TRUE(f.saga().undone());
}
