#include <memory>
#include <utility>

#include "api_storm2.h"
#include "bp_test.h"

namespace {
class FakeClock : public cb::Clock {
 public:
  long long now() const override { return now_; }
  void advance(long long ticks) { now_ += ticks; }

 private:
  long long now_ = 1000;
};

struct Fixture {
  explicit Fixture(std::unique_ptr<cb::CircuitBreaker> made) : breaker(std::move(made)) {}
  std::unique_ptr<cb::CircuitBreaker> breaker;

  void fail() { breaker->onFailure(breaker->acquire().ticket); }
  void succeed() { breaker->onSuccess(breaker->acquire().ticket); }
  long long wait() { return breaker->acquire().retryAfter; }
};
}  // namespace

TEST(Backoff, FactoryRejectsABadConfig) {
  auto clock = std::make_shared<FakeClock>();
  EXPECT_TRUE(cb::makeBackoffBreaker(nullptr, {1, 10, 1}, 100) == nullptr);
  EXPECT_TRUE(cb::makeBackoffBreaker(clock, {0, 10, 1}, 100) == nullptr);
  EXPECT_TRUE(cb::makeBackoffBreaker(clock, {1, 0, 1}, 100) == nullptr);
  EXPECT_TRUE(cb::makeBackoffBreaker(clock, {1, 10, 0}, 100) == nullptr);
  EXPECT_TRUE(cb::makeBackoffBreaker(clock, {1, 10, 1}, 9) == nullptr);
  EXPECT_TRUE(cb::makeBackoffBreaker(clock, {1, 10, 1}, 10) != nullptr);
}

TEST(Backoff, EachFailedTrialDoublesTheOpenPeriod) {
  auto clock = std::make_shared<FakeClock>();
  Fixture f(cb::makeBackoffBreaker(clock, {1, 10, 1}, 1000));
  f.fail();
  EXPECT_EQ(f.wait(), 10);
  clock->advance(10);
  f.fail();
  EXPECT_EQ(f.wait(), 20);
  clock->advance(20);
  f.fail();
  EXPECT_EQ(f.wait(), 40);
  clock->advance(40);
  f.fail();
  EXPECT_EQ(f.wait(), 80);
}

TEST(Backoff, TheOpenPeriodIsCapped) {
  auto clock = std::make_shared<FakeClock>();
  Fixture f(cb::makeBackoffBreaker(clock, {1, 10, 1}, 30));
  f.fail();
  EXPECT_EQ(f.wait(), 10);
  clock->advance(10);
  f.fail();
  EXPECT_EQ(f.wait(), 20);
  clock->advance(20);
  f.fail();
  EXPECT_EQ(f.wait(), 30);
  clock->advance(30);
  f.fail();
  EXPECT_EQ(f.wait(), 30);
}

TEST(Backoff, TheBreakerWaitsOutTheLongerPeriodWithoutAnyCall) {
  auto clock = std::make_shared<FakeClock>();
  Fixture f(cb::makeBackoffBreaker(clock, {1, 10, 1}, 1000));
  f.fail();
  clock->advance(10);
  f.fail();
  clock->advance(19);
  EXPECT_TRUE(f.breaker->state() == cb::State::Open);
  clock->advance(1);
  EXPECT_TRUE(f.breaker->state() == cb::State::HalfOpen);
}

TEST(Backoff, ClosingForgetsTheHistory) {
  auto clock = std::make_shared<FakeClock>();
  Fixture f(cb::makeBackoffBreaker(clock, {1, 10, 1}, 1000));
  f.fail();
  clock->advance(10);
  f.fail();
  EXPECT_EQ(f.wait(), 20);
  clock->advance(20);
  f.succeed();
  EXPECT_TRUE(f.breaker->state() == cb::State::Closed);
  f.fail();
  EXPECT_EQ(f.wait(), 10);
}

TEST(Backoff, ThePlainBreakerDoesNotGrow) {
  auto clock = std::make_shared<FakeClock>();
  Fixture f(cb::makeBreaker(clock, {1, 10, 1}));
  f.fail();
  clock->advance(10);
  f.fail();
  EXPECT_EQ(f.wait(), 10);
  clock->advance(10);
  f.fail();
  EXPECT_EQ(f.wait(), 10);
}
