#include <memory>
#include <set>
#include <vector>

#include "api.h"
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
  explicit Fixture(cb::Config config) : breaker(cb::makeBreaker(clock, config)) {}
  std::shared_ptr<FakeClock> clock = std::make_shared<FakeClock>();
  std::unique_ptr<cb::CircuitBreaker> breaker;

  long long call() { return breaker->acquire().ticket; }
  void fail(int times = 1) {
    for (int i = 0; i < times; ++i) breaker->onFailure(call());
  }
  void succeed(int times = 1) {
    for (int i = 0; i < times; ++i) breaker->onSuccess(call());
  }
  bool closed() const { return breaker->state() == cb::State::Closed; }
  bool open() const { return breaker->state() == cb::State::Open; }
  bool halfOpen() const { return breaker->state() == cb::State::HalfOpen; }
};
}  // namespace

TEST(Factory, RejectsABadConfig) {
  auto clock = std::make_shared<FakeClock>();
  EXPECT_TRUE(cb::makeBreaker(nullptr, {3, 50, 1}) == nullptr);
  EXPECT_TRUE(cb::makeBreaker(clock, {0, 50, 1}) == nullptr);
  EXPECT_TRUE(cb::makeBreaker(clock, {3, 0, 1}) == nullptr);
  EXPECT_TRUE(cb::makeBreaker(clock, {3, 50, 0}) == nullptr);
  EXPECT_TRUE(cb::makeBreaker(clock, {3, 50, 1}) != nullptr);
}

TEST(Closed, AllowsEveryCallWithAFreshTicket) {
  Fixture f({3, 50, 1});
  std::set<long long> seen;
  for (int i = 0; i < 5; ++i) {
    const cb::Permit p = f.breaker->acquire();
    EXPECT_TRUE(p.allowed);
    EXPECT_GT(p.ticket, 0);
    EXPECT_EQ(p.retryAfter, 0);
    seen.insert(p.ticket);
  }
  EXPECT_EQ(seen.size(), 5u);
  EXPECT_TRUE(f.closed());
}

TEST(Closed, OpensWhenTheRunOfFailuresReachesTheThreshold) {
  Fixture f({3, 50, 1});
  f.fail(2);
  EXPECT_TRUE(f.closed());
  f.fail();
  EXPECT_TRUE(f.open());
  const cb::Permit p = f.breaker->acquire();
  EXPECT_FALSE(p.allowed);
  EXPECT_EQ(p.ticket, 0);
}

TEST(Closed, ASuccessEndsTheRunOfFailures) {
  Fixture f({3, 50, 1});
  f.fail(2);
  f.succeed();
  f.fail(2);
  EXPECT_TRUE(f.closed());
  f.fail();
  EXPECT_TRUE(f.open());
}

TEST(Open, RefusesWithTheExactWait) {
  Fixture f({1, 50, 1});
  f.fail();
  EXPECT_EQ(f.breaker->acquire().retryAfter, 50);
  f.clock->advance(20);
  EXPECT_EQ(f.breaker->acquire().retryAfter, 30);
  f.clock->advance(29);
  const cb::Permit early = f.breaker->acquire();
  EXPECT_FALSE(early.allowed);
  EXPECT_EQ(early.retryAfter, 1);
  f.clock->advance(1);
  EXPECT_TRUE(f.breaker->acquire().allowed);
}

TEST(Open, BecomesHalfOpenOnTimeWithoutAnyCall) {
  Fixture f({1, 50, 1});
  f.fail();
  f.clock->advance(49);
  EXPECT_TRUE(f.open());
  f.clock->advance(1);
  EXPECT_TRUE(f.halfOpen());
}

TEST(HalfOpen, LetsOnlyTheTrialsThrough) {
  Fixture f({1, 50, 2});
  f.fail();
  f.clock->advance(50);
  EXPECT_TRUE(f.breaker->acquire().allowed);
  EXPECT_TRUE(f.breaker->acquire().allowed);
  const cb::Permit third = f.breaker->acquire();
  EXPECT_FALSE(third.allowed);
  EXPECT_EQ(third.ticket, 0);
  EXPECT_EQ(third.retryAfter, cb::Permit::kUnknown);
  EXPECT_TRUE(f.halfOpen());
}

