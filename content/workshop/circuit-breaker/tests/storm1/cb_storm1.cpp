#include <memory>

#include "api_storm1.h"
#include "bp_test.h"

namespace {
class FakeClock : public cb::Clock {
 public:
  long long now() const override { return now_; }
  void advance(long long ticks) { now_ += ticks; }

 private:
  long long now_ = 1000;
};

struct RateFixture {
  explicit RateFixture(cb::RateConfig config) : breaker(cb::makeRateBreaker(clock, config)) {}
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::unique_ptr<cb::CircuitBreaker> breaker;

  // 'F' reports a failure, 'S' a success, each on a fresh permit.
  void play(const char* outcomes) {
    for (const char* c = outcomes; *c != '\0'; ++c) {
      const long long ticket = breaker->acquire().ticket;
      if (*c == 'F') breaker->onFailure(ticket);
      else breaker->onSuccess(ticket);
    }
  }
  bool closed() const { return breaker->state() == cb::State::Closed; }
  bool open() const { return breaker->state() == cb::State::Open; }
};
}  // namespace

TEST(Rate, FactoryRejectsABadConfig) {
  auto clock = std::make_shared<FakeClock>();
  EXPECT_TRUE(cb::makeRateBreaker(nullptr, {10, 5, 50, 100, 1}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {0, 0, 50, 100, 1}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {10, 0, 50, 100, 1}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {10, 11, 50, 100, 1}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {10, 5, 0, 100, 1}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {10, 5, 101, 100, 1}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {10, 5, 50, 0, 1}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {10, 5, 50, 100, 0}) == nullptr);
  EXPECT_TRUE(cb::makeRateBreaker(clock, {10, 10, 100, 100, 1}) != nullptr);
}

TEST(Rate, WaitsForTheMinimumNumberOfCalls) {
  RateFixture f({10, 5, 50, 100, 1});
  f.play("FFFF");
  EXPECT_TRUE(f.closed());
  f.play("F");
  EXPECT_TRUE(f.open());
}

TEST(Rate, OpensAtExactlyThePercentage) {
  RateFixture at({4, 4, 50, 100, 1});
  at.play("SSF");
  EXPECT_TRUE(at.closed());
  at.play("F");
  EXPECT_TRUE(at.open());
  RateFixture below({5, 5, 50, 100, 1});
  below.play("SSSFF");
  EXPECT_TRUE(below.closed());
}

TEST(Rate, ASuccessDoesNotWipeEarlierFailures) {
  RateFixture f({4, 4, 50, 100, 1});
  f.play("FSF");
  EXPECT_TRUE(f.closed());
  f.play("S");
  EXPECT_TRUE(f.open());
}

TEST(Rate, OldOutcomesLeaveTheWindow) {
  RateFixture f({4, 4, 75, 100, 1});
  f.play("FFSS");
  EXPECT_TRUE(f.closed());
  f.play("SFF");  // window S S F F: 50 %
  EXPECT_TRUE(f.closed());
  f.play("F");  // window S F F F: 75 %, though only 5 of the 8 calls failed
  EXPECT_TRUE(f.open());
}

TEST(Rate, ClosingStartsWithAnEmptyWindow) {
  RateFixture f({4, 4, 50, 100, 1});
  f.play("FFFF");
  EXPECT_TRUE(f.open());
  f.clock->advance(100);
  f.play("S");  // the trial
  EXPECT_TRUE(f.closed());
  f.play("FFF");  // three outcomes: below the minimum of four
  EXPECT_TRUE(f.closed());
  f.play("F");
  EXPECT_TRUE(f.open());
}

TEST(Rate, LateReportsDoNotEnterTheWindow) {
  RateFixture f({4, 2, 50, 100, 1});
  const long long late = f.breaker->acquire().ticket;
  f.play("FF");
  EXPECT_TRUE(f.open());
  f.clock->advance(100);
  f.play("S");
  EXPECT_TRUE(f.closed());
  f.breaker->onFailure(late);
  f.play("S");  // the window holds one success, not a failure and a success
  EXPECT_TRUE(f.closed());
}