TEST(HalfOpen, ClosesWhenEveryTrialSucceeds) {
  Fixture f({3, 50, 2});
  f.fail(3);
  f.clock->advance(50);
  const long long first = f.call();
  const long long second = f.call();
  f.breaker->onSuccess(first);
  EXPECT_TRUE(f.halfOpen());
  EXPECT_FALSE(f.breaker->acquire().allowed);
  f.breaker->onSuccess(second);
  EXPECT_TRUE(f.closed());
  // A fresh run: two failures are not enough to open again.
  f.fail(2);
  EXPECT_TRUE(f.closed());
  f.fail();
  EXPECT_TRUE(f.open());
}

TEST(HalfOpen, AFailedTrialReopensAtOnceForAFullPeriod) {
  Fixture f({1, 50, 2});
  f.fail();
  f.clock->advance(50);
  const long long trial = f.call();
  f.clock->advance(7);
  f.breaker->onFailure(trial);
  EXPECT_TRUE(f.open());
  EXPECT_EQ(f.breaker->acquire().retryAfter, 50);
  f.clock->advance(49);
  EXPECT_TRUE(f.open());
  f.clock->advance(1);
  EXPECT_TRUE(f.halfOpen());
}

TEST(Reports, AReportFromBeforeTheTripIsIgnored) {
  Fixture f({2, 50, 1});
  const long long a = f.call();
  const long long b = f.call();
  const long long c = f.call();
  const long long d = f.call();
  f.breaker->onFailure(a);
  f.breaker->onFailure(b);
  EXPECT_TRUE(f.open());
  f.clock->advance(10);
  f.breaker->onFailure(c);  // late: must not restart the open period
  EXPECT_EQ(f.breaker->acquire().retryAfter, 40);
  f.clock->advance(40);
  EXPECT_TRUE(f.halfOpen());
  f.breaker->onSuccess(d);  // late: not a trial
  EXPECT_TRUE(f.halfOpen());
  EXPECT_TRUE(f.breaker->acquire().allowed);
}

TEST(Reports, AClosedPeriodFailureDoesNotReopenAHalfOpenBreaker) {
  Fixture f({1, 50, 1});
  const long long late = f.call();
  f.fail();
  f.clock->advance(50);
  f.breaker->onFailure(late);
  EXPECT_TRUE(f.halfOpen());
  f.succeed();
  EXPECT_TRUE(f.closed());
}

TEST(Reports, UnknownZeroAndRepeatedTicketsAreIgnored) {
  Fixture f({2, 50, 1});
  const long long t = f.call();
  f.breaker->onFailure(t);
  f.breaker->onFailure(t);
  f.breaker->onFailure(0);
  f.breaker->onFailure(-5);
  f.breaker->onFailure(t + 1000);
  EXPECT_TRUE(f.closed());
  f.fail();
  EXPECT_TRUE(f.open());
}

TEST(Reports, ATrialReportedTwiceCountsOnce) {
  Fixture f({1, 50, 2});
  f.fail();
  f.clock->advance(50);
  const long long trial = f.call();
  f.breaker->onSuccess(trial);
  f.breaker->onSuccess(trial);
  EXPECT_TRUE(f.halfOpen());
}

TEST(Reports, ATrialFromAnEarlierHalfOpenPeriodIsIgnored) {
  Fixture f({1, 50, 2});
  f.fail();
  f.clock->advance(50);
  const long long failing = f.call();
  const long long slow = f.call();
  f.breaker->onFailure(failing);
  f.clock->advance(50);
  EXPECT_TRUE(f.halfOpen());
  f.breaker->onSuccess(slow);  // belongs to the previous half-open period
  f.succeed();
  EXPECT_TRUE(f.halfOpen());
  f.succeed();
  EXPECT_TRUE(f.closed());
}

TEST(Reports, TicketsAreNeverReused) {
  Fixture f({1, 50, 2});
  std::vector<long long> tickets{f.call(), f.call()};
  f.breaker->onFailure(tickets[0]);
  f.clock->advance(50);
  tickets.push_back(f.call());
  tickets.push_back(f.call());
  const std::set<long long> unique(tickets.begin(), tickets.end());
  EXPECT_EQ(unique.size(), tickets.size());
  f.breaker->onSuccess(tickets[1]);  // an old closed-period ticket: must not count as a trial
  f.breaker->onSuccess(tickets[2]);
  EXPECT_TRUE(f.halfOpen());
}
